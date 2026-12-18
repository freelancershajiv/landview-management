// A dedicated signed server endpoint. No browser receives a signing key.
import {authAction,throttle,tokenHash,newToken} from "../migration-staging/auth-worker.mjs";
import {compileRead,convertRows,readInvoiceSnapshot} from "../migration-staging/worker.mjs";
import {readPaymentContext,planPaymentAllocations,buildPaymentTransaction} from "../migration-staging/payment-engine.mjs";
import {loadReceiptDocument,loadInvoiceDocument} from "../migration-staging/billing-documents.mjs";
import {buildBillEdit,issuedBillEditContext} from "../migration-staging/bill-editor.mjs";
import {buildRelief} from "../migration-staging/relief-engine.mjs";
import {loadReceivableAuthority} from "../migration-staging/receivable-authority.mjs";
import {decimal,paisa} from "../migration-staging/financial-planner.mjs";
import {editDirectory,readDirectory,submitEnquiry} from "./directory.mjs";
import {issueDueBill,loadDueBill,validateDuePayment,linkDuePayment,dueMatchesCurrent,projectContext,dueReceiptReference} from "./due-bills.mjs";
import {lifecycle,saveLifecycle} from "./billing-lifecycle.mjs";
import {reconciliationSnapshot,reconcile} from "./reconciliation.mjs";
const encoder=new TextEncoder();
const bin=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
const uuid=s=>typeof s==="string"&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
const ok=data=>Response.json({success:true,data},{headers:{"Cache-Control":"no-store"}});
const fail=(status,error)=>Response.json({success:false,error},{status,headers:{"Cache-Control":"no-store"}});
const safeFields=(value,keys)=>Object.fromEntries(keys.map(k=>[k,value[k]]));
export async function signed(request,body,key,mode,now){
 const stamp=request.headers.get("x-lv-time"),nonce=request.headers.get("x-lv-id"),sig=request.headers.get("x-lv-signature");
 if(!/^[0-9a-f]{64}$/.test(key)||!/^\d{10}$/.test(stamp)||Math.abs(now-Number(stamp))>45||!/^[0-9a-f]{32}$/.test(nonce)||!/^[0-9a-f]{64}$/.test(sig))return false;
 const imported=await crypto.subtle.importKey("raw",bin(key),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
 return crypto.subtle.verify("HMAC",imported,bin(sig),encoder.encode(["landview-d1/v1",mode,stamp,nonce,"POST","/ledger",await tokenHash(body)].join("\n")));
}
export function adapter(db){
 return async request=>{
  const stmt=({sql,params=[]})=>db.prepare(sql).bind(...params);
  const rows=request.batch?await db.batch(request.batch.map(stmt)):[await stmt(request).all()];
  if(rows.some(r=>!r.success)||rows.length!==(request.batch?.length??1))throw Error("D1 unavailable.");
  return rows;
 };
}
const phone=s=>{
 const p=String(s||"").replace(/[ ()+-]/g,"").replace(/^880/,"0");
 return /^01[3-9]\d{8}$/.test(p)?p:"";
};
async function clientLogin(input,env,now){
 const code=String(input.projectId||"").trim().toUpperCase(),mobile=phone(input.mobile);
 if(!/^LV-\d{1,10}$/.test(code)||!mobile)return fail(401,"Check your file ID and mobile number.");
 if(!await throttle(env.AUTH_DB,"project:"+code,now,7)||!await throttle(env.AUTH_DB,"project-login",now,150))return fail(429,"Please try later.");
 const p=await env.DB.prepare("SELECT id,phone_number_snapshot,project_code FROM projects WHERE project_code=?").bind(code).first();
 if(!p||mobile!==phone(p.phone_number_snapshot))return fail(401,"Check your file ID and mobile number.");
 const accessToken=newToken("lvcc_");
 await env.AUTH_DB.prepare("INSERT INTO client_access VALUES(?,?,?,?)").bind(await tokenHash(accessToken),p.id,await tokenHash(accessToken+mobile),now+1800).run();
 return ok({accessToken,expiresIn:1800,user:{role:"client",name:code}});
}
async function identify(token,env,now){
 if(/^lvcc_[0-9a-f]{64}$/.test(token)){
  const a=await env.AUTH_DB.prepare("SELECT project_id,phone_hash FROM client_access WHERE token_hash=? AND expires_at>?").bind(await tokenHash(token),now).first();
  if(!a)return null;
  const p=await env.DB.prepare("SELECT phone_number_snapshot,project_code FROM projects WHERE id=?").bind(a.project_id).first();
  return p&&await tokenHash(token+phone(p.phone_number_snapshot))===a.phone_hash?{role:"client",name:p.project_code,projectId:a.project_id}:null;
 }
 const resp=await authAction({action:"getUser",accessToken:token},env.AUTH_DB,now);
 if(!resp.ok)return null;
 const verified=(await resp.json()).data.user;
 if(verified.role==="admin")return {...verified,finance:true,edit:true};
 if(verified.role==="client")return null;
 const perms=(await env.DB.prepare("SELECT permission,status FROM app_permissions WHERE user_key=? AND permission IN ('finance.view','finance.edit') ORDER BY created_at").bind(verified.userId).all()).results;
 const map=Object.fromEntries(perms.map(r=>[r.permission,String(r.status).toLowerCase()==="active"]));
 const finance=map["finance.view"]??(verified.role==="manager");
 return {...verified,finance,edit:false};
}
// Only explicit references to the authenticated owner are eligible. Never match by name.
async function myCertificates(actor,db){
 const fields="c.certificate_code AS certificateId,c.type,c.category,c.subject,c.reference,c.status,c.issued_at AS issuedAt,CASE WHEN length(c.verification_token)>0 THEN 1 ELSE 0 END AS signed";
 let statement;
 if(actor.role==="client"&&actor.projectId){
  statement=db.prepare("SELECT "+fields+" FROM certificates c JOIN projects p ON upper(trim(c.reference))=upper(p.project_code) WHERE p.id=? AND lower(c.type) IN ('project','building') AND c.deleted_at IS NULL ORDER BY c.issued_at DESC,c.certificate_code LIMIT 501").bind(actor.projectId);
 }else if(["employee","manager","admin"].includes(actor.role)&&/^EMP-\d{1,12}$/i.test(actor.employeeId||"")){
  statement=db.prepare("SELECT "+fields+" FROM certificates c JOIN employees e ON upper(trim(c.reference))=upper(e.employee_code) WHERE e.employee_code=? AND e.status='Active' AND lower(c.type)='employee' AND c.deleted_at IS NULL ORDER BY c.issued_at DESC,c.certificate_code LIMIT 501").bind(actor.employeeId);
 }else return {certificates:[]};
 const result=await statement.all();
 if(!result.success||result.results.length>500)throw Error("Incomplete certificate list.");
 return {certificates:result.results};
}
async function portal(actor,db){
 if(actor.role==="employee"||actor.role==="manager"){
  const assigned=await db.prepare("SELECT p.project_code,p.project_name,p.lifecycle_phase FROM projects p JOIN project_employees a ON p.id=a.project_id JOIN employees e ON e.id=a.employee_id WHERE a.active=1 AND e.employee_code=? AND e.status='Active' ORDER BY p.project_code").bind(actor.employeeId).all();
  return {assigned:assigned.results};
 }
 if(actor.role!=="client"||!actor.projectId)throw Error("Client session required.");
 const p=await db.prepare("SELECT id,project_code,project_name,lifecycle_phase FROM projects WHERE id=?").bind(actor.projectId).first();
 const a=await loadReceivableAuthority({projectId:p.id},async(t,o)=>{
  const q=compileRead({action:"selectRows",table:t,...o,limit:5000});
  const r=await db.prepare(q.sql).bind(...q.params).all();
  if(!r.success||r.results.length>=5000)throw Error("Incomplete project.");
  return convertRows(t,r.results);
 });
 if(!a.complete)throw Error("Cannot load project.");
 const receipts=await db.prepare("SELECT r.receipt_code,r.payment_date,r.amount,r.receipt_path FROM payment_receipts r JOIN payments p ON p.id=r.payment_id AND p.project_id=r.project_id WHERE r.project_id=? AND r.voided_at IS NULL AND lower(r.status)='issued' AND p.receipt_url=r.receipt_path ORDER BY r.payment_date DESC").bind(p.id).all();
 return {project:p.project_code,name:p.project_name,stage:p.lifecycle_phase,due:a.projects.get(p.id)?.totalDue??0,
  invoices:a.invoices.filter(i=>i.projectId===p.id&&!['void','cancelled','draft'].includes(String(i.row?.status).toLowerCase())).map(i=>({code:i.row?.invoice_code||i.billCode,date:i.row?.issue_date,amount:i.amount})),
  receipts:receipts.results.map(r=>({...r,receipt_path:/^\/verify\/receipt\/[a-z0-9]{32,64}$/i.test(r.receipt_path)?r.receipt_path:null}))};
}
function detail(ctx){
 const dueDates=new Map(ctx.data.invoices.map(i=>[i.bill_code,i.due_date??""]));
 const s=ctx.authority.projects.get(ctx.project.id);
 const recentServices=[],seen=new Set();
 for(const b of [...ctx.data.bills].sort((a,b)=>String(b.bill_date||"").localeCompare(String(a.bill_date||""))||String(b.updated_at||"").localeCompare(String(a.updated_at||"")))){
  if(b.project_id!==ctx.project.id||String(b.status).toLowerCase()!=="issued")continue;
  const category=b.billing_category,service=String(b.description||"").replace(/^\[[^\]]+\]\s*/,"").trim();
  if(!["Engineering Bill","Other Services Bill","Supervision Bill"].includes(category)||!service||seen.has(category+"|"+service))continue;
  try{if(paisa(b.unit_price)<=0n||paisa(b.quantity)<=0n)continue;}catch{continue;}
  seen.add(category+"|"+service);recentServices.push({category,service,rate:decimal(paisa(b.unit_price)),quantity:decimal(paisa(b.quantity))});if(recentServices.length>=36)break;
 }
 return {revision:ctx.revision,recentServices,collectible:{engineering:s?.engineeringDue??0,supervision:s?.supervisionDue??0,other:s?.otherDue??0},writeoffs:s?.writeoffByCategory??{engineering:0,supervision:0,other:0},
 bills:ctx.authority.bills.filter(b=>!b.settled&&b.dueBeforeRelief>0.009).map(b=>({billId:b.billId,billCode:b.billCode,category:b.category,service:b.row.description,due:b.dueBeforeRelief})),
 drafts:ctx.data.bills.filter(b=>String(b.status).toLowerCase()==="draft").map(b=>({billId:b.id,billCode:b.bill_code,updatedAt:b.updated_at,category:b.billing_category,service:b.description,unitPrice:b.unit_price,quantity:b.quantity,discount:b.discount,date:b.bill_date,dueDate:dueDates.get(b.bill_code)||"",notes:b.notes})),
 issuedBills:ctx.data.bills.filter(b=>b.project_id===ctx.project.id&&String(b.status).toLowerCase()==="issued").map(b=>({billId:b.id,billCode:b.bill_code,updatedAt:b.updated_at,category:b.billing_category,service:b.description,unitPrice:b.unit_price,quantity:b.quantity,discount:b.discount,date:b.bill_date,dueDate:dueDates.get(b.bill_code)||"",notes:b.notes,net:b.net_amount,editable:!!issuedBillEditContext(ctx,b)}))};
}
// A batch issues separate service bills/invoices in one D1 transaction. The original
// per-service guards and audit records are preserved, with one outer replay key.
export async function buildServiceBatch(p,ctx,actor){
 if(p.kind!=="create"||!Array.isArray(p.nextItems)||p.nextItems.length<2||p.nextItems.length>12||p.next!==undefined)throw Error("Invalid bill batch.");
 const entries=p.nextItems;
 const category=entries[0]?.category,status=entries[0]?.status,date=entries[0]?.date;
 if(entries.some(n=>!n||n.category!==category||n.status!==status||n.date!==date))throw Error("Invalid bill batch: use one category, date and status.");
 if(entries.some(n=>typeof n.service!=="string"||!n.service.trim()))throw Error("Invalid service.");
 const distinct=new Set();
 for(const n of entries){
  const key=JSON.stringify([n.service.trim().normalize("NFC").toLowerCase(),decimal(paisa(n.unitPrice)),decimal(paisa(n.quantity)),decimal(paisa(n.discount??"0"))]);
  if(distinct.has(key))throw Error("Duplicate service line. Combine identical services into one quantity.");
  distinct.add(key);
 }
 const plans=[];
 for(const next of entries)plans.push(await buildBillEdit({...p,next,submissionKey:crypto.randomUUID()},ctx,actor));
 // The initial revision guard must run once, before any write. Each child guard
 // also checks its own event key; generated keys are unique and enforced by SQL.
 const starts=plans.map(x=>x.statements[0]);
 const statements=[...starts,...plans.flatMap(x=>x.statements.slice(1))];
 const results=plans.map(x=>x.result);
 return {statements,result:{kind:"create",status:results.some(x=>x.status==="ISSUED")?"ISSUED":results.every(x=>x.status==="DRAFT")?"DRAFT":"ADJUSTED",net:decimal(results.reduce((sum,x)=>sum+paisa(x.net),0n)),bills:results,count:results.length}};
}
export async function transact(q,kind,p,actor,rollback=false){
 if(actor.role!=="admin"||!actor.userId||!uuid(p.submissionKey))throw Error("Invalid request.");
 const digest=await tokenHash(JSON.stringify([kind,p,actor.userId]));
 const previous=async()=>{
  const [r]=await q({sql:"SELECT fingerprint,result FROM billing_commands WHERE submission_key=?",params:[p.submissionKey]});
  const x=r.results[0];if(!x)return null;
  if(x.fingerprint!==digest)throw Error("Submission key already used.");
  return {...JSON.parse(x.result),replayed:true};
 };
 const existing=await previous();if(existing)return existing;
 const ctx=await readPaymentContext(q,p.projectId,p.accountId);
 if(p.revision!==ctx.revision)throw Error("Refresh project balances.");
 let result,statements;
 if(kind==="billingSubmit"){
  const due=await validateDuePayment(q,p,ctx);
  const {statements:batch,key,fingerprint,...data}=await buildPaymentTransaction(p,ctx,actor);
  if(due)batch.push(...linkDuePayment(due,data.paymentId));
  result=data;statements=batch;
 }else if(kind==="reliefSubmit"||kind==="billSubmit"){
  ({statements,result}=await (kind==="billSubmit"?(p.nextItems!==undefined?buildServiceBatch:buildBillEdit):buildRelief)(p,ctx,actor));
 }else throw Error("Unknown transaction.");
 result={...result,saved:true};
 statements.push({sql:"INSERT INTO billing_commands VALUES(?,?,?,?,?)",params:[p.submissionKey,actor.userId,digest,JSON.stringify(result),new Date().toISOString()]});
 if(rollback)statements.push({sql:"INSERT INTO migration_rehearsal_guard VALUES('rollback',1)"});
 try{await q({batch:statements})}catch(e){
  if(rollback&&String(e).includes("LANDVIEW_REHEARSAL_INTENTIONAL_ROLLBACK"))return {rolledBack:true};
  if(!rollback){const replay=await previous();if(replay)return replay;}
  throw e;
 }
 if(rollback)throw Error("Rollback failed.");
 return result;
}
async function publicRead(env,input,preview){
 const {table,filters={},select}=input,db=env.DB;
 const first=async(sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
 if(table==="website_content_settings"){
  const rows=await first("SELECT content,updated_at FROM website_content_settings ORDER BY updated_at DESC LIMIT 1");
  return rows.map(r=>({content:JSON.parse(r.content),updated_at:r.updated_at}));
 }
 if(table==="website_testimonials")return first("SELECT id,client_name,client_role,project_code,location,service_label,quote,featured,display_order,created_at FROM website_testimonials WHERE published=1 ORDER BY featured DESC,display_order ASC,created_at DESC LIMIT 100");
 if(table==="compliance_public_credentials"){
  if(select==="public_image"&&uuid(filters.id))return first("SELECT public_image FROM compliance_public_credentials WHERE id=?",filters.id);
  return first("SELECT id,title,title_bn,authority,authority_bn,category,registration_number,issued_on,expires_on,verification_url,has_public_image FROM compliance_public_credentials ORDER BY title");
 }
 if(table==="certificates"&&!preview&&typeof filters.certificate_code==="string")return first("SELECT * FROM certificates WHERE certificate_code=? LIMIT 1",filters.certificate_code);
 // Preview service keys never grant private project, financial or account access.
 const publicProjects=table==="projects"&&filters.public_display===true;
 const publicTeam=table==="employees"&&filters.public_display===true&&filters.status==="Active";
 if(preview&&!publicProjects&&!publicTeam)throw Error("Private data disabled.");
 if(!["projects","employees","bills","invoices","payments","invoice_items","billing_adjustments","billing_writeoff_log","payment_invoice_allocations","payment_receipts"].includes(table))throw Error("Unsupported table.");
 if(publicProjects)input.select="approval_stage_status,completion_year,cover_image_url,design_stage_status,district,division,floors,gallery_images,lifecycle_phase,local_body_name,local_body_type,location,location_tag,number_of_stories_text,plot_area,project_area_text,project_category,project_code,project_name,project_type,public_description,public_project_title,public_services,road_holding,site_latitude,site_longitude,supervision_stage_status,upazila_thana,village_area,ward_no,website_featured,website_featured_order,public_display_order,public_map_enabled,public_map_latitude,public_map_longitude,public_map_precision";
 if(publicTeam)input.select="department,designation,display_order,linkedin_url,name,photo_url,public_bio,public_title";
 const lim=Number(input.limit||1000);
 const q=compileRead({...input,limit:Math.min(lim,5000),action:"selectRows"});
 const data=await first(q.sql,...q.params);
 if(lim>5000&&data.length>=5000)throw Error("Read too large.");
 return convertRows(table,data);
}
async function health(env){
 const snap=await readInvoiceSnapshot({INTEGRATION_DB:env.DB},true);
 const a=await loadReceivableAuthority({},async t=>snap[t]);
 const auth=await env.AUTH_DB.prepare("SELECT COUNT(*) n FROM auth_credentials WHERE active=1 AND confirmed=1 AND role='admin' AND must_change_password=0").first();
 const state=await env.DB.prepare("SELECT revision,(SELECT count(*) FROM migration_rehearsal_guard) guards FROM billing_data_revision WHERE id=1").first();
 const good=a.complete&&auth.n>0&&state?.guards===0&&snap.projects.length>=154&&snap.invoices.length>=931&&snap.payments.length>=432;
 if(!good)throw Error("Readiness checks failed.");
 return {ok:true,storage:"cloudflare-d1",mode:env.MODE,revision:state.revision,counts:Object.fromEntries(Object.entries(snap).map(([k,v])=>[k,v.length])),totals:a.totals};
}
// Exact, read-only audit scope. Never publish audit actor/reason through QR.
export async function readBillHistory(q,p){
 if(!p||typeof p.project!=="string"||!/^LV-\d{1,10}$/.test(p.project)||typeof p.billCode!=="string"||!p.billCode||p.billCode.length>150)throw Error("Invalid bill reference.");
 const [bill]=await q({sql:"SELECT b.project_id FROM bills b JOIN projects p ON p.id=b.project_id WHERE p.project_code=? AND b.bill_code=? LIMIT 2",params:[p.project,p.billCode]});
 if(bill.results.length!==1)throw Error("Bill unavailable.");
 const [result]=await q({sql:"SELECT id,created_at,actor,amount,details FROM billing_events WHERE project_id=? AND event_type='cloudflare_bill_edit' AND CASE WHEN json_valid(details) THEN json_extract(details,'$.result.billCode') END=? ORDER BY created_at DESC,id DESC LIMIT 501",params:[bill.results[0].project_id,p.billCode]});
 if(result.results.length>500)throw Error("Audit trail exceeds the safe display limit.");
 const entries=result.results.map(r=>{
  const d=JSON.parse(r.details);
  return {id:String(r.id),at:String(r.created_at),actor:String(r.actor??""),kind:String(d.result?.kind??"revision"),reason:String(d.reason??""),before:d.before?decimal(paisa(d.before.net_amount??"0")):null,after:decimal(paisa(d.result?.net??r.amount)),dueDateBefore:d.invoiceBefore?.due_date??null,dueDateAfter:Object.hasOwn(d.after??{},"dueDate")?d.after.dueDate:d.invoiceBefore?.due_date??null};
 });
 return {entries};
}
export async function dispatch(env,input,preview,now){
 const {action,accessToken,payment:p}=input,db=env.DB,q=adapter(db);
 if(action==="status")return ok(await health(env));
 if(action==="read")return ok(await publicRead(env,input.read,preview));
 if(preview)return fail(403,"Preview access is limited to public information.");
 if(action==="dueBillReceiptReference"){
  if(typeof p?.token!=="string"||!/^(?:[a-zA-Z0-9]{32}|[a-f0-9]{64})$/.test(p.token))return fail(400,"Invalid receipt.");
  const doc=await loadReceiptDocument(q,{token:p.token});
  if(!doc)return fail(404,"Receipt unavailable.");
  const dueBillReference=await dueReceiptReference(q,doc.receiptId);
  return ok({reference:dueBillReference});
 }
 if(action==="dueBillVerify"){
  const doc=await loadDueBill(q,{id:p.id});
  if(!doc)return fail(404,"Due Bill unavailable.");
  const current=!doc.superseded&&dueMatchesCurrent(doc,await projectContext(q,doc.projectCode));
  const {projectId,lines,...publicDoc}=doc;
  return ok({...publicDoc,current,lines:lines.map(({billId,...l})=>l)});
 }
 if(action==="enquiry"&&env.MODE==="live")return ok(await submitEnquiry(db,input.lead));
 if(action==="clientLogin")return clientLogin(input,env,now);
 if(action==="logout"&&/^lvcc_[a-f0-9]{64}$/.test(accessToken)){
  await env.AUTH_DB.prepare("DELETE FROM client_access WHERE token_hash=?").bind(await tokenHash(accessToken)).run();
  return ok({loggedOut:true});
 }
 if(["signIn","logout","refresh","changePassword"].includes(action)){
  if(action==="changePassword"&&env.MODE!=="live")return fail(409,"Migration in progress.");
  if(action==="signIn"||action==="changePassword"){
   const c=await env.AUTH_DB.prepare("SELECT role FROM auth_credentials WHERE normalized_username=?").bind(String(input.userId??"").trim().toLowerCase()).first();
   if(c?.role==="client")return fail(401,"Use file ID and mobile number for client access.");
  }
  return authAction(input,env.AUTH_DB,now);
 }
 const actor=await identify(accessToken,env,now);
 if(!actor)return fail(401,"Please sign in again.");
 if(action==="getUser")return ok({user:actor,authenticated:true});
 if(action==="portal")return ok(await portal(actor,db));
 if(action==="myCertificates")return ok(await myCertificates(actor,db));
 if(!actor.finance)return fail(403,"Billing access required.");
 if(action==="snapshot")return ok(await readInvoiceSnapshot({INTEGRATION_DB:db},true));
 if(action==="reconciliationSnapshot"){
  if(!["admin","manager"].includes(actor.role))return fail(403,"Administrator or manager required.");
  return ok({...await reconciliationSnapshot(q),canReview:actor.role==="admin"&&actor.edit===true});
 }
 if(action==="billingLifecycle"){
  if(!["admin","manager"].includes(actor.role))return fail(403,"Administrator or manager required.");
  return ok(await lifecycle(q,p,actor));
 }
 if(action==="billHistory"){
  if(!["admin","manager"].includes(actor.role))return fail(403,"Administrator or manager required.");
  return ok(await readBillHistory(q,p));
 }
 if(action==="dueBillDocument"){
  if(!["admin","manager"].includes(actor.role))return fail(403,"Administrator or manager required.");
  const doc=await loadDueBill(q,{id:p.id});
  if(!doc)return fail(404,"Due Bill unavailable.");
  return ok({...doc,current:!doc.superseded&&dueMatchesCurrent(doc,await projectContext(q,doc.projectCode))});
 }
 if(action==="billingDocument"){
  if(actor.role!=="admin"&&actor.role!=="manager")return fail(403,"Administrator or manager required.");
  const reader={...actor,canReadBillingDocument:true};
  if(p.kind==="receipt"){
   const doc=await loadReceiptDocument(q,{id:p.id,actor:reader});
   if(!doc)return fail(404,"Receipt unavailable.");
   const dueBillReference=await dueReceiptReference(q,doc.receiptId);
   return ok({...doc,dueBillReference});
  }
  if(p.kind==="invoice")return ok(await loadInvoiceDocument(q,p.id,reader));
  return fail(400,"Unknown document.");
 }
 if(actor.role!=="admin"||!actor.edit)return fail(403,"Administrator access required.");
 if(action==="directory")return ok(await readDirectory(db));
 if(env.MODE!=="live")return fail(503,"Editing is paused for migration.");
 if(action==="billingLifecycleSave")return ok(await saveLifecycle(q,p,actor));
 if(action==="reconciliationReview")return ok(await reconcile(q,p,actor));
 if(action==="editDirectory")return ok(await editDirectory(db,p,actor));
 if(action==="serviceLibrarySave"){
  const {category,name,unit,default_rate,active,sort_order}=p||{};
  if(!["Engineering Bill","Other Services Bill","Supervision Bill"].includes(category)||typeof name!=="string"||!name.trim()||name!==name.trim()||name.length>250||typeof unit!=="string"||!unit.trim()||unit.length>80||typeof default_rate!=="string"||default_rate.length>18||default_rate!==""&&(!/^\d{1,12}(?:\.\d{1,2})?$/.test(default_rate)||paisa(default_rate)<=0n)||![0,1].includes(active)||!Number.isInteger(sort_order)||sort_order<0||sort_order>10000)throw Error("Invalid service library entry.");
  await q({batch:[{sql:"INSERT INTO billing_service_library(category,name,unit,default_rate,active,sort_order,updated_at,updated_by) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(category,name) DO UPDATE SET unit=excluded.unit,default_rate=excluded.default_rate,active=excluded.active,sort_order=excluded.sort_order,updated_at=excluded.updated_at,updated_by=excluded.updated_by",params:[category,name,unit.trim(),default_rate===""?"":decimal(paisa(default_rate)),active,sort_order,new Date().toISOString(),actor.userId]}]});
  const [library]=await q({sql:"SELECT category,name,unit,default_rate,active,sort_order FROM billing_service_library ORDER BY category,sort_order,name LIMIT 501"});
  if(library.results.length>500)throw Error("Service library too large.");
  return ok({library:library.results});
 }
 if(action==="dueBillIssue")return ok(await issueDueBill(q,p.project,actor));
 if(action==="dueBillActive"){
  const ctx=await projectContext(q,p.project);
  const doc=await loadDueBill(q,{projectId:ctx.project.id});
  return ok(doc?{...doc,current:dueMatchesCurrent(doc,ctx)}:null);
 }
 if(action==="billingOptions"){
  const [projects,accounts,library]=await q({batch:[{sql:"SELECT id,project_code,project_name,project_area_text FROM projects ORDER BY project_code LIMIT 5001"},{sql:"SELECT id,account_code,account_name FROM accounts WHERE status='Active' AND currency='BDT' ORDER BY account_name LIMIT 101"},{sql:"SELECT category,name,unit,default_rate,active,sort_order FROM billing_service_library ORDER BY category,sort_order,name LIMIT 501"}]});
  if(projects.results.length>5000||accounts.results.length>100||library.results.length>500)throw Error("Oversized list.");
  return ok({projects:projects.results,accounts:accounts.results,mode:"live",serviceBatch:true,library:library.results});
 }
 if(["billingQuote","reliefQuote","reliefOptions"].includes(action)){
  const ctx=await readPaymentContext(q,p.projectId,p.accountId);
  if(action==="reliefOptions"){
   const doc=await loadDueBill(q,{projectId:ctx.project.id});
   return ok({...detail(ctx),dueBill:doc?{id:doc.id,reference:doc.reference,remaining:doc.remaining,current:dueMatchesCurrent(doc,ctx)}:null});
  }
  if(action==="reliefQuote"){const r=await buildRelief(p,ctx,actor);return ok({...r.result,revision:ctx.revision});}
  await validateDuePayment(q,p,ctx);
  const plan=planPaymentAllocations(p,ctx);
  return ok({revision:ctx.revision,amount:decimal(plan.total),allocated:decimal(plan.allocated),unallocated:decimal(plan.unallocated),collectible:decimal(plan.cap),lines:plan.chosen.map(l=>({billId:l.bill.id,billCode:l.bill.bill_code,invoiceCode:l.invoice.invoice_code,service:l.item.service_name,amount:decimal(l.take)}))});
 }
 if(["billingSubmit","billSubmit","reliefSubmit"].includes(action))return ok(await transact(q,action,p,actor));
 return fail(400,"Unsupported operation.");
}
async function serve(req,env,ctx){
 const url=new URL(req.url);
 if(req.method!=="POST"||url.pathname!=="/ledger"||url.search)return fail(404,"Not found.");
 const now=Math.floor(Date.now()/1000),mode=req.headers.get("x-lv-scope");
 if(!["live","check"].includes(mode)||Number(req.headers.get("content-length")||0)>65536)return fail(400,"Invalid request.");
 const body=await req.text(),preview=mode==="check";
 if(body.length>65536||!await signed(req,body,preview?env.CHECK_KEY:env.SERVICE_KEY,mode,now))return fail(401,"Unauthorized.");
 const nonce=req.headers.get("x-lv-id");
 const row=await env.AUTH_DB.prepare("INSERT INTO auth_request_nonces VALUES(?,?) ON CONFLICT DO NOTHING RETURNING nonce").bind(nonce,now+100).first();
 if(!row)return fail(401,"Unauthorized.");
 if(Math.random()<0.08)ctx.waitUntil(env.AUTH_DB.batch(["DELETE FROM auth_request_nonces WHERE expires_at<?","DELETE FROM client_access WHERE expires_at<?","DELETE FROM auth_sessions WHERE refresh_expires_at<?","DELETE FROM auth_login_throttle WHERE window_started_at<?"].map((s,i)=>env.AUTH_DB.prepare(s).bind(i===3?now-1800:now))));
 const input=JSON.parse(body);
 try{return await dispatch(env,input,preview,now);}
 catch(e){
  if(["billingSubmit","billSubmit","reliefSubmit","editDirectory","billingQuote","reliefQuote","serviceLibrarySave","dueBillIssue","dueBillActive","reconciliationReview","billingLifecycleSave","billingLifecycle"].includes(input?.action)){
   const msg=String(e?.message??"");
   const safe=/^(Only unpaid drafts|Outstanding advances|Payment exceeds|Payment schedule exceeds|Discount exceeds|Write-off exceeds|Recovery exceeds|Selected bill|Refresh project|Refresh reconciliation|No safe transaction|Invalid reconciliation|Submission key|Draft changed|Revision reason|Invalid (bill|payment|rate|date|service|mobile|project)|Reason and note|Project code|Required field|Project has changed)/.test(msg);
   return fail(409,safe?msg.slice(0,175):"Unable to confirm this change. Check the current balances and details before retrying.");
  }
  return fail(503,"Data service unavailable.");
 }
}
export default {async fetch(req,env,ctx){try{return await serve(req,env,ctx);}catch{return fail(503,"Data service unavailable.");}}};
