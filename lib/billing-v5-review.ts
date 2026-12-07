import type { ReceivableAuthority } from "@/lib/billing-receivable-authority";
export type BillingReviewRow = { projectCode:string; discountExcess:number; settledAllocationGap:number; historicalAllocationGap:number; balanceDifference:number };
const round=(value:number)=>Math.round(value*100)/100;
/** Findings are evidence, not collectible debt. Never change historical records here. */
export function billingReview(authority:ReceivableAuthority, projects:Record<string,unknown>[]):BillingReviewRow[]{
  const codes=new Map(projects.map(p=>[String(p.id),String(p.project_code||p.id)]));
  const findings=new Map<string,BillingReviewRow>();
  function row(id:string){let r=findings.get(id);if(!r){r={projectCode:codes.get(id)||id,discountExcess:0,settledAllocationGap:0,historicalAllocationGap:0,balanceDifference:0};findings.set(id,r);}return r;}
  for(const bill of authority.bills){
    if(!bill.projectId)continue;
    const excess=round(Math.max(0,bill.storedDiscount-bill.gross));
    const gap=bill.settled?round(Math.max(0,bill.effectiveAmount-bill.allocated)):0;
    if(excess>0||gap>0){const r=row(bill.projectId);r.discountExcess+=excess;r.settledAllocationGap+=gap;if(String(bill.row.created_via||"").toLowerCase().startsWith("legacy_project_"))r.historicalAllocationGap+=gap;}
  }
  for(const [id,state] of authority.projects){
    const difference=round(Math.max(0,state.billed-state.paid-state.writeoffTotal)-state.totalDue);
    if(Math.abs(difference)>.009)row(id).balanceDifference=difference;
  }
  return [...findings.values()].map(r=>({...r,discountExcess:round(r.discountExcess),settledAllocationGap:round(r.settledAllocationGap),historicalAllocationGap:round(r.historicalAllocationGap)})).sort((a,b)=>a.projectCode.localeCompare(b.projectCode,undefined,{numeric:true}));
}
