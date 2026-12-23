// Client deliveries are separate from employee group deliveries and the finance queue.
const first=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
export const CLIENT_CUTOVER="2026-12-16T06:46:57.288Z";
export function phone(raw){const v=String(raw||"").trim();if(!/^\+?[\d ()-]+$/.test(v))return "";let n=v.replace(/\D/g,"");if(/^01\d{9}$/.test(n))n="88"+n;else if(/^1\d{9}$/.test(n))n="880"+n;else if(n.startsWith("00"))n=n.slice(2);return /^[1-9]\d{7,14}$/.test(n)?n:"";}
export function recipientFor(project,visit){const n=phone(project?.phone_number_snapshot),verified=Date.parse(project?.whatsapp_number_checked_at||""),created=Date.parse(visit?.created_at||"");return project?.whatsapp_updates_enabled===1&&project.whatsapp_number_status==="active"&&n&&n===phone(project.whatsapp_checked_phone)&&Number.isFinite(verified)&&Number.isFinite(created)&&verified<=created?n:"";}
async function routeFor(db,visit){
 if(!await first(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='wa_project_visit_routes'"))return null;
 const row=await first(db,`SELECT p.whatsapp_group_target target,g.project linked,g.visits,g.title,g.members,g.revision,g.jid,
 r.project original,r.employee,r.jid pinned,r.revision version,e.employee_code,e.phone_number
 FROM projects p LEFT JOIN wa_project_groups g ON g.project=p.id
 LEFT JOIN wa_project_visit_routes r ON r.visit_code=?
 LEFT JOIN employees e ON e.id=r.employee AND lower(trim(e.status))='active'
 WHERE p.id=?`,visit.visit_code,visit.project_id);
 if(!row)return {blocked:true};
 if(!row.original&&!row.linked&&!String(row.target||"").trim())return null;
 if(!row.visits||!row.pinned||row.original!==visit.project_id||row.employee!==visit.employee_id||
    row.version!==row.revision||row.jid!==row.pinned||row.target!=="jid:"+row.jid||
    !/^EMP-\d{4,8}$/.test(row.employee_code)||!/^8801[3-9]\d{8}$/.test(phone(row.phone_number)))return {blocked:true};
 return {employeeId:row.employee_code,expectedPhone:phone(row.phone_number),jid:row.jid,title:row.title,members:row.members,
   recipient:["group",row.jid,row.revision,row.employee_code,phone(row.phone_number)].join(":")};
}
export async function clientSiteVisitDelivery(db,q,actor){
 if(!["admin","manager","employee"].includes(actor?.role))throw Error("Access denied");
 if(q.action==="siteVisitClientStatuses"){
   if(actor.role==="employee"||!Array.isArray(q.visitIds)||q.visitIds.length>5000||q.visitIds.some(x=>typeof x!=="string"||x.length>120))throw Error("Invalid status query");
   return all(db,"SELECT c.visit_code,c.recipient LIKE 'group:%' AS project_group,CASE WHEN c.status='failed' AND j.updated_at>=unixepoch(c.updated_at) AND j.status IN ('pending','running','review','skipped') THEN CASE j.status WHEN 'running' THEN 'sending' WHEN 'skipped' THEN 'suppressed' ELSE j.status END ELSE c.status END AS status,CASE WHEN c.status='failed' AND j.updated_at>=unixepoch(c.updated_at) AND j.status IN ('pending','running','review','skipped','failed') THEN coalesce(j.reason,c.reason) ELSE c.reason END AS last_error,c.sent_at,c.message_id AS provider_message_id,c.attempts AS attempt_count FROM wa_site_visit_client c LEFT JOIN site_visit_delivery_jobs j ON j.visit_code=c.visit_code AND j.destination='client' WHERE c.visit_code IN (SELECT value FROM json_each(?)) UNION ALL SELECT j.visit_code,0 AS project_group,CASE j.status WHEN 'running' THEN 'sending' WHEN 'skipped' THEN 'suppressed' ELSE j.status END,j.reason,NULL,NULL,j.attempts FROM site_visit_delivery_jobs j WHERE j.destination='client' AND j.visit_code IN (SELECT value FROM json_each(?)) AND NOT EXISTS(SELECT 1 FROM wa_site_visit_client c WHERE c.visit_code=j.visit_code)",JSON.stringify(q.visitIds),JSON.stringify(q.visitIds));
 }
 if(typeof q.visitId!=="string"||!q.visitId||q.visitId.length>120)throw Error("Invalid visit");
 const own=actor.role==="employee"?await first(db,"SELECT id FROM employees WHERE employee_code=? AND lower(trim(status))='active'",actor.employee_code):null;
 if(actor.role==="employee"&&!own)throw Error("Employee unavailable");
 const visit=await first(db,"SELECT * FROM site_visits WHERE visit_code=?"+(own?" AND employee_id=?":""),q.visitId,...(own?[own.id]:[]));
 if(!visit)return {status:"failed",reason:"Visit not available."};
 if(q.action==="siteVisitClientClaim"){
   if(!actor.queueService&&await first(db,"SELECT 1 FROM site_visit_delivery_jobs WHERE visit_code=? AND destination='client' AND status IN ('pending','running','review')",q.visitId))return {status:"review",reason:"Client delivery already queued or requires review."};
   const prior=await first(db,"SELECT * FROM wa_site_visit_client WHERE visit_code=?",q.visitId);
   if(prior?.status==="sent")return {status:"sent",projectGroup:prior.recipient.startsWith("group:")};
   if(prior&&prior.status!=="failed")return {status:"review",reason:"Delivery in progress or uncertain. Do not resend."};
   if(!Number.isFinite(Date.parse(visit.created_at))||Date.parse(visit.created_at)<Date.parse(CLIENT_CUTOVER))return {status:"review",reason:"Historical client delivery cannot be verified. Automatic resend blocked."};
   if(!await first(db,"SELECT 1 FROM wa_controls WHERE singleton=1 AND enabled=1"))return {status:"skipped",reason:"WhatsApp delivery is paused."};
   const project=await first(db,"SELECT id,project_code,project_name,client_name_snapshot,phone_number_snapshot,whatsapp_updates_enabled,whatsapp_number_status,whatsapp_checked_phone,whatsapp_number_checked_at FROM projects WHERE id=?",visit.project_id);
   const group=await routeFor(db,visit);
   if(group?.blocked)return {status:"skipped",projectGroup:true,reason:"Group only. Check visit permission, group revision and assigned engineer. No direct fallback."};
   const recipient=group?.recipient||recipientFor(project,visit);
   if(!recipient)return {status:"skipped",reason:"Client consent or historical number verification unavailable."};
   if(prior&&(prior.recipient!==recipient||prior.project_id!==project.id))return {status:"review",reason:"Client recipient changed. Review before sending."};
   const sender=group?null:await first(db,"SELECT phone_number FROM employees WHERE employee_code='EMP-0002' AND lower(trim(status))='active'");
   const expectedPhone=group?.expectedPhone||phone(sender?.phone_number);
   if(!/^8801[3-9]\d{8}$/.test(expectedPhone))return {status:"failed",reason:"Admin client notification account is unverified."};
   const stamp=new Date().toISOString(),lease=crypto.randomUUID();
   const claim=await first(db,"INSERT INTO wa_site_visit_client(visit_code,project_id,recipient,status,lease,attempts,updated_at) VALUES(?,?,?,'sending',?,1,?) ON CONFLICT(visit_code) DO UPDATE SET status='sending',lease=excluded.lease,attempts=wa_site_visit_client.attempts+1,reason=NULL,updated_at=excluded.updated_at WHERE wa_site_visit_client.status='failed' AND wa_site_visit_client.recipient=excluded.recipient AND wa_site_visit_client.project_id=excluded.project_id AND wa_site_visit_client.message_id IS NULL AND (?=1 OR NOT EXISTS(SELECT 1 FROM site_visit_delivery_jobs j WHERE j.visit_code=wa_site_visit_client.visit_code AND j.destination='client' AND j.status IN ('pending','running','review'))) RETURNING lease",q.visitId,project.id,recipient,lease,stamp,actor.queueService?1:0);
   if(!claim)return {status:"review",reason:"Delivery already claimed. Refresh."};
   return {status:"claimed",lease,visit,...(group?{group:{jid:group.jid,title:group.title,members:group.members,employeeId:group.employeeId}}:{}),project:{project_code:project.project_code,project_name:project.project_name,client_name_snapshot:project.client_name_snapshot},recipient,expectedPhone};
 }
 if(q.action==="siteVisitClientCheck"){
   const claim=await first(db,"SELECT recipient,project_id FROM wa_site_visit_client WHERE visit_code=? AND lease=? AND status='sending'",q.visitId,q.lease);
   const group=await routeFor(db,visit);
   if(group)return {allowed:!!claim&&!group.blocked&&claim.project_id===visit.project_id&&claim.recipient===group.recipient&&((!actor.queueService&&q.expectedPhone===undefined)||q.expectedPhone===group.expectedPhone)&&!!await first(db,"SELECT 1 FROM wa_controls WHERE singleton=1 AND enabled=1")};
   const p=await first(db,"SELECT phone_number_snapshot,whatsapp_updates_enabled,whatsapp_number_status,whatsapp_checked_phone,whatsapp_number_checked_at FROM projects WHERE id=?",visit.project_id);
   if(actor.queueService||q.expectedPhone!==undefined){
     const sender=await first(db,"SELECT phone_number FROM employees WHERE employee_code='EMP-0002' AND lower(trim(status))='active'");
     if(!q.expectedPhone||phone(sender?.phone_number)!==q.expectedPhone)return {allowed:false};
   }
   return {allowed:!!claim&&claim.project_id===visit.project_id&&recipientFor(p,visit)===claim.recipient&&!!await first(db,"SELECT 1 FROM wa_controls WHERE singleton=1 AND enabled=1")};
 }
 if(q.action!=="siteVisitClientFinish"||typeof q.lease!=="string"||!["sent","failed","review"].includes(q.status))throw Error("Invalid result");
 const mid=q.status==="sent"?String(q.messageId||"").slice(0,240):null, count=Number(q.mediaCount||0);
 if(q.status==="sent"&&(!mid||!Number.isInteger(count)||count<0||count>8))throw Error("Invalid receipt");
 const stamp=new Date().toISOString();
 const saved=await first(db,"UPDATE wa_site_visit_client SET status=?,lease=NULL,message_id=?,media_count=?,reason=?,updated_at=?,sent_at=? WHERE visit_code=? AND lease=? AND status='sending' RETURNING visit_code",q.status,mid,q.status==="sent"?count:0,String(q.reason||"").slice(0,1000),stamp,q.status==="sent"?stamp:null,q.visitId,q.lease);
 return {confirmed:!!saved};
}
