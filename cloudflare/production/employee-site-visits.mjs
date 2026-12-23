import {normalizeInspection} from "../../lib/site-visit-inspection.mjs";
import {freshVisitGps,VISIT_GPS_WRITE_MAX_AGE_MS} from "../../lib/site-visit-gps.mjs";
// Employee access is deliberately separate from the management table compiler.
const first=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
const check=value=>{if(!value)throw Error("Invalid employee site visit operation");};
const projectColumns="id,project_code,project_name,client_name_snapshot,location,supervision_stage_status AS status,site_latitude,site_longitude,site_geofence_radius_m,supervision_stage_status";
const insertFields=new Set("visit_code,project_id,employee_id,visit_date,purpose,visit_purpose,visited_by,observations,action_required,status,notes,visit_photo_path,problem_photo_path,location_latitude,location_longitude,location_accuracy_m,location_captured_at,location_verification_status,location_distance_m,location_source,visit_photo_drive_file_id,visit_photo_drive_url,problem_photo_drive_file_id,problem_photo_drive_url,created_by,source_created_at,updated_at,whatsapp_publish_status,whatsapp_publish_reason,media_items,inspection_data".split(","));
export async function employeeSiteVisitQuery(db,q,actor){
  check(actor?.role==="employee"&&typeof actor.employee_code==="string"&&actor.employee_code.length>0);
  check(q&&["selectRows","insertRows"].includes(q.action));
  check(["employees","projects","site_visits"].includes(q.table));
  const employee=await first(db,"SELECT id,employee_code,name,status,phone_number FROM employees WHERE employee_code=? AND lower(trim(status))='active'",actor.employee_code);
  check(employee);
  if(q.action==="selectRows"){
    const limit=Math.min(5000,Math.max(1,Number.isSafeInteger(q.limit)?q.limit:250));
    const offset=Math.min(1000000,Math.max(0,Number.isSafeInteger(q.offset)?q.offset:0));
    if(q.table==="employees")return [employee];
    if(q.table==="projects"){
      // Preserve the existing ability to visit supervision projects, not other financial/project data.
      const id=q.filters?.id;
      if(id!==undefined)check(typeof id==="string"&&id.length>0&&id.length<=120);
      return all(db,"SELECT "+projectColumns+" FROM projects WHERE (coalesce(supervision_stage_status,'Completed')<>'Completed' OR id IN (SELECT project_id FROM site_visits WHERE employee_id=?))"+(id===undefined?"":" AND id=?")+" ORDER BY project_code LIMIT ? OFFSET ?",employee.id,...(id===undefined?[]:[id]),limit,offset);
    }
    const filters=q.filters||{},args=[employee.id],conditions=["employee_id=?"];
    check(Object.keys(filters).every(k=>["employee_id","project_id","visit_code"].includes(k)));
    if(filters.employee_id!==undefined)check(filters.employee_id===employee.id);
    for(const k of ["project_id","visit_code"])if(filters[k]!==undefined){check(typeof filters[k]==="string");conditions.push(k+"=?");args.push(filters[k]);}
    return all(db,"SELECT * FROM site_visits WHERE "+conditions.join(" AND ")+" ORDER BY visit_date DESC,created_at DESC,id DESC LIMIT ? OFFSET ?",...args,limit,offset);
  }
  check(q.table==="site_visits"&&Array.isArray(q.rows)&&q.rows.length===1);
  const row=q.rows[0];
  check(row&&Object.keys(row).every(k=>insertFields.has(k))&&row.employee_id===employee.id&&typeof row.project_id==="string");
  check(/^SV-\d{8}-(?:[A-F0-9]{8}|[A-F0-9]{32})$/.test(row.visit_code||"")&&row.status==="Completed");
  check(row.location_verification_status==="VERIFIED"&&row.location_source==="device_gps"&&Number.isFinite(row.location_latitude)&&Number.isFinite(row.location_longitude)&&Number.isFinite(row.location_accuracy_m)&&row.location_accuracy_m>=0&&row.location_accuracy_m<=100);
  check(freshVisitGps(row.location_captured_at,Date.now(),VISIT_GPS_WRITE_MAX_AGE_MS));
  const project=await first(db,"SELECT id,project_code,site_latitude,site_longitude,site_geofence_radius_m FROM projects WHERE id=? AND coalesce(supervision_stage_status,'Completed')<>'Completed'",row.project_id);
  check(project&&project.site_latitude!=null&&project.site_longitude!=null&&String(project.site_latitude).trim()!==""&&String(project.site_longitude).trim()!=="");
  const lat=Number(project.site_latitude),lon=Number(project.site_longitude);
  check(Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180&&Math.abs(row.location_latitude)<=90&&Math.abs(row.location_longitude)<=180);
  const rad=n=>n*Math.PI/180;
  const a=Math.sin(rad(row.location_latitude-lat)/2)**2+Math.cos(rad(lat))*Math.cos(rad(row.location_latitude))*Math.sin(rad(row.location_longitude-lon)/2)**2;
  const distance=6371000*2*Math.asin(Math.sqrt(Math.min(1,a)));
  const radius=Math.max(25,Math.min(1000,Number(project.site_geofence_radius_m||150)));
  check(Number.isFinite(radius)&&distance<=radius);
  for(const [key,kind] of [["visit_photo_drive_file_id","visit"],["problem_photo_drive_file_id","problem"]]){
    if(row[key])check(typeof row[key]==="string"&&row[key].startsWith("r2:site-visits/"+project.project_code+"/"+row.visit_code+"/"+kind+"-")&&!row[key].includes(".."));
  }
  const media=row.media_items??[];
  check(Array.isArray(media)&&media.length<=8&&new Set(media.map(m=>m?.fileId)).size===media.length&&media.every((m,i)=>m&&["visit","problem"].includes(m.kind)&&typeof m.fileId==="string"&&m.fileId.startsWith("r2:site-visits/"+project.project_code+"/"+row.visit_code+"/"+m.kind+"-")&&!m.fileId.includes("..")&&m.sortOrder===i));
  const inspection=normalizeInspection(row.inspection_data);
  const stamp=new Date().toISOString(),day=new Date(Date.now()+21600000).toISOString().slice(0,10);
  const record={...row,id:crypto.randomUUID(),employee_id:employee.id,visited_by:employee.name,visit_date:day,created_by:null,location_distance_m:distance,created_at:stamp,updated_at:stamp,source_created_at:stamp,whatsapp_publish_status:row.whatsapp_publish_status==="queued"?"queued":"skipped",whatsapp_publish_reason:row.whatsapp_publish_status==="queued"?"D1 delivery queue v1":"Visit saved. Awaiting delivery.",media_items:JSON.stringify(media),whatsapp_media_count:0,whatsapp_attempt_count:0};
  if(inspection)record.inspection_data=JSON.stringify(inspection);else delete record.inspection_data;
  const keys=Object.keys(record);
  const saved=await first(db,"INSERT INTO site_visits ("+keys.join(",")+") VALUES ("+keys.map(()=>"?").join(",")+") ON CONFLICT(visit_code) DO NOTHING RETURNING *",...keys.map(k=>record[k]));
  if(saved)return [saved];
  const existing=await first(db,"SELECT * FROM site_visits WHERE visit_code=? AND employee_id=? AND project_id=?",row.visit_code,employee.id,row.project_id);
  return existing?[existing]:[];
}
