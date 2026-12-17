import type {Metadata} from "next";
import {verifyDueBillVerification} from "@/lib/billing-verification";
import {d1} from "@/lib/d1-server";
import {dueStatus,type DueDocument} from "@/lib/due-bill-document";
import {billCategories,masterInvoiceNumber} from "@/lib/bill-categories";
import {masterRank} from "@/lib/service-master.mjs";
export const dynamic="force-dynamic";
export const metadata:Metadata={robots:{index:false,follow:false},referrer:"no-referrer"};
const money=(n:string)=>"BDT "+Number(n).toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
export default async function VerifyDueBill({params}:{params:Promise<{token:string}>}){
 let doc:DueDocument|null=null;
 try{const id=verifyDueBillVerification((await params).token);if(id)doc=await d1("dueBillVerify",{payment:{id}});}catch{}
 if(!doc)return <main className="mx-auto max-w-xl p-8 text-center"><h1>Due Bill verification unavailable</h1><p>Check the original QR or contact LAND VIEW.</p></main>;
 const d=doc;
 return <main className="mx-auto max-w-2xl p-5 text-center space-y-5"><header><h1 className="text-2xl font-bold">LAND VIEW</h1><p>Architects &amp; Engineers</p></header><h2 className="text-xl font-bold">Verified Due Bill</h2><p className="break-all">{d.reference}</p><p>{d.projectCode} · {d.projectName}</p><p className="font-bold">{dueStatus(d)}</p><section className="grid gap-3 rounded-lg border p-4">{[["Due Bill amount",d.amount],["Paid specifically against this Due Bill",d.paid],["Remaining on this Due Bill",d.remaining]].map(([label,amount])=><div key={label}><p>{label}</p><strong className="text-xl">{money(amount)}</strong></div>)}</section>{(!d.current||d.superseded)&&Number(d.remaining)>0&&<p role="alert">Historical document. Please request the latest Due Bill before paying.</p>}{billCategories.map(c=>{const lines=d.lines.filter(l=>l.category===c.label).sort((a,b)=>masterRank(c.label,a.service)-masterRank(c.label,b.service));return lines.length>0&&<section key={c.key} className="rounded-lg border p-4"><h3 className="font-bold">{c.label}</h3><p>{masterInvoiceNumber(d.projectCode,c.key)}</p>{lines.map(l=><div key={l.invoiceCode} className="border-t py-2"><p>{l.service}</p>{c.key!=="engineering"&&<p>Quantity: {l.quantity??"—"} · Rate: {l.rate==null?"—":money(String(l.rate))}</p>}{Number(l.discount)>0&&<p>Original discount: {money(String(l.discount))}</p>}<p>Due at issue: {money(l.amount)}</p><p>Paid: {money(l.paid)} · Remaining: {money(l.remaining)}</p></div>)}</section>;})}<section><h3 className="font-bold">Payments against this Due Bill</h3>{d.payments.length?d.payments.map(p=><p key={p.paymentCode}>{p.receiptCode} · {money(p.amount)}</p>):<p>No linked payments.</p>}</section><p>Quantity, rate and discount describe the source service. Original invoice charges are not duplicated.</p>{d.lines.some(l=>l.legacyDetails)&&<p>Missing historical service details are shown from the linked bill record.</p>}</main>;
}
