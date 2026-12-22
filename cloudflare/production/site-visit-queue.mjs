import {siteVisitRetryAt,siteVisitRetryWindowOpen} from "./site-visit-retry.mjs";
import {siteVisitDelivery} from "./site-visit-delivery.mjs";
import {clientSiteVisitDelivery} from "./site-visit-client-delivery.mjs";
const first=(db,sql,...a)=>db.prepare(sql).bind(...a).first();
const run=(db,sql,...a)=>db.prepare(sql).bind(...a).run();
const service={role:"admin",queueService:true};
// This service interface is reached only after a domain-separated HMAC and replay check.
export async function siteVisitQueue(db,q){
 if(q.action==="claim"){
   if(!await first(db,"SELECT 1 FROM site_visit_delivery_jobs WHERE (status='pending' AND next_try<=unixepoch()) OR (status='running' AND expires_at<unixepoch()) LIMIT 1"))return {idle:true};
   // Reconcile durable receipts before quarantining stale work. Never guess that a send failed.
   await db.batch([
     db.prepare("UPDATE site_visit_delivery_jobs SET status='sent',lease=NULL,expires_at=NULL,updated_at=unixepoch() WHERE status='running' AND expires_at<unixepoch() AND destination='group' AND EXISTS(SELECT 1 FROM site_visits v WHERE v.visit_code=site_visit_delivery_jobs.visit_code AND (v.whatsapp_publish_status='sent' OR v.whatsapp_sent_at IS NOT NULL OR v.whatsapp_message_id IS NOT NULL))"),
     db.prepare("UPDATE site_visit_delivery_jobs SET status='sent',lease=NULL,expires_at=NULL,updated_at=unixepoch() WHERE status='running' AND expires_at<unixepoch() AND destination='client' AND EXISTS(SELECT 1 FROM wa_site_visit_client c WHERE c.visit_code=site_visit_delivery_jobs.visit_code AND c.status='sent')"),
     db.prepare("UPDATE site_visits SET whatsapp_publish_status='review',whatsapp_publish_reason='Worker interrupted; verify delivery before retry',whatsapp_lease_token=NULL,whatsapp_lease_expires_at=NULL WHERE whatsapp_publish_status IN ('queued','sending') AND EXISTS(SELECT 1 FROM site_visit_delivery_jobs j WHERE j.visit_code=site_visits.visit_code AND j.destination='group' AND j.status='running' AND j.expires_at<unixepoch())"),
     db.prepare("UPDATE wa_site_visit_client SET status='review',reason='Worker interrupted; verify delivery before retry',lease=NULL WHERE status='sending' AND EXISTS(SELECT 1 FROM site_visit_delivery_jobs j WHERE j.visit_code=wa_site_visit_client.visit_code AND j.destination='client' AND j.status='running' AND j.expires_at<unixepoch())"),
     db.prepare("UPDATE site_visit_delivery_jobs SET status='review',reason='Worker interrupted; verify delivery before retry',lease=NULL,expires_at=NULL,updated_at=unixepoch() WHERE status='running' AND expires_at<unixepoch()")
   ]);
   if(!await first(db,"SELECT 1 FROM wa_controls WHERE singleton=1 AND enabled=1"))return {idle:true};
   const lease=crypto.randomUUID();
   const job=await first(db,"UPDATE site_visit_delivery_jobs SET status='running',lease=?,expires_at=unixepoch()+360,attempts=attempts+1,updated_at=unixepoch() WHERE rowid=(SELECT rowid FROM site_visit_delivery_jobs WHERE status='pending' AND next_try<=unixepoch() ORDER BY next_try,rowid LIMIT 1) AND status='pending' RETURNING visit_code,destination,lease,attempts",lease);
   if(!job)return {idle:true};
   let claim;
   const retryExpired=job.attempts>1&&!siteVisitRetryWindowOpen((await first(db,"SELECT created_at FROM site_visits WHERE visit_code=?",job.visit_code))?.created_at);
   if(retryExpired)claim={status:"failed",reason:"Automatic retry window expired. Review before manually retrying."};
   else try{claim=await (job.destination==="group"?siteVisitDelivery:clientSiteVisitDelivery)(db,{action:job.destination==="group"?"siteVisitDeliveryClaim":"siteVisitClientClaim",visitId:job.visit_code},service);}
   catch{claim={status:"review",reason:"Could not establish delivery claim; verify before retry."};}
   if(claim.status!=="claimed"){
     const status=["sent","failed","skipped","review"].includes(claim.status)?claim.status:"review";
     await run(db,"UPDATE site_visit_delivery_jobs SET status=?,reason=?,lease=NULL,expires_at=NULL,updated_at=unixepoch() WHERE visit_code=? AND destination=? AND lease=? AND status='running'",status,String(claim.reason||"").slice(0,1000),job.visit_code,job.destination,lease);
     if(job.destination==="group"&&["failed","review","skipped"].includes(status))await run(db,"UPDATE site_visits SET whatsapp_publish_status=?,whatsapp_publish_reason=? WHERE visit_code=? AND whatsapp_publish_status='queued'",status,String(claim.reason||"Delivery not started"),job.visit_code);
     return {processed:true,status};
   }
   return {job,claim};
 }
 if(!["check","finish"].includes(q.action)||typeof q.visitId!=="string"||!["group","client"].includes(q.destination)||typeof q.jobLease!=="string")throw Error("Invalid queue command");
 const job=await first(db,"SELECT * FROM site_visit_delivery_jobs WHERE visit_code=? AND destination=? AND status='running' AND lease=? AND expires_at>=unixepoch()",q.visitId,q.destination,q.jobLease);
 if(!job)throw Error("Queue claim expired");
 if(q.action==="check"){
   if(q.destination==="group")return siteVisitDelivery(db,{action:"siteVisitDeliveryCheck",visitId:q.visitId,lease:q.lease,employeeId:q.employeeId,projectId:q.projectId,phoneNumber:q.phoneNumber},service);
   return clientSiteVisitDelivery(db,{action:"siteVisitClientCheck",visitId:q.visitId,lease:q.lease,expectedPhone:q.expectedPhone},service);
 }
 const result=await (q.destination==="group"?siteVisitDelivery:clientSiteVisitDelivery)(db,{action:q.destination==="group"?"siteVisitDeliveryFinish":"siteVisitClientFinish",visitId:q.visitId,lease:q.lease,status:q.status,reason:q.reason,messageId:q.messageId,mediaCount:q.mediaCount},service);
 if(result.confirmed&&q.status==="failed"&&q.preSendTimeout===true){
   const visit=await first(db,"SELECT created_at FROM site_visits WHERE visit_code=?",q.visitId);
   const nextTry=siteVisitRetryAt(job,q,visit?.created_at);
   if(nextTry!==null){
     const reason="Connection unavailable before sending. A retry is scheduled.";
     const steps=[db.prepare("UPDATE site_visit_delivery_jobs SET status='pending',reason=?,next_try=?,lease=NULL,expires_at=NULL,updated_at=unixepoch() WHERE visit_code=? AND destination=? AND lease=? AND status='running'").bind(reason,nextTry,q.visitId,q.destination,q.jobLease)];
     if(q.destination==="group")steps.push(db.prepare("UPDATE site_visits SET whatsapp_publish_status='queued',whatsapp_publish_reason=?,updated_at=? WHERE visit_code=? AND whatsapp_publish_status='failed' AND whatsapp_message_id IS NULL AND whatsapp_sent_at IS NULL AND EXISTS(SELECT 1 FROM site_visit_delivery_jobs j WHERE j.visit_code=site_visits.visit_code AND j.destination='group' AND j.status='pending' AND j.next_try=?)").bind(reason,new Date().toISOString(),q.visitId,nextTry));
     const writes=await db.batch(steps);
     return {confirmed:true,retryScheduled:Number(writes[0]?.meta?.changes||0)===1};
   }
 }
 const status=result.confirmed?q.status:"review";
 await run(db,"UPDATE site_visit_delivery_jobs SET status=?,reason=?,lease=NULL,expires_at=NULL,updated_at=unixepoch() WHERE visit_code=? AND destination=? AND lease=? AND status='running'",status,String(q.reason||"").slice(0,1000),q.visitId,q.destination,q.jobLease);
 return {confirmed:result.confirmed};
}
