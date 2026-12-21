import {receiptPages} from "@/lib/receipt-pages";
import {NextRequest,NextResponse} from "next/server";
import {requireReader,unavailable,money,verification,printable,readInvoiceProjectHeader,headers} from "@/lib/d1-documents";
import {documentPage,documentTable,documentTotals} from "@/lib/document-a4";
import {signProjectVerification,signMasterInvoiceVerification} from "@/lib/billing-verification";
import {orderOtherServiceRows} from "@/lib/service-master.mjs";
import {billCategories} from "@/lib/bill-categories";
import {categoryPages} from "@/lib/engineering-invoice-a4";
import {d1} from "@/lib/d1-server";
import {duePages,type DueDocument} from "@/lib/due-bill-document";
import {liveWorkspace} from "@/lib/d1-workspace";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
 try{
  const code=request.nextUrl.searchParams.get("project"),due=request.nextUrl.searchParams.get("due")==="1";
  const kinds=request.nextUrl.searchParams.getAll("kind");
  const category=billCategories.find(c=>c.key===kinds[0]);
  const all=kinds[0]==="all";
  const access=await requireReader(request);
  if(kinds[0]==="receipts"&&!due){
   if(!code||!/^LV-\d{1,10}$/.test(code)||kinds.length!==1)return unavailable({status:404});
   const ids=request.nextUrl.searchParams.getAll("receipt");
   if(!ids.length||ids.length>30||new Set(ids).size!==ids.length||ids.some(id=>! /^[a-f0-9-]{36}$/i.test(id)))return unavailable({status:409});
   const pages=[];
   // Sequential batches bound concurrent worker calls and fail the entire pack on any invalid receipt.
   for(let i=0;i<ids.length;i+=5){
    const docs=await Promise.all(ids.slice(i,i+5).map(id=>d1("billingDocument",{accessToken:access,payment:{kind:"receipt",id}})));
    if(docs.some(d=>!d||d.projectCode!==code))return unavailable({status:404});
    pages.push(...docs.map(receiptPages));
   }
   return printable("Payment receipts · "+code,pages.join(""));
  }
  if(due){
   if(!code||!/^LV-\d{1,10}$/.test(code)||kinds.length)return unavailable({status:404});
   const id=request.nextUrl.searchParams.get("id");
   if(id){
    const doc:DueDocument=await d1("dueBillDocument",{accessToken:access,payment:{id}});
    if(!doc||doc.projectCode!==code)return unavailable({status:404});
    return printable(doc.reference,duePages(doc,await readInvoiceProjectHeader(code)));
   }
   // GET never issues a financial document. The user confirms via same-origin POST.
   return new NextResponse(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Generate Due Bill</title><body style="font:16px system-ui;max-width:600px;margin:50px auto;padding:16px;color:#182534"><h1>Generate Due Bill · ${code}</h1><p>Only outstanding services are included. Reissuing a stale document supersedes it without creating a financial charge.</p><button id="issue" style="background:#145a3d;color:white;padding:12px 22px;border:0;border-radius:6px">Generate / open Due Bill</button><p id="status" role="status"></p><script>document.getElementById("issue").onclick=async()=>{const b=document.getElementById("issue"),s=document.getElementById("status");b.disabled=true;s.textContent="Checking balances…";try{const r=await fetch("/api/d1",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"dueBillIssue",payment:{project:"${code}"}})});const j=await r.json();if(!r.ok||!j.success||!j.data.id)throw Error(j.error||"Could not issue Due Bill.");location.replace("/api/d1/statement?due=1&project=${code}&id="+encodeURIComponent(j.data.id));}catch(e){s.textContent=e.message;b.disabled=false;}};</script></body></html>`,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"}});
  }

  if(!code||kinds.length>1||(kinds.length&&!category&&!all))return unavailable({status:404});
  const data=await liveWorkspace(access,false,all?{code,category:"all"}:category?{code,category}:undefined);
  const p=data.report.projects.find(x=>x.projectCode===code);
  if(!p)return unavailable({status:404});
  const rows=orderOtherServiceRows(data.invoiceCenter.rows.filter(x=>x.projectCode===code)).map(x=>[x.service,x.issueDate||"—",money(x.amount),money(x.allocated),money(x.invoiceUnallocatedBalance)]);
  const qrSrc=verification("/verify/"+signProjectVerification(p.projectCode));
  const projectInvoices=data.invoiceCenter.rows.filter(x=>x.projectCode===code);
  if(all){
    const details=data.categoryBills;
    if(!details?.length)return unavailable({status:404});
    // Fail closed rather than silently omit a category requiring financial review.
    if(details.some(detail=>detail.charges.some(c=>c.review)))return unavailable({status:409});
    const project=await readInvoiceProjectHeader(code);
    return printable("All invoices · "+code,details.map(detail=>categoryPages(detail,code,data.report.ageReferenceDate,verification("/verify/"+signMasterInvoiceVerification(code,detail.category.key)),project,projectInvoices)).join(""));
  }
  if(category){
    const detail=data.categoryBill;
    if(!detail?.charges.length||detail.charges.some(c=>c.review))return unavailable({status:409});
    const project=await readInvoiceProjectHeader(code);
    return printable(category.label+" · "+code,categoryPages(detail,code,data.report.ageReferenceDate,verification("/verify/"+signMasterInvoiceVerification(code,detail.category.key)),project,projectInvoices));
  }
  const pages:string[]=[];
  for(let i=0;i<Math.max(rows.length,1);i+=10){
   const chunk=rows.slice(i,i+10);
   const bodyHtml=(chunk.length?documentTable("Invoice details",[{label:"Service",width:36},{label:"Issued",width:14},{label:"Net",width:16,align:"num"},{label:"Allocated",width:16,align:"num"},{label:"Balance",width:18,align:"num"}],chunk):"")+(i+10>=rows.length?documentTotals([{label:"Net billed",value:money(p.netBilled)},{label:"Payments credited",value:money(p.creditedPayments)},{label:"Remaining advance",value:money(p.remainingAdvance)},{label:"Collectible amount due",value:money(p.collectibleDue),emphasis:"balance"}])+'<p class="lv-doc-note">The project amount due includes applicable advances and write-offs. Individual balances are shown before these credits.</p>':"");
   pages.push(documentPage({title:"PROJECT STATEMENT",subtitle:p.projectCode,ref:data.report.ageReferenceDate,page:"Page "+(i/10+1)+" of "+Math.max(1,Math.ceil(rows.length/10)),fields:[["Project",p.projectName],["Client",p.client]],qrRequired:true,qrSrc,bodyHtml}));
  }
  return printable(p.projectCode,pages.join(""));
 }catch(e){return unavailable(e);}
}

