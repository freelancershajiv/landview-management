// Phase 4 D1 proposal foundation. No generic finance mutations and no live routes
// are enabled here. Conversion and proposal saving must use a guarded D1 batch.
import {paisa,decimal} from "../migration-staging/financial-planner.mjs";
const fail=message=>{throw Error(message);};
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
 const rows=lines(proposal,items),header=assertHeader(proposal,rows);
 if(!rows.length||header.gross===0n)fail("No billable proposal lines.");
 if(rows.some(x=>x.gross>0n&&/^3d\b/i.test(x.service)))fail("Disabled 3D service requires proposal review.");
 const explicit=sum(rows,"discount");
 if(explicit!==header.discount){
  // Legacy proposals may store only a header discount. Allocate by largest
  // remainder; any partially inconsistent explicit discounts require review.
  if(explicit!==0n)fail("Proposal service discounts do not reconcile.");
  const shares=rows.map(x=>({x,share:header.discount*x.gross/header.gross,remainder:header.discount*x.gross%header.gross}));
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
