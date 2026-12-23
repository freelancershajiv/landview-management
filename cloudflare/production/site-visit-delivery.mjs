// Scoped, atomic delivery claim. A timed-out or uncertain provider result is never automatically resent.
const first=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
export async function siteVisitDelivery(db,q,actor){
 if(!["admin","manager","employee"].includes(actor?.role)||typeof q.visitId!=="string"||!q.visitId||q.visitId.length>120)throw Error("Invalid delivery request");
 const own=actor.role==="employee"?await first(db,"SELECT id FROM employees WHERE employee_code=? AND lower(trim(status))='active'",actor.employee_code):null;
 if(actor.role==="employee"&&!own)throw Error("Employee unavailable");
 const scope=own?" AND employee_id=?":"",args=own?[own.id]:[];
 if(q.action==="siteVisitDeliveryCheck"){
   if(typeof q.lease!=="string"||typeof q.employeeId!=="string"||typeof q.projectId!=="string"||typeof q.phoneNumber!=="string")return {allowed:false};
   const check=await first(db,"SELECT 1 FROM site_visits v JOIN employees e ON e.id=v.employee_id JOIN projects p ON p.id=v.project_id WHERE v.visit_code=? AND v.whatsapp_publish_status='sending' AND v.whatsapp_lease_token=? AND v.whatsapp_lease_expires_at>=? AND v.whatsapp_message_id IS NULL AND v.whatsapp_sent_at IS NULL AND v.employee_id=? AND v.project_id=? AND e.phone_number=? AND lower(trim(e.status))='active' AND EXISTS(SELECT 1 FROM wa_controls WHERE singleton=1 AND enabled=1)"+(own?" AND v.employee_id=?":""),q.visitId,q.lease,new Date().toISOString(),q.employeeId,q.projectId,q.phoneNumber,...args);
   return {allowed:!!check};
 }
 if(q.action==="siteVisitDeliveryClaim"){
   const visit=await first(db,"SELECT * FROM site_visits WHERE visit_code=?"+scope,q.visitId,...args);
   if(!visit)return {status:"failed",reason:"Site Visit unavailable or not yours."};
   if(visit.whatsapp_sent_at||visit.whatsapp_message_id||visit.whatsapp_publish_status==="sent")return {status:"sent",messageId:visit.whatsapp_message_id,mediaCount:visit.whatsapp_media_count,alreadySent:true};
   if(!actor.queueService&&await first(db,"SELECT 1 FROM site_visit_delivery_jobs WHERE visit_code=? AND destination='group' AND status IN ('pending','running','review')",q.visitId))return {status:"review",reason:"Group delivery already queued or requires review."};
   if(!["skipped","failed",...(actor.queueService?["queued"]:[])].includes(visit.whatsapp_publish_status))return {status:"review",reason:"Delivery is queued, in progress, or unverified. Review before resending."};
   if(!await first(db,"SELECT 1 FROM wa_controls WHERE singleton=1 AND enabled=1"))return {status:"failed",reason:"WhatsApp delivery is paused."};
   const employee=await first(db,"SELECT id,employee_code,name,phone_number FROM employees WHERE id=? AND lower(trim(status))='active'",visit.employee_id);
   const project=await first(db,"SELECT id,project_code,project_name,client_name_snapshot,location FROM projects WHERE id=?",visit.project_id);
   if(!employee||!project)return {status:"failed",reason:"Original employee or project unavailable. No fallback sender."};
   const lease=crypto.randomUUID(),stamp=new Date().toISOString();
   const claimed=await first(db,"UPDATE site_visits SET whatsapp_publish_status='sending',whatsapp_publish_reason='Verified employee delivery in progress.',whatsapp_lease_token=?,whatsapp_lease_expires_at=?,whatsapp_last_attempt_at=?,whatsapp_attempt_count=coalesce(whatsapp_attempt_count,0)+1,updated_at=? WHERE visit_code=? AND (whatsapp_publish_status IN ('skipped','failed') OR (whatsapp_publish_status='queued' AND ?=1)) AND whatsapp_message_id IS NULL AND whatsapp_sent_at IS NULL AND (?=1 OR NOT EXISTS(SELECT 1 FROM site_visit_delivery_jobs j WHERE j.visit_code=site_visits.visit_code AND j.destination='group' AND j.status IN ('pending','running','review')))"+scope+" RETURNING *",lease,new Date(Date.now()+300000).toISOString(),stamp,stamp,q.visitId,actor.queueService?1:0,actor.queueService?1:0,...args);
   if(!claimed)return {status:"review",reason:"Delivery already claimed or sent. Refresh before retrying."};
   return {status:"claimed",lease,visit:claimed,employee,project};
 }
 if(q.action!=="siteVisitDeliveryFinish"||typeof q.lease!=="string"||!["sent","failed","review"].includes(q.status))throw Error("Invalid delivery result");
 const messageId=q.status==="sent"?String(q.messageId||"").slice(0,240):null;
 const count=Number(q.mediaCount||0);
 if(q.status==="sent"&&(!messageId||!Number.isInteger(count)||count<0||count>8))throw Error("Invalid provider receipt");
 const stamp=new Date().toISOString();
 const updated=await first(db,"UPDATE site_visits SET whatsapp_publish_status=?,whatsapp_publish_reason=?,whatsapp_message_id=?,whatsapp_sent_at=?,whatsapp_media_count=?,whatsapp_lease_token=NULL,whatsapp_lease_expires_at=NULL,updated_at=? WHERE visit_code=? AND whatsapp_publish_status='sending' AND whatsapp_lease_token=?"+scope+" RETURNING visit_code",q.status,String(q.reason||"").slice(0,1000),messageId,q.status==="sent"?stamp:null,q.status==="sent"?count:0,stamp,q.visitId,q.lease,...args);
 return {confirmed:!!updated};
}
