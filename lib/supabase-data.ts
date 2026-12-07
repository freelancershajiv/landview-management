import { getVercelOidcToken } from "@vercel/oidc";
import { projectBillIncomeCategory } from "@/lib/billing-payment-policy";
import { mergeRolePermissions } from "@/lib/role-permissions";

const DATA_URL = "https://jupzgjlizxivhbmuigua.supabase.co/functions/v1/landview-data";
const AUDIENCE = "https://supabase.landview.internal";

type Row = Record<string, any>;
export type WorkspaceUser = Record<string, unknown> | null | undefined;

function text(value: unknown) { return String(value ?? "").trim(); }
function num(value: unknown) { const n = Number(text(value).replace(/,/g, "").replace(/[^0-9.-]/g, "")); return Number.isFinite(n) ? n : 0; }
function bool(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value;
  const v = text(value).toLowerCase();
  if (!v) return fallback;
  return ["true","1","yes","y","active","approved"].includes(v);
}
function pick(record: Row, ...keys: string[]) {
  for (const key of keys) if (record?.[key] !== undefined && record?.[key] !== null && text(record[key]) !== "") return record[key];
  return "";
}
function code(prefix: string) { return `${prefix}-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`; }
export function normalizeProjectCode(value: unknown) {
  const raw = text(value).toUpperCase();
  const digits = raw.replace(/\D/g, "");
  return digits ? `LV-${String(Number(digits)).padStart(3, "0")}` : raw;
}
export function roleOf(user: WorkspaceUser) { return text((user as Row)?.role || (user as Row)?.Role).toLowerCase(); }
export function employeeCodeOf(user: WorkspaceUser) { return text((user as Row)?.employeeId || (user as Row)?.Employee_ID || (user as Row)?.userId || (user as Row)?.User_ID); }
const STAGE_STATUSES = new Set(["Pending", "In Progress", "Completed"]);
function stageStatus(value: unknown, fallback = "Pending") {
  const raw = text(value);
  return STAGE_STATUSES.has(raw) ? raw : fallback;
}
function currentProjectStage(row: Row) {
  if (stageStatus(row.design_stage_status) !== "Completed") return "Design Stage";
  if (stageStatus(row.approval_stage_status) !== "Completed") return "Approval Stage";
  if (stageStatus(row.supervision_stage_status, "Completed") !== "Completed") return "Supervision / Construction";
  return "Completed";
}

export async function supabaseGateway(action: string, input: Row = {}, timeoutMs = 15000) {
  const oidc = await getVercelOidcToken({ audience: AUDIENCE });
  if (!oidc) throw new Error("Vercel OIDC token is unavailable.");
  const response = await fetch(DATA_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${oidc}`, "content-type": "application/json" },
    body: JSON.stringify({ action, ...input }),
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok || !json?.success) throw new Error(String(json?.error || `Supabase data service returned HTTP ${response.status}.`));
  return json.data;
}

export async function selectRows(table: string, options: Row = {}) {
  return (await supabaseGateway("selectRows", { table, ...options })) as Row[];
}
// Preserve the legacy count ceiling; exact counts avoid transferring one row per record.
async function cappedRowCount(table: string, limit: number) {
  const result = await supabaseGateway("countRows", { table, select: "id" });
  if (!Number.isSafeInteger(result?.count) || result.count < 0) throw new Error("Invalid row count from data gateway.");
  return Math.min(result.count, limit);
}
export async function upsertRows(table: string, rows: Row | Row[], onConflict?: string) {
  return (await supabaseGateway("upsertRows", { table, rows: Array.isArray(rows) ? rows : [rows], onConflict })) as Row[];
}
export async function insertRows(table: string, rows: Row | Row[]) {
  return (await supabaseGateway("insertRows", { table, rows: Array.isArray(rows) ? rows : [rows] })) as Row[];
}
export async function updateRows(table: string, filters: Row, changes: Row) {
  return (await supabaseGateway("updateRows", { table, filters, changes })) as Row[];
}
export async function deleteRows(table: string, filters: Row) {
  return (await supabaseGateway("deleteRows", { table, filters })) as Row[];
}
export async function uploadSiteVisitMedia(input: { path: string; contentType: string; base64: string }) {
  return (await supabaseGateway("uploadSiteVisitMedia", input, 30_000)) as { path: string };
}
export async function getSiteVisitMediaUrl(path: string, expiresIn = 900) {
  return (await supabaseGateway("getSiteVisitMediaUrl", { path, expiresIn })) as { path: string; url: string };
}

async function requireWorkspacePermission(user: WorkspaceUser, permission: string) {
  const role = roleOf(user); if (role === "admin") return; const userKey = text((user as Row)?.userId || (user as Row)?.User_ID || (user as Row)?.username || (user as Row)?.Username); const overrides: Record<string, boolean> = {};
  if (userKey) { const rows = await selectRows("app_permissions", { filters: { user_key: userKey }, order: "created_at:asc", limit: 5000 }); for (const row of rows) overrides[text(row.permission)] = text(row.status).toLowerCase() === "active"; }
  const permissions = role === "manager" || role === "employee" || role === "client" ? mergeRolePermissions(role, overrides) : overrides; if (!permissions[permission]) throw new Error(`Permission required: ${permission}`);
}
const ACTION_PERMISSIONS: Record<string, string> = { createProject:"projects.edit", updateProject:"projects.edit", deleteProject:"projects.delete", createEmployee:"employees.manage", updateEmployee:"employees.manage", deleteEmployee:"employees.manage", updateProjectEmployees:"workflow.assign", createDocument:"documents.edit", createSiteVisit:"site.edit", initializeErpSheets:"access.manage" };

function projectLegacy(row: Row, billed?: number) {
  return {
    Project_ID: row.project_code, Project_Name: row.project_name || "", Client_Name: row.client_name_snapshot || "", Phone_Number: row.phone_number_snapshot || "",
    Referred_By: row.referred_by || "", Ref_Contact: row.ref_contact || "",
    Project_Type: row.project_type || "", Location: row.location || "", Location_Tag: row.location_tag || "", Plot_Area: row.plot_area ?? "", Floors: row.floors ?? "",
    Start_Date: row.start_date || "", Design_Bill: billed ?? num(row.design_bill), Notes: row.notes || "",
    Drive_Folder_ID: row.drive_folder_id || "", Drive_Folder_URL: row.drive_folder_url || "", Documents_Folder_ID: row.documents_folder_id || "", Documents_Folder_URL: row.documents_folder_url || "",
    Invoices_Folder_ID: row.invoices_folder_id || "", Invoices_Folder_URL: row.invoices_folder_url || "", Client_User_ID: row.client_user_id || "", Client_Username: row.client_username || "",
    Public_Display: Boolean(row.public_display), Public_Project_Title: row.public_project_title || "", Public_Description: row.public_description || "", Project_Category: row.project_category || "",
    Project_Area: row.project_area_text || "", Number_of_Stories: row.number_of_stories_text || "", Cover_Image_URL: row.cover_image_url || "", Gallery_Images: row.gallery_images || "",
    Public_Services: row.public_services || "", Completion_Year: row.completion_year || "", Public_Display_Order: row.public_display_order ?? 0,
    Site_Latitude: row.site_latitude ?? "", Site_Longitude: row.site_longitude ?? "", Site_Geofence_Radius_M: row.site_geofence_radius_m ?? 150,
    Design_Stage_Status: stageStatus(row.design_stage_status),
    Approval_Stage_Status: stageStatus(row.approval_stage_status),
    Supervision_Stage_Status: stageStatus(row.supervision_stage_status, "Completed"),
    Current_Stage: currentProjectStage(row),
    Site_Visit_Eligible: stageStatus(row.supervision_stage_status, "Completed") !== "Completed",
    WhatsApp_Updates_Enabled: Boolean(row.whatsapp_updates_enabled),
    WhatsApp_Number_Status: row.whatsapp_number_status || "unknown",
    WhatsApp_Number_Checked_At: row.whatsapp_number_checked_at || "",
    WhatsApp_Checked_Phone: row.whatsapp_checked_phone || "",
    WhatsApp_Group_Updates_Enabled: Boolean(row.whatsapp_group_updates_enabled),
    WhatsApp_Group_Target: row.whatsapp_group_target || "",
    Created_Date: row.created_at || "", Updated_At: row.updated_at || ""
  };
}
function employeeLegacy(row: Row) {
  return {
    Employee_ID: row.employee_code, Employee_Name: row.name || "", Name: row.name || "", Phone: row.phone_number || "", Phone_Number: row.phone_number || "", Email: row.email || "",
    Position: row.designation || "", Designation: row.designation || "", Department: row.department || "", Joining_Date: row.joining_date || "", Status: row.status || "",
    Public_Display: Boolean(row.public_display), Public_Title: row.public_title || "", Public_Bio: row.public_bio || "", Photo_URL: row.photo_url || "", LinkedIn_URL: row.linkedin_url || "",
    Display_Order: row.display_order ?? 0, Created_At: row.created_at || "", Updated_At: row.updated_at || ""
  };
}
function billLegacy(row: Row, projectCode = "") {
  return {
    Bill_ID: row.bill_code, Project_ID: projectCode, Bill_Date: row.bill_date || "", Billing_Category: row.billing_category || "", Category: row.category || "",
    Description: row.description || "", Amount: num(row.amount), Discount: num(row.discount), Net_Amount: num(row.net_amount ?? (num(row.amount)-num(row.discount))), Status: row.status || "",
    Notes: row.notes || "", Created_Via: row.created_via || "", Created_By: row.source_created_by || "", Created_At: row.source_created_at || row.created_at || "",
    Idempotency_Key: row.idempotency_key || "", Unit_Price: row.unit_price ?? "", Quantity: row.quantity ?? ""
  };
}
export function paymentLegacy(row: Row, projectCode = "") {
  return {
    Payment_ID: row.payment_code, Project_ID: projectCode, Payment_Date: row.payment_date || "", Amount: num(row.amount), Payment_Method: row.payment_method || "", Reference_No: row.reference_no || "",
    Notes: row.notes || "", Deposit_Account: row.deposit_account || "", Payment_For: row.payment_for || "", Income_Category: row.income_category || "", Transaction_Type: row.transaction_type || "",
    Affects_Business_Balance: row.affects_business_balance !== false, Received_From: row.received_from || "", Received_By: row.received_by || "", Receipt_URL: row.receipt_url || "",
    Approval_Status: row.approval_status || "", Approved_By: row.approved_by || "", Approved_At: row.approved_at || "", Reviewed_By: row.reviewed_by || "", Reviewed_At: row.reviewed_at || "",
    Review_Notes: row.review_notes || "", Status: row.status || "", Decision_Notes: row.decision_notes || "", Created_By: row.source_created_by || "", Created_At: row.source_created_at || row.created_at || "",
    Idempotency_Key: row.idempotency_key || ""
  };
}
function documentLegacy(row: Row, projectCode = "") {
  return { Document_ID: row.document_code || row.id, Project_ID: projectCode, Title: row.title || "", Document_Type: row.document_type || "", File_ID: row.drive_file_id || "", File_URL: row.drive_file_url || "", Document_Date: row.document_date || "", Client_Visible: Boolean(row.client_visible), Created_At: row.created_at || "" };
}
function visitLegacy(row: Row, projectCode = "", employeeCode = "") {
  return { Visit_ID: row.visit_code, Project_ID: projectCode, Employee_ID: employeeCode, Visit_Date: row.visit_date || "", Purpose: row.visit_purpose || row.purpose || "", Visited_By: row.visited_by || "", Observations: row.observations || "", Action_Required: row.action_required || "", Status: row.status || "", Notes: row.notes || "", Created_At: row.created_at || "", Location_Latitude: row.location_latitude ?? "", Location_Longitude: row.location_longitude ?? "", Location_Accuracy_M: row.location_accuracy_m ?? "", Location_Captured_At: row.location_captured_at || "", Location_Verification_Status: row.location_verification_status || "", Location_Distance_M: row.location_distance_m ?? "", Visit_Photo_Drive_File_ID: row.visit_photo_drive_file_id || "", Visit_Photo_Drive_URL: row.visit_photo_drive_url || "", Problem_Photo_Drive_File_ID: row.problem_photo_drive_file_id || "", Problem_Photo_Drive_URL: row.problem_photo_drive_url || "" };
}
function taskLegacy(row: Row, projectCode = "", employeeCode = "") {
  return { Task_ID: row.task_code, Project_ID: projectCode, Task_Title: row.task_title || "", Description: row.description || "", Assigned_Employee_ID: employeeCode, Priority: row.priority || "", Status: row.status || "", Start_Date: row.start_date || "", Due_Date: row.due_date || "", Completed_At: row.completed_at || "", Progress: row.progress ?? 0, Project_Name: row.project_name_snapshot || "", Created_At: row.source_created_at || row.created_at || "", Updated_At: row.source_updated_at || row.updated_at || "" };
}
function expenseLegacy(row: Row, projectCode = "") {
  return { Expense_ID: row.expense_code, Project_ID: projectCode || row.file_id || "", Expense_Date: row.expense_date || "", Category: row.category || "", Description: row.description || "", Amount: num(row.amount), Requested_By: row.requested_by_code || "", Approval_Status: row.approval_status || "", Approved_By: row.approved_by_code || "", Approved_At: row.approved_at || "", Paid_To: row.paid_to || "", Payment_Method: row.payment_method || "", Reference_No: row.reference_no || row.reference || "", Receipt_URL: row.receipt_url || "", Notes: row.notes || "", Status: row.status || "", Reviewed_By: row.reviewed_by_code || "", Reviewed_At: row.reviewed_at || "", Review_Notes: row.review_notes || "", Created_At: row.source_created_at || row.created_at || "" };
}
function clientLegacy(row: Row) { return { Client_ID: row.client_code, Client_Name: row.name || "", Phone_Number: row.phone_number || "", Email: row.email || "", Address: row.address || "", Status: row.status || "", Client_Type: row.client_type || "", Notes: row.notes || "" }; }

function effectiveBill(row: Row) { return !["void","voided","cancelled","canceled","rejected"].includes(text(row.status).toLowerCase()); }
function effectivePayment(row: Row) {
  if (text(row.transaction_type).toLowerCase() === "personal income" || row.affects_business_balance === false) return false;
  const status = text(row.approval_status || row.status).toLowerCase().replace(/[_-]+/g," ");
  return !status || ["approved","received","paid","verified","complete","completed","full paid","fully paid","posted"].includes(status);
}
function categoryOf(row: Row) {
  const raw = text(
    row.billing_category || row.Billing_Category ||
    row.income_category || row.Income_Category ||
    row.category || row.Category ||
    row.payment_for || row.Payment_For ||
    row.description || row.Description
  ).toLowerCase();
  if (/supervision/.test(raw)) return "Supervision Bill";
  if (/other|soil|survey|municipality|file pass/.test(raw)) return "Other Services Bill";
  // Design Books is an Engineering Bill subtype, not a separate billing category.
  return "Engineering Bill";
}

async function projectRow(projectId: unknown) {
  const code = normalizeProjectCode(projectId);
  const rows = await selectRows("projects", { filters: { project_code: code }, limit: 1 });
  if (!rows.length) throw new Error("Project not found.");
  return rows[0];
}
async function employeeRow(employeeId: unknown) {
  const code = text(employeeId);
  const rows = await selectRows("employees", { filters: { employee_code: code }, limit: 1 });
  if (!rows.length) throw new Error("Employee not found.");
  return rows[0];
}
async function projectMaps() {
  const projects = await selectRows("projects", { limit: 5000 });
  return { projects, byId: new Map(projects.map(p => [p.id, p.project_code])) };
}
async function projectCodeMap() {
  const projects = await selectRows("projects", { select: "id,project_code", limit: 5000 });
  return { byId: new Map(projects.map(p => [p.id, p.project_code])) };
}
async function employeeMaps() {
  const employees = await selectRows("employees", { select: "id,employee_code", limit: 1000 });
  return { byId: new Map(employees.map(e => [e.id, e.employee_code])) };
}
async function billTotals(projectId?: string) {
  const bills = (await selectRows("bills", { select: "project_id,status,net_amount,amount,discount", ...(projectId ? { filters: { project_id: projectId } } : {}), limit: 5000 })).filter(effectiveBill);
  const map = new Map<string, number>();
  for (const b of bills) map.set(b.project_id, (map.get(b.project_id) || 0) + num(b.net_amount ?? (num(b.amount)-num(b.discount))));
  return { bills, map };
}

// The grouped RPC retains the legacy effective-record policy. Receivable authority remains separate.
async function dashboardBillingSummary() {
  let result: Row;
  try {
    result = await supabaseGateway("legacyBillingSummary");
  } catch (error) {
    // Compatibility during a rolling gateway deployment; do not mask other errors.
    if (!/Unsupported Supabase data action: legacyBillingSummary/.test(String(error))) throw error;
    const [{ bills, map }, payments] = await Promise.all([
      billTotals(), selectRows("payments", {select:"transaction_type,affects_business_balance,approval_status,status,amount",limit:5000}),
    ]);
    const valid = payments.filter(effectivePayment);
    return { map, billCount: bills.length, paymentCount: valid.length,
      totalBill: bills.reduce((s,b)=>s+num(b.net_amount ?? (num(b.amount)-num(b.discount))),0),
      totalPaid: valid.reduce((s,p)=>s+num(p.amount),0) };
  }
  if (!result || !Array.isArray(result.projects) ||
      !Number.isSafeInteger(result.billCount) || result.billCount < 0 ||
      !Number.isSafeInteger(result.paymentCount) || result.paymentCount < 0 ||
      typeof result.totalBill !== "number" || !Number.isFinite(result.totalBill) ||
      typeof result.totalPaid !== "number" || !Number.isFinite(result.totalPaid)) {
    throw new Error("Invalid billing summary from data gateway.");
  }
  const map = new Map<string,number>();
  for (const row of result.projects) {
    if (!row || typeof row.project_id !== "string" || typeof row.billed !== "number" || !Number.isFinite(row.billed) || map.has(row.project_id)) throw new Error("Invalid project billing summary.");
    map.set(row.project_id,row.billed);
  }
  return {map, billCount:result.billCount as number, paymentCount:result.paymentCount as number, totalBill:result.totalBill as number, totalPaid:result.totalPaid as number};
}
function projectFromInput(input: Row, existing: Row = {}) {
  const projectId = normalizeProjectCode(pick(input,"Project_ID","projectId","project_id","project_code") || existing.project_code);
  if (!projectId) throw new Error("Project_ID is required and must use the LV-### format.");
  const result: Row = { ...existing, project_code: projectId, updated_at: new Date().toISOString() };
  const mappings: Array<[string,string[]]> = [
    ["project_name",["Project_Name","projectName","project_name"]],["client_name_snapshot",["Client_Name","clientName","client_name_snapshot"]],["phone_number_snapshot",["Phone_Number","phoneNumber","phone_number_snapshot"]],
    ["referred_by",["Referred_By","Referred By","referredBy","referred_by"]],["ref_contact",["Ref_Contact","Ref. Contact","Ref Contact","refContact","ref_contact"]],
    ["project_type",["Project_Type","projectType","project_type"]],["location",["Location","location"]],["location_tag",["Location_Tag","LocationTag","location_tag"]],["start_date",["Start_Date","startDate","start_date"]],
    ["notes",["Notes","notes"]],["drive_folder_id",["Drive_Folder_ID","driveFolderId","drive_folder_id"]],["drive_folder_url",["Drive_Folder_URL","driveFolderUrl","drive_folder_url"]],
    ["documents_folder_id",["Documents_Folder_ID","documents_folder_id"]],["documents_folder_url",["Documents_Folder_URL","documents_folder_url"]],["invoices_folder_id",["Invoices_Folder_ID","invoices_folder_id"]],["invoices_folder_url",["Invoices_Folder_URL","invoices_folder_url"]],
    ["client_user_id",["Client_User_ID","client_user_id"]],["client_username",["Client_Username","client_username"]],["public_project_title",["Public_Project_Title","public_project_title"]],["public_description",["Public_Description","public_description"]],
    ["project_category",["Project_Category","project_category"]],["project_area_text",["Project_Area","project_area_text"]],["number_of_stories_text",["Number_of_Stories","number_of_stories_text"]],["cover_image_url",["Cover_Image_URL","cover_image_url"]],
    ["gallery_images",["Gallery_Images","gallery_images"]],["public_services",["Public_Services","public_services"]],["completion_year",["Completion_Year","completion_year"]],["site_latitude",["Site_Latitude","siteLatitude","site_latitude"]],["site_longitude",["Site_Longitude","siteLongitude","site_longitude"]],["site_geofence_radius_m",["Site_Geofence_Radius_M","siteGeofenceRadiusM","site_geofence_radius_m"]],
    ["design_stage_status",["Design_Stage_Status","design_stage_status"]],["approval_stage_status",["Approval_Stage_Status","approval_stage_status"]],["supervision_stage_status",["Supervision_Stage_Status","supervision_stage_status"]],
    ["whatsapp_number_status",["WhatsApp_Number_Status","whatsapp_number_status"]],["whatsapp_number_checked_at",["WhatsApp_Number_Checked_At","whatsapp_number_checked_at"]],["whatsapp_checked_phone",["WhatsApp_Checked_Phone","whatsapp_checked_phone"]],
    ["whatsapp_group_target",["WhatsApp_Group_Target","whatsapp_group_target"]]
  ];
  for (const [dest, keys] of mappings) { const value = pick(input,...keys); if (text(value)) result[dest] = value; }
  const plot = pick(input,"Plot_Area","plotArea","plot_area"); if (text(plot)) result.plot_area = num(plot);
  const floors = pick(input,"Floors","floors"); if (text(floors)) result.floors = Math.trunc(num(floors));
  const design = pick(input,"Design_Bill","designBill","design_bill"); if (text(design)) result.design_bill = num(design);
  const display = pick(input,"Public_Display","public_display"); if (text(display) || typeof display === "boolean") result.public_display = bool(display);
  const whatsappUpdates = pick(input,"WhatsApp_Updates_Enabled","whatsapp_updates_enabled"); if (text(whatsappUpdates) || typeof whatsappUpdates === "boolean") result.whatsapp_updates_enabled = bool(whatsappUpdates);
  const whatsappGroupUpdates = pick(input,"WhatsApp_Group_Updates_Enabled","whatsapp_group_updates_enabled"); if (text(whatsappGroupUpdates) || typeof whatsappGroupUpdates === "boolean") result.whatsapp_group_updates_enabled = bool(whatsappGroupUpdates);
  const order = pick(input,"Public_Display_Order","public_display_order"); if (text(order)) result.public_display_order = Math.trunc(num(order));
  return result;
}
function employeeFromInput(input: Row, existing: Row = {}) {
  const employeeCode = text(pick(input,"Employee_ID","employeeId","employee_code") || existing.employee_code);
  if (!employeeCode) throw new Error("Employee_ID is required.");
  const result: Row = { ...existing, employee_code: employeeCode, updated_at: new Date().toISOString() };
  const mappings: Array<[string,string[]]> = [
    ["name",["Employee_Name","Name","employeeName","name"]],["phone_number",["Phone","Phone_Number","phone_number"]],["email",["Email","email"]],["designation",["Position","Designation","designation"]],
    ["department",["Department","department"]],["joining_date",["Joining_Date","joining_date"]],["status",["Status","status"]],["public_title",["Public_Title","public_title"]],["public_bio",["Public_Bio","public_bio"]],
    ["photo_url",["Photo_URL","photo_url"]],["linkedin_url",["LinkedIn_URL","linkedin_url"]]
  ];
  for (const [dest, keys] of mappings) { const value = pick(input,...keys); if (text(value)) result[dest] = value; }
  const pub = pick(input,"Public_Display","public_display"); if (text(pub) || typeof pub === "boolean") result.public_display = bool(pub);
  const order = pick(input,"Display_Order","display_order"); if (text(order)) result.display_order = Math.trunc(num(order));
  if (!result.name) throw new Error("Employee name is required.");
  if (!result.status) result.status = "Active";
  return result;
}

const HISTORICAL_LEDGER_PAYMENT_PREFIXES = ["TXN-HIST-", "TXN-LEDGER-"];

function isHistoricalLedgerPayment(row: Row) {
  const code = text(row.payment_code || row.Payment_ID || row.transaction_code || row.Transaction_ID).toUpperCase();
  return HISTORICAL_LEDGER_PAYMENT_PREFIXES.some(prefix => code.startsWith(prefix));
}

async function getProjectBilling(projectId: unknown) {
  const p = await projectRow(projectId);
  const [bills, payments] = await Promise.all([
    selectRows("bills", { filters: { project_id: p.id }, order: "bill_date:asc", limit: 5000 }),
    selectRows("payments", { filters: { project_id: p.id }, order: "payment_date:asc", limit: 5000 })
  ]);
  const validBills = bills.filter(effectiveBill);
  // Historical Accounts Ledger rows such as TXN-HIST-2026-R0596 are ledger
  // records, not client payment receipts. They remain visible in the Accounts
  // Ledger but must never be counted as project-billing payments.
  const validPayments = payments.filter(pay => effectivePayment(pay) && !isHistoricalLedgerPayment(pay));
  const totalBill = validBills.reduce((s,b)=>s+num(b.net_amount ?? (num(b.amount)-num(b.discount))),0);
  const totalPaid = validPayments.reduce((s,pay)=>s+num(pay.amount),0);
  return {
    project: p,
    projectId: p.project_code,
    bills: bills.map(b=>billLegacy(b,p.project_code)),
    payments: validPayments.map(pay=>paymentLegacy(pay,p.project_code)),
    totalBill,
    totalPaid,
    // Preserve historical billed/paid totals; exclude write-offs only from collectible due.
    due: (await (await import("@/lib/billing-receivable-authority")).loadReceivableAuthority({ projectId: String(p.id) })).projects.get(String(p.id))?.totalDue ?? Math.max(0,totalBill-totalPaid)
  };
}

type BillingPaymentOptions = {
  fingerprint: string;
  serviceType: string;
  billTargets?: { bill_id: string; amount: number }[];
};

export async function handleLandviewDataAction(action: string, input: Row, user: WorkspaceUser, billingPayment?: BillingPaymentOptions) {
  const role = roleOf(user);
  const requiredPermission = ACTION_PERMISSIONS[action];
  if (requiredPermission) await requireWorkspacePermission(user, requiredPermission);
  if (action === "getDashboard") {
    const [{projects}, employees, documents, {map,totalBill,totalPaid}] = await Promise.all([projectMaps(), cappedRowCount("employees",1000), cappedRowCount("documents",5000), dashboardBillingSummary()]);
    const active = projects.filter(p=>currentProjectStage(p)!=="Completed");
    return { user, stats: { projectCount: projects.length, activeProjectCount: active.length, employeeCount: employees, documentCount: documents, totalBill, totalPaid, pendingPayments: Math.max(0,totalBill-totalPaid) }, recentProjects: projects.sort((a,b)=>text(b.updated_at).localeCompare(text(a.updated_at))).slice(0,8).map(p=>projectLegacy(p,map.get(p.id)||0)) };
  }
  if (action === "getProjects") {
    const [{projects}, {map}] = await Promise.all([projectMaps(), dashboardBillingSummary()]);
    if (role === "employee") {
      const emp = await employeeRow(employeeCodeOf(user));
      const assignments = await selectRows("project_employees", { filters: { employee_id: emp.id, active: true }, limit: 5000 });
      const allowed = new Set(assignments.map(a=>a.project_id));
      return projects.filter(p=>allowed.has(p.id)).map(p=>projectLegacy(p,map.get(p.id)||0));
    }
    return projects.map(p=>projectLegacy(p,map.get(p.id)||0));
  }
  if (action === "getProject") {
    const p = await projectRow(input.projectId || input.Project_ID); const {map}=await billTotals(p.id); return projectLegacy(p,map.get(p.id)||0);
  }
  if (action === "getEmployees") return (await selectRows("employees",{order:"display_order:asc",limit:1000})).map(employeeLegacy);
  if (action === "getProjectEmployees") {
    const p=await projectRow(input.projectId||input.Project_ID); const links=await selectRows("project_employees",{filters:{project_id:p.id,active:true},limit:1000});
    if(!links.length) return []; const employees=await selectRows("employees",{inFilters:{id:links.map(l=>l.employee_id)},limit:1000}); return employees.map(employeeLegacy);
  }
  if (action === "getDocuments") {
    const {byId}=await projectCodeMap(); let rows:Row[]; if(input.projectId){const p=await projectRow(input.projectId);rows=await selectRows("documents",{select:"id,project_id,document_code,title,document_type,drive_file_id,drive_file_url,document_date,client_visible,created_at",filters:{project_id:p.id},order:"created_at:desc",limit:5000});} else rows=await selectRows("documents",{select:"id,project_id,document_code,title,document_type,drive_file_id,drive_file_url,document_date,client_visible,created_at",order:"created_at:desc",limit:5000});
    return rows.map(r=>documentLegacy(r,byId.get(r.project_id)||""));
  }
  if (action === "getSiteVisits") {
    const [{byId}, {byId:empMap}]=await Promise.all([projectCodeMap(),employeeMaps()]); let rows:Row[]; if(input.projectId){const p=await projectRow(input.projectId);rows=await selectRows("site_visits",{select:"visit_code,project_id,employee_id,visit_date,visit_purpose,purpose,visited_by,observations,action_required,status,notes,created_at,location_latitude,location_longitude,location_accuracy_m,location_captured_at,location_verification_status,location_distance_m,visit_photo_drive_file_id,visit_photo_drive_url,problem_photo_drive_file_id,problem_photo_drive_url",filters:{project_id:p.id},order:"visit_date:desc",limit:5000});} else rows=await selectRows("site_visits",{select:"visit_code,project_id,employee_id,visit_date,visit_purpose,purpose,visited_by,observations,action_required,status,notes,created_at,location_latitude,location_longitude,location_accuracy_m,location_captured_at,location_verification_status,location_distance_m,visit_photo_drive_file_id,visit_photo_drive_url,problem_photo_drive_file_id,problem_photo_drive_url",order:"visit_date:desc",limit:5000});
    return rows.map(r=>visitLegacy(r,byId.get(r.project_id)||"",empMap.get(r.employee_id)||""));
  }
  if (action === "getBillingDashboard") {
    const [projects,{billCount,paymentCount,totalBill,totalPaid}]=await Promise.all([cappedRowCount("projects",5000),dashboardBillingSummary()]);
    const { loadReceivableAuthority } = await import("@/lib/billing-receivable-authority");
    const authority = await loadReceivableAuthority();
    if (!authority.complete) throw new Error("Receivable ledger is incomplete.");
    return {projectCount:projects,billCount,paymentCount,totalBill,totalPaid,pending:authority.totals.due};
  }
  if (action === "getProjectBilling") { const r=await getProjectBilling(input.projectId||input.Project_ID); return {projectId:r.projectId,bills:r.bills,payments:r.payments,totalBill:r.totalBill,totalPaid:r.totalPaid,due:r.due}; }
  if (action === "getBillingRecords") { const r=await getProjectBilling(input.projectId||input.Project_ID); const cat=text(input.category).toLowerCase(); return !cat?r.bills:r.bills.filter((b:Row)=>categoryOf(b).toLowerCase().includes(cat)); }
  if (action === "getPayments") {
    const {byId}=await projectCodeMap(); let rows:Row[]; if(input.projectId){const p=await projectRow(input.projectId);rows=await selectRows("payments",{filters:{project_id:p.id},order:"payment_date:desc",limit:5000});}else rows=await selectRows("payments",{order:"payment_date:desc",limit:5000}); return rows.map(r=>paymentLegacy(r,byId.get(r.project_id)||""));
  }
  if (action === "getInvoices") {
    const {byId}=await projectCodeMap(); let rows:Row[]; if(input.projectId){const p=await projectRow(input.projectId);rows=await selectRows("invoices",{filters:{project_id:p.id},order:"created_at:desc",limit:5000});}else rows=await selectRows("invoices",{order:"created_at:desc",limit:5000});
    return rows.map(r=>({Invoice_ID:r.invoice_code||r.invoice_no||r.id,Invoice_No:r.invoice_no||r.invoice_code||"",Project_ID:byId.get(r.project_id)||"",Issue_Date:r.issue_date||"",Due_Date:r.due_date||"",Amount:num(r.amount),Status:r.status||"",PDF_URL:r.pdf_url||r.download_url||"",Download_URL:r.download_url||"",File_ID:r.pdf_file_id||r.drive_file_id||"",Folder_URL:r.invoice_folder_url||"",Created_At:r.created_at||""}));
  }
  if (action === "getBillingBook") {
    const { loadReceivableAuthority } = await import("@/lib/billing-receivable-authority");
    // Only the fields consumed by the existing grouping, category and effective-record policies.
    // Keep receivable authority, ordering defaults and legacy row caps unchanged.
    const [projects, bills, payments, authority] = await Promise.all([
      selectRows("projects", { select: "id,project_code,project_name,client_name_snapshot", limit: 5000 }),
      selectRows("bills", { select: "project_id,status,billing_category,category,description,amount,discount", limit: 5000 }),
      selectRows("payments", { select: "project_id,transaction_type,affects_business_balance,approval_status,status,income_category,payment_for,amount", limit: 5000 }),
      loadReceivableAuthority(),
    ]);
    if (!authority.complete) throw new Error("Receivable ledger is incomplete.");
    const billsByProject = new Map<string, Row[]>();
    const paymentsByProject = new Map<string, Row[]>();
    for (const bill of bills.filter(effectiveBill)) {
      const rows = billsByProject.get(String(bill.project_id)) || [];
      rows.push(bill);
      billsByProject.set(String(bill.project_id), rows);
    }
    for (const payment of payments.filter(effectivePayment)) {
      const rows = paymentsByProject.get(String(payment.project_id)) || [];
      rows.push(payment);
      paymentsByProject.set(String(payment.project_id), rows);
    }
    const categories = new Map<string, Row>();
    const rows = projects.map((project) => {
      const cats: Row = {};
      let gross = 0, discount = 0, paid = 0;
      for (const bill of billsByProject.get(String(project.id)) || []) {
        const category = categoryOf(bill);
        const billGross = num(bill.amount);
        const billDiscount = num(bill.discount);
        gross += billGross;
        discount += billDiscount;
        cats[category] ??= { gross: 0, discount: 0, billed: 0, paid: 0, due: 0 };
        cats[category].gross += billGross;
        cats[category].discount += billDiscount;
        cats[category].billed += billGross - billDiscount;
      }
      for (const payment of paymentsByProject.get(String(project.id)) || []) {
        const category = categoryOf(payment);
        paid += num(payment.amount);
        cats[category] ??= { gross: 0, discount: 0, billed: 0, paid: 0, due: 0 };
        cats[category].paid += num(payment.amount);
      }
      const receivable = authority.projects.get(String(project.id));
      const dueByCategory: Record<string, number> | null = receivable ? {
        "Engineering Bill": receivable.engineeringDue,
        "Supervision Bill": receivable.supervisionDue,
        "Other Services Bill": receivable.otherDue,
      } : null;
      for (const [category, values] of Object.entries(cats) as [string, Row][]) {
        values.due = dueByCategory ? (dueByCategory[category] ?? 0) : Math.max(0, values.billed - values.paid);
        const summary = categories.get(category) || { category, gross: 0, discount: 0, billed: 0, paid: 0, due: 0 };
        for (const field of ["gross", "discount", "billed", "paid", "due"]) summary[field] += values[field];
        categories.set(category, summary);
      }
      const billed = gross - discount;
      return {
        projectId: project.project_code,
        projectName: project.project_name || "",
        clientName: project.client_name_snapshot || "",
        gross, discount, billed, paid,
        due: receivable?.totalDue ?? Math.max(0, billed - paid),
        writeoffTotal: receivable?.writeoffTotal ?? 0,
        categories: cats,
      };
    });
    const totals = rows.reduce((sum, row) => ({
      gross: sum.gross + row.gross,
      discount: sum.discount + row.discount,
      billed: sum.billed + row.billed,
      paid: sum.paid + row.paid,
      due: sum.due + row.due,
    }), { gross: 0, discount: 0, billed: 0, paid: 0, due: 0 });
    return {
      totals,
      categories: [...categories.values()],
      projects: rows,
      billCount: bills.filter(effectiveBill).length,
      paymentCount: payments.filter(effectivePayment).length,
    };
  }
  if (action === "getChairmanPendingApprovals") {
    const {byId}=await projectCodeMap(); const rows=await selectRows("payments",{order:"payment_date:desc",limit:5000}); return rows.filter(r=>text(r.approval_status).toLowerCase()==="approved").map(r=>({Approval_Key:`payment:${r.payment_code}`,Source:"Payments",Source_ID:r.payment_code,Transaction_Type:r.transaction_type||"Income",Transaction_Date:r.payment_date||"",Project_ID:byId.get(r.project_id)||"",Description:r.notes||r.payment_for||"Client payment",Amount:num(r.amount),Category:r.income_category||r.payment_for||"Client Payment",Approval_Status:"Approved",Notes:r.review_notes||r.notes||"",Reviewed_By:r.reviewed_by||r.approved_by||"Master Admin",Reviewed_At:r.reviewed_at||r.approved_at||""}));
  }
  if (action === "getErpRecords") {
    const module=text(input.module).toLowerCase();
    if(module==="clients") return (await selectRows("clients",{limit:5000})).map(clientLegacy);
    const [{byId:projectMap},{byId:empMap}]=await Promise.all([
      ["tasks","expenses","approvals"].includes(module) ? projectCodeMap() : {byId:new Map()},
      ["tasks","attendance","leave"].includes(module) ? employeeMaps() : {byId:new Map()},
    ]);
    if(module==="tasks") return (await selectRows("tasks",{order:"updated_at:desc",limit:5000})).map(r=>taskLegacy(r,projectMap.get(r.project_id)||"",empMap.get(r.assigned_employee_id)||""));
    if(module==="attendance") return (await selectRows("attendance",{order:"attendance_date:desc",limit:5000})).map(r=>({Attendance_ID:r.attendance_code,Employee_ID:empMap.get(r.employee_id)||"",Date:r.attendance_date,Check_In:r.check_in||"",Check_Out:r.check_out||"",Work_Hours:r.work_hours??"",Status:r.status||"",Notes:r.notes||""}));
    if(module==="leave") return (await selectRows("leave_requests",{order:"created_at:desc",limit:5000})).map(r=>({Leave_ID:r.leave_code,Employee_ID:empMap.get(r.employee_id)||"",Leave_Type:r.leave_type||"",Start_Date:r.start_date||"",End_Date:r.end_date||"",Reason:r.reason||"",Status:r.status||"",Reviewed_By:r.reviewed_by||"",Reviewed_At:r.reviewed_at||""}));
    if(module==="expenses") return (await selectRows("expenses",{order:"expense_date:desc",limit:5000})).map(r=>expenseLegacy(r,projectMap.get(r.project_id)||""));
    if(module==="approvals") return (await selectRows("approvals",{order:"updated_at:desc",limit:5000})).map(r=>({Approval_ID:r.approval_code,Project_ID:projectMap.get(r.project_id)||"",Approval_Type:r.approval_type||"",Status:r.status||r.approval_status||"",Description:r.description||"",Amount:r.amount??"",Category:r.category||"",Requested_At:r.requested_at||"",Reviewed_By:r.reviewed_by||"",Reviewed_At:r.reviewed_at||"",Decision_Notes:r.decision_notes||""}));
    throw new Error(`ERP module ${module} is still handled by the Google compatibility service.`);
  }
  if (action === "getFinanceSheet") {
    const tab=text(input.tab); const {byId}=await projectCodeMap(); const now=new Date().toISOString();
    if(tab==="Workflow"){const {byId:empMap}=await employeeMaps();const tasks=await selectRows("tasks",{order:"updated_at:desc",limit:5000});const headers=["Task_ID","Project_ID","Task_Title","Assigned_Employee_ID","Priority","Status","Start_Date","Due_Date","Progress","Description"];const rows=tasks.map(t=>[t.task_code,byId.get(t.project_id)||"",t.task_title||"",empMap.get(t.assigned_employee_id)||"",t.priority||"",t.status||"",t.start_date||"",t.due_date||"",t.progress??0,t.description||""]);return{tab,tabs:["Workflow"],headers,rows,totals:{gross:0,discount:0,billed:0,paid:0,due:0,projects:0},url:"",updatedAt:now};}
    const billTabs:Row={"Design Bill":"Engineering Bill","Supervision Bill":"Supervision Bill","Others Bill":"Other Services Bill"}; if(billTabs[tab]){const all=(await selectRows("bills",{limit:5000})).filter(effectiveBill).filter(b=>categoryOf(b)===billTabs[tab]);const headers=["FILE ID","Service Name","Rate (BDT)","QTY","Amount (BDT)","Bill ID"];const rows=all.map(b=>[byId.get(b.project_id)||"",b.description||billTabs[tab],b.unit_price??"",b.quantity??"",num(b.amount),b.bill_code]);return{tab,tabs:Object.keys(billTabs),headers,rows,totals:{gross:all.reduce((s,b)=>s+num(b.amount),0),discount:all.reduce((s,b)=>s+num(b.discount),0),billed:all.reduce((s,b)=>s+num(b.net_amount),0),paid:0,due:0,projects:new Set(all.map(b=>b.project_id)).size},url:"",updatedAt:now};}
    const paymentTabs:Row={"Design Deposit":"Engineering Bill","S Deposit":"Supervision Bill","Others Bill Deposit":"Other Services Bill"}; if(paymentTabs[tab]){const all=(await selectRows("payments",{limit:5000})).filter(effectivePayment).filter(p=>categoryOf(p)===paymentTabs[tab]);const headers=["FILE ID","Date","Details","Amount","Verification","Income ID"];const rows=all.map(p=>[byId.get(p.project_id)||"",p.payment_date||"",[p.payment_method,p.reference_no].filter(Boolean).join(" · ")||"Client Payment",num(p.amount),p.approval_status||"Approved",p.payment_code]);return{tab,tabs:Object.keys(paymentTabs),headers,rows,totals:{gross:0,discount:0,billed:0,paid:all.reduce((s,p)=>s+num(p.amount),0),due:0,projects:new Set(all.map(p=>p.project_id)).size},url:"",updatedAt:now};}
    throw new Error(`Finance tab ${tab} is not available in Supabase.`);
  }

  if (action === "createProject" || action === "updateProject") {
    const existing=action==="updateProject"?await projectRow(input.projectId||input.Project_ID):{}; const row=projectFromInput(input,existing); const saved=await upsertRows("projects",row,"project_code"); return projectLegacy(saved[0]||row);
  }
  if (action === "deleteProject") { const p=await projectRow(input.projectId||input.Project_ID); await deleteRows("projects",{id:p.id}); return {deleted:true,projectId:p.project_code}; }
  if (action === "createEmployee" || action === "updateEmployee") { const existing=action==="updateEmployee"?await employeeRow(input.employeeId||input.Employee_ID):{}; const row=employeeFromInput(input,existing); const saved=await upsertRows("employees",row,"employee_code"); return employeeLegacy(saved[0]||row); }
  if (action === "deleteEmployee") { const e=await employeeRow(input.employeeId||input.Employee_ID); await deleteRows("employees",{id:e.id}); return {deleted:true,employeeId:e.employee_code}; }
  if (action === "updateProjectEmployees") { const p=await projectRow(input.projectId||input.Project_ID); await deleteRows("project_employees",{project_id:p.id}); const ids=Array.isArray(input.employeeIds)?input.employeeIds:[]; const employees=await Promise.all(ids.map(employeeRow)); if(employees.length)await upsertRows("project_employees",employees.map(e=>({project_id:p.id,employee_id:e.id,active:true,assignment_role:"Project Team",assigned_at:new Date().toISOString()})),"project_id,employee_id"); return {updated:true,projectId:p.project_code,employeeIds:employees.map(e=>e.employee_code)}; }
  if (action === "createDocument") { const p=await projectRow(input.projectId||input.Project_ID); const row={project_id:p.id,document_code:text(pick(input,"Document_ID","Document_Code"))||code("DOC"),title:text(pick(input,"Title","Document_Title"))||"Project Document",document_type:text(pick(input,"Document_Type","Type"))||null,drive_file_id:text(pick(input,"File_ID","Drive_File_ID"))||null,drive_file_url:text(pick(input,"File_URL","Drive_File_URL"))||null,document_date:text(pick(input,"Document_Date","Date"))||null,client_visible:bool(pick(input,"Client_Visible"),false)}; const saved=await insertRows("documents",row); return documentLegacy(saved[0]||row,p.project_code); }
  if (action === "createSiteVisit") { const p=await projectRow(input.projectId||input.Project_ID); const empCode=text(pick(input,"Employee_ID","employeeId")); const emp=empCode?await employeeRow(empCode):null; const row={visit_code:text(pick(input,"Visit_ID","visitId"))||code("SV"),project_id:p.id,employee_id:emp?.id||null,visit_date:text(pick(input,"Visit_Date","Date"))||new Date().toISOString().slice(0,10),purpose:text(pick(input,"Purpose","Visit_Purpose"))||null,visit_purpose:text(pick(input,"Visit_Purpose","Purpose"))||null,visited_by:text(pick(input,"Visited_By"))||emp?.name||null,observations:text(pick(input,"Observations"))||null,action_required:text(pick(input,"Action_Required"))||null,status:text(pick(input,"Status"))||"Completed",notes:text(pick(input,"Notes"))||null}; const saved=await insertRows("site_visits",row); return visitLegacy(saved[0]||row,p.project_code,emp?.employee_code||""); }
  if (["saveBill","createBill"].includes(action)) { const p=await projectRow(input.projectId||input.Project_ID); const idem=text(pick(input,"Idempotency_Key","idempotencyKey")); if(idem){const found=await selectRows("bills",{filters:{idempotency_key:idem},limit:1});if(found.length)return billLegacy(found[0],p.project_code);} const amount=num(pick(input,"Amount","Bill_Amount","Total","Grand_Total")),discount=num(pick(input,"Discount","Discount_Amount")); const row={bill_code:text(pick(input,"Bill_ID","billId","bill_code"))||code("BILL"),project_id:p.id,bill_date:text(pick(input,"Bill_Date","Date"))||new Date().toISOString().slice(0,10),billing_category:categoryOf(input),category:categoryOf(input),description:text(pick(input,"Description","Service","Particulars","Item"))||"Service Bill",amount,discount,status:text(pick(input,"Status"))||"ACTIVE",notes:text(pick(input,"Notes"))||null,created_via:"Supabase",source_created_by:employeeCodeOf(user)||text((user as Row)?.username)||"LAND VIEW",source_created_at:new Date().toISOString(),idempotency_key:idem||null,unit_price:text(pick(input,"Unit_Price","Rate"))?num(pick(input,"Unit_Price","Rate")):null,quantity:text(pick(input,"Quantity","QTY"))?num(pick(input,"Quantity","QTY")):null}; const saved=await insertRows("bills",row); return billLegacy(saved[0]||row,p.project_code); }
  if (["savePayment","createPayment"].includes(action)) {
    const projectCode=text(pick(input,"Project_ID","projectId"));
    const p=projectCode?await projectRow(projectCode):null;
    const idem=text(pick(input,"Idempotency_Key","idempotencyKey"));
    if(idem && !billingPayment){
      const found=await selectRows("payments",{filters:{idempotency_key:idem},limit:1});
      if(found.length)return paymentLegacy(found[0],p?.project_code||"");
    }
    const master=role==="admin";
    const who=employeeCodeOf(user)||text((user as Row)?.username)||"Master Admin";
    const requestedIncomeCategory=text(pick(input,"Income_Category","Category"))||"Other Income";
    if (p && !billingPayment && text(input.Transaction_Type).toLowerCase() !== "personal income" &&
        (projectBillIncomeCategory(requestedIncomeCategory) || projectBillIncomeCategory(input.Payment_For))) {
      throw new Error("Choose the project bills in Billing → Receive Payment.");
    }
    const row={
      payment_code:text(pick(input,"Payment_ID","paymentId","Income_ID"))||code("PAY"),
      project_id:p?.id||null,
      payment_date:text(pick(input,"Payment_Date","Date"))||new Date().toISOString().slice(0,10),
      amount:num(pick(input,"Amount","Payment_Amount")),
      payment_method:text(pick(input,"Payment_Method","Method"))||null,
      reference_no:text(pick(input,"Reference_No","Reference"))||null,
      notes:text(pick(input,"Notes","Description"))||null,
      deposit_account:text(pick(input,"Deposit_Account","Account"))||"Office Cash",
      payment_for:text(pick(input,"Payment_For","Category"))||(p?"Engineering Bill":requestedIncomeCategory),
      income_category:p?categoryOf(input):requestedIncomeCategory,
      transaction_type:text(pick(input,"Transaction_Type"))||(p?"Business Income":"Office Income"),
      affects_business_balance:pick(input,"Affects_Business_Balance")!==""?bool(pick(input,"Affects_Business_Balance"),true):true,
      received_from:text(pick(input,"Received_From"))||p?.client_name_snapshot||null,
      received_by:who,
      receipt_url:text(pick(input,"Receipt_URL"))||null,
      approval_status:master?"Approved":text(pick(input,"Approval_Status"))||"Pending",
      approved_by:master?who:null,
      approved_at:master?new Date().toISOString():null,
      reviewed_by:master?who:null,
      reviewed_at:master?new Date().toISOString():null,
      idempotency_key:idem||null,
      status:"POSTED",
      source_created_by:who,
      source_created_at:new Date().toISOString()
    };
    if (billingPayment) {
      const serviceType = billingPayment.serviceType;
      const saved = await supabaseGateway("recordBillingPayment", {
        payment: {
          ...row,
          billing_bill_targets: billingPayment.billTargets,
          service_type: serviceType || null,
          finance_scope: serviceType === "Municipality File Pass" ? "municipality_file_pass" : "main",
        },
        serviceAllocations: [],
        fingerprint: billingPayment.fingerprint,
      }) as Row;
      return {
        ...paymentLegacy(saved, p?.project_code || ""),
        Service_Type: saved.service_type || "",
        Finance_Scope: saved.finance_scope || "main",
      };
    }
    const saved=await insertRows("payments",row);
    return paymentLegacy(saved[0]||row,p?.project_code||"");
  }
  if (action === "reviewChairmanPendingApproval") { const id=text(input.id||input.Source_ID); if(!id)throw new Error("Payment ID is required."); const found=await selectRows("payments",{filters:{payment_code:id},limit:1}); if(!found.length)throw new Error("Payment not found."); if(bool(input.acknowledgeOnly)){const rows=await updateRows("payments",{payment_code:id},{reviewed_by:"EMP-0001",reviewed_at:new Date().toISOString(),review_notes:text(input.note)||"Seen by EMP-0001"});return{...(rows[0]?paymentLegacy(rows[0]):{}),Acknowledged:true,Ledger_Posted:true};} const who=employeeCodeOf(user)||text((user as Row)?.username)||"Master Admin"; const status=text(input.status)||"Approved"; const rows=await updateRows("payments",{payment_code:id},{approval_status:status,approved_by:who,approved_at:new Date().toISOString(),reviewed_by:who,reviewed_at:new Date().toISOString(),review_notes:text(input.note)||null,status:"POSTED"}); return{...(rows[0]?paymentLegacy(rows[0]):{}),Ledger_Posted:true}; }
  if (action === "initializeErpSheets") return {initialized:true,modules:["clients","tasks","attendance","leave","expenses","approvals"]};
  if (action === "createErpRecord" || action === "updateErpRecord") {
    const module=text(input.module).toLowerCase(), isUpdate=action==="updateErpRecord", id=text(input.id); const projectId=pick(input,"Project_ID","Project ID","projectId"),employeeId=pick(input,"Employee_ID","Assigned_Employee_ID","employeeId"); const p=projectId?await projectRow(projectId):null, emp=employeeId?await employeeRow(employeeId):null;
    if(module==="tasks"){const taskCode=isUpdate?id:(text(pick(input,"Task_ID"))||code("WF"));const row={task_code:taskCode,project_id:p?.id||null,task_title:text(pick(input,"Task_Title","Task Title","Title"))||"Project Task",description:text(pick(input,"Description"))||null,assigned_employee_id:emp?.id||null,priority:text(pick(input,"Priority"))||"Normal",status:text(pick(input,"Status"))||"Pending",start_date:text(pick(input,"Start_Date"))||null,due_date:text(pick(input,"Due_Date"))||null,progress:text(pick(input,"Progress"))?num(pick(input,"Progress")):0,project_name_snapshot:p?.project_name||null,source_updated_at:new Date().toISOString(),source_created_by:employeeCodeOf(user)||text((user as Row)?.username)||null};const saved=isUpdate?await updateRows("tasks",{task_code:taskCode},row):await insertRows("tasks",{...row,source_created_at:new Date().toISOString()});return taskLegacy(saved[0]||row,p?.project_code||"",emp?.employee_code||"");}
    if(module==="clients"){const clientCode=isUpdate?id:(text(pick(input,"Client_ID"))||code("CL"));const row={client_code:clientCode,name:text(pick(input,"Client_Name","Name"))||"Client",phone_number:text(pick(input,"Phone_Number","Phone"))||null,email:text(pick(input,"Email"))||null,address:text(pick(input,"Address"))||null,status:text(pick(input,"Status"))||"Active",client_type:text(pick(input,"Client_Type"))||null,notes:text(pick(input,"Notes"))||null,created_by_text:employeeCodeOf(user)||null};const saved=isUpdate?await updateRows("clients",{client_code:clientCode},row):await insertRows("clients",row);return clientLegacy(saved[0]||row);}
    if(module==="expenses"){const expCode=isUpdate?id:(text(pick(input,"Expense_ID"))||code("EXP"));const master=role==="admin";const who=employeeCodeOf(user)||text((user as Row)?.username)||"Master Admin";const row={expense_code:expCode,project_id:p?.id||null,expense_date:text(pick(input,"Expense_Date","Date"))||new Date().toISOString().slice(0,10),file_id:p?.project_code||null,project_name_snapshot:p?.project_name||null,category:text(pick(input,"Category"))||"General",description:text(pick(input,"Description"))||"Expense",amount:num(pick(input,"Amount")),requested_by_employee_id:emp?.id||null,requested_by_code:employeeCodeOf(user)||null,requested_at:new Date().toISOString(),approval_status:master?"Approved":text(pick(input,"Approval_Status"))||"Pending",approved_by_code:master?who:null,approved_at:master?new Date().toISOString():null,paid_to:text(pick(input,"Paid_To"))||null,payment_method:text(pick(input,"Payment_Method","Account"))||null,reference_no:text(pick(input,"Reference_No","Reference"))||null,receipt_url:text(pick(input,"Receipt_URL"))||null,notes:text(pick(input,"Notes"))||null,status:master?"POSTED":"PENDING",source_created_by:who,source_created_at:new Date().toISOString()};const saved=isUpdate?await updateRows("expenses",{expense_code:expCode},row):await insertRows("expenses",row);return expenseLegacy(saved[0]||row,p?.project_code||"");}
    if(module==="attendance"){if(!emp)throw new Error("Employee_ID is required.");const attCode=isUpdate?id:(text(pick(input,"Attendance_ID"))||code("ATT"));const row={attendance_code:attCode,employee_id:emp.id,attendance_date:text(pick(input,"Date","Attendance_Date"))||new Date().toISOString().slice(0,10),check_in:text(pick(input,"Check_In"))||null,check_out:text(pick(input,"Check_Out"))||null,work_hours:text(pick(input,"Work_Hours"))?num(pick(input,"Work_Hours")):null,status:text(pick(input,"Status"))||"Present",notes:text(pick(input,"Notes"))||null,source_created_by:employeeCodeOf(user)||null};const saved=isUpdate?await updateRows("attendance",{attendance_code:attCode},row):await insertRows("attendance",{...row,source_created_at:new Date().toISOString()});return{Attendance_ID:attCode,Employee_ID:emp.employee_code,...input};}
    if(module==="leave"){if(!emp)throw new Error("Employee_ID is required.");const leaveCode=isUpdate?id:(text(pick(input,"Leave_ID"))||code("LVREQ"));const row={leave_code:leaveCode,employee_id:emp.id,leave_type:text(pick(input,"Leave_Type"))||null,start_date:text(pick(input,"Start_Date"))||null,end_date:text(pick(input,"End_Date"))||null,reason:text(pick(input,"Reason"))||null,status:text(pick(input,"Status"))||"Pending",source_created_by:employeeCodeOf(user)||null};const saved=isUpdate?await updateRows("leave_requests",{leave_code:leaveCode},row):await insertRows("leave_requests",{...row,source_created_at:new Date().toISOString()});return{Leave_ID:leaveCode,Employee_ID:emp.employee_code,...input};}
    if(module==="approvals"){const approvalCode=isUpdate?id:(text(pick(input,"Approval_ID"))||code("APR"));const row={approval_code:approvalCode,project_id:p?.id||null,approval_type:text(pick(input,"Approval_Type"))||null,status:text(pick(input,"Status"))||"Pending",description:text(pick(input,"Description"))||null,amount:text(pick(input,"Amount"))?num(pick(input,"Amount")):null,category:text(pick(input,"Category"))||null,requested_at:new Date().toISOString(),source_created_by:employeeCodeOf(user)||null};const saved=isUpdate?await updateRows("approvals",{approval_code:approvalCode},row):await insertRows("approvals",{...row,source_created_at:new Date().toISOString()});return{Approval_ID:approvalCode,Project_ID:p?.project_code||"",...input};}
    throw new Error(`ERP module ${module} is still handled by the Google compatibility service.`);
  }
  throw new Error(`Unsupported Supabase LAND VIEW action: ${action}`);
}

export const SUPABASE_DATA_GET_ACTIONS = new Set(["getDashboard","getProjects","getProject","getProjectEmployees","getEmployees","getDocuments","getSiteVisits","getBillingDashboard","getBillingBook","getProjectBilling","getBillingRecords","getPayments","getInvoices","getErpRecords","getFinanceSheet","getChairmanPendingApprovals"]);
export const SUPABASE_DATA_POST_ACTIONS = new Set(["createProject","updateProject","deleteProject","updateProjectEmployees","createEmployee","updateEmployee","deleteEmployee","createDocument","createSiteVisit","saveBill","createBill","savePayment","createPayment","initializeErpSheets","createErpRecord","updateErpRecord","reviewChairmanPendingApproval"]);
