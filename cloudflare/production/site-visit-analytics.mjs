import {dhakaScheduleDate} from "./site-visit-schedule.mjs";
// Date-bounded aggregate-only read. Never expose GPS coordinates, photos or private findings.
const verified="v.location_source='device_gps' AND v.location_verification_status='VERIFIED'";
const inspected="v.inspection_data IS NOT NULL AND json_valid(v.inspection_data)";
const issue="EXISTS(SELECT 1 FROM json_each(CASE WHEN json_valid(v.inspection_data) THEN v.inspection_data ELSE '{}' END,'$.checks') WHERE value='issue_observed')";
const dateRange="v.visit_date BETWEEN ? AND ?";
const status="lower(trim(coalesce(t.status,'Pending')))";
const completed=status+" IN ('completed','done','closed')";
const cancelled=status+" IN ('cancelled','canceled')";
const active=status+" NOT IN ('completed','done','closed','cancelled','canceled')";
const number=v=>Number(v||0);
export async function siteVisitAnalytics(db,q,actor,now=Date.now()){
 if(!["admin","manager"].includes(actor?.role))return {ok:false,status:403,error:"Management access is required."};
 const days=q.days??30;
 if(![7,30,90].includes(days))return {ok:false,status:400,error:"Choose 7, 30 or 90 days."};
 const start=dhakaScheduleDate(1-days,now),end=dhakaScheduleDate(0,now);
 const bind=(sql,...args)=>db.prepare(sql).bind(...args);
 // D1 batch provides one point-in-time read across the five targeted aggregates.
 // Groups and client destinations are counted separately, not inferred from legacy rows.
 const results=await db.batch([
  bind("SELECT count(*) AS visits,count(DISTINCT v.project_id) AS projects,count(DISTINCT v.employee_id) AS employees,sum(CASE WHEN "+verified+" THEN 1 ELSE 0 END) AS verified,sum(CASE WHEN v.location_source='admin_manual' THEN 1 ELSE 0 END) AS manual,sum(CASE WHEN "+inspected+" THEN 1 ELSE 0 END) AS inspected,sum(CASE WHEN "+issue+" THEN 1 ELSE 0 END) AS issue_visits FROM site_visits v WHERE "+dateRange,start,end),
  bind("SELECT v.visit_date AS day,count(*) AS visits,sum(CASE WHEN "+verified+" THEN 1 ELSE 0 END) AS verified FROM site_visits v WHERE "+dateRange+" GROUP BY v.visit_date ORDER BY v.visit_date",start,end),
  bind("SELECT coalesce(e.employee_code,'Unassigned') AS code,coalesce(e.name,v.employee_id,'Unassigned') AS name,count(*) AS visits,sum(CASE WHEN "+verified+" THEN 1 ELSE 0 END) AS verified FROM site_visits v LEFT JOIN employees e ON e.id=v.employee_id WHERE "+dateRange+" GROUP BY v.employee_id,e.employee_code,e.name ORDER BY visits DESC,code ASC LIMIT 10",start,end),
  bind("SELECT count(*) AS scheduled,sum(CASE WHEN "+completed+" THEN 1 ELSE 0 END) AS completed,sum(CASE WHEN "+cancelled+" THEN 1 ELSE 0 END) AS cancelled,sum(CASE WHEN "+active+" THEN 1 ELSE 0 END) AS open,sum(CASE WHEN "+active+" AND t.due_date<? THEN 1 ELSE 0 END) AS overdue FROM tasks t WHERE t.task_type='Site Visit' AND t.due_date BETWEEN ? AND ?",end,start,end),
  bind("SELECT j.destination,j.status,count(*) AS jobs FROM site_visits v JOIN site_visit_delivery_jobs j ON j.visit_code=v.visit_code WHERE "+dateRange+" GROUP BY j.destination,j.status ORDER BY j.destination,j.status",start,end)
 ]);
 const rows=results.map(r=>{if(!Array.isArray(r.results)||r.success===false)throw Error("Analytics could not be confirmed.");return r.results;});
 const numeric=row=>Object.fromEntries(Object.entries(row||{}).map(([k,v])=>[k,number(v)]));
 const summary=numeric(rows[0][0]);summary.other=Math.max(0,summary.visits-summary.verified-summary.manual);
 const dailyByDate=new Map(rows[1].map(row=>[row.day,row]));
 const daily=Array.from({length:days},(_,i)=>{const day=dhakaScheduleDate(1-days+i,now),row=dailyByDate.get(day);return {day,visits:number(row?.visits),verified:number(row?.verified)};});
 const employees=rows[2].map(row=>({code:row.code,name:row.name,visits:number(row.visits),verified:number(row.verified)}));
 const schedule=numeric(rows[3][0]);
 const delivery=Object.fromEntries(["group","client"].map(destination=>[destination,Object.fromEntries(["pending","running","sent","failed","review","skipped"].map(status=>[status,number(rows[4].find(row=>row.destination===destination&&row.status===status)?.jobs)]))]));
 return {ok:true,data:{days,start,end,summary,daily,employees,schedule,delivery,generatedAt:new Date(now).toISOString()}};
}
