// Phase 4 D1 proposal transactions. All financial and project writes use guarded batches.
import {paisa,decimal} from "../migration-staging/financial-planner.mjs";
import {canonicalProjectService,responsibilityTasksForService,taskKeyPart} from "./proposal-task-templates.mjs";
import {SERVICE_MASTER} from "../../lib/service-master.mjs";
const approved3D=new Set(SERVICE_MASTER.filter(x=>x.category==="Engineering Bill"&&/^3D Design - /.test(x.name)).map(x=>x.name));
const blocked3D=(service,category)=>/^3d\b/i.test(service)&&!(category==="Engineering Bill"&&approved3D.has(service));
export class ProposalTransactionError extends Error {}
const fail=message=>{throw new ProposalTransactionError(message);};
const active=row=>!["cancelled","canceled","inactive","void","voided"].includes(String(row.status??"").trim().toLowerCase());
const str=(v,max=200)=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=max?v:fail("Invalid proposal identifier.");
const money=v=>{if(v===null||v===undefined||v==="")fail("Missing proposal amount.");const n=paisa(String(v));if(n<0n||n>100000000000n)fail("Invalid proposal amount.");return n;};
const sum=(a,field)=>a.reduce((s,x)=>s+x[field],0n);
const categories=new Map([["engineering","Engineering Bill"],["engineering bill","Engineering Bill"],["others","Other Services Bill"],["other services","Other Services Bill"],["other services bill","Other Services Bill"],["supervision","Supervision Bill"],["supervision bill","Supervision Bill"]]);
function lines(proposal,items){
 const id=str(proposal.proposal_code),seen=new Set();
 if(!Array.isArray(items)||items.length===0||items.length>100)fail("Review proposal service lines before proceeding.");
 return items.filter(active).map(row=>{
  const itemCode=str(row.item_code);
  if(row.proposal_code!==id||seen.has(itemCode))fail("Missing or duplicate proposal billing-line IDs.");
  seen.add(itemCode);
  const service=str(row.service,250),category=categories.get(String(row.category??"").trim().toLowerCase());
  if(!category)fail("Unknown proposal billing category.");
  const rate=money(row.rate),quantity=money(row.quantity),gross=money(row.amount),discount=money(row.discount??"0"),net=money(row.net_amount);
  if(quantity<=0n||(rate*quantity+50n)/100n!==gross||discount>gross||gross-discount!==net)fail("Proposal line amount, rate, quantity or discount requires review.");
  return {row,itemCode,service,category,rate,quantity,gross,discount,net};
 });
}
function assertHeader(proposal,items){
 const gross=money(proposal.gross_amount),discount=money(proposal.discount),net=money(proposal.net_amount);
 if(gross!==sum(items,"gross")||discount>gross||gross-discount!==net)fail("Proposal billing total does not match its accepted net.");
 return {gross,discount,net};
}
export function planAcceptedProposal(proposal,items){
 if(String(proposal.status).toLowerCase()!=="accepted"||proposal.converted_project_code)fail("Only an unconverted Accepted proposal may be converted.");
 if(proposal.approval_status!=null&&String(proposal.approval_status).toLowerCase()!=="approved")fail("Proposal approval is required before conversion.");
 const rows=lines(proposal,items),header=assertHeader(proposal,rows);
 if(!rows.length||header.gross===0n)fail("No billable proposal lines.");
 if(rows.some(x=>x.gross>0n&&blocked3D(x.service,x.category)))fail("Disabled 3D service requires proposal review.");
 const explicit=sum(rows,"discount");
 if(explicit!==header.discount){
  // Allocate only the additional proposal discount over the remaining line net.
  if(explicit>header.discount)fail("Proposal service discounts do not reconcile.");
  const extra=header.discount-explicit,capacity=header.gross-explicit;
  const shares=rows.map(x=>({x,share:x.discount+extra*x.net/capacity,remainder:extra*x.net%capacity}));
  let left=header.discount-shares.reduce((s,x)=>s+x.share,0n);
  const ordered=[...shares].sort((a,b)=>a.remainder===b.remainder?a.x.itemCode.localeCompare(b.x.itemCode):a.remainder>b.remainder?-1:1);
  for(const entry of ordered){if(left===0n)break;if(entry.share<entry.x.gross){entry.share++;left--;}}
  if(left!==0n)fail("Discount allocation cannot reconcile.");
  for(const entry of shares){entry.x.discount=entry.share;entry.x.net=entry.x.gross-entry.share;}
 }
 if(sum(rows,"net")!==header.net||sum(rows,"discount")!==header.discount)fail("Proposal conversion does not reconcile.");
 return {proposalCode:proposal.proposal_code,gross:decimal(header.gross),discount:decimal(header.discount),net:decimal(header.net),
  lines:rows.filter(x=>x.gross>0n).map(x=>({itemCode:x.itemCode,category:x.category,service:x.service,rate:decimal(x.rate),quantity:decimal(x.quantity),gross:decimal(x.gross),discount:decimal(x.discount),net:decimal(x.net),invoiceStatus:x.net===0n?"ADJUSTED":"ISSUED"}))};
}
const guard=(db,condition,params)=>db.prepare("INSERT INTO migration_rehearsal_guard(stage,ok) SELECT 'assert',CASE WHEN ("+condition+") THEN 1 ELSE 0 END").bind(...params);
// Standalone transaction primitive for a complete, revision-checked discount
// edit. It is intentionally not wired to the legacy two-step proposal saver.
export async function updateProposalDiscounts(db,input,actor){
 if(actor?.role!=="admin"||!actor.userId)fail("Administrator required.");
 const code=str(input?.proposalCode),expected=str(input?.expectedUpdatedAt,100);
 const proposal=await db.prepare("SELECT * FROM proposals WHERE proposal_code=?").bind(code).first();
 if(!proposal||proposal.updated_at!==expected||proposal.converted_project_code||!["draft","prepared","sent"].includes(String(proposal.status).toLowerCase()))fail("Proposal changed or is not editable.");
 const stored=(await db.prepare("SELECT * FROM proposal_items WHERE proposal_code=? ORDER BY item_code LIMIT 101").bind(code).all()).results;
 const current=lines(proposal,stored),header=assertHeader(proposal,current);
 if(!Array.isArray(input.items)||input.items.length!==current.length||input.items.length>100)fail("Complete service discounts required.");
 const incoming=new Map();
 for(const item of input.items){const id=str(item?.itemCode);if(incoming.has(id))fail("Duplicate discount line.");incoming.set(id,item);}
 const prepared=current.map(row=>{
  const next=incoming.get(row.itemCode);
  if(!next||next.expectedUpdatedAt!==row.row.updated_at)fail("Proposal service changed. Refresh before editing.");
  const discount=money(next.discount);
  if(discount>row.gross)fail("Service discount exceeds gross.");
  return {...row,discount,net:row.gross-discount};
 });
 const newDiscount=sum(prepared,"discount"),newNet=header.gross-newDiscount,at=new Date().toISOString();
 // A competing save or conversion invalidates the full snapshot and aborts
 // every statement in the same transaction. No partial line update can commit.
 const batch=[guard(db,"EXISTS(SELECT 1 FROM proposals WHERE proposal_code=? AND updated_at IS ? AND status IS ? AND converted_project_code IS ? AND gross_amount IS ? AND discount IS ? AND net_amount IS ?) AND (SELECT count(*) FROM proposal_items WHERE proposal_code=?)=?",[code,expected,proposal.status,proposal.converted_project_code,proposal.gross_amount,proposal.discount,proposal.net_amount,code,stored.length])];
 for(const row of stored)batch.push(guard(db,"EXISTS(SELECT 1 FROM proposal_items WHERE proposal_code=? AND item_code=? AND updated_at IS ? AND status IS ? AND amount IS ? AND discount IS ? AND net_amount IS ? AND rate IS ? AND quantity IS ?)",[code,row.item_code,row.updated_at,row.status,row.amount,row.discount,row.net_amount,row.rate,row.quantity]));
 for(const row of prepared)batch.push(db.prepare("UPDATE proposal_items SET discount=?,net_amount=?,updated_at=? WHERE proposal_code=? AND item_code=?").bind(decimal(row.discount),decimal(row.net),at,code,row.itemCode));
 batch.push(db.prepare("UPDATE proposals SET discount=?,net_amount=?,updated_at=? WHERE proposal_code=?").bind(decimal(newDiscount),decimal(newNet),at,code));
 batch.push(db.prepare("INSERT INTO proposal_activity(activity_code,proposal_code,prospect_code,action,from_status,to_status,performed_by,performed_at,details,user_key,role,reference) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind("PA-"+crypto.randomUUID(),code,proposal.prospect_code??null,"Service discounts updated",proposal.status,proposal.status,actor.userId,at,JSON.stringify({before:{discount:proposal.discount,net:proposal.net_amount},after:{discount:decimal(newDiscount),net:decimal(newNet)},lineCount:prepared.length}),actor.userId,actor.role,null));
 batch.push(db.prepare("DELETE FROM migration_rehearsal_guard WHERE stage='assert'"));
 await db.batch(batch);
 return {proposalCode:code,updatedAt:at,gross:decimal(header.gross),discount:decimal(newDiscount),net:decimal(newNet),items:prepared.map(x=>({itemCode:x.itemCode,discount:decimal(x.discount),net:decimal(x.net),updatedAt:at}))};
}

const uuid=()=>crypto.randomUUID();
const clean=(v,max=300)=>{if(v==null)return "";if(typeof v!=="string"||v.length>max||v.includes("\0"))fail("Invalid proposal text.");return v.trim();};
const nullable=(v,max)=>clean(v,max)||null;
const key=v=>String(v).toLowerCase().replace(/&/g," and ").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,90);
const find=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
const insert=(db,table,row)=>db.prepare("INSERT INTO "+table+" ("+Object.keys(row).join(",")+") VALUES ("+Object.keys(row).map(()=>"?").join(",")+")").bind(...Object.values(row));
const stamp=previous=>new Date(Math.max(Date.now(),Date.parse(previous||"")||0)+1).toISOString();
const clearGuard=db=>db.prepare("DELETE FROM migration_rehearsal_guard WHERE stage='assert'");
const snapshot=(db,p,items)=>[
 guard(db,"EXISTS(SELECT 1 FROM proposals WHERE proposal_code=? AND updated_at IS ? AND status IS ? AND converted_project_code IS ? AND gross_amount IS ? AND discount IS ? AND net_amount IS ?) AND (SELECT count(*) FROM proposal_items WHERE proposal_code=?)=?",[p.proposal_code,p.updated_at,p.status,p.converted_project_code,p.gross_amount,p.discount,p.net_amount,p.proposal_code,items.length]),
 ...items.map(r=>guard(db,"EXISTS(SELECT 1 FROM proposal_items WHERE proposal_code=? AND item_code=? AND updated_at IS ? AND service IS ? AND category IS ? AND status IS ? AND amount IS ? AND discount IS ? AND net_amount IS ? AND rate IS ? AND quantity IS ?)",[p.proposal_code,r.item_code,r.updated_at,r.service,r.category,r.status,r.amount,r.discount,r.net_amount,r.rate,r.quantity]))
];
async function allowed(db,actor,permission,p){
 if(!actor?.userId||!["admin","manager"].includes(actor.role))fail("Management permission required.");
 if(actor.role==="admin")return;
 const overrides=await all(db,"SELECT permission,status FROM app_permissions WHERE user_key=? ORDER BY created_at ASC",actor.userId);
 const rights=new Map(overrides.map(x=>[x.permission,String(x.status).toLowerCase()==="active"]));
 if(rights.get(permission)===false||p&&rights.get("proposals.view_all")===false&&p.created_by!==actor.userId&&p.assigned_to!==actor.userId)fail("Proposal permission required.");
}
async function load(db,code){
 const p=await find(db,"SELECT * FROM proposals WHERE proposal_code=?",str(code));
 if(!p)fail("Proposal not found.");
 const items=await all(db,"SELECT * FROM proposal_items WHERE proposal_code=? ORDER BY sort_order,item_code LIMIT 101",code);
 if(items.length>100)fail("Proposal exceeds supported service count.");
 return {p,items};
}
const activity=(db,p,actor,at,action,to,details,reference=null)=>insert(db,"proposal_activity",{activity_code:"PA-"+uuid(),proposal_code:p.proposal_code,prospect_code:p.prospect_code??null,action,from_status:p.status??null,to_status:to,performed_by:actor.userId,performed_at:at,details:JSON.stringify(details),user_key:actor.userId,role:actor.role,reference});
async function nextCode(db,table,col,prefix,width){
 const row=await find(db,"SELECT COALESCE(MAX(CAST(substr("+col+",?) AS INTEGER)),0) AS n FROM "+table+" WHERE "+col+" GLOB ?",prefix.length+1,prefix+"[0-9]*");
 const n=Number(row.n)+1;if(!Number.isSafeInteger(n)||n<1||n>999999999)fail("Code sequence unavailable.");
 return prefix+String(n).padStart(width,"0");
}
const stages={design:"Design Stage",approval:"Approval Stage",supervision:"Supervision / Construction Stage"};

function groupOf(line){
 const canonical=canonicalProjectService(line.service)||line.service;
 const service=line.category==="Supervision Bill"?"Site Supervision":canonical==="Municipality Approval"?"Municipality Approval Contract":canonical;
 const type=service==="Municipality Approval Contract"?"municipality":line.category==="Engineering Bill"?"engineering":"other";
 const stage=line.category==="Supervision Bill"?stages.supervision:/approval|land noc/i.test(service)&&line.category!=="Engineering Bill"?stages.approval:stages.design;
 const serviceKey=taskKeyPart(service);if(!serviceKey)fail("Unsupported service key.");
 return {service,serviceKey,type,stage,category:line.category};
}
function projectPlan(plan){
 const groups=new Map();
 for(const line of plan.lines){
  const g=groupOf(line),old=groups.get(g.serviceKey);
  if(old&&(old.category!==g.category||old.service!==g.service))fail("Conflicting proposal service categories.");
  const entry=old||{...g,lines:[],gross:0n,discount:0n,net:0n};entry.lines.push(line);entry.gross+=paisa(line.gross);entry.discount+=paisa(line.discount);entry.net+=paisa(line.net);groups.set(g.serviceKey,entry);
 }
 const rows=[...groups.values()],design=rows.filter(g=>g.stage===stages.design),approval=rows.filter(g=>g.stage===stages.approval),supervision=rows.filter(g=>g.stage===stages.supervision);
 const phase=design.length?stages.design:approval.length?stages.approval:supervision.length?stages.supervision:"Handover";
 return {rows,design,approval,supervision,phase};
}
export async function previewProposalConversion(db,input,actor){
 const {p,items}=await load(db,input.proposalCode);await allowed(db,actor,"proposals.convert",p);
 if(p.converted_project_code)return {proposalId:p.proposal_code,status:p.status,alreadyConvertedProjectId:p.converted_project_code,nextProjectId:p.converted_project_code,netAmount:Number(p.net_amount),discount:Number(p.discount),designDeliverables:[],approvalRequirements:[],workflowTasks:[],supervisionRequired:false};
 const plan=planAcceptedProposal(p,items),g=projectPlan(plan);
 return {proposalId:p.proposal_code,status:p.status,alreadyConvertedProjectId:"",nextProjectId:await nextCode(db,"projects","project_code","LV-",3),netAmount:Number(plan.net),discount:Number(plan.discount),initialLifecyclePhase:g.phase,designDeliverables:g.design.map(x=>x.service),approvalRequirements:g.approval.map(x=>x.service),workflowTasks:g.rows.map(x=>x.service),supervisionRequired:g.supervision.length>0};
}
export async function convertProposal(db,input,actor){
 const {p,items}=await load(db,input.proposalCode);await allowed(db,actor,"proposals.convert",p);
 // Existing historical conversions are read-only. Never recreate paid or voided bills.
 if(p.converted_project_code){
  const old=await find(db,"SELECT id,project_code FROM projects WHERE project_code=?",p.converted_project_code);
  if(!old)fail("Historical conversion is missing its project; review required.");
  const expected=items.filter(x=>active(x)&&money(x.amount)>0n);
  for(const i of expected){
   const r=await find(db,"SELECT count(DISTINCT b.id) AS n,count(DISTINCT ii.id) AS links FROM bills b LEFT JOIN invoice_items ii ON ii.bill_id=b.id LEFT JOIN invoices v ON v.id=ii.invoice_id WHERE b.project_id=? AND (b.legacy_source_id=? OR b.idempotency_key=?) AND v.project_id=b.project_id",old.id,i.item_code,i.item_code);
   if(r.n!==1||r.links!==1)fail("Historical conversion requires billing review. No records changed.");
  }
  return {projectId:old.project_code,proposalId:p.proposal_code,alreadyConverted:true,billingLines:expected.length,billedNet:Number(p.net_amount)};
 }
 if(input.expectedUpdatedAt&&p.updated_at!==input.expectedUpdatedAt)fail("Proposal changed. Refresh before conversion.");
 const plan=planAcceptedProposal(p,items);if(plan.lines.length>40)fail("Review proposal with more than 40 billable services.");
 const g=projectPlan(plan),code=await nextCode(db,"projects","project_code","LV-",3),pid=uuid(),cid=uuid(),contract=uuid(),at=stamp(p.updated_at),day=at.slice(0,10);
 const assignee=p.assigned_to?await find(db,"SELECT id,employee_code FROM employees WHERE employee_code=? OR id=? LIMIT 1",p.assigned_to,p.assigned_to):null;
 const batch=[...snapshot(db,p,items),guard(db,"NOT EXISTS(SELECT 1 FROM projects WHERE project_code=? OR reclassified_proposal_code=?)",[code,p.proposal_code])];
 const clientName=clean(p.client_name,300);if(!clientName)fail("Client name required.");
 batch.push(insert(db,"clients",{id:cid,client_code:"CL-"+uuid(),name:clientName,phone_number:p.phone??null,email:p.email??null,address:p.address??null,status:"Active",created_by_text:actor.userId,created_at:at,updated_at:at}));
 const flags={public_display:0,public_display_order:0,record_type:"project",site_geofence_radius_m:150,public_map_enabled:0,public_map_precision:"approximate",website_featured:0,website_featured_order:0,whatsapp_updates_enabled:0,whatsapp_number_status:"unknown",whatsapp_group_updates_enabled:0,project_management_enabled:0,legacy_import:0};
 const stageStatus=(rows,stage)=>!rows.length?"Completed":g.phase===stage?"In Progress":"Pending";
 const projectName=p.project_title||clientName;
 batch.push(insert(db,"projects",{id:pid,project_code:code,client_id:cid,project_name:projectName,client_name_snapshot:clientName,phone_number_snapshot:p.phone??null,client_email_snapshot:p.email??null,client_address_snapshot:p.address??null,project_type:p.project_type??null,location:p.project_location??null,location_tag:p.location_tag??null,project_area_text:p.plot_area??null,number_of_stories_text:p.floors??null,start_date:p.start_date||day,design_bill:decimal(g.rows.filter(x=>x.category==="Engineering Bill").reduce((s,x)=>s+x.net,0n)),notes:"Converted from "+p.proposal_code+(p.notes?"\n"+p.notes:""),reclassified_proposal_code:p.proposal_code,referred_by:p.referred_by??null,ref_contact:p.ref_contact??null,design_stage_status:stageStatus(g.design,stages.design),approval_stage_status:stageStatus(g.approval,stages.approval),supervision_stage_status:stageStatus(g.supervision,stages.supervision),lifecycle_phase:g.phase,lifecycle_changed_at:at,lifecycle_changed_by:actor.userId,source_lead_id:p.source_lead_id??null,source_lead_code:p.source_lead_code??null,site_visit_date:p.site_visit_date??null,site_latitude:p.site_latitude??null,site_longitude:p.site_longitude??null,site_location_accuracy_m:p.site_location_accuracy_m==null?null:String(p.site_location_accuracy_m),site_location_captured_at:p.site_location_captured_at??null,division:p.division??null,district:p.district??null,upazila_thana:p.upazila_thana??null,local_body_type:p.local_body_type??null,local_body_name:p.local_body_name??null,ward_no:p.ward_no??null,village_area:p.village_area??null,road_holding:p.road_holding??null,mouza:p.mouza??null,jl_no:p.jl_no??null,dag_no:p.dag_no??null,khatian_no:p.khatian_no??null,site_notes:p.site_notes??null,...flags,created_at:at,updated_at:at}));
 if(assignee)batch.push(insert(db,"project_employees",{project_id:pid,employee_id:assignee.id,assignment_role:"Responsible",active:1,assigned_at:at}));
 batch.push(insert(db,"project_contracts",{id:contract,project_id:pid,project_code:code,proposal_code:p.proposal_code,status:"Active",original_gross:plan.gross,contract_discount:plan.discount,contract_net:plan.net,source:"D1 Proposal Conversion",created_by:actor.userId,created_at:at,updated_at:at}));
 let taskCount=0,drawingCount=0,approvalCount=0;
 for(const row of g.rows){
  const sid=uuid(),base={project_id:pid,project_code:code,service_name:row.service,service_key:row.serviceKey,billing_category:row.category},net=decimal(row.net);
  batch.push(insert(db,"project_contract_services",{id:sid,contract_id:contract,...base,proposal_item_code:row.lines.length===1?row.lines[0].itemCode:null,workflow_type:row.type,contract_gross:decimal(row.gross),contract_discount:decimal(row.discount),contract_net:net,start_gate:"None",release_gate:"Fully Paid",active:1,billing_model:row.category==="Supervision Bill"?"event":"fixed",start_gate_value:"0",release_gate_value:"0",created_at:at,updated_at:at}));
  batch.push(insert(db,"project_service_workflows",{id:uuid(),...base,workflow_type:row.type,status:"Working",net_amount:net,paid_amount:"0.00",activated_at:at,updated_by:actor.userId,created_at:at,updated_at:at}));
  let percentageUsed=0n;
  for(const [i,line] of row.lines.entries()){
   const share=i===row.lines.length-1?10000n-percentageUsed:paisa(line.gross)*10000n/row.gross;percentageUsed+=share;
   const percentage=String(share/10000n)+"."+String(share%10000n).padStart(4,"0");
   const bid=uuid(),bc="BILL-"+uuid().replaceAll("-","").toUpperCase(),inv=uuid(),ic="INV-"+bc,mid=uuid(),event="proposal:"+p.proposal_code+":"+line.itemCode,description="["+line.category+"] "+line.service;
   // Full agreed amount is issued once. Milestone is already invoiced; never schedule another bill for it.
   batch.push(insert(db,"bills",{id:bid,bill_code:bc,project_id:pid,bill_date:day,billing_category:line.category,category:line.category,description,amount:line.gross,discount:line.discount,net_amount:line.net,status:"Issued",notes:"Accepted proposal "+p.proposal_code,created_via:"D1 Proposal Conversion",source_created_by:actor.userId,source_created_at:at,source_updated_at:at,legacy_source_id:line.itemCode,idempotency_key:event,unit_price:line.rate,quantity:line.quantity,created_at:at,updated_at:at}));
   batch.push(insert(db,"invoices",{id:inv,invoice_code:ic,invoice_no:ic,project_id:pid,issue_date:day,amount:line.net,status:line.invoiceStatus,notes:"Accepted proposal "+p.proposal_code,bill_code:bc,category:line.category,paid_amount_snapshot:"0.00",due_amount_snapshot:line.net,project_name_snapshot:projectName,client_name_snapshot:clientName,total_bill_snapshot:line.net,total_paid_snapshot:"0.00",source_created_by:actor.userId,source_created_at:at,source_updated_at:at,created_at:at,updated_at:at}));
   batch.push(insert(db,"billing_milestones",{id:mid,contract_service_id:sid,contract_id:contract,...base,sequence_no:i+1,milestone_name:"Accepted proposal bill",trigger_status:"Contract Accepted",percentage,gross_amount:line.gross,discount_amount:line.discount,net_amount:line.net,status:"invoiced",ready_at:at,ready_by:actor.userId,bill_id:bid,bill_code:bc,issued_at:at,issued_by:actor.userId,source:"D1 Proposal Conversion",idempotency_key:event,created_at:at,updated_at:at}));
   batch.push(insert(db,"invoice_items",{id:uuid(),invoice_id:inv,bill_id:bid,bill_code:bc,milestone_id:mid,contract_service_id:sid,service_name:row.service,service_key:row.serviceKey,billing_category:line.category,description,gross_amount:line.gross,discount_amount:line.discount,net_amount:line.net,sort_order:1,created_at:at,updated_at:at}));
   batch.push(insert(db,"billing_events",{id:uuid(),project_id:pid,project_code:code,contract_id:contract,contract_service_id:sid,milestone_id:mid,event_type:"proposal_conversion",event_key:event,service_name:row.service,amount:line.net,actor:actor.userId,details:JSON.stringify({proposal:p.proposal_code,item:line.itemCode,billCode:bc,invoiceCode:ic}),created_at:at}));
  }
  if(row.type==="engineering"){
   batch.push(insert(db,"drawing_submissions",{drawing_code:"DRW-"+uuid(),project_id:pid,project_code:code,drawing_title:row.service,discipline:row.service,revision:"R0",assigned_employee_code:assignee?.employee_code??null,status:"Planned",comments:"Accepted proposal "+p.proposal_code,created_at:at,created_by:actor.userId}));drawingCount++;
  }
  if(row.stage===stages.approval){
   batch.push(insert(db,"approvals",{id:uuid(),approval_code:"APR-"+uuid(),project_id:pid,approval_type:row.service,requested_from:row.service.includes("Municipality")?"Municipality":row.service.includes("Fire")?"Fire Service":"District Vetting Committee",status:"Planned",approval_status:"Planned",decision_notes:"Accepted proposal "+p.proposal_code,source_created_at:at,source_created_by:actor.userId,created_at:at,updated_at:at}));approvalCount++;
  }
  // Use the same responsibility template keys as the live project task sync.
  const taskSpecs=responsibilityTasksForService(row.service==="Municipality Approval Contract"?"Municipality Approval":row.service);
  const serviceForTask=row.service==="Municipality Approval Contract"?"Municipality Approval":row.service;
  const codes=new Map(taskSpecs.map(x=>[x.key,"RT-"+uuid()]));
  for(const t of taskSpecs){
   const due=new Date(at);due.setUTCDate(due.getUTCDate()+t.dueInDays);
   batch.push(insert(db,"tasks",{id:uuid(),task_code:codes.get(t.key),project_id:pid,task_title:t.title,description:"Required responsibility from "+row.service,assigned_employee_id:assignee?.id??null,priority:t.priority||"Normal",status:"Pending",start_date:day,due_date:due.toISOString().slice(0,10),progress:"0",project_name_snapshot:projectName,source_created_at:at,source_created_by:actor.userId,source_updated_at:at,automation_generated:1,automation_source:"Responsibility Template",automation_key:"RESP::"+code+"::"+taskKeyPart(serviceForTask)+"::"+taskKeyPart(t.key),lifecycle_stage:t.stage,task_type:t.type,is_required:1,dependency_task_code:t.dependencyKey?codes.get(t.dependencyKey)??null:null,source_service:serviceForTask,sort_order:++taskCount*10,client_visible:t.clientVisible?1:0,assigned_by:assignee?actor.userId:null,assigned_at:assignee?at:null,created_at:at,updated_at:at}));
  }
 }
 batch.push(insert(db,"project_lifecycle_transitions",{id:uuid(),project_id:pid,project_code:code,from_phase:"Project Registered",to_phase:g.phase,transition_type:"registration",reason:"Accepted proposal "+p.proposal_code,changed_by:actor.userId,changed_by_role:actor.role,source:"proposal-auto-conversion",created_at:at}));
 batch.push(db.prepare("UPDATE proposals SET status='Converted',converted_project_code=?,lifecycle_phase='Project Registered',lifecycle_changed_at=?,lifecycle_changed_by=?,updated_at=? WHERE proposal_code=?").bind(code,at,actor.userId,at,p.proposal_code));
 if(p.prospect_code)batch.push(db.prepare("UPDATE prospective_clients SET status='Converted',updated_at=? WHERE prospect_code=?").bind(at,p.prospect_code));
 batch.push(activity(db,p,actor,at,"Converted to Project","Converted",{billingLines:plan.lines.length,billedNet:plan.net,workflowTasks:taskCount},code));
 batch.push(guard(db,"(SELECT count(*) FROM bills WHERE project_id=?)=? AND (SELECT count(*) FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.project_id=?)=? AND EXISTS(SELECT 1 FROM proposals WHERE proposal_code=? AND converted_project_code=? AND status='Converted')",[pid,plan.lines.length,pid,plan.lines.length,p.proposal_code,code]),clearGuard(db));
 await db.batch(batch);
 return {projectId:code,proposalId:p.proposal_code,lifecyclePhase:g.phase,billingLines:plan.lines.length,createdBillingLines:plan.lines.length,billedNet:Number(plan.net),designDeliverables:drawingCount,approvalRequirements:approvalCount,workflowTasks:taskCount,responsibilityTasks:taskCount,supervisionRequired:g.supervision.length>0};
}

const statuses=new Set(["Draft","Prepared","Sent","Negotiating","Accepted","Rejected","Expired"]);
function proposalInput(input,p,actor,code,prospectCode,at){
 const r=input.record;if(!r||typeof r!=="object"||!Array.isArray(input.items)||input.items.length<1||input.items.length>40)fail("Enter 1–40 proposal services.");
 const name=clean(r.Client_Name,300);if(!name)fail("Client name required.");
 const rows=[],seen=new Set();
 for(const [i,item] of input.items.entries()){
  const service=clean(item.Service,250),category=categories.get(String(item.Category??"").trim().toLowerCase());if(!service||!category||blocked3D(service,category))fail("Invalid or disabled proposal service.");
  const rate=money(item.Rate??0),qty=money(item.Quantity??1),gross=(rate*qty+50n)/100n,discount=money(item.Discount??0);
  if(qty<=0n||gross>100000000000n||discount>gross)fail("Invalid proposal rate, quantity or discount.");
  const itemCode=clean(item.Item_ID,200)||"PI-"+uuid();if(seen.has(itemCode))fail("Duplicate service ID.");seen.add(itemCode);
  rows.push({item_code:itemCode,proposal_code:code,service,description:nullable(item.Description,2000),quantity:decimal(qty),unit:clean(item.Unit,80)||"Job",rate:decimal(rate),amount:decimal(gross),sort_order:i+1,status:"Active",notes:nullable(item.Notes,2000),category:category==="Engineering Bill"?"Engineering":category==="Supervision Bill"?"Supervision":"Others",taxable:0,created_by:actor.userId,created_at:at,updated_at:at,discount:decimal(discount),net_amount:decimal(gross-discount)});
 }
 const gross=rows.reduce((s,r)=>s+paisa(r.amount),0n),explicit=rows.reduce((s,r)=>s+paisa(r.discount),0n),discount=money(r.Discount??0);
 if(discount<explicit||discount>gross||r.Gross_Amount!==undefined&&money(r.Gross_Amount)!==gross||r.Net_Amount!==undefined&&money(r.Net_Amount)!==gross-discount)fail("Proposal totals do not reconcile.");
 const validity=Number(r.Validity_Days??30);if(!Number.isInteger(validity)||validity<1||validity>3650)fail("Invalid proposal validity.");
 const status=p?.status||"Draft";
 if(!["Draft","Prepared","Sent","Negotiating","Rejected","Expired"].includes(status))fail("Accepted or converted proposals are locked.");
 const proposal={proposal_code:code,prospect_code:prospectCode,client_name:name,phone:nullable(r.Phone,80),email:nullable(r.Email,300),address:nullable(r.Address,2000),project_title:nullable(r.Project_Title,300),project_location:nullable(r.Project_Location,2000),project_type:nullable(r.Project_Type,200),plot_area:nullable(r.Plot_Area,200),floors:nullable(r.Floors,200),gross_amount:decimal(gross),discount:decimal(discount),net_amount:decimal(gross-discount),validity_days:validity,valid_until:nullable(r.Valid_Until,50),status,assigned_to:nullable(r.Assigned_To,200),notes:nullable(r.Notes,4000),referred_by:nullable(r.Referred_By,300),ref_contact:nullable(r.Ref_Contact,200),updated_at:at};
 return {proposal,rows};
}
export async function saveProposalTransaction(db,input,actor){
 const r=input?.record,codeInput=clean(r?.Proposal_ID,200);let p=null,items=[];
 const submissionKey=clean(input?.submissionKey,80);
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(submissionKey))fail("Valid proposal submission key required.");
 const commandKey="PS-"+submissionKey;
 // The key is retained by the client across an uncertain save result.
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([r,input.items,input.sourceLeadId??null])))),x=>x.toString(16).padStart(2,"0")).join("");
 await allowed(db,actor,codeInput?"proposals.edit":"proposals.create",null);
 const replay=await find(db,"SELECT proposal_code,user_key,details FROM proposal_activity WHERE activity_code=?",commandKey);
 if(replay){if(replay.user_key!==actor.userId||JSON.parse(replay.details).fingerprint!==digest)fail("Proposal submission key already used.");return {proposalId:replay.proposal_code,replayed:true};}
 let lead=null;
 if(input.sourceLeadId){
  if(actor.role!=="admin"||codeInput)fail("Administrator permission required.");
  lead=await find(db,"SELECT id,lead_code,status,converted_proposal_code,updated_at,contacted_at FROM website_leads WHERE id=?",str(input.sourceLeadId,80));
  if(!lead)fail("Website lead not found.");
  if(lead.converted_proposal_code)return {proposalId:lead.converted_proposal_code,replayed:true};
 }
 if(codeInput){({p,items}=await load(db,codeInput));if(p.updated_at!==r.Updated_At||p.converted_project_code)fail("Proposal changed or converted. Refresh before editing.");}
 await allowed(db,actor,p?"proposals.edit":"proposals.create",p);
 const at=stamp(p?.updated_at),code=p?.proposal_code||await nextCode(db,"proposals","proposal_code","PROP-"+new Date(at).getUTCFullYear()+"-",4),prospectCode=p?.prospect_code||await nextCode(db,"prospective_clients","prospect_code","PC-",4);
 const {proposal,rows}=proposalInput(input,p,actor,code,prospectCode,at);
 const batch=p?snapshot(db,p,items):[guard(db,"NOT EXISTS(SELECT 1 FROM proposals WHERE proposal_code=?)",[code])];
 batch.push(guard(db,"NOT EXISTS(SELECT 1 FROM proposal_activity WHERE activity_code=?)",[commandKey]));
 if(lead)batch.push(guard(db,"EXISTS(SELECT 1 FROM website_leads WHERE id=? AND updated_at IS ? AND converted_proposal_code IS ?)",[lead.id,lead.updated_at,lead.converted_proposal_code]));
 const prospect=await find(db,"SELECT prospect_code,status FROM prospective_clients WHERE prospect_code=?",prospectCode);
 if(!p?.prospect_code&&prospect)fail("Prospect code changed. Retry after refreshing.");
 if(!prospect)batch.push(guard(db,"NOT EXISTS(SELECT 1 FROM prospective_clients WHERE prospect_code=?)",[prospectCode]));
 const prospectFields={client_name:proposal.client_name,phone:proposal.phone,email:proposal.email,address:proposal.address,source:nullable(r.Source,200),referred_by:proposal.referred_by,ref_contact:proposal.ref_contact,assigned_to:proposal.assigned_to,notes:proposal.notes,updated_at:at};
 if(prospect){
  if(String(prospect.status).toLowerCase()==="converted")fail("Converted prospect is locked.");
  const fields=Object.keys(prospectFields);batch.push(db.prepare("UPDATE prospective_clients SET "+fields.map(k=>k+"=?").join(",")+" WHERE prospect_code=?").bind(...Object.values(prospectFields),prospectCode));
 }else batch.push(insert(db,"prospective_clients",{prospect_code:prospectCode,...prospectFields,status:"Prospect",created_by:actor.userId,created_at:at}));
 if(p){
  const {proposal_code,...changes}=proposal;batch.push(db.prepare("UPDATE proposals SET "+Object.keys(changes).map(k=>k+"=?").join(",")+" WHERE proposal_code=?").bind(...Object.values(changes),code));
  batch.push(db.prepare("DELETE FROM proposal_items WHERE proposal_code=?").bind(code));
 }else batch.push(insert(db,"proposals",{...proposal,created_at:at,created_by:actor.userId,entry_source:lead?"Website Enquiry":"Manual",approval_status:"Approved",lifecycle_phase:"Proposal Draft",submitted_role:actor.role,source_lead_id:lead?.id??null,source_lead_code:lead?.lead_code??null}));
 for(const row of rows){const old=items.find(x=>x.item_code===row.item_code);if(old){row.created_at=old.created_at;row.created_by=old.created_by;}batch.push(insert(db,"proposal_items",row));}
 if(lead)batch.push(db.prepare("UPDATE website_leads SET converted_proposal_code=?,status=?,contacted_at=?,updated_at=?,next_action=? WHERE id=?").bind(code,["New","Contacted"].includes(lead.status)?"Qualified":lead.status||"Qualified",lead.contacted_at||at,at,"Review pricing and issue the draft proposal.",lead.id));
 batch.push(insert(db,"proposal_activity",{activity_code:commandKey,proposal_code:code,prospect_code:prospectCode,action:p?"Updated":"Created",from_status:p?.status??null,to_status:proposal.status,performed_by:actor.userId,performed_at:at,details:JSON.stringify({fingerprint:digest,serviceCount:rows.length,net:proposal.net_amount}),user_key:actor.userId,role:actor.role,reference:lead?.lead_code??null}),clearGuard(db));
 await db.batch(batch);
 return {proposalId:code};
}
export async function proposalStatusTransaction(db,input,actor){
 const {p,items}=await load(db,input.proposalCode),printing=input.op==="print";if(!printing&&input.op!=="status")fail("Invalid proposal action.");
 await allowed(db,actor,printing?"proposals.print":"proposals.edit",p);
 if(input.expectedUpdatedAt&&input.expectedUpdatedAt!==p.updated_at)fail("Proposal changed. Refresh.");
 if(!printing&&(p.converted_project_code||p.status==="Converted"))fail("Converted proposals cannot be reopened.");
 const next=printing?["Draft","Prepared"].includes(p.status)?"Sent":p.status:clean(input.status,50);
 if(!printing&&!statuses.has(next))fail("Invalid proposal status.");
 if(next==="Accepted")planAcceptedProposal({...p,status:"Accepted"},items);
 const at=stamp(p.updated_at),batch=snapshot(db,p,items);
 const phase=next==="Converted"?p.lifecycle_phase:next==="Accepted"?"Proposal Accepted":next==="Expired"||next==="Rejected"?"Proposal Expired":next==="Sent"||next==="Negotiating"?"Proposal Sent":"Proposal Draft";
 if(!printing&&String(p.approval_status??"approved").toLowerCase()!=="approved")fail("Proposal approval is required before changing status.");
 batch.push(printing?db.prepare("UPDATE proposals SET status=?,last_printed_at=?,lifecycle_phase=?,lifecycle_changed_at=?,lifecycle_changed_by=?,updated_at=? WHERE proposal_code=?").bind(next,at,phase,at,actor.userId,at,p.proposal_code):db.prepare("UPDATE proposals SET status=?,lifecycle_phase=?,lifecycle_changed_at=?,lifecycle_changed_by=?,updated_at=? WHERE proposal_code=?").bind(next,phase,at,actor.userId,at,p.proposal_code));
 batch.push(activity(db,p,actor,at,printing?"Printed / PDF":"Status",next,{status:next}),clearGuard(db));
 await db.batch(batch);return {proposalId:p.proposal_code};
}
