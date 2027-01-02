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
const erpEvent="CASE WHEN w.dedupe LIKE 'book-ready:%' THEN 'billing' WHEN w.dedupe LIKE 'pm:%' THEN 'project-management' WHEN w.kind='visit' OR w.dedupe LIKE 'pg:visit:%' THEN 'site-visit' WHEN w.kind='reminder' THEN 'manual-reminder' ELSE 'billing' END";
const safeGroup=v=>/^name\s*:/i.test(String(v||""))?String(v).replace(/^name\s*:/i,"").trim():v?"Configured invite (hidden)":"Not configured";
const cleanTarget=(job)=>job.groupTitle?job.groupTitle:job.groupTarget?safeGroup(job.groupTarget):job.group|| (job.kind==="visit"?"Site visit group":job.to?"Verified client":"Unknown");
async function erp(db,input){
 const {action,actor}=input;
 if(!actor)return {error:"Administrator session required."};
 if(action==="erpSaveRoute"){
  const {projectCode,revision,visits,billing,finance}=input;
  const bad={error:"Group or project changed. Refresh and review the destination again."};
  if(input.confirmed!==true || !/^LV-\d{1,10}$/.test(projectCode) || !Number.isSafeInteger(revision) ||
     ![visits,billing,finance].every(v=>typeof v==="boolean"))return bad;
  const old=await first(db,"SELECT p.id,p.whatsapp_group_target,g.* FROM projects p LEFT JOIN wa_project_groups g ON g.project=p.id WHERE p.project_code=?",projectCode);
  if(!old||(old.revision??0)!==revision||(!revision&&old.whatsapp_group_target&&(!/^name\s*:/i.test(old.whatsapp_group_target)||safeGroup(old.whatsapp_group_target)!==input.title)))return bad;
  const pause=!(visits||billing||finance);
  const {jid,title,members}=pause?old:input;
  if(!/^\d{5,24}(-\d{1,20})?@g\.us$/.test(jid)||typeof title!=="string"||!title.trim()||
    title.length>120||!Number.isSafeInteger(members)||members<1)return bad;
  if(!pause&&!await first(db,"SELECT 1 FROM wa_heartbeat WHERE sender='EMP-0002' AND verified=1 AND connected=1 AND sending=1 AND seen>=unixepoch()-120"))
   return {error:"EMP-0002 has no recent verified connection. Recheck the group in a minute."};
  if(!pause){
    const legacy=await rows(db,"SELECT whatsapp_group_target FROM projects WHERE id<>? AND lower(trim(whatsapp_group_target)) LIKE 'name%:%'",old.id);
    if(legacy.some(p=>safeGroup(p.whatsapp_group_target).toLowerCase()===title.toLowerCase()))
      return {error:"This group name is reserved by an existing project."};
  }
  const values=[jid,title,members,+visits,+billing,+finance,actor,old.id];
  const saved=revision
   ?await first(db,"UPDATE OR IGNORE wa_project_groups SET jid=?,title=?,members=?,visits=?,billing=?,finance=?,actor=?,revision=revision+1,changed=unixepoch() WHERE project=? AND revision=? RETURNING revision",...values,revision)
   :await first(db,"INSERT OR IGNORE INTO wa_project_groups(jid,title,members,visits,billing,finance,actor,project,revision) SELECT ?,?,?,?,?,?,?,id,1 FROM projects WHERE id=? AND coalesce(whatsapp_group_target,'')=? RETURNING revision",...values,old.whatsapp_group_target||'');
  return saved||{error:"This group is already linked or settings changed. Refresh before retrying."};
 }
 if(action==="erpDeviceRoster"||action==="erpDeviceCheck"){
  const roster=await rows(db,"SELECT employee_code,name,phone_number FROM employees WHERE status='Active' ORDER BY employee_code LIMIT 500");
  const entries=roster.filter(e=>/^EMP-\d{4,8}$/.test(e.employee_code)).map(e=>({
   id:e.employee_code,name:e.name,number:phone(e.phone_number)
  }));
  const unique=e=>/^8801[3-9]\d{8}$/.test(e.number)&&entries.filter(x=>x.number===e.number).length===1;
  if(action==="erpDeviceRoster")return {items:entries.map(e=>({id:e.id,name:e.name,last4:e.number.slice(-4),eligible:unique(e)}))};
  const target=entries.find(e=>e.id===input.employeeId);
  if(!target||!unique(target))return {error:"A unique active staff phone is required."};
  if(!["inspect","watch","poll","connect","reconnect","change","reset"].includes(input.command))return {error:"Invalid device command."};
  if(["change","reset"].includes(input.command)){
    if(input.confirmation!==target.id)return {error:"Confirm the exact employee ID."};
    const busy=await first(db,"SELECT 1 FROM wa_outbox WHERE status IN ('sending','reserved') AND (kind='visit')=? LIMIT 1",+(target.id==="EMP-0004"));
    if(busy&&["EMP-0002","EMP-0004"].includes(target.id))return {error:"A delivery is in progress. Wait for it to finish."};
  }
  if(["connect","reconnect","change","reset"].includes(input.command))
    await run(db,"INSERT INTO wa_erp_audit(actor,action,reference) VALUES(?,?,?)",actor,"Device request: "+input.command,target.id);
  return {number:target.number};
 }
 if(action==="erpOverview"){
  const [controls,health,counts,day,history,employees]=await Promise.all([
   first(db,"SELECT enabled,scheduled_reminders FROM wa_controls WHERE singleton=1"),
   rows(db,"SELECT sender,connected,verified,sending,seen,group_ok FROM wa_heartbeat ORDER BY sender"),
   rows(db,"SELECT "+erpEvent+" module,w.kind,w.status,count(*) n FROM wa_outbox w GROUP BY 1,2,3"),
   first(db,"SELECT count(*) n FROM wa_outbox WHERE status='sent' AND changed>=unixepoch(date('now','+6 hours'))-21600"),
   rows(db,"SELECT date(changed,'unixepoch','+6 hours') day,status,count(*) n FROM wa_outbox WHERE changed>=unixepoch()-604800 GROUP BY 1,2 ORDER BY 1"),
   rows(db,"SELECT employee_code FROM employees WHERE status='Active' ORDER BY employee_code LIMIT 500")
  ]);
  const accounts=await first(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='wa_account_health'")
    ?await rows(db,"SELECT a.sender,a.state,a.seen,a.last_connected FROM wa_account_health a JOIN employees e ON e.employee_code=a.sender WHERE e.status='Active' ORDER BY a.sender LIMIT 500"):[];
  return {controls,health,accounts,counts,sentToday:day?.n||0,history,employees,generatedAt:now()};
 }
 if(action==="erpList"){
  const status=String(input.status||"all"),module=String(input.module||"all"),q=String(input.q||"").trim().slice(0,80),page=Math.max(0,Math.min(200,Number.isInteger(input.page)?input.page:0));
  if(!["all","pending","reserved","sending","sent","failed","review","suppressed"].includes(status)||!["all","project-management","billing","site-visit","manual-reminder"].includes(module))return {error:"Invalid filter."};
  const conditions=[],params=[];
  if(status!=="all"){conditions.push("w.status=?");params.push(status);}
  if(module!=="all"){conditions.push("("+erpEvent+")=?");params.push(module);}
  if(q){conditions.push("(p.project_code LIKE ? OR w.id LIKE ? OR w.reference LIKE ?)");params.push("%"+q+"%","%"+q+"%","%"+q+"%");}
  const list=await rows(db,"SELECT w.id,w.kind,w.reference,w.amount,w.status,w.attempts,w.note,w.provider,w.created,w.changed,w.next_try,p.project_code,"+erpEvent+" module,CASE WHEN w.dedupe LIKE 'pg:%' THEN 'Group '||substr(w.dedupe,4,instr(substr(w.dedupe,4),':')-1) WHEN w.dedupe LIKE 'pm:%' THEN CASE WHEN w.dedupe LIKE '%:cheque-cashed%' THEN 'Cheque cashed' WHEN w.dedupe LIKE '%:cheque-on-hold%' THEN 'Cheque on hold' WHEN w.dedupe LIKE '%:expense%' THEN 'Expense' ELSE 'Income' END ELSE w.kind END event, a.target FROM wa_outbox w LEFT JOIN projects p ON p.id=w.project LEFT JOIN wa_message_archive a ON a.id=w.id "+(conditions.length?"WHERE "+conditions.join(" AND "):"")+" ORDER BY w.created DESC,w.id DESC LIMIT 51 OFFSET ?",...params,page*50);
  return {items:list.slice(0,50).map(v=>({...v,sender:sender(v.kind)})),more:list.length>50,page};
 }
 if(action==="erpGroups"){
  const installed=await first(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='wa_project_groups'");
  const list=installed?await rows(db,"SELECT g.title,g.revision,g.visits,g.billing,project_code,project_name,whatsapp_group_target,whatsapp_group_updates_enabled,whatsapp_updates_enabled,whatsapp_number_status,whatsapp_checked_phone,phone_number_snapshot,whatsapp_number_checked_at FROM projects p LEFT JOIN wa_project_groups g ON g.project=p.id WHERE project_code LIKE 'LV-%' ORDER BY project_code LIMIT 1000")
    :await rows(db,"SELECT project_code,project_name,whatsapp_group_target,whatsapp_group_updates_enabled,whatsapp_updates_enabled,whatsapp_number_status,whatsapp_checked_phone,phone_number_snapshot,whatsapp_number_checked_at FROM projects WHERE project_code LIKE 'LV-%' ORDER BY project_code LIMIT 1000");
  return {items:list.map(p=>({code:p.project_code,name:p.project_name,installed:!!installed,revision:p.revision||0,legacy:!p.revision&&!!p.whatsapp_group_target,visits:!!p.visits,billing:!!p.billing,group:p.title||safeGroup(p.whatsapp_group_target),groupEnabled:p.whatsapp_group_updates_enabled===1,clientEnabled:p.whatsapp_updates_enabled===1,clientVerified:!!destination(p)}))};
 }
 if(action==="erpAudit"){
  return {items:await rows(db,"SELECT id,actor,action,reference,created FROM wa_erp_audit ORDER BY id DESC LIMIT 100")};
 }
 if(action==="erpDetail"){
  if(!/^[a-f0-9]{32}$/.test(input.id||""))return {error:"Invalid message."};
  const row=await first(db,"SELECT * FROM wa_outbox WHERE id=?",input.id);
  if(!row)return {error:"Message not found."};
  const archive=await first(db,"SELECT body,target,created FROM wa_message_archive WHERE id=?",row.id);
  // Archive contains the text authorized for submission, not proof of delivery. Do not reconstruct historical messages.
  const live=!archive&&row.status==="pending"?await build(db,row):null;
  return {id:row.id,status:row.status,body:archive?.body||live?.message||null,target:archive?.target||(live?cleanTarget(live):null),exact:!!archive,provider:row.provider,note:row.note,reference:row.reference,attempts:row.attempts};
 }
 // This workspace is read-only in Phase 5. Never requeue, enable delivery,
 // change group permissions or reset sessions via a dashboard request.
 if(["erpPause","erpRetry","erpGroupToggle","erpAccount"].includes(action))return {error:"Delivery controls are locked in this workspace."};
 return {error:"Unsupported ERP action."};
}

// An immutable opt-in stamped only on creation by the Registers 2.1 server.
async function readyOrder(db,id,ref){
  const b=await first(db,"SELECT delivery_status,book_type,copies,ready_date,remarks FROM design_book_register WHERE project_id=? AND book_code=?",id,ref);
  const marker="LV-REGISTER-V2\n";
  if(b?.delivery_status!=="Ready for Delivery"||!b.remarks?.startsWith(marker))return null;
  try{
    const meta=JSON.parse(b.remarks.slice(marker.length));
    if(meta.noticeVersion!==1||meta.out!==0||!["add","reprint"].includes(meta.history?.[0]?.action)||!meta.history.some(e=>e.action==="ready"))return null;
    if(!b.book_type?.trim()||!Number.isSafeInteger(Number(b.copies))||Number(b.copies)<1||!/^\d{4}-\d{2}-\d{2}$/.test(b.ready_date)||!Number.isFinite(Date.parse(b.ready_date)))return null;
    return {...b,english:meta.language==="en"};
  }catch{return null;}
}
function readyMessage(code,b,hasDue){
  const en=b.english;
  const names={"Architectural Design":"আর্কিটেকচারাল ডিজাইন","Structural Design":"স্ট্রাকচারাল ডিজাইন","Electrical Design":"ইলেকট্রিক্যাল ডিজাইন","Plumbing Design":"প্লাম্বিং ডিজাইন","Fire Safety":"অগ্নিনিরাপত্তা","Combined Design Book":"সমন্বিত ডিজাইন বুক","Architectural & Structural Design Book":"আর্কিটেকচারাল ও স্ট্রাকচারাল ডিজাইন","Architectural & Structural Design":"আর্কিটেকচারাল ও স্ট্রাকচারাল ডিজাইন"};
  const title=b.book_type.replace(/\s+/g," ").trim();
  const type=!en&&Object.hasOwn(names,title)?names[title]:title;
  const digits=s=>en?s:s.replace(/\d/g,n=>"০১২৩৪৫৬৭৮৯"[Number(n)]);
  const sets=digits(String(b.copies).padStart(2,"0"));
  const [year,month,date]=b.ready_date.split("-");
  const months=en?"January February March April May June July August September October November December":"জানুয়ারি ফেব্রুয়ারি মার্চ এপ্রিল মে জুন জুলাই আগস্ট সেপ্টেম্বর অক্টোবর নভেম্বর ডিসেম্বর";
  const day=digits(date+" "+months.split(" ")[Number(month)-1]+" "+year);
  return ["*LAND VIEW | Architects & Engineers*",
    en?"📚 *Design Book Ready for Delivery*":"📚 *ডিজাইন বুক সংগ্রহের জন্য প্রস্তুত*","",
    en?"Dear Sir/Madam,":"সম্মানিত গ্রাহক,",
    en?"Your design book is ready for collection from our office.":"আপনার প্রকল্পের ডিজাইন বুক প্রস্তুত হয়েছে। অনুগ্রহ করে আমাদের অফিস থেকে সংগ্রহ করুন।","",
    (en?"▫️ *File ID:* ":"▫️ *ফাইল নং:* ")+code,
    (en?"▫️ *Book Type:* ":"▫️ *বইয়ের ধরন:* ")+type,
    (en?"▫️ *Quantity:* ":"▫️ *পরিমাণ:* ")+sets+(en?(Number(b.copies)===1?" Set":" Sets"):" সেট"),
    (en?"▫️ *Ready Date:* ":"▫️ *প্রস্তুতের তারিখ:* ")+day,"",
    ...(hasDue?[en?"Kindly clear the outstanding dues before collection.":"ডিজাইন বুক সংগ্রহের পূর্বে বকেয়া পরিশোধ করার জন্য অনুরোধ করছি।",""]:[]),
    en?"📍 2nd Floor, F. Rahman AC Market, SSK Road, Feni.":"📍 ২য় তলা, এফ. রহমান এসি মার্কেট, এসএসকে রোড, ফেনী।","",
    en?"Thank you for choosing LAND VIEW.":"LAND VIEW-এর প্রতি আস্থা রাখার জন্য ধন্যবাদ।",
    "🌐 www.landview.com.bd"].join("\n");
}

export async function submit(db,input){
  if(input.action==="bookStatuses"&&input.actor){
    const items=await rows(db,"SELECT reference,status FROM wa_outbox WHERE dedupe LIKE 'book-ready:%' AND kind='reminder' ORDER BY created DESC LIMIT 5000");
    return {items};
  }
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
  if(action==="bookReady"){
    reference=input.book;
    if(typeof reference!=="string"||!/^(?:BK|DB)-[A-Za-z0-9-]{3,45}$/.test(reference))return {error:"Invalid book reference."};
    if(!await readyOrder(db,p.id,reference))return {error:"Existing, partial or unavailable book. No notification sent."};
    const route=await linkedGroup(db,p.id);
    if(route&&(!route.billing||!route.jid||route.target!=="jid:"+route.jid))return {error:"Project group billing updates are off or unverified."};
    if(!route&&!destination(p))return {error:"Direct updates are off or unverified."};
    recipient=route?route.target:p.phone_number_snapshot;
    key="book-ready:"+p.id+":"+reference;
    // The existing reminder transport revalidates opted-in recipients and linked groups before dispatch.
    payload=JSON.stringify({type:"book-ready"});
  }else if(action==="reminder"){
    const route=await linkedGroup(db,p.id);
    if(route&&(!route.billing||!route.jid||route.target!=="jid:"+route.jid))return {error:"Verify the project group and enable billing first."};
    if(!route&&!destination(p))return {error:"Check the client's WhatsApp permission and verified number."};
    const n=await due(db,p.id);
    if(!n||input.cents!==n)return {error:"Balance changed or requires reconciliation. Refresh the Invoice Center."};
    amount=(n/100).toFixed(2);
    reference=dhaka().slice(0,7);
    key="reminder:"+p.id+":"+reference;
    recipient=route?route.target:p.phone_number_snapshot;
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
  const saved=await first(db,"INSERT INTO wa_outbox(dedupe,kind,project,reference,recipient,amount,created_by,payload) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(dedupe) DO NOTHING RETURNING id",key,action==="bookReady"?"reminder":action,p.id,reference,recipient,amount,actor,payload);
  if(!saved){
    if(action==="bookReady"&&input.retry===true){
      const retried=await first(db,"UPDATE wa_outbox SET status='pending',attempts=0,created=unixepoch(),changed=unixepoch(),next_try=unixepoch(),claim=NULL,note=NULL,payload=?,recipient=?,created_by=? WHERE dedupe=? AND status IN ('failed','suppressed') AND provider IS NULL RETURNING id",payload,recipient,actor,key);
      if(retried)return {queued:true};
    }
    const existing=await first(db,"SELECT status FROM wa_outbox WHERE dedupe=?",key);
    if(!["sent","pending","reserved","sending"].includes(existing?.status))return {error:"Earlier delivery needs review. No duplicate was created."};
  }
  return {queued:!!saved};
}

async function linkedGroup(db,id){
  if(!await first(db,"SELECT 1 FROM sqlite_master WHERE type='table' AND name='wa_project_groups'"))return null;
  const g=await first(db,"SELECT g.*,p.whatsapp_group_target target FROM projects p LEFT JOIN wa_project_groups g ON g.project=p.id WHERE p.id=?",id);
  return g&&(g.project||String(g.target||'').trim())?g:null;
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
    if(payload.type==="project-update"){
      const route=await first(db,"SELECT * FROM wa_project_groups WHERE project=?",row.project);
      if(!route||route.jid!==payload.jid||!route.title?.trim())return null;
      output.groupTarget="jid:"+route.jid;
      output.groupTitle=route.title;
      output.groupMembers=route.members;
      if(payload.event==="visit"){
        if(!route.visits)return null;
        const v=await first(db,"SELECT visit_date FROM site_visits WHERE visit_code=? AND project_id=?",row.reference,row.project);
        return v?{...output,message:base+"Site visit recorded\n"+v.visit_date+" · "+row.reference}:null;
      }
      if(!route.billing||!["invoice","payment"].includes(payload.event))return null;
      if(!row.reference.startsWith("pg:"))return null;
      row={...row,kind:payload.event,reference:row.reference.slice(3)};
    }else if(payload.type==="project-ledger"){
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
      // Captured by the D1 trigger in the same transaction as the ledger entry.
      // Never replace it with the balance at delivery time (including retries).
      const balanceCents=payload.balanceCents;
      if(!Number.isSafeInteger(balanceCents))return null;
      const correction=payload.correction===true;
      const taka=n=>(n<0?"-":"")+"৳"+Math.abs(n).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
      const clean=v=>String(v??"").replace(/[\r\n]+/g," ").trim();
      const src=clean(e.source).toLowerCase();
      const delivery=src==="supplier_delivery",fund=src==="supplier_advance_fund";
      const title=correction?"🔄 *Payment Update Correction | ":delivery?"📦 *Supplier Delivery | ":"💰 *Payment Update | ";
      const label=event==="cheque-cashed"?"Cheque Cashed":event==="cheque-on-hold"?"Cheque On Hold":delivery?"Delivery":fund?"Fund to Supplier":event==="expense"?"Expense":"Income";
      const date=new Date(e.entry_date+"T00:00:00Z");
      if(!Number.isFinite(date.getTime()))return null;
      const dateText=String(date.getUTCDate()).padStart(2,"0")+" "+date.toLocaleString("en-GB",{month:"short",timeZone:"UTC"})+" "+date.getUTCFullYear();
      const paidTo=clean(e.paid_to??e.supplier),receivedFrom=clean(e.received_from);
      const party=event==="expense"?paidTo:receivedFrom;
      const partyLabel=delivery?"Supplier":event==="expense"?"Paid To":"Received From";
      const message=[title+p.project_code+"*","",label+": "+taka(amount/100),"Date: "+dateText,
        correction?"Ledger Entry: "+clean(e.serial_no):null,clean(e.category)?"Category: "+clean(e.category):null,party?partyLabel+": "+party:null,
        fund&&paidTo?"Paid To: "+paidTo:null,clean(e.details)?"For: "+clean(e.details):null,
        "","*Balance after transaction: "+taka(balanceCents/100)+"*"].filter(v=>v!==null).join("\n").slice(0,4000);
      if(target.startsWith("jid:")){
        const route=await first(db,"SELECT title,members FROM wa_project_groups WHERE project=? AND finance=1 AND jid=?",row.project,target.slice(4));
        if(!route||!route.title?.trim())return null;
        output.groupTitle=route.title;
        output.groupMembers=route.members;
      }
      return {...output,groupTarget:target,message};
    }
  }
  if(row.kind!=="finance"&&!output.groupTarget){
    const route=await linkedGroup(db,row.project);
    if(route){
      if(row.kind!=="reminder"||!route.billing||!route.jid||route.target!=="jid:"+route.jid||route.target!==row.recipient)return null;
      Object.assign(output,{groupTarget:route.target,groupTitle:route.title,groupMembers:route.members});
    }else{
    const to=destination(p);
    if(!to||to!==phone(row.recipient))return null;
    output.to=to;
    }
  }
  if(row.kind==="reminder"){
    if(row.payload&&JSON.parse(row.payload).type==="book-ready"){
      const book=await readyOrder(db,row.project,row.reference);
      if(!book)return null;
      const outstanding=await due(db,row.project);
      return {...output,message:readyMessage(p.project_code,book,outstanding>0)};
    }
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
// Account monitoring does not authorize polling, claiming or sending jobs.
async function monitorRoster(db){
  const staff=await rows(db,"SELECT employee_code,phone_number FROM employees WHERE status='Active' ORDER BY employee_code LIMIT 501");
  if(staff.length>500)throw Error("Roster exceeds monitor limit");
  const numbers=staff.map(e=>phone(e.phone_number));
  return new Map(staff.flatMap((e,i)=>{
    const n=numbers[i];
    return /^EMP-\d{4,8}$/.test(e.employee_code)&&/^8801[3-9]\d{8}$/.test(n)&&numbers.indexOf(n)===numbers.lastIndexOf(n)?[[e.employee_code,n]]:[];
  }));
}
async function monitorAccounts(db,input){
  const roster=await monitorRoster(db);
  if(input.action==="monitorRoster")return {ids:[...roster.keys()]};
  if(!Array.isArray(input.items)||input.items.length>500)return {error:"Invalid observations"};
  const snapshot=[];
  for(const item of input.items){
    if(!roster.has(item?.id))continue;
    const state=item.state==="open"?(item.phone===roster.get(item.id)?"connected":"mismatch"):
      ["reconnecting","disconnected","never_connected","unknown"].includes(item.state)?item.state:"unknown";
    snapshot.push({id:item.id,state});
  }
  if(snapshot.length)await run(db,`INSERT INTO wa_account_health(sender,state,seen,last_connected)
    SELECT json_extract(value,'$.id'),json_extract(value,'$.state'),unixepoch(),
      CASE WHEN json_extract(value,'$.state')='connected' THEN unixepoch() END
    FROM json_each(?) WHERE 1
    ON CONFLICT(sender) DO UPDATE SET
      state=CASE WHEN excluded.state='never_connected' AND wa_account_health.last_connected IS NOT NULL
       THEN 'disconnected' ELSE excluded.state END,
      seen=excluded.seen,last_connected=coalesce(excluded.last_connected,wa_account_health.last_connected)`,JSON.stringify(snapshot));
  return {checked:snapshot.length};
}

export async function bot(db,input){
  if(input.action==="monitorRoster"||input.action==="monitorReport")return monitorAccounts(db,input);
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
    const row=await first(db,"UPDATE wa_outbox SET status='reserved',claim=lower(hex(randomblob(16))),attempts=attempts+1,changed=unixepoch() WHERE id=(SELECT id FROM wa_outbox WHERE status='pending' AND next_try<=unixepoch() AND (kind='visit')=? AND (? IS NOT 0 OR kind NOT IN ('finance','visit') OR (kind='finance' AND CASE WHEN json_valid(payload) THEN json_extract(payload,'$.type') IN ('project-ledger','project-update') ELSE 0 END)) AND (SELECT enabled FROM wa_controls WHERE singleton=1)=1 ORDER BY created,rowid LIMIT 1) AND status='pending' RETURNING *",+site,groupOK);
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
const botEndpoint="https://landview-whatsapp-bot.onrender.com/";
export async function wake(){
  const r=await fetch(botEndpoint,{redirect:"manual",signal:AbortSignal.timeout(25000)});
  await r.body?.cancel();
}
export async function checkBot(db,scheduledTime,request=fetch){
  const start=Date.now();
  let status=0,healthy=false;
  try{
    const r=await request(botEndpoint,{method:"GET",redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(90000)});
    status=r.status;
    const body=await r.json();
    healthy=r.ok&&body?.ok===true&&body.service==="land-view-whatsapp";
  }catch{ /* Record failed checks without logging response bodies or credentials. */ }
  await run(db,`INSERT INTO wa_service_health(singleton,scheduled_at,checked_at,http_status,healthy,elapsed_ms)
    VALUES(1,?,unixepoch(),?,?,?) ON CONFLICT(singleton) DO UPDATE SET scheduled_at=excluded.scheduled_at,
    checked_at=excluded.checked_at,http_status=excluded.http_status,healthy=excluded.healthy,elapsed_ms=excluded.elapsed_ms
    WHERE excluded.scheduled_at>=wa_service_health.scheduled_at`,Math.floor(scheduledTime/1000),status,+healthy,Date.now()-start);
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
    // Probe once per cron tick, independently of the queue and its recovery.
    ctx.waitUntil(checkBot(env.DB,event.scheduledTime));
    await recover(env.DB);
  }
};
