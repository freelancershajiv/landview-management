import {schema} from "./management-schema.mjs";
import {clientSiteVisitDelivery} from "./site-visit-client-delivery.mjs";
import {siteVisitQueue} from "./site-visit-queue.mjs";
import {siteVisitAnalytics} from "./site-visit-analytics.mjs";
import {siteVisitSchedule} from "./site-visit-schedule.mjs";
import {siteVisitDelivery} from "./site-visit-delivery.mjs";
import {employeeSiteVisitQuery} from "./employee-site-visits.mjs";
import {ProposalTransactionError,previewProposalConversion,convertProposal,saveProposalTransaction,proposalStatusTransaction,updateProposalDiscounts} from "./proposal-transaction.mjs";

// Only signed, same-service calls with a current management session reach these queries.
// Payments, invoices, allocations and receipts remain exclusive to the transactional ledger.
const pm = new Set([
  "project_management_ledger","project_management_summary","project_supplier_accounts",
  "project_contractor_contracts","project_contractor_bills","project_contractor_progress_updates",
  "project_supplier_delivery_archive"
]);
const editable = new Set([...pm,"projects","project_employees","project_lifecycle_transitions",
  "project_service_workflows","project_service_documents","project_reference_images","clients",
  "prospective_clients","proposals","proposal_items","proposal_activity","quotations","drawing_submissions",
  "employees","design_book_register","client_document_register","documents","app_permissions",
  "tasks","leave_requests","attendance","approvals","website_leads","organization_alerts"]);
const requireValid = test => { if (!test) throw Error("Invalid operation"); };
const sqlName = key => '"' + key + '"';
const bind = (meta,k,v) => {
  if(v===null)return null;
  if(meta.bool.includes(k)){
    requireValid([0,1,"0","1",true,false,"true","false"].includes(v));
    return [1,"1",true,"true"].includes(v)?1:0;
  }
  if(meta.json.includes(k))return typeof v==="string"?v:JSON.stringify(v);
  requireValid(typeof v==="string"||typeof v==="number"&&Number.isFinite(v));
  return v;
};
const project = (meta,rows) => rows.map(row=>{
  for(const k of meta.bool)if(row[k]!=null)row[k]=Number(row[k])===1;
  for(const k of meta.json)if(typeof row[k]==="string")row[k]=JSON.parse(row[k]);
  return row;
});
const defaults = (meta,row) => {
  const now=new Date().toISOString();
  const result={...row};
  for(const [k,v] of Object.entries(meta.defaults))if(result[k]===undefined)
    result[k]=v==="$uuid"?crypto.randomUUID():v==="$day"?now.slice(0,10):v==="$now"?now:v;
  return result;
};
// The income editor writes the cheque selector as the first line of memo.
// Persist the structured status in the same statement, including on safe edits.
// A free-text note or partial update must never release a held cheque.
function syncChequeSelection(row){
  if(String(row.category??"").trim().toLowerCase()!=="cheque" ||
     !(Number(row.debit)>0) || Number(row.credit??0)!==0) return;
  const marker=String(row.memo??"").split(/\r?\n/,1)[0].trim();
  const match=/^CHEQUE_STATUS:(ON_HOLD|CASHED)$/i.exec(marker);
  if(!match)return;
  const status=match[1].toLowerCase();
  requireValid(row.cheque_status==null || row.cheque_status===status);
  row.cheque_status=status;
  row.payment_method="cheque";
}

export function compile(q,role){
  const {table,action}=q;
  requireValid(["admin","manager"].includes(role)&&typeof table==="string"&&Object.hasOwn(schema,table));
  const meta=schema[table],keys=new Set(meta.cols.split(","));
  const field=k=>{requireValid(typeof k==="string"&&keys.has(k));return sqlName(k);};
  const name=sqlName(table==="transactions"?"management_transactions":table);
  const args=[],conditions=[];
  for(const [k,v] of Object.entries(q.filters||{})){
    if(v===null)conditions.push(field(k)+" IS NULL");
    else {conditions.push(field(k)+" = ?");args.push(bind(meta,k,v));}
  }
  for(const [k,values] of Object.entries(q.inFilters||{})){
    requireValid(Array.isArray(values)&&values.length<=10000);
    conditions.push(field(k)+" IN (SELECT value FROM json_each(?))");
    args.push(JSON.stringify(values.map(v=>bind(meta,k,v))));
  }
  const where=conditions.length?" WHERE "+conditions.join(" AND "):"";
  if(action==="countRows")return [{sql:"SELECT COUNT(*) AS count FROM "+name+where,args}];
  if(action==="selectRows"){
    const fields=!q.select||q.select==="*"?meta.cols:q.select;
    const columns=fields.split(",").map(k=>field(k.trim())).join(",");
    const order=String(q.order||meta.key).split(",").map(piece=>{
      const [k,dir="asc",...tail]=piece.trim().split(":");
      requireValid(!tail.length&&/^(asc|desc)$/i.test(dir));
      const col=meta.num.includes(k)?"CAST("+field(k)+" AS NUMERIC)":field(k);
      return col+(dir.toLowerCase()==="desc"?" DESC NULLS FIRST":" ASC NULLS LAST");
    });
    const limit=Number(q.limit??1000),offset=Number(q.offset??0);
    requireValid(Number.isSafeInteger(limit)&&limit>0&&limit<=100000&&Number.isSafeInteger(offset)&&offset>=0);
    return [{sql:"SELECT "+columns+" FROM "+name+where+" ORDER BY "+order.join(",")+","+field(meta.key)+" LIMIT ? OFFSET ?",args:[...args,limit,offset]}];
  }
  const appendAudit=["app_audit_log","certificate_audit"].includes(table)&&action==="insertRows";
  const certificateUpdate=table==="certificates"&&action==="updateRows"&&
    typeof q.filters?.certificate_code==="string"&&!!q.filters.certificate_code&&
    Object.keys(q.changes||{}).every(k=>["status","superseded_by","revoked_at","revoked_reason","deleted_at","deleted_reason","updated_at"].includes(k))&&
    ["Revoked","Withdrawn",...(role==="admin"?["Superseded"]:[])].includes(q.changes?.status);
  const certificateInsert=table==="certificates"&&action==="insertRows"&&role==="admin";
  const templateUpdate=table==="certificate_templates"&&action==="updateRows"&&
    typeof q.filters?.template_key==="string"&&!!q.filters.template_key&&
    Object.keys(q.changes||{}).every(k=>["label","subject","default_position","statement","active","updated_at","updated_by"].includes(k));
  const websiteContentUpdate=table==="website_content_settings"&&action==="updateRows"&&role==="admin"&&
    q.filters?.id==="default"&&Object.keys(q.filters).length===1&&Object.keys(q.inFilters||{}).length===0&&
    q.changes?.content!==null&&typeof q.changes?.content==="object"&&!Array.isArray(q.changes.content)&&
    Object.keys(q.changes.content).length>0&&JSON.stringify(q.changes.content).length<=100000&&
    typeof q.changes?.updated_by==="string"&&q.changes.updated_by.length>0&&q.changes.updated_by.length<=300&&
    Object.keys(q.changes).every(k=>["content","updated_by"].includes(k));
  const manualVisit=table==="site_visits"&&action==="insertRows"&&Array.isArray(q.rows)&&q.rows.length===1&&!Object.hasOwn(q.rows[0]||{},"inspection_data")&&q.rows[0]?.location_source==="admin_manual"&&q.rows[0]?.location_verification_status==="ADMIN_NOT_REQUIRED"&&(q.rows[0]?.whatsapp_publish_status==="skipped"||(q.rows[0]?.whatsapp_publish_status==="queued"&&q.rows[0]?.whatsapp_publish_reason==="D1 delivery queue v1"))&&q.rows[0]?.status==="Completed"&&typeof q.rows[0]?.employee_id==="string"&&q.rows[0].employee_id.length>0&&q.rows[0]?.location_latitude===null&&q.rows[0]?.location_longitude===null&&q.rows[0]?.whatsapp_message_id==null&&q.rows[0]?.whatsapp_sent_at==null;
  requireValid(manualVisit||appendAudit||certificateUpdate||certificateInsert||templateUpdate||websiteContentUpdate||(editable.has(table)&&(role==="admin"||pm.has(table))));
  if(action==="updateRows"||action==="deleteRows"){
    requireValid(Object.entries(q.filters||{}).some(([k,v])=>v!=null&&v!==""&&(k===meta.key||k.endsWith("_id")||k.endsWith("_code")||k==="user_key"||k==="alert_key")));
    if(action==="deleteRows"){
      requireValid(!["projects","employees","clients"].includes(table));
      return [{sql:"DELETE FROM "+name+where+" RETURNING *",args}];
    }
    const changes={...q.changes};
    if(table==="project_management_ledger")syncChequeSelection(changes);
    if(keys.has("updated_at"))changes.updated_at=new Date().toISOString();
    const entries=Object.entries(changes);
    requireValid(entries.length>0&&!Object.hasOwn(changes,meta.key));
    return [{sql:"UPDATE "+name+" SET "+entries.map(([k])=>field(k)+"=?").join(",")+where+" RETURNING *",
      args:[...entries.map(([k,v])=>bind(meta,k,v)),...args]}];
  }
  requireValid(["insertRows","upsertRows"].includes(action)&&Array.isArray(q.rows)&&q.rows.length>0&&q.rows.length<=100);
  return q.rows.map(input=>{
    const row=defaults(meta,input);
    const ledger=table==="project_management_ledger";
    if(ledger){
      requireValid(action==="insertRows"&&Number(row.debit)>=0&&Number(row.credit)>=0&&
        ((Number(row.debit)>0)!==(Number(row.credit)>0))&&String(row.details||"").trim());
      syncChequeSelection(row);
      delete row.serial_no;
    }
    const fields=Object.keys(row),cols=fields.map(field),vals=fields.map(()=>"?"),params=fields.map(k=>bind(meta,k,row[k]));
    if(ledger){
      cols.push(field("serial_no"));
      vals.push("(SELECT COALESCE(MAX(CAST(serial_no AS INTEGER)),0)+1 FROM project_management_ledger WHERE project_id=?)");
      params.push(row.project_id);
    }
    let suffix="";
    if(action==="upsertRows"){
      const conflict=String(q.onConflict||meta.key).split(",").map(k=>k.trim());
      const changes=Object.keys(input).filter(k=>!conflict.includes(k)&&k!==meta.key&&k!=="created_at");
      suffix=" ON CONFLICT("+conflict.map(field).join(",")+") DO "+(changes.length?"UPDATE SET "+changes.map(k=>field(k)+"=excluded."+field(k)).join(","):"NOTHING");
    }
    return {sql:"INSERT INTO "+name+" ("+cols.join(",")+") VALUES ("+vals.join(",")+")"+suffix+" RETURNING *",args:params};
  });
}

export async function execute(db,q,role){
  const stmts=compile(q,role).map(({sql,args})=>db.prepare(sql).bind(...args));
  const result=stmts.length===1?[await stmts[0].all()]:await db.batch(stmts);
  const rows=result.flatMap(x=>x.results);
  return q.action==="countRows"?rows[0]:project(schema[q.table],rows);
}

const encode=s=>new TextEncoder().encode(s);
const bytes=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
const reply=(status,data)=>Response.json({success:status===200,data},{status,headers:{"Cache-Control":"private, no-store"}});
export default {async fetch(req,env){
  try{
    const path=new URL(req.url).pathname;
    if(req.method!=="POST"||!["/management","/site-visit-queue"].includes(path))return reply(404);
    const now=Math.floor(Date.now()/1000),stamp=req.headers.get("x-lv-time"),id=req.headers.get("x-lv-id"),sig=req.headers.get("x-lv-signature");
    if(!/^\d{10}$/.test(stamp)||Math.abs(now-Number(stamp))>60||!/^[0-9a-f]{32}$/.test(id)||!/^[0-9a-f]{64}$/.test(sig))return reply(401);
    const body=await req.text();
    if(body.length>512000)return reply(413);
    const key=await crypto.subtle.importKey("raw",bytes(env.MANAGEMENT_KEY),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
    if(!await crypto.subtle.verify("HMAC",key,bytes(sig),encode([path==="/site-visit-queue"?"landview-site-visit-queue/v1":"landview-management/v1",stamp,id,body].join("\n"))))return reply(401);
    if(path==="/site-visit-queue"){
      if(!await env.AUTH_DB.prepare("INSERT INTO auth_request_nonces VALUES(?,?) ON CONFLICT DO NOTHING RETURNING nonce").bind(id,now+125).first())return reply(409);
      return reply(200,await siteVisitQueue(env.DB,JSON.parse(body)));
    }
    const {token,query}=JSON.parse(body);
    if(!/^lvca_[0-9a-f]{64}$/.test(token))return reply(401);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",encode(token))),n=>n.toString(16).padStart(2,"0")).join("");
    const actor=await env.AUTH_DB.prepare("SELECT c.role,c.user_key,c.employee_code FROM auth_sessions s JOIN auth_credentials c ON s.user_key=c.user_key WHERE s.access_token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND c.credential_version=s.credential_version AND c.active=1 AND c.confirmed=1 AND c.must_change_password=0").bind(hash,now).first();
    if(!actor||!["admin","manager","employee"].includes(actor.role))return reply(403);
    if(!["selectRows","countRows","proposalPreview","siteVisitClientStatuses","siteVisitAnalytics"].includes(query.action)&&!(query.action==="registerPrinters"&&!query.name)&&!(query.action==="siteVisitSchedule"&&query.operation==="read")){
      if(!await env.AUTH_DB.prepare("INSERT INTO auth_request_nonces VALUES(?,?) ON CONFLICT DO NOTHING RETURNING nonce").bind(id,now+125).first())return reply(409);
    }
    if(["siteVisitClientClaim","siteVisitClientCheck","siteVisitClientFinish","siteVisitClientStatuses"].includes(query.action))return reply(200,await clientSiteVisitDelivery(env.DB,query,actor));
    if(["siteVisitDeliveryClaim","siteVisitDeliveryCheck","siteVisitDeliveryFinish"].includes(query.action))return reply(200,await siteVisitDelivery(env.DB,query,actor));
    if(query.action==="siteVisitAnalytics")return reply(200,await siteVisitAnalytics(env.DB,query,actor));
    if(query.action==="siteVisitSchedule")return reply(200,await siteVisitSchedule(env.DB,query,actor));
    if(actor.role==="employee")return reply(200,await employeeSiteVisitQuery(env.DB,query,actor));
    const identity={role:actor.role,userId:actor.user_key};
    // Explicit, signed domain commands; generic table gateway still cannot write financial tables.
    switch(query.action){
      case "registerPrinters":{
        if(actor.role!=="admin")return reply(403);
        if(query.name){
          const {name,contact,address,active}=query;
          requireValid([name,contact,address].every(v=>typeof v==="string"&&v.length<=160)&&name.trim()&&typeof active==="boolean");
          await env.DB.prepare("INSERT INTO register_printers(name,contact,address,active,updated_by,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET contact=excluded.contact,address=excluded.address,active=excluded.active,updated_by=excluded.updated_by,updated_at=excluded.updated_at")
            .bind(name.trim(),contact,address,+active,actor.user_key,new Date().toISOString()).run();
        }
        return reply(200,(await env.DB.prepare("SELECT name,contact,address,active FROM register_printers ORDER BY name").all()).results);
      }
      case "registerHandover":{
        if(actor.role!=="admin")return reply(403);
        const {items,project}=query;
        requireValid(typeof project==="string"&&project&&Array.isArray(items)&&items.length>=2&&items.length<=12&&new Set(items.map(r=>r.id)).size===items.length);
        for(const r of items)requireValid(typeof r.id==="string"&&typeof r.version==="string"&&["Delivered","Partially delivered"].includes(r.delivery_status)&&typeof r.remarks==="string");
        // Freeze the eligible IDs before writing. A stale version prevents every row from changing.
        const result=await env.DB.prepare(`WITH incoming AS MATERIALIZED (
          SELECT value AS v FROM json_each(?)
        ), matched AS MATERIALIZED (
          SELECT b.id AS id,i.v AS v FROM design_book_register b JOIN incoming i ON b.id=json_extract(i.v,'$.id')
          WHERE b.project_id=? AND b.updated_at=json_extract(i.v,'$.version')
          AND b.delivery_status IN ('Ready for Delivery','Partially delivered')
        )
        UPDATE design_book_register AS b SET
          delivery_status=json_extract(m.v,'$.delivery_status'),
          delivered_to=json_extract(m.v,'$.delivered_to'),delivered_by=json_extract(m.v,'$.delivered_by'),
          delivered_date=json_extract(m.v,'$.delivered_date'),remarks=json_extract(m.v,'$.remarks'),updated_at=?
        FROM matched m WHERE b.id=m.id AND (SELECT COUNT(*) FROM matched)=? RETURNING id`)
          .bind(JSON.stringify(items),project,new Date().toISOString(),items.length).all();
        return reply(200,{count:result.results.length});
      }
      case "proposalPreview": return reply(200,await previewProposalConversion(env.DB,query.input,identity));
      case "proposalConvert": return reply(200,await convertProposal(env.DB,query.input,identity));
      case "proposalSave": return reply(200,await saveProposalTransaction(env.DB,query.input,identity));
      case "proposalStatus": return reply(200,await proposalStatusTransaction(env.DB,query.input,identity));
      case "proposalDiscounts": return reply(200,await updateProposalDiscounts(env.DB,query.input,identity));
    }
    return reply(200,await execute(env.DB,query,actor.role));
  }catch(error){return error instanceof ProposalTransactionError?reply(409,{error:error.message}):reply(422);}
}};
