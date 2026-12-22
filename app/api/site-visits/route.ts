import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { managementData } from "@/lib/d1-management";
import { renderSiteVisitReport } from "@/lib/site-visit-report.mjs";
import { after } from "next/server";
import { normalizeInspection, readInspection } from "@/lib/site-visit-inspection.mjs";
import { freshVisitGps, validVisitCoordinates } from "@/lib/site-visit-gps.mjs";
import { wakeSiteVisitQueue } from "@/lib/site-visit-queue-service";
import { requireLocalSession, roleOf } from "@/lib/local-session";
import { insertRows, normalizeProjectCode, selectRows, supabaseGateway } from "@/lib/supabase-data";
import { clientSiteVisitDeliveryStatus } from "@/lib/whatsapp-site-visits";
import { uploadSiteVisitMediaToR2 } from "@/lib/cloudflare-r2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Row = Record<string, any>;
type PreparedImage = { mime: string; base64: string };

function clean(value: unknown, max = 2000) { return String(value ?? "").trim().slice(0, max); }
function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return process.env.NODE_ENV !== "production" || request.headers.get("sec-fetch-site") === "same-origin";
  try { return new URL(origin).host === request.nextUrl.host; } catch { return false; }
}
function deny(message: string, status = 403) {
  return NextResponse.json({ success: false, error: message }, { status, headers: { "Cache-Control": "no-store" } });
}
function ok(data: unknown) {
  return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store, max-age=0", "X-Landview-Data": "cloudflare-d1" } });
}
function employeeCodeOf(user: Row) { return clean(user?.employeeId || user?.Employee_ID || user?.userId || user?.User_ID, 120); }
function clientProjectCodesOf(user: Row) {
  const raw = clean(user?.projectIds || user?.Project_IDs || user?.project_ids, 5000);
  return Array.from(new Set(raw.split(/[;,\s]+/).map(normalizeProjectCode).filter(Boolean)));
}
function validImage(file: FormDataEntryValue | null): file is File {
  return !!file && typeof file === "object" && typeof (file as File).arrayBuffer === "function";
}
async function fileToBase64(file: File): Promise<PreparedImage> {
  if (file.size > 4 * 1024 * 1024) throw new Error("Each processed Site Visit photo must be 4 MB or smaller.");
  const mime = String(file.type || "").toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) throw new Error("Only JPG, PNG and WebP site visit photos are allowed.");
  return { mime, base64: Buffer.from(await file.arrayBuffer()).toString("base64") };
}

async function storeSiteVisitPhoto(input: {
  projectCode: string;
  projectName: string;
  visitCode: string;
  kind: "visit" | "problem";
  file: PreparedImage;
  latitude: number;
  longitude: number;
  accuracyM: number;
}) {
  try {
    const media = await uploadSiteVisitMediaToR2({
      projectCode: input.projectCode,
      visitCode: input.visitCode,
      kind: input.kind,
      mimeType: input.file.mime,
      base64: input.file.base64,
    });
    return {
      drive: { ...media, storageProvider: "cloudflare-r2" },
      path: "",
      storage: "cloudflare-r2" as const,
      driveError: "",
      storageError: "",
    };
  } catch (error: any) {
    const message = String(error?.message || "Cloudflare R2 upload failed.");
    console.error("Cloudflare R2 Site Visit upload failed.", {
      visitId: input.visitCode,
      kind: input.kind,
      error: message,
    });
    throw new Error(`Cloudflare R2 Site Visit upload failed: ${message}`);
  }
}

function numberValue(value: unknown) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const toRad = (n: number) => n * Math.PI / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat/2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon/2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

function supervisionActive(project: Row) {
  return String(project?.supervision_stage_status || "Completed").trim() !== "Completed";
}
async function accessibleProjects(user: Row) {
  const role = roleOf(user);
  if (role === "admin" || role === "manager") return { all: true, anyProject: true, employee: null as Row | null, ids: [] as string[], rows: [] as Row[] };

  if (role === "employee") {
    const employees = await selectRows("employees", { filters: { employee_code: employeeCodeOf(user) }, limit: 1 });
    if (!employees.length) throw new Error("Employee record not found.");
    const rows = await selectRows("projects", { order: "project_code:asc", limit: 5000 });
    return { all: false, anyProject: true, employee: employees[0], ids: rows.map(row => String(row.id)), rows };
  }

  if (role === "client") {
    const codes = clientProjectCodesOf(user);
    const rows = codes.length ? await selectRows("projects", { inFilters: { project_code: codes }, limit: 5000 }) : [];
    return { all: false, anyProject: false, employee: null as Row | null, ids: rows.map(row => String(row.id)), rows };
  }

  throw new Error("This account role cannot access Site Visits.");
}
// Keep the existing full-list contract unless pagination is explicitly requested.
async function loadVisits(user: Row, projectCode?: string, pagination?: {limit: number; offset: number}) {
  const visitOptions = { select: "visit_code,project_id,employee_id,visited_by,visit_date,visit_purpose,purpose,observations,action_required,status,notes,media_items,visit_photo_drive_file_id,visit_photo_path,problem_photo_drive_file_id,problem_photo_path,location_verification_status,location_accuracy_m,location_distance_m,created_at,updated_at,whatsapp_sent_at,whatsapp_message_id,whatsapp_publish_status,whatsapp_publish_reason,whatsapp_client_queue_error,whatsapp_last_attempt_at,whatsapp_attempt_count"+(process.env.VERCEL_ENV==="production"&&["admin","manager","employee"].includes(roleOf(user))?",inspection_data":""), order: pagination ? "visit_date:desc,created_at:desc,id:desc" : "visit_date:desc", limit: pagination?.limit ?? 5000, offset: pagination?.offset ?? 0 };
  const access = await accessibleProjects(user);
  const employeeId = roleOf(user) === "employee" ? access.employee?.id : null;
  if (roleOf(user) === "employee" && !employeeId) throw new Error("Employee record not found.");
  let rows: Row[] = [];
  let projects: Row[] = access.rows;

  if (access.all) {
    if (projectCode) {
      const project = await selectRows("projects", { select: "id,project_code,project_name,client_name_snapshot,location,whatsapp_updates_enabled,whatsapp_checked_phone,phone_number_snapshot,whatsapp_number_status", filters: { project_code: normalizeProjectCode(projectCode) }, limit: 1 });
      if (!project.length) throw new Error("Project not found.");
      projects = project;
      rows = await selectRows("site_visits", { filters: { project_id: project[0].id }, ...visitOptions });
    } else {
      rows = await selectRows("site_visits", { ...visitOptions });
      const projectIds = Array.from(new Set(rows.map(row => row.project_id).filter(Boolean)));
      // Batch by referenced project IDs; never pass an empty in-filter to the gateway.
      for (let i = 0; i < projectIds.length; i += 100) {
        projects.push(...await selectRows("projects", { select: "id,project_code,project_name,client_name_snapshot,location,whatsapp_updates_enabled,whatsapp_checked_phone,phone_number_snapshot,whatsapp_number_status", inFilters: { id: projectIds.slice(i, i + 100) }, limit: 100 }));
      }
    }
  } else {
    if (projectCode) {
      const wanted = normalizeProjectCode(projectCode);
      const project = projects.find(row => String(row.project_code || "").toUpperCase() === wanted);
      if (!project) throw new Error("Access denied for this project.");
      projects = [project];
      if (roleOf(user) === "employee") {
        rows = await selectRows("site_visits", { filters: { project_id: project.id, employee_id: employeeId }, ...visitOptions });
      } else {
        rows = await selectRows("site_visits", { filters: { project_id: project.id }, ...visitOptions });
      }
    } else if (roleOf(user) === "employee") {
      rows = await selectRows("site_visits", { filters: { employee_id: employeeId }, ...visitOptions });
    } else if (access.ids.length) {
      rows = await selectRows("site_visits", { inFilters: { project_id: access.ids }, ...visitOptions });
    }
  }

  const employeeIds = Array.from(new Set(rows.map(row => row.employee_id).filter(Boolean)));
  const employees = employeeIds.length ? await selectRows("employees", { select: "id,employee_code,name", inFilters: { id: employeeIds }, limit: 1000 }) : [];

  const clientOutbox = new Map<string, Row>();
  if (access.all && process.env.VERCEL_ENV === "production" && rows.length) {
    const data = await supabaseGateway("siteVisitClientStatuses",{visitIds:rows.map(row=>String(row.visit_code))});
    for (const item of data) clientOutbox.set("client-site-visit:"+item.visit_code,item);
  }
  if (access.all && process.env.VERCEL_ENV !== "production") {
    const keys = rows.map(row => `client-site-visit:${row.visit_code}`);
    // Query metadata only; do not load the base64 photo payloads.
    for (let i = 0; i < keys.length; i += 100) {
      const chunk = keys.slice(i, i + 100);
      const outbox = await selectRows("whatsapp_client_outbox", { select: "dedupe_key,status,last_error,sent_at,provider_message_id,attempt_count", inFilters: { dedupe_key: chunk }, limit: chunk.length });
      for (const item of outbox) clientOutbox.set(String(item.dedupe_key), item);
    }
  }
  return mapVisits(user, rows, projects, employees, clientOutbox);
}

function mapVisits(user:Row, rows:Row[], projects:Row[], employees:Row[], clientOutbox:Map<string,Row>) {
  const projectMap=new Map(projects.map(row=>[String(row.id),row]));
  const employeeMap=new Map(employees.map(row=>[String(row.id),row]));
  return rows.map(row => {
    const project = projectMap.get(String(row.project_id));
    const employee = employeeMap.get(String(row.employee_id));
    const clientDelivery = clientOutbox.get(`client-site-visit:${row.visit_code}`);
    let items:Row[]=[];
    try{const raw=typeof row.media_items==="string"?JSON.parse(row.media_items):row.media_items;if(Array.isArray(raw))items=raw.slice(0,8);}catch{/* legacy */}
    return {
      Visit_Photo_Count: items.filter(item=>item?.kind==="visit").length||Number(Boolean(row.visit_photo_drive_file_id||row.visit_photo_path)),
      Problem_Photo_Count: items.filter(item=>item?.kind==="problem").length||Number(Boolean(row.problem_photo_drive_file_id||row.problem_photo_path)),
      Visit_ID: row.visit_code,
      Project_ID: project?.project_code || "",
      Project_Name: project?.project_name || "",
      Client_Name: project?.client_name_snapshot || "",
      Location: project?.location || "",
      Employee_ID: employee?.employee_code || "",
      Employee_Name: employee?.name || row.visited_by || "",
      Visit_Date: row.visit_date || "",
      Purpose: row.visit_purpose || row.purpose || "",
      Visited_By: row.visited_by || employee?.name || "",
      Observations: row.observations || "",
      Problem_Details: row.observations || "",
      Action_Required: row.action_required || "",
      Status: row.status || "",
      Notes: row.notes || "",
      ...(["admin","manager","employee"].includes(roleOf(user))?{Inspection:readInspection(row.inspection_data)}:{}),
      Visit_Photo_Available: Boolean(row.visit_photo_drive_file_id || row.visit_photo_path),
      Problem_Photo_Available: Boolean(row.problem_photo_drive_file_id || row.problem_photo_path),
      Location_Verification_Status: row.location_verification_status || "",
      Location_Accuracy_M: row.location_accuracy_m ?? "",
      Location_Distance_M: row.location_distance_m ?? "",
      Created_At: row.created_at || "",
      Updated_At: row.updated_at || "",
      ...(roleOf(user) === "employee" ? {
        WhatsApp_Publish_Status: row.whatsapp_sent_at || row.whatsapp_message_id ? "sent" : row.whatsapp_publish_status || "unverified",
        WhatsApp_Publish_Reason: row.whatsapp_publish_reason || "",
      } : {}),
      ...(roleOf(user) === "admin" || roleOf(user) === "manager" ? {
        WhatsApp_Publish_Status: row.whatsapp_sent_at || row.whatsapp_message_id ? "sent" : row.whatsapp_publish_status || "unverified",
        WhatsApp_Publish_Reason: row.whatsapp_publish_reason || "",
        WhatsApp_Project_Group: !!clientDelivery?.project_group,
        WhatsApp_Client_Status: !clientDelivery && Date.parse(row.created_at||"") < Date.parse("2026-12-16T06:46:57.288Z") ? "unverified" : clientSiteVisitDeliveryStatus(project, clientDelivery),
        WhatsApp_Client_Reason: clientDelivery?.last_error || row.whatsapp_client_queue_error || "",
        WhatsApp_Client_Attempts: Number(clientDelivery?.attempt_count || 0),
        WhatsApp_Client_Sent_At: clientDelivery?.sent_at || "",
        WhatsApp_Last_Attempt_At: row.whatsapp_last_attempt_at || "",
        WhatsApp_Sent_At: row.whatsapp_sent_at || "",
        WhatsApp_Attempt_Count: Number(row.whatsapp_attempt_count || 0),
      } : {}),
    };
  });
}

async function reportFor(user:Row,request:NextRequest){
  const role=roleOf(user);
  if(!["admin","manager","employee"].includes(role))return deny("Staff access is required.",403);
  const visitId=request.nextUrl.searchParams.get("visitId")||"";
  const mode=request.nextUrl.searchParams.get("copy")||"internal";
  if(!visitId||visitId.length>120||!["internal","client"].includes(mode))return deny("Invalid report request.",400);
  const own=role==="employee"?(await selectRows("employees",{filters:{employee_code:employeeCodeOf(user)},limit:1}))[0]:null;
  if(role==="employee"&&!own)return deny("Employee record not found.",403);
  const rows=await selectRows("site_visits",{filters:{visit_code:visitId,...(own?{employee_id:own.id}:{})},limit:1});
  const visit=rows[0];
  if(!visit||(own&&visit.employee_id!==own.id))return deny("Site Visit not found.",404);
  const [projects,employees]=await Promise.all([
    selectRows("projects",{filters:{id:visit.project_id},select:"id,project_code,project_name,client_name_snapshot,location",limit:1}),
    own?Promise.resolve([own]):selectRows("employees",{filters:{id:visit.employee_id},select:"id,employee_code,name",limit:1})
  ]);
  const [mapped]=mapVisits(user,[visit],projects,employees,new Map());
  const nonce=randomBytes(16).toString("hex");
  return new NextResponse(renderSiteVisitReport(mapped,mode,nonce),{headers:{
    "Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store, max-age=0",
    "Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY",
    "Content-Security-Policy":"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
  }});
}
export async function GET(request: NextRequest) {
  try {
    const user = await requireLocalSession(request) as Row | null;
    if (!user) return deny("Session expired.", 401);

    if(request.nextUrl.searchParams.get("mode")==="report")return await reportFor(user,request);
    if(request.nextUrl.searchParams.get("mode")==="analytics"){
      if(!["admin","manager"].includes(roleOf(user)))return deny("Management access is required.",403);
      const days=Number(request.nextUrl.searchParams.get("days")||30);
      if(![7,30,90].includes(days))return deny("Choose 7, 30 or 90 days.",400);
      const result=await managementData("siteVisitAnalytics",{days});
      if(!result?.ok)return deny("Analytics could not be confirmed.",503);
      return ok(result.data);
    }
    if (clean(request.nextUrl.searchParams.get("mode"), 40).toLowerCase() === "projects") {
      if (roleOf(user) !== "employee") return deny("Employee access is required.", 403);
      const projects = (await selectRows("projects", { order: "project_code:asc", limit: 5000 })).filter(supervisionActive);
      return ok(projects.map(project => ({
        Project_ID: project.project_code || "",
        Project_Name: project.project_name || "",
        Client_Name: project.client_name_snapshot || "",
        Location: project.location || "",
        Status: project.status || "",
        Site_Latitude: project.site_latitude ?? "",
        Site_Longitude: project.site_longitude ?? "",
        Site_Geofence_Radius_M: project.site_geofence_radius_m ?? 150,
        Inspection_Enabled: process.env.VERCEL_ENV==="production",
      })));
    }

    const projectCode = clean(request.nextUrl.searchParams.get("projectId"), 80) || undefined;
    const pageParam = request.nextUrl.searchParams.get("page");
    const sizeParam = request.nextUrl.searchParams.get("pageSize");
    if (pageParam !== null || sizeParam !== null) {
      const page = Number(pageParam ?? "1");
      const pageSize = Number(sizeParam ?? "50");
      if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger((page - 1) * pageSize) || (page - 1) * pageSize > 1000000) return deny("Invalid pagination.", 400);
      // The optimized conditional snapshot is limited to the same admin/manager
      // all-project scope; employees, clients and project filters retain the legacy path.
      if (process.env.VERCEL_ENV !== "production" && !projectCode && ["admin","manager"].includes(roleOf(user))) {
        const requestedRevision=request.nextUrl.searchParams.get("revision")||"";
        const revision=/^[a-f0-9]{32}$/.test(requestedRevision)?requestedRevision:null;
        let snapshot:Row|null=null;
        try {
          snapshot=await supabaseGateway("siteVisitPageSnapshot",{limit:pageSize+1,offset:(page-1)*pageSize,revision});
        } catch(error) {
          if(!/Unsupported Supabase data action: siteVisitPageSnapshot/.test(String(error)))throw error;
        }
        if(snapshot){
          if(typeof snapshot.revision!=="string"||!/^[a-f0-9]{32}$/.test(snapshot.revision))throw new Error("Invalid site visit snapshot revision.");
          if(snapshot.unchanged===true){
            if(!revision||snapshot.revision!==revision)throw new Error("Invalid unchanged site visit snapshot.");
            return ok({unchanged:true,revision,page,pageSize});
          }
          if(![snapshot.visits,snapshot.projects,snapshot.employees,snapshot.outbox].every(Array.isArray))throw new Error("Invalid site visit snapshot.");
          const outbox=new Map<string,Row>(snapshot.outbox.map((row:Row)=>[String(row.dedupe_key),row]));
          const visits=mapVisits(user,snapshot.visits,snapshot.projects,snapshot.employees,outbox);
          return ok({items:visits.slice(0,pageSize),page,pageSize,hasMore:visits.length>pageSize,revision:snapshot.revision});
        }
      }
      const visits = await loadVisits(user, projectCode, { limit: pageSize + 1, offset: (page - 1) * pageSize });
      return ok({ items: visits.slice(0, pageSize), page, pageSize, hasMore: visits.length > pageSize });
    }
    return ok(await loadVisits(user, projectCode));
  } catch (error: any) {
    const message = error?.message || "Could not load site visits.";
    const status = /session expired/i.test(message) ? 401 : /access denied|cannot access|Employee record not found/i.test(message) ? 403 : /only available while the project|GPS accuracy|project does not have a verified site location|registered project site/i.test(message) ? 409 : /Device location|required for every Site Visit|invalid/i.test(message) ? 400 : 500;
    return deny(message, status);
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return deny("Invalid request origin.", 403);
  try {
    const user = await requireLocalSession(request) as Row | null;
    if (!user) return deny("Session expired.", 401);
    if (roleOf(user) !== "employee") return deny("Only Employees can create Site Visits.", 403);

    const form = await request.formData();
    const projectCode = normalizeProjectCode(clean(form.get("projectId"), 80));
    if (!projectCode) return deny("Select a project.", 400);

    const access = await accessibleProjects(user);
    const project = access.rows.find(row => String(row.project_code || "").toUpperCase() === projectCode);
    if (!project) return deny("Project not found.", 404);
    if (!supervisionActive(project)) {
      return deny("Site Visits are only available while the project is in the Supervision / Construction stage.", 409);
    }

    const employees = await selectRows("employees", { filters: { employee_code: employeeCodeOf(user) }, limit: 1 });
    if (!employees.length) return deny("Employee record not found.", 400);

    const visitDate = new Date(Date.now()+6*60*60*1000).toISOString().slice(0,10);
    const purpose = clean(form.get("purpose"), 300);
    const problemDetails = clean(form.get("problemDetails"), 4000);
    const actionRequired = clean(form.get("actionRequired"), 4000);
    const notes = clean(form.get("notes"), 4000);
    const inputInspection=form.get("inspection");
    let inspection: ReturnType<typeof normalizeInspection>=null;
    if(inputInspection!==null){
      if(process.env.VERCEL_ENV!=="production")return deny("Structured inspection is not available in this environment.",409);
      if(typeof inputInspection!=="string")return deny("Invalid inspection data.",400);
      try{inspection=normalizeInspection(inputInspection);}catch(error){return deny(error instanceof Error?error.message:"Invalid inspection data.",400);}
    }
    const visitFiles=form.getAll("visitPhoto"),problemFiles=form.getAll("problemPhoto");
    const allFiles=[...visitFiles,...problemFiles];
    if(allFiles.length>8||allFiles.some(f=>!validImage(f)))return deny("Choose up to eight valid photos.",400);
    if((allFiles as File[]).reduce((n,f)=>n+f.size,0)>3600*1024)return deny("Total photos exceed the upload budget.",400);
    const visitFile=visitFiles[0] as File|undefined,problemFile=problemFiles[0] as File|undefined;

    const locationLatitude = numberValue(form.get("locationLatitude"));
    const locationLongitude = numberValue(form.get("locationLongitude"));
    const locationAccuracyM = numberValue(form.get("locationAccuracyM"));
    const locationCapturedAt = clean(form.get("locationCapturedAt"), 60);

    if (locationLatitude === null || locationLongitude === null || locationAccuracyM === null) {
      return deny("Device location is required for every Site Visit.", 400);
    }
    if (!validVisitCoordinates(locationLatitude,locationLongitude)) {
      return deny("The captured device location is invalid.", 400);
    }
    if (locationAccuracyM < 0 || locationAccuracyM > 100) {
      return deny("GPS accuracy is too low. Please move to an open area and verify your location again.", 400);
    }

    if(!freshVisitGps(locationCapturedAt))return deny("GPS reading has expired or is invalid. Verify your current location again.",409);
    const projectLatitude = numberValue(project.site_latitude);
    const projectLongitude = numberValue(project.site_longitude);
    const geofenceRadiusM = Math.max(25, Math.min(1000, Number(project.site_geofence_radius_m || 150)));
    const hasProjectCoordinates = validVisitCoordinates(projectLatitude,projectLongitude) && Number.isFinite(geofenceRadiusM);
    const locationDistanceM = hasProjectCoordinates
      ? distanceMeters(locationLatitude, locationLongitude, projectLatitude!, projectLongitude!)
      : null;
    const locationVerificationStatus = hasProjectCoordinates
      ? (locationDistanceM! <= geofenceRadiusM ? "VERIFIED" : "REJECTED")
      : "NO_PROJECT_COORDINATES";

    if (hasProjectCoordinates && locationVerificationStatus === "REJECTED") {
      return deny(`You are approximately ${Math.round(locationDistanceM!)} m from the registered project site. Site Visit submission is allowed only within ${Math.round(geofenceRadiusM)} m.`, 409);
    }
    if (hasProjectCoordinates === false) {
      return deny("This project does not have a verified site location yet. An Admin or Manager must set the project's Site Latitude and Longitude before photos can be uploaded.", 409);
    }

    const requestId=clean(form.get("submissionId"),80);
    if(requestId&&!/^\d{8}-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestId))return deny("Invalid submission ID.",400);
    const visitCode=requestId?`SV-${requestId.slice(0,8)}-${createHash("sha256").update(String(employees[0].id)+":"+requestId).digest("hex").slice(0,32).toUpperCase()}`:`SV-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const existing=requestId?(await selectRows("site_visits",{filters:{visit_code:visitCode},limit:1}))[0]:null;
    if(existing){if(existing.project_id!==project.id||existing.employee_id!==employees[0].id)return deny("Submission already belongs to a different visit.",409);return ok({Visit_ID:visitCode,Project_ID:projectCode,WhatsApp_Publish_Status:existing.whatsapp_publish_status,WhatsApp_Publish_Reason:existing.whatsapp_publish_reason});}
    let visitPhotoPath = "";
    let problemPhotoPath = "";
    let visitPhotoDrive: any = null;
    let problemPhotoDrive: any = null;
    let visitPhotoStorage = "none";
    let problemPhotoStorage = "none";
    const storageWarnings: string[] = [];
    const mediaItems:Row[]=[];

    if (visitFile) {
      const file = await fileToBase64(visitFile);
      const stored = await storeSiteVisitPhoto({
        projectCode,
        projectName: String(project.project_name || project.client_name_snapshot || projectCode),
        visitCode,
        kind: "visit",
        file,
        latitude: locationLatitude,
        longitude: locationLongitude,
        accuracyM: locationAccuracyM,
      });
      mediaItems.push({kind:"visit",fileId:stored.drive.fileId,sortOrder:mediaItems.length});
      visitPhotoDrive = stored.drive;
      visitPhotoPath = stored.path;
      visitPhotoStorage = stored.storage;
      if (stored.driveError) storageWarnings.push(`Visit photo archive: ${stored.driveError}`);
      if (stored.storageError) storageWarnings.push(`Visit photo fallback: ${stored.storageError}`);
    }
    if (problemFile) {
      const file = await fileToBase64(problemFile);
      const stored = await storeSiteVisitPhoto({
        projectCode,
        projectName: String(project.project_name || project.client_name_snapshot || projectCode),
        visitCode,
        kind: "problem",
        file,
        latitude: locationLatitude,
        longitude: locationLongitude,
        accuracyM: locationAccuracyM,
      });
      mediaItems.push({kind:"problem",fileId:stored.drive.fileId,sortOrder:mediaItems.length});
      problemPhotoDrive = stored.drive;
      problemPhotoPath = stored.path;
      problemPhotoStorage = stored.storage;
      if (stored.driveError) storageWarnings.push(`Problem photo archive: ${stored.driveError}`);
      if (stored.storageError) storageWarnings.push(`Problem photo fallback: ${stored.storageError}`);
    }

    for(const [kind,files] of [["visit",visitFiles],["problem",problemFiles]] as const){for(const extra of files.slice(1)){const stored=await storeSiteVisitPhoto({projectCode,projectName:String(project.project_name||projectCode),visitCode,kind,file:await fileToBase64(extra as File),latitude:locationLatitude,longitude:locationLongitude,accuracyM:locationAccuracyM});mediaItems.push({kind,fileId:stored.drive.fileId,sortOrder:mediaItems.length});}}
    const createdBy = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(user?.id || "")) ? String(user.id) : null;
    const saved = await insertRows("site_visits", {
      visit_code: visitCode,
      whatsapp_publish_status: "queued",
      whatsapp_publish_reason: "D1 delivery queue v1",
      project_id: project.id,
      media_items:mediaItems,
      ...(inspection?{inspection_data:JSON.stringify(inspection)}:{}),
      employee_id: employees[0].id,
      visit_date: visitDate,
      purpose: purpose || null,
      visit_purpose: purpose || null,
      visited_by: clean(user?.name || user?.Name || employeeCodeOf(user), 200),
      observations: problemDetails || null,
      action_required: actionRequired || null,
      status: "Completed",
      notes: notes || null,
      visit_photo_path: visitPhotoPath || null,
      problem_photo_path: problemPhotoPath || null,
      location_latitude: locationLatitude,
      location_longitude: locationLongitude,
      location_accuracy_m: locationAccuracyM,
      location_captured_at: locationCapturedAt,
      location_verification_status: locationVerificationStatus,
      location_distance_m: locationDistanceM,
      location_source: "device_gps",
      visit_photo_drive_file_id: String(visitPhotoDrive?.fileId || "") || null,
      visit_photo_drive_url: String(visitPhotoDrive?.fileUrl || "") || null,
      problem_photo_drive_file_id: String(problemPhotoDrive?.fileId || "") || null,
      problem_photo_drive_url: String(problemPhotoDrive?.fileUrl || "") || null,
      created_by: createdBy,
      source_created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });

    if (!saved?.[0] || saved[0].visit_code !== visitCode) return deny("Visit could not be confirmed. Check Recent Site Visits before retrying.", 409);
    if(saved[0].whatsapp_publish_status!=="queued")return ok({Visit_ID:visitCode,Project_ID:projectCode,WhatsApp_Publish_Status:saved[0].whatsapp_publish_status,WhatsApp_Publish_Reason:saved[0].whatsapp_publish_reason});
    after(wakeSiteVisitQueue);
    const client={status:"queued",reason:"Saved; client notification will be processed separately."};
    const whatsAppPublish={status:"queued",reason:"Saved; group notification will be processed separately.",mediaCount:0,client};

    return ok({
      Visit_ID: visitCode,
      Project_ID: projectCode,
      Project_Name: project.project_name || "",
      Visit_Date: visitDate,
      Employee_ID: employeeCodeOf(user),
      Employee_Name: user?.name || user?.Name || "",
      Purpose: purpose,
      Problem_Details: problemDetails,
      Action_Required: actionRequired,
      Status: "Completed",
      Visit_Photo_Available: Boolean(visitPhotoDrive?.fileId || visitPhotoPath),
      Problem_Photo_Available: Boolean(problemPhotoDrive?.fileId || problemPhotoPath),
      Visit_Photo_Storage: visitPhotoStorage,
      Problem_Photo_Storage: problemPhotoStorage,
      Storage_Warnings: storageWarnings,
      Location_Verification_Status: locationVerificationStatus,
      Location_Distance_M: locationDistanceM,
      Location_Accuracy_M: locationAccuracyM,
      WhatsApp_Publish_Status: whatsAppPublish.status,
      WhatsApp_Client_Status: client.status,
      WhatsApp_Client_Reason: client.reason || "",
      WhatsApp_Media_Count: whatsAppPublish.mediaCount || 0,
      WhatsApp_Publish_Reason: whatsAppPublish.reason || "",
    });
  } catch (error: any) {
    const message = error?.message || "Could not create site visit.";
    const status = /session expired/i.test(message)
      ? 401
      : /only Employees|assigned to you|Employee record not found|select a project/i.test(message)
        ? 403
        : /Cloudflare R2/i.test(message)
          ? 503
          : 500;
    return deny(message, status);
  }
}
