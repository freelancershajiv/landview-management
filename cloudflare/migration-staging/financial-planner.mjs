// Pure staging financial planning primitives. No database writes or implicit rounding.
export function paisa(value){
  if(typeof value!=="string"&&typeof value!=="number"&&typeof value!=="bigint")throw Error("Invalid monetary value.");
  if(typeof value==="number"&&!Number.isSafeInteger(value))throw Error("Pass decimal money as text.");
  const m=String(value).match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if(!m||/[1-9]/.test((m[3]||"").slice(2)))throw Error("Money must have at most two decimal places.");
  return (m[1]?-1n:1n)*(BigInt(m[2])*100n+BigInt(((m[3]||"")+"00").slice(0,2)));
}
export function decimal(value){
  if(typeof value!=="bigint")throw Error("Expected integer paisa.");
  const v=value<0n?-value:value;
  return (value<0n?"-":"")+String(v/100n)+"."+String(v%100n).padStart(2,"0");
}
const min=(a,b)=>a<b?a:b;
const max=(a,b)=>a>b?a:b;
const normalized=v=>String(v||"").trim().toLowerCase().replace(/[_-]+/g," ");
const amount=v=>v==null?0n:paisa(v);
const CLOSED=new Set(["draft","void","voided","cancelled","canceled","adjusted","rejected","returned","paid","full paid","fully paid","settled","complete","completed"]);
const CATEGORIES=new Set(["Engineering Bill","Supervision Bill","Other Services Bill"]);
export function refreshInvoice({bills,adjustments=[],allocations=[],historicalPaid="0"}){
  if(!Array.isArray(bills)||!bills.length)throw Error("Invoice items required.");
  const net=bills.reduce((s,b)=>s+(b.net_amount==null?max(0n,amount(b.amount)-amount(b.discount)):amount(b.net_amount)),0n);
  let debit=0n,credit=0n;
  const billIds=new Set(bills.map(b=>b.id));
  for(const a of adjustments){
    if(!billIds.has(a.bill_id)||normalized(a.status)!=="posted")continue;
    if(["debit","debit note"].includes(normalized(a.adjustment_type)))debit+=amount(a.amount);
    if(["credit","credit note"].includes(normalized(a.adjustment_type)))credit+=amount(a.amount);
  }
  const gross=max(0n,net+debit-credit);
  const paid=allocations.length?allocations.reduce((s,a)=>s+amount(a.allocated_amount),0n):amount(historicalPaid);
  const due=max(0n,gross-paid);
  const status=gross===0n?"ADJUSTED":paid>=gross?"PAID":paid>0n?"PARTIALLY PAID":bills.every(b=>normalized(b.status)==="draft")?"DRAFT":"ISSUED";
  return {amount:decimal(gross),paid:decimal(paid),due:decimal(due),status,historicalPaidRetained:allocations.length===0,overpaid:paid>gross};
}
// A dry-run of explicitly targeted, new bill payments. Inputs must be loaded
// from a consistent, authoritative project snapshot. This is not a payment RPC:
// a future atomic commit must reload/validate all balances and fingerprints.
export function planTargetedPayment({projectId,category,payment,collectible,targets,lines}){
  if(typeof projectId!=="string"||!projectId||!CATEGORIES.has(category))throw Error("Invalid project or category.");
  const total=paisa(payment),cap=paisa(collectible);
  if(total<=0n||cap<0n||total>cap)throw Error("Payment exceeds collectible balance.");
  if(!Array.isArray(targets)||!targets.length||!Array.isArray(lines))throw Error("Explicit bill targets required.");
  if(category!=="Engineering Bill"&&targets.length!==1)throw Error("This category requires one bill.");
  if(new Set(targets.map(t=>t.billId)).size!==targets.length)throw Error("Duplicate bill target.");
  let sum=0n;const allocations=[];const invoices=new Set();
  for(const target of targets){
    const requested=paisa(target.amount);
    if(requested<=0n)throw Error("Allocation must be positive.");
    const candidates=lines.filter(l=>l.billId===target.billId);
    if(candidates.length!==1)throw Error("Bill must have exactly one eligible invoice item.");
    const l=candidates[0];
    if(l.projectId!==projectId||l.invoiceProjectId!==projectId||l.billCategory!==category||l.invoiceCategory!==category||l.billCode!==l.invoiceBillCode||!l.invoiceId||CLOSED.has(normalized(l.billStatus))||CLOSED.has(normalized(l.invoiceStatus))||/credit note|debit note/i.test(String(l.createdVia||"")))throw Error("Selected bill is not eligible.");
    if(invoices.has(l.invoiceId))throw Error("Duplicate invoice target.");
    invoices.add(l.invoiceId);
    const currentPaid=paisa(l.allocated),billNet=paisa(l.billNet),invoiceAmount=paisa(l.invoiceAmount),netAdjustment=paisa(l.netAdjustment);
    if(currentPaid<0n||billNet<0n||invoiceAmount<0n)throw Error("Invalid balance.");
    const due=max(0n,min(invoiceAmount,billNet+netAdjustment)-currentPaid);
    if(requested>due)throw Error("Allocation exceeds selected bill balance.");
    sum+=requested;
    allocations.push({billId:target.billId,invoiceId:l.invoiceId,amount:decimal(requested)});
  }
  if(sum!==total)throw Error("Allocations must equal the entire payment.");
  return {dryRun:true,projectId,category,amount:decimal(total),remainingCollectible:decimal(cap-total),allocations};
}
