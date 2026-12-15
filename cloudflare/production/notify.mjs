import {loadReceivableAuthority} from "../migration-staging/receivable-authority.mjs";
import {convertRows} from "../migration-staging/worker.mjs";

const first=(db,sql,...a)=>db.prepare(sql).bind(...a).first();
const rows=async(db,sql,...a)=>(await db.prepare(sql).bind(...a).all()).results;
const run=(db,sql,...a)=>db.prepare(sql).bind(...a).run();
const now=()=>Math.floor(Date.now()/1000);
const dhaka=()=>new Date(Date.now()+21600000).toISOString().slice(0,10);
const money=x=>"BDT "+Number(x).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const cents=x=>Math.round(Number(x)*100);
const admin="EMP-0002",visitor="EMP-0004";
const sender=kind=>kind==="visit"?visitor:admin;
const response=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
const hex=ab=>Array.from(new Uint8Array(ab),b=>b.toString(16).padStart(2,"0")).join("");
const hash=async s=>hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
const project=(db,id)=>first(db,"SELECT id,project_code,phone_number_snapshot,whatsapp_updates_enabled,whatsapp_number_status,whatsapp_number_checked_at,whatsapp_checked_phone FROM projects WHERE id=?",id);
const expected=async(db,code)=>phone((await first(db,"SELECT phone_number FROM employees WHERE employee_code=? AND status='Active'",code))?.phone_number);

export function phone(raw){
  const v=String(raw||"").trim();
  if(!/^\+?[\d ()-]+$/.test(v))return "";
  let n=v.replace(/\D/g,"");
  if(/^01\d{9}$/.test(n))n="88"+n;
  else if(/^1\d{9}$/.test(n))n="880"+n;
  else if(n.startsWith("00"))n=n.slice(2);
  return /^[1-9]\d{7,14}$/.test(n)?n:"";
}
export function destination(p){
  const current=phone(p?.phone_number_snapshot);
  return p?.whatsapp_updates_enabled===1 && p.whatsapp_number_status==="active" &&
    Number.isFinite(Date.parse(p.whatsapp_number_checked_at||"")) && current && current===phone(p.whatsapp_checked_phone)?current:"";
}

// Mirrors the live billing authority. Never accept a balance supplied by the browser.
export async function due(db,id){
  const a=await loadReceivableAuthority({projectId:id},async(table,opt)=>{
    const data=await rows(db,"SELECT "+opt.select+" FROM "+table+" WHERE project_id=? ORDER BY id LIMIT 5001",id);
    if(data.length>5000)throw Error("Unbounded balance");
    return convertRows(table,data);
  });
  if(!a.complete||a.bills.some(b=>b.settled&&b.effectiveAmount>0.009&&b.allocated+0.01<b.effectiveAmount))return 0;
  if(await first(db,"SELECT 1 FROM invoices WHERE project_id=? AND CAST(paid_amount_snapshot AS REAL)>CAST(amount AS REAL)+0.009 LIMIT 1",id))return 0;
  const n=cents(a.projects.get(id)?.totalDue);
  return Number.isSafeInteger(n)&&n>0?n:0;
}

// ERP reads are bounded and never expose invite codes, media blobs or session secrets.
const erpEvent="CASE WHEN w.dedupe LIKE 'pm:%' THEN 'project-management' WHEN w.kind='visit' THEN 'site-visit' WHEN w.kind='reminder' THEN 'manual-reminder' ELSE 'billing' END";
const safeGroup=v=>/^name\s*:/i.test(String(v||""))?String(v).replace(/^name\s*:/i,"").trim():v?"Configured invite (hidden)":"Not configured";
const cleanTarget=(job)=>job.groupTarget?safeGroup(job.groupTarget):job.group|| (job.kind==="visit"?"Site visit group":job.to?"Verified client":"Unknown");
async function erp(db,input){
 const {action,actor}=input;
 if(!actor)return {error:"Administrator session required."};
 if(action==="erpOverview"){
  const [controls,health,counts,day,history,employees]=await Promise.all([
   first(db,"SELECT enabled,scheduled_reminders FROM wa_controls WHERE singleton=1"),
   rows(db,"SELECT sender,connected,verified,sending,seen,group_ok FROM wa_heartbeat ORDER BY sender"),
   rows(db,"SELECT "+erpEvent+" module,w.kind,w.status,count(*) n FROM wa_outbox w GROUP BY 1,2,3"),
   first(db,"SELECT count(*) n FROM wa_outbox WHERE status='sent' AND changed>=unixepoch(date('now','+6 hours'))-21600"),
   rows(db,"SELECT date(changed,'unixepoch','+6 hours') day,status,count(*) n FROM wa_outbox WHERE changed>=unixepoch()-604800 GROUP BY 1,2 ORDER BY 1"),
   rows(db,"SELECT employee_code FROM employees WHERE status='Active' ORDER BY employee_code LIMIT 100")
  ]);
  return {controls,health,counts,sentToday:day?.n||0,history,employees,generatedAt:now()};
 }
 if(action==="erpList"){
  const status=String(input.status||"all"),module=String(input.module||"all"),q=String(input.q||"").trim().slice(0,80),page=Math.max(0,Math.min(200,Number.isInteger(input.page)?input.page:0));
  if(!["all","pending","reserved","sending","sent","failed","review","suppressed"].includes(status)||!["all","project-management","billing","site-visit","manual-reminder"].includes(module))return {error:"Invalid filter."};
  const conditions=[],params=[];
  if(status!=="all"){conditions.push("w.status=?");params.push(status);}
  if(module!=="all"){conditions.push("("+erpEvent+")=?");params.push(module);}
  if(q){conditions.push("(p.project_code LIKE ? OR w.id LIKE ? OR w.reference LIKE ?)");params.push("%"+q+"%","%"+q+"%","%"+q+"%");}
  const list=await rows(db,"SELECT w.id,w.kind,w.reference,w.amount,w.status,w.attempts,w.note,w.provider,w.created,w.changed,w.next_try,p.project_code,"+erpEvent+" module,CASE WHEN w.dedupe LIKE 'pm:%' THEN CASE WHEN w.dedupe LIKE '%:cheque-cashed%' THEN 'Cheque cashed' WHEN w.dedupe LIKE '%:cheque-on-hold%' THEN 'Cheque on hold' WHEN w.dedupe LIKE '%:expense%' THEN 'Expense' ELSE 'Income' END ELSE w.kind END event, a.target FROM wa_outbox w LEFT JOIN projects p ON p.id=w.project LEFT JOIN wa_message_archive a ON a.id=w.id "+(conditions.length?"WHERE "+conditions.join(" AND "):"")+" ORDER BY w.created DESC,w.id DESC LIMIT 51 OFFSET ?",...params,page*50);
  return {items:list.slice(0,50).map(v=>({...v,sender:sender(v.kind)})),more:list.length>50,page};
 }
 if(action==="erpGroups"){
  const list=await rows(db,"SELECT project_code,project_name,whatsapp_group_target,whatsapp_group_updates_enabled,whatsapp_updates_enabled,whatsapp_number_status,whatsapp_checked_phone,phone_number_snapshot,whatsapp_number_checked_at FROM projects WHERE project_code LIKE 'LV-%' ORDER BY project_code LIMIT 1000");
  return {items:list.map(p=>({code:p.project_code,name:p.project_name,group:safeGroup(p.whatsapp_group_target),groupEnabled:p.whatsapp_group_updates_enabled===1,clientEnabled:p.whatsapp_updates_enabled===1,clientVerified:!!destination(p)}))};
 }
 if(action==="erpAudit"){
  return {items:await rows(db,"SELECT id,actor,action,reference,created FROM wa_erp_audit ORDER BY id DESC LIMIT 100")};
 }
 if(action==="erpDetail"){
  if(!/^[a-f0-9]{32}$/.test(input.id||""))return {error:"Invalid message."};
  const row=await first(db,"SELECT * FROM wa_outbox WHERE id=?",input.id);
  if(!row)return {error:"Message not found."};
  const archive=await first(db,"SELECT body,target,created FROM wa_message_archive WHERE id=?",row.id);
  // Archived text is exact submitted content; do not reconstruct historical messages.
  const live=!archive&&["pending","reserved","failed"].includes(row.status)?await build(db,row):null;
  return {id:row.id,status:row.status,body:archive?.body||live?.message||null,target:archive?.target||(live?cleanTarget(live):null),exact:!!archive,provider:row.provider,note:row.note,reference:row.reference,attempts:row.attempts};
 }
 if(input.confirmed!==true)return {error:"Confirm the requested change."};
 if(action==="erpPause"){
  if(typeof input.enabled!=="boolean")return {error:"Invalid setting."};
  await db.batch([db.prepare("UPDATE wa_controls SET enabled=? WHERE singleton=1").bind(+input.enabled),db.prepare("INSERT INTO wa_erp_audit(actor,action,reference) VALUES(?,?,?)").bind(actor,input.enabled?"enable-delivery":"pause-delivery","global")]);
  return {enabled:input.enabled,queued:input.enabled};
 }
 if(action==="erpRetry"){
  if(!/^[a-f0-9]{32}$/.test(input.id||""))return {error:"Invalid message."};
  const row=await first(db,"SELECT * FROM wa_outbox WHERE id=?",input.id);
  if(!row||row.status!=="failed"||row.provider||row.created<now()-86400||!await build(db,row))return {error:"Only recent, verified pre-send failures can be retried. Uncertain or sent records cannot be retried here."};
  const result=await first(db,"UPDATE wa_outbox SET status='pending',attempts=0,next_try=unixepoch(),changed=unixepoch(),claim=NULL,note='Administrator retry' WHERE id=? AND status='failed' AND provider IS NULL RETURNING id",row.id);
  if(!result)return {error:"Message state changed. Refresh."};
  await run(db,"INSERT INTO wa_erp_audit(actor,action,reference) VALUES(?,?,?)",actor,"retry",row.id);
  return {queued:true};
 }
 if(action==="erpGroupToggle"){
  if(!/^LV-\d{1,10}$/.test(input.projectCode||"")||typeof input.enabled!=="boolean")return {error:"Invalid project."};
  const p=await first(db,"SELECT id,whatsapp_group_target FROM projects WHERE project_code=?",input.projectCode);
  if(!p||input.enabled&&!String(p.whatsapp_group_target||"").trim())return {error:"Configure a destination in the project first."};
  await db.batch([db.prepare("UPDATE projects SET whatsapp_group_updates_enabled=?,updated_at=? WHERE id=? AND whatsapp_group_target IS ?").bind(+input.enabled,new Date().toISOString(),p.id,p.whatsapp_group_target),db.prepare("INSERT INTO wa_erp_audit(actor,action,reference) VALUES(?,?,?)").bind(actor,input.enabled?"enable-project-group":"disable-project-group",input.projectCode)]);
  return {enabled:input.enabled};
 }
 return {error:"Unsupported ERP action."};
}

export async function submit(db,input){
  if(typeof input.action==='string'&&input.action.startsWith('erp'))return erp(db,input);
  const {action,projectCode,actor}=input;
  if(action==="status"){
    const contacts=await rows(db,"SELECT id,project_code,phone_number_snapshot,whatsapp_updates_enabled,whatsapp_number_status,whatsapp_number_checked_at,whatsapp_checked_phone FROM projects ORDER BY project_code");
    const [config,health,recent]=await Promise.all([
      first(db,"SELECT enabled FROM wa_controls WHERE singleton=1"),
      rows(db,"SELECT sender,connected,verified,sending,seen,group_ok,group_hash FROM wa_heartbeat"),
      rows(db,"SELECT w.id,p.project_code,w.kind,w.status,w.attempts,w.note,w.created FROM wa_outbox w JOIN projects p ON w.project=p.id ORDER BY w.created DESC LIMIT 60")
    ]);
    return {enabled:!!config?.enabled,health,recent,projects:contacts.map(p=>({code:p.project_code,number:phone(p.phone_number_snapshot),enabled:!!p.whatsapp_updates_enabled,verified:!!destination(p)}))};
  }
  if(!actor||input.confirmed!==true||!/^LV-\d{1,10}$/.test(projectCode))return {error:"Confirm the selected project."};
  const p=await first(db,"SELECT id,project_code,phone_number_snapshot,whatsapp_updates_enabled,whatsapp_number_status,whatsapp_number_checked_at,whatsapp_checked_phone FROM projects WHERE project_code=?",projectCode);
  if(!p)return {error:"Unknown project."};
  if(action==="optIn"){
    const number=phone(p.phone_number_snapshot);
    if(!number||input.checked!==number)return {error:"The number changed. Verify again."};
    const stamp=new Date().toISOString();
    const saved=await first(db,"UPDATE projects SET whatsapp_updates_enabled=1,whatsapp_number_status='active',whatsapp_checked_phone=?,whatsapp_number_checked_at=?,updated_at=? WHERE id=? AND phone_number_snapshot=? RETURNING id",number,stamp,stamp,p.id,p.phone_number_snapshot);
    return saved?{enabled:true}:{error:"Verify the number again."};
  }
  if(action==="optOut"){
    await db.batch([
      db.prepare("UPDATE projects SET whatsapp_updates_enabled=0,updated_at=? WHERE id=?").bind(new Date().toISOString(),p.id),
      db.prepare("UPDATE wa_outbox SET status='suppressed',note='Opted out',changed=unixepoch(),claim=NULL WHERE project=? AND kind IN ('payment','invoice','reminder') AND status IN ('pending','reserved')").bind(p.id)
    ]);
    return {disabled:true};
  }
  if(!await first(db,"SELECT 1 FROM wa_controls WHERE singleton=1 AND enabled=1"))return {error:"Delivery is paused."};
  let key,reference,recipient=null,amount=null,payload=null;
  if(action==="reminder"){
    if(!destination(p))return {error:"Check the client's WhatsApp permission and verified number."};
    const n=await due(db,p.id);
    if(!n||input.cents!==n)return {error:"Balance changed or requires reconciliation. Refresh the Invoice Center."};
    amount=(n/100).toFixed(2);
    reference=dhaka().slice(0,7);
    key="reminder:"+p.id+":"+reference;
    recipient=p.phone_number_snapshot;
  }else if(action==="visit"){
    const {date,summary,image,groupHash}=input;
    if(!/^[0-9a-f]{64}$/.test(groupHash)||typeof summary!=="string"||summary.trim().length<3||summary.length>1300||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||date>dhaka())return {error:"Check the visit date, group and summary."};
    if(image&&(!/^\/9j\/[A-Za-z0-9+/]+=*$/.test(image)||image.length>1050000))return {error:"Attach a smaller JPEG."};
    const check=await first(db,"SELECT group_hash FROM wa_heartbeat WHERE sender='EMP-0004' AND verified=1 AND group_ok=1 AND seen>unixepoch()-120");
    if(!check||check.group_hash!==groupHash)return {error:"The site group or EMP-0004 connection could not be verified. Refresh status in a minute."};
    reference=date;
    key="visit:"+await hash(JSON.stringify([p.id,date,summary.trim()]));
    payload=JSON.stringify({summary:summary.trim(),image:image||null,groupHash});
  }else return {error:"Unsupported action."};
  const saved=await first(db,"INSERT INTO wa_outbox(dedupe,kind,project,reference,recipient,amount,created_by,payload) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(dedupe) DO NOTHING RETURNING id",key,action,p.id,reference,recipient,amount,actor,payload);
  if(!saved){
    const existing=await first(db,"SELECT status FROM wa_outbox WHERE dedupe=?",key);
    if(!["sent","pending","reserved","sending"].includes(existing?.status))return {error:"Earlier delivery needs review. No duplicate was created."};
  }
  return {queued:!!saved};
}

async function build(db,row){
  if(row.created<now()-86400)return null;
  const p=await project(db,row.project);
  if(!p||!/^LV-\d{1,10}$/.test(p.project_code))return null;
  const base="LAND VIEW Architects & Engineers\n"+p.project_code+" · ";
  const code=sender(row.kind);
  const expectedPhone=await expected(db,code);
  if(!expectedPhone)return null;
  const output={kind:row.kind,id:row.id,claim:row.claim,sender:code,expectedPhone};
  if(row.kind==="visit"){
    const {summary,image,groupHash}=JSON.parse(row.payload);
    return {...output,groupHash,image,message:base+"Site visit · "+row.reference+"\n"+summary};
  }
  // Project Management entries are independent of billing payments and receipts.
  if(row.kind==="finance" && row.payload){
    const payload=JSON.parse(row.payload);
    if(payload.type==="project-ledger"){
      const event=payload.event;
      if(!["income","expense","cheque-on-hold","cheque-cashed"].includes(event))return null;
      const config=await first(db,"SELECT whatsapp_group_updates_enabled,whatsapp_group_target FROM projects WHERE id=?",row.project);
      const target=String(config?.whatsapp_group_target||"").trim();
      if(config?.whatsapp_group_updates_enabled!==1||!target||target!==payload.groupTarget)return null;
      const e=await first(db,"SELECT serial_no,entry_date,details,category,debit,credit,cheque_status,approval_status,received_from,paid_to,supplier,source FROM project_management_ledger WHERE id=? AND project_id=?",row.reference,row.project);
      if(!e||e.approval_status!=="approved")return null;
      const debit=cents(e.debit),credit=cents(e.credit);
      const cheque=String(e.category||"").trim().toLowerCase()==="cheque";
      const actual=credit>0&&debit===0?"expense":debit>0&&credit===0?(cheque?(e.cheque_status==="cashed"?"cheque-cashed":e.cheque_status==="on_hold"?"cheque-on-hold":""):"income"):"";
      const amount=event==="expense"?credit:debit;
      if(actual!==event||!Number.isSafeInteger(amount)||amount<=0||amount!==cents(row.amount))return null;
      // Preserve the pre-migration project finance message and cash-balance convention.
      const balance=await first(db,`WITH classified AS (
        SELECT *,CASE WHEN entry_date IN ('2025-11-20','2025-11-23') THEN 0 ELSE
          lower(trim(coalesce(paid_to,supplier,''))) LIKE '%sattapur%' OR lower(coalesce(details,'')) LIKE '%sattapur brick%' END AS sattapur,
          lower(trim(coalesce(category,'')))='cheque' AND CAST(debit AS REAL)>0 AND
          (lower(trim(coalesce(cheque_status,'')))='on_hold' OR upper(coalesce(memo,'')) LIKE 'CHEQUE_STATUS:ON_HOLD%') AS held
        FROM project_management_ledger WHERE project_id=?
      ) SELECT round(coalesce(sum(CAST(debit AS REAL)-CASE WHEN sattapur AND CAST(credit AS REAL)>0 AND lower(trim(category))='bricks' THEN 0 ELSE CAST(credit AS REAL) END
        -CASE WHEN sattapur AND CAST(debit AS REAL)>0 THEN CAST(debit AS REAL) ELSE 0 END
        -CASE WHEN held THEN CAST(debit AS REAL) ELSE 0 END),0),2) AS amount FROM classified`,row.project);
      if(!Number.isFinite(Number(balance?.amount)))return null;
      const taka=n=>(n<0?"-":"")+"৳"+Math.abs(n).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
      const clean=v=>String(v??"").replace(/[\r\n]+/g," ").trim();
      const src=clean(e.source).toLowerCase();
      const delivery=src==="supplier_delivery",fund=src==="supplier_advance_fund";
      const title=delivery?"📦 *Supplier Delivery | ":"💰 *Payment Update | ";
      const label=event==="cheque-cashed"?"Cheque Cashed":event==="cheque-on-hold"?"Cheque On Hold":delivery?"Delivery":fund?"Fund to Supplier":event==="expense"?"Expense":"Income";
      const date=new Date(e.entry_date+"T00:00:00Z");
      if(!Number.isFinite(date.getTime()))return null;
      const dateText=String(date.getUTCDate()).padStart(2,"0")+" "+date.toLocaleString("en-GB",{month:"short",timeZone:"UTC"})+" "+date.getUTCFullYear();
      const paidTo=clean(e.paid_to??e.supplier),receivedFrom=clean(e.received_from);
      const party=event==="expense"?paidTo:receivedFrom;
      const partyLabel=delivery?"Supplier":event==="expense"?"Paid To":"Received From";
      const message=[title+p.project_code+"*","",label+": "+taka(amount/100),"Date: "+dateText,
        clean(e.category)?"Category: "+clean(e.category):null,party?partyLabel+": "+party:null,
        fund&&paidTo?"Paid To: "+paidTo:null,clean(e.details)?"For: "+clean(e.details):null,
        "","*Current Balance: "+taka(Number(balance.amount))+"*"].filter(v=>v!==null).join("\n").slice(0,4000);
      return {...output,groupTarget:target,message};
    }
  }
  if(row.kind!=="finance"){
    const to=destination(p);
    if(!to||to!==phone(row.recipient))return null;
    output.to=to;
  }
  if(row.kind==="reminder"){
    const balance=await due(db,row.project);
    if(row.reference!==dhaka().slice(0,7)||balance<=0||balance!==cents(row.amount))return null;
    return {...output,message:base+"Payment reminder\nOutstanding project balance on "+dhaka()+" is "+money(row.amount)+".\nPlease contact our office if you have already paid or need a statement."};
  }
  if(row.kind==="invoice"){
    const i=await first(db,"SELECT i.invoice_code,i.issue_date,i.amount FROM invoices i JOIN bills b ON i.bill_code=b.bill_code AND b.project_id=i.project_id WHERE i.id=? AND i.project_id=? AND i.status='ISSUED' AND b.status='Issued' AND CAST(i.paid_amount_snapshot AS REAL)=0 AND i.amount=b.net_amount AND i.due_amount_snapshot=i.amount",row.reference,row.project);
    if(!i||cents(i.amount)!==cents(row.amount)||!(cents(i.amount)>0))return null;
    return {...output,message:base+"Invoice issued\n"+i.invoice_code+" · "+i.issue_date+"\nInvoice amount "+money(i.amount)+".\nView your account at https://app.landview.com.bd/client"};
  }
  const r=await first(db,"SELECT p.payment_date,p.payment_code,p.amount,p.payment_method,r.receipt_code FROM payments p JOIN payment_receipts r ON r.payment_id=p.id AND r.project_id=p.project_id JOIN transactions t ON t.id=p.ledger_transaction_id AND t.source_id=p.payment_code AND t.credit=p.amount WHERE p.id=? AND p.project_id=? AND p.status='POSTED' AND p.approval_status='Approved' AND r.amount=p.amount AND r.status='Issued' AND r.voided_at IS NULL AND p.receipt_url=r.receipt_path",row.reference,row.project);
  if(!r||cents(r.amount)!==cents(row.amount)||!(cents(r.amount)>0))return null;
  const message=base+"Payment received\n"+money(r.amount)+" · "+r.payment_date+"\nReceipt "+r.receipt_code;
  if(row.kind==="finance")return {...output,group:"LAND VIEW Finance",message:message+"\n"+r.payment_code+" · "+r.payment_method};
  return {...output,message:message+"\nThank you. View your account at https://app.landview.com.bd/client"};
}

export async function recover(db){
  await run(db,"UPDATE wa_outbox SET status=CASE WHEN status='sending' THEN 'review' WHEN attempts>=8 THEN 'failed' ELSE 'pending' END,claim=NULL,note=CASE WHEN status='sending' THEN 'Confirm provider outcome before retry' ELSE 'Reservation expired' END,changed=unixepoch() WHERE status IN ('reserved','sending') AND changed<unixepoch()-600");
  await run(db,"UPDATE wa_outbox SET status='suppressed',note='Expired',payload=NULL,changed=unixepoch() WHERE status='pending' AND created<unixepoch()-86400");
}
export async function bot(db,input){
  const {action,code,id,claim}=input;
  if(![admin,visitor].includes(code))return {error:"Invalid sender."};
  const site=code===visitor;
  if(action==="poll"){
    const connected=input.connected===true;
    const verified=connected&&!!input.phone&&input.phone===await expected(db,code);
    const sending=input.sending===true;
    const groupOK=typeof input.groupOK==="boolean"?+input.groupOK:null;
    const groupHash=site&&/^[a-f0-9]{64}$/.test(input.groupHash)?input.groupHash:null;
    await run(db,"INSERT INTO wa_heartbeat(sender,connected,verified,sending,seen,group_ok,group_hash) VALUES(?,?,?,?,unixepoch(),?,?) ON CONFLICT(sender) DO UPDATE SET connected=excluded.connected,verified=excluded.verified,sending=excluded.sending,seen=excluded.seen,group_ok=excluded.group_ok,group_hash=excluded.group_hash",code,+connected,+verified,+sending,groupOK,groupHash);
    if(!verified||!sending)return {idle:true,verified};
    const row=await first(db,"UPDATE wa_outbox SET status='reserved',claim=lower(hex(randomblob(16))),attempts=attempts+1,changed=unixepoch() WHERE id=(SELECT id FROM wa_outbox WHERE status='pending' AND next_try<=unixepoch() AND (kind='visit')=? AND (? IS NOT 0 OR kind NOT IN ('finance','visit') OR (kind='finance' AND CASE WHEN json_valid(payload) THEN json_extract(payload,'$.type')='project-ledger' ELSE 0 END)) AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1 ORDER BY created,rowid LIMIT 1) AND status='pending' RETURNING *",+site,groupOK);
    if(!row)return {idle:true,verified};
    const info=await build(db,row);
    if(info&&info.expectedPhone===input.phone)return {job:info};
    await run(db,"UPDATE wa_outbox SET status='suppressed',note='Recipient, document or balance changed',payload=NULL,claim=NULL,changed=unixepoch() WHERE id=? AND claim=? AND status='reserved'",row.id,row.claim);
    return {skipped:true};
  }
  if(!/^[a-f0-9]{32}$/.test(id)||!/^[a-f0-9]{32}$/.test(claim))return {error:"Invalid claim."};
  const row=await first(db,"SELECT * FROM wa_outbox WHERE id=? AND claim=? AND (kind='visit')=?",id,claim,+site);
  if(!row)return {error:"Claim expired."};
  const change=(sql,...values)=>first(db,"UPDATE wa_outbox SET "+sql+",changed=unixepoch() WHERE id=? AND claim=? AND status=? RETURNING status",...values,id,claim,row.status);
  if(action==="start"&&row.status==="reserved"){
    const live=await build(db,row);
    if(!live||input.digest!==await hash(JSON.stringify(live))){
      await change("status='suppressed',claim=NULL,note='Delivery details changed',payload=NULL");
      return {ok:false};
    }
    const result=await db.batch([
      db.prepare("UPDATE wa_outbox SET status='sending',changed=unixepoch() WHERE id=? AND claim=? AND status='reserved' AND changed>=unixepoch()-300 AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1 RETURNING id").bind(id,claim),
      db.prepare("INSERT INTO wa_message_archive(id,body,target) SELECT id,?,? FROM wa_outbox WHERE id=? AND claim=? AND status='sending' ON CONFLICT(id) DO NOTHING").bind(live.message,cleanTarget(live),id,claim)
    ]);
    return {ok:!!result[0].results?.length};
  }
  if(action==="sent"&&/^[A-Za-z0-9_-]{6,160}$/.test(input.mid)){
    if(row.status==="sent"&&row.provider===input.mid)return {ok:true};
    if(row.status==="sending")return {ok:!!await change("status='sent',note=NULL,payload=NULL,provider=?",input.mid)};
  }
  if(action==="review"&&row.status==="sending")return {ok:!!await change("status='review',claim=NULL,note='Confirm provider outcome before retry'")};
  if(row.status==="reserved"&&["retry","suppress"].includes(action)){
    const status=action==="suppress"?"suppressed":row.attempts>=8?"failed":"pending";
    const reason=action==="suppress"?"WhatsApp registration or group mismatch":"Sender or provider unavailable";
    return {ok:!!await change("status=?,claim=NULL,note=?,next_try=unixepoch()+?",status,reason,Math.min(900,15*2**row.attempts))};
  }
  return {error:"Invalid transition."};
}

async function checkToken(s,key){
  if(!/^[0-9a-f]{64}$/.test(key)||!/^Bearer [0-9a-f]{64}$/.test(s))return false;
  const enc=new TextEncoder();
  const token=await crypto.subtle.importKey("raw",enc.encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
  const signature=await crypto.subtle.sign("HMAC",token,enc.encode("Bearer "+key));
  return crypto.subtle.verify("HMAC",token,signature,enc.encode(s));
}
export async function wake(){
  const r=await fetch("https://landview-whatsapp-bot.onrender.com/",{redirect:"manual",signal:AbortSignal.timeout(25000)});
  await r.body?.cancel();
}
export default {
  async fetch(req,env,ctx){
    const path=new URL(req.url).pathname;
    const isBot=path==="/bot";
    if(req.method!=="POST"||(!isBot&&path!=="/admin")||!await checkToken(req.headers.get("authorization")||"",isBot?env.BOT_KEY:env.ADMIN_KEY))return response({success:false},403);
    try{
      if(Number(req.headers.get("content-length"))>1250000)return response({success:false},413);
      const input=await req.json();
      const data=await (isBot?bot(env.DB,input):submit(env.DB,input));
      if(data.queued)ctx.waitUntil(wake().catch(()=>{}));
      return response(data.error?{success:false,error:data.error}:{success:true,data},data.error?409:200);
    }catch{return response({success:false,error:"Notification service unavailable."},503);}
  },
  async scheduled(event,env,ctx){
    await recover(env.DB);
    if(await first(env.DB,"SELECT 1 FROM wa_outbox WHERE status='pending' AND next_try<=unixepoch() AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1 LIMIT 1"))ctx.waitUntil(wake().catch(()=>{}));
  }
};
