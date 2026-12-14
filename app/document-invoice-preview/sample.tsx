"use client";
import { useState } from "react";
import ProjectBillingDocument from "@/components/project-billing-document-revamp";
import ProposalA4Document from "@/components/proposal-a4-document";
import { printBillingPdf } from "@/components/project-billing-document";
import { openBillingPreviewV4, downloadBillingPdfV4, downloadBillingJpgV4 } from "@/lib/billing-pdf-v4";
import type { SheetInvoices } from "@/lib/sheet-invoices";
type Mode = "reference"|"project"|"single"|"due"|"proposal"|"long";
function fixture(mode:Mode):SheetInvoices {
 const long=mode==="long";
 const lines=["Architectural Design","Structural Design","Electrical Design","Plumbing Design","Plan Approval Design","Estimate & Costing","Design Books"];
 const names=long?Array.from({length:150},(_,i)=>"Sample engineering work "+(i+1)):mode==="single"?[lines[0]]:lines;
 const referenceAmounts=[30000,35000,15000,12000,15000,5000,3000];
 const items=names.map((service,index)=>{const amount=mode==="reference"||mode==="proposal"||mode==="due"?referenceAmounts[index]:10000;const discount=mode==="single"&&index===0?1000:0;return {service,price:String(amount),quantity:"1",amount,billDiscount:discount,billNetAmount:amount-discount,billDueAmount:mode==="due"?(index===1?25000:0):amount-discount}});
 const gross=items.reduce((sum,item)=>sum+item.amount,0),discount=mode==="single"?1000:0,paid=mode==="proposal"?0:mode==="reference"||mode==="due"?90000:5000,due=gross-discount-paid;
 const engineering:SheetInvoices["invoices"][number]={name:"Engineering",items,payments:paid===90000?[{date:"2026-12-10",details:"Cash",amount:60000,verification:"Verified",incomeId:"DEMO-PAYMENT-1"},{date:"2026-12-11",details:"Bank transfer",amount:30000,verification:"Verified",incomeId:"DEMO-PAYMENT-2"}]:paid?[{date:"2026-12-10",details:"Cash",amount:paid,verification:"Verified",incomeId:"DEMO-PAYMENT"}]:[],gross,discount,paid,due};
 const others:SheetInvoices["invoices"][number]={name:"Others",items:[{service:"Municipality File Pass",price:"25000",quantity:"1",amount:25000}],payments:[],gross:25000,discount:0,paid:0,due:25000};
 const invoices=mode==="project"?[engineering,others]:[engineering];
 return {id:mode==="proposal"?"PROP-DEMO":"DEMO-A4",client:{fileId:"DEMO-A4",name:"Sample Client",address:"Feni Sadar, Feni",phone:"",floor:"G+7 Story",type:"Residential",area:"5 Decimal",referredBy:"",refContact:"",issueDate:"2026-12-10",status:"Sample only"},invoices,totals:{gross:invoices.reduce((s,c)=>s+c.gross,0),discount:invoices.reduce((s,c)=>s+c.discount,0),paid:invoices.reduce((s,c)=>s+c.paid,0),due:invoices.reduce((s,c)=>s+c.due,0)},document:{kind:mode==="due"?"due":mode==="single"?"single":"project",category:mode==="single"?"Engineering":undefined,invoiceCode:mode==="single"?"DEMO-INV-001":undefined,issueDate:"2026-12-10"}};
}
export default function InvoiceExportSample(){
 const [mode,setMode]=useState<Mode>("reference");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const result=fixture(mode);
 const filename="LAND-VIEW-SAMPLE-"+mode;
 async function run(action:()=>Promise<unknown>){setBusy(true);setError("");try{await action()}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}}
 return <main style={{maxWidth:1000,margin:"24px auto",padding:16}}><h1>Invoice restoration — actual generator preview</h1><p>Fictional sample data only. The default sample uses the restored pre-10.3 invoice layout; proposal uses the new A4 layout. Choose A4 Preview to see the actual measured document; the legacy workspace summary is intentionally hidden. No invoice is issued or saved.</p>
 <div style={{display:"flex",gap:10,flexWrap:"wrap",marginBottom:16}}><select aria-label="Sample document" value={mode} disabled={busy} onChange={e=>setMode(e.target.value as Mode)}><option value="reference">Restored engineering invoice (115,000 / 90,000 / 25,000)</option><option value="project">Project billing statement</option><option value="single">Single engineering invoice</option><option value="due">Due bill</option><option value="proposal">Proposal</option><option value="long">150-row pagination test</option></select>
 <button disabled={busy} onClick={()=>{try{openBillingPreviewV4(result,filename)}catch(e){setError(String(e))}}}>A4 Preview</button>
 <button disabled={busy} onClick={()=>void run(()=>downloadBillingPdfV4(result,filename))}>Download PDF</button>
 <button disabled={busy} onClick={()=>void run(()=>downloadBillingJpgV4(result,filename))}>Save JPG</button>
 <button disabled={busy} onClick={()=>void run(()=>printBillingPdf(result))}>Print / Save PDF</button></div>
 {error&&<p role="alert">{error}</p>}{mode==="proposal"?<ProposalA4Document result={result} designSample/>:<ProjectBillingDocument result={result} dueOnly={mode==="due"} designSample/>}</main>;
}
