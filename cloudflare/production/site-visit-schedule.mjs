// Dedicated, session-scoped scheduling over the existing legacy Site Visit records.
// Never expose the general task table to an employee, and never send WhatsApp here.
const first=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
const error=(message,status=400)=>({ok:false,error:message,status});
const text=(value,max=200)=>String(value??"").trim().slice(0,max);
const active="lower(trim(coalesce(t.status,'Pending'))) NOT IN ('completed','cancelled','canceled','closed','done')";
const supervision="lower(trim(coalesce(p.supervision_stage_status,'Completed')))<>'completed'";
const priority=new Set(["Urgent","High","Normal","Low"]);
export const dhakaScheduleDate=(offset=0,now=Date.now())=>new Date(now+6*3600_000+offset*86400_000).toISOString().slice(0,10);
export function validScheduleDate(value){
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const parsed=Date.parse(value+"T00:00:00.000Z");
 return Number.isFinite(parsed)&&new Date(parsed).toISOString().slice(0,10)===value;
}
const formatAssignments=rows=>rows.map(t=>({
 Task_Code:t.task_code,Visit_Date:t.due_date,Project_ID:t.project_code||"",Project_Name:t.project_name||t.project_name_snapshot||"",
 Owner_Name:t.client_name_snapshot||"",Client_Name:t.client_name_snapshot||"",Location:t.location||"",
 Employee_ID:t.employee_code||"",Employee_Name:t.employee_name||"",Priority:t.priority||"Normal",Status:t.status||"Pending",
 Instructions:t.description||"",Assigned_By:t.assigned_by||t.source_created_by||"",Assigned_At:t.assigned_at||t.created_at||"",
 Completed_At:t.completed_at||"",Work_Notes:t.work_notes||""
}));
const fields="t.task_code,t.due_date,t.project_name_snapshot,t.priority,t.status,t.description,t.assigned_by,t.source_created_by,t.assigned_at,t.created_at,t.completed_at,t.work_notes,p.project_code,p.project_name,p.client_name_snapshot,p.location,e.employee_code,e.name AS employee_name";
export async function siteVisitSchedule(db,q,actor){
 if(!["admin","manager","employee"].includes(actor?.role))return error("Schedule access denied.",403);
 const today=dhakaScheduleDate(),tomorrow=dhakaScheduleDate(1),role=actor.role;
 if(q.operation==="read"){
   const date=q.date||tomorrow;
   if(!validScheduleDate(date))return error("Choose a valid visit date.");
   if(role==="employee"){
     if(!actor.employee_code)return error("Employee identity is missing.",403);
     const own=await first(db,"SELECT id FROM employees WHERE employee_code=? AND lower(trim(status))='active'",actor.employee_code);
     if(!own)return error("Employee access unavailable.",403);
     // Employee schedule is restricted to the verified employee identity, including overdue/open future visits.
     const open=q.open===true;
     const rows=await all(db,"SELECT "+fields+" FROM tasks t LEFT JOIN projects p ON p.id=t.project_id JOIN employees e ON e.id=t.assigned_employee_id WHERE t.task_type='Site Visit' AND t.assigned_employee_id=? AND "+(open?active:"t.due_date=?")+" ORDER BY t.due_date,t.created_at,t.task_code LIMIT 501",own.id,...(open?[]:[date]));
     return {ok:true,data:{date,today,tomorrow,role,assignments:formatAssignments(rows.slice(0,500)),truncated:rows.length>500,employees:[],projects:[]}};
   }
   const [rows,employees,projects]=await Promise.all([
     all(db,"SELECT "+fields+" FROM tasks t LEFT JOIN projects p ON p.id=t.project_id LEFT JOIN employees e ON e.id=t.assigned_employee_id WHERE t.task_type='Site Visit' AND t.due_date=? ORDER BY t.created_at,t.task_code LIMIT 501",date),
     all(db,"SELECT id,employee_code AS Employee_ID,name AS Employee_Name,designation AS Designation FROM employees WHERE lower(trim(status))='active' ORDER BY employee_code LIMIT 1000"),
     all(db,"SELECT p.id,p.project_code AS Project_ID,p.project_name AS Project_Name,p.client_name_snapshot AS Owner_Name,p.client_name_snapshot AS Client_Name,p.location AS Location FROM projects p WHERE "+supervision+" ORDER BY p.project_code LIMIT 5000")
   ]);
   return {ok:true,data:{date,today,tomorrow,role,assignments:formatAssignments(rows.slice(0,500)),truncated:rows.length>500,employees,projects}};
 }
 if(role!=="admin")return error("Only administrators can change the schedule.",403);
 const stamp=new Date().toISOString(),by=text(actor.user_key,200);
 if(q.operation==="cancel"){
   const code=text(q.taskCode,160);
   if(!code)return error("Assignment code is required.");
   const updated=await first(db,"UPDATE tasks AS t SET status='Cancelled',updated_at=?,source_updated_at=?,work_notes=? WHERE t.task_code=? AND t.task_type='Site Visit' AND "+active+" RETURNING task_code,status",stamp,stamp,text(q.reason,1000)||"Cancelled by management.",code);
   return updated?{ok:true,data:updated}:error("Assignment is missing or already closed. Refresh the schedule.",409);
 }
 if(q.operation!=="create")return error("Unsupported schedule action.");
 const employeeId=text(q.employeeId,80),projectId=text(q.projectId,80),date=q.visitDate;
 if(!employeeId||!projectId||!validScheduleDate(date)||date<today)return error("Choose an active employee, a project and a valid current or future date.");
 const item=await first(db,"SELECT p.id AS project_id,p.project_code,p.project_name,e.id AS employee_id,e.employee_code FROM projects p CROSS JOIN employees e WHERE p.id=? AND e.id=? AND lower(trim(e.status))='active' AND "+supervision,projectId,employeeId);
 if(!item)return error("Choose an active employee and a project eligible for supervision visits.",409);
 const code="SVT-"+text(item.project_code,80).replace(/[^A-Z0-9]/gi,"")+"-"+crypto.randomUUID().replace(/-/g,"").slice(0,8).toUpperCase();
 const title="Site Visit · "+item.project_code,description=text(q.instructions,1800)||"Site Visit scheduled for "+date+" and assigned to "+item.employee_code+".";
 // Atomic conditional INSERT prevents concurrent duplicate assignments without changing old records.
 const inserted=await first(db,`INSERT INTO tasks(id,task_code,project_id,task_title,description,assigned_employee_id,priority,status,start_date,due_date,progress,project_name_snapshot,source_created_at,source_created_by,source_updated_at,created_at,updated_at,automation_generated,automation_source,lifecycle_stage,task_type,is_required,source_service,sort_order,client_visible,assigned_by,assigned_at)
 SELECT ?,?,p.id,?,?,e.id,?,'Pending',?,?,0,coalesce(p.project_name,p.project_code),?,?,?,?,?,0,'Site Visit Assignment','Supervision / Construction','Site Visit',1,'Site Visit',50,0,?,?
 FROM projects p CROSS JOIN employees e WHERE p.id=? AND e.id=? AND lower(trim(e.status))='active' AND `+supervision+` AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.task_type='Site Visit' AND t.project_id=p.id AND t.assigned_employee_id=e.id AND t.due_date=? AND `+active+`) RETURNING task_code,status`,crypto.randomUUID(),code,title,description,priority.has(q.priority)?q.priority:"Normal",date,date,stamp,by||null,stamp,stamp,stamp,by||null,stamp,projectId,employeeId,date);
 return inserted?{ok:true,data:inserted}:error("This employee is already assigned to the project on this date or its eligibility changed.",409);
}
