import {NextRequest} from "next/server";
import {requireReader,unavailable,money,verification,printable,readInvoiceProjectHeader} from "@/lib/d1-documents";
import {documentPage,documentTable,documentTotals} from "@/lib/document-a4";
import {signProjectVerification} from "@/lib/billing-verification";
import {orderOtherServiceRows} from "@/lib/service-master.mjs";
import {billCategories} from "@/lib/bill-categories";
import {categoryPages} from "@/lib/engineering-invoice-a4";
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
  if(!code||kinds.length>1||(kinds.length&&!category&&!all)||((category||all)&&due))return unavailable({status:404});
  const data=await liveWorkspace(access,false,all?{code,category:"all"}:category?{code,category}:undefined);
  const p=data.report.projects.find(x=>x.projectCode===code);
  if(!p||due&&p.collectibleDue<=0)return unavailable({status:404});
  const rows=orderOtherServiceRows(data.invoiceCenter.rows.filter(x=>x.projectCode===code&&(!due||x.invoiceUnallocatedBalance>0))).map(x=>[x.service,x.issueDate||"—",money(x.amount),money(x.allocated),money(x.invoiceUnallocatedBalance)]);
  const qrSrc=verification("/verify/"+signProjectVerification(p.projectCode));
  const projectInvoices=data.invoiceCenter.rows.filter(x=>x.projectCode===code);
  if(all){
    const details=data.categoryBills;
    if(!details?.length)return unavailable({status:404});
    // Fail closed rather than silently omit a category requiring financial review.
    if(details.some(detail=>detail.charges.some(c=>c.review)))return unavailable({status:409});
    const project=await readInvoiceProjectHeader(code);
    return printable("All invoices · "+code,details.map(detail=>categoryPages(detail,code,data.report.ageReferenceDate,qrSrc,project,projectInvoices)).join(""));
  }
  if(category){
    const detail=data.categoryBill;
    if(!detail?.charges.length||detail.charges.some(c=>c.review))return unavailable({status:409});
    const project=await readInvoiceProjectHeader(code);
    return printable(category.label+" · "+code,categoryPages(detail,code,data.report.ageReferenceDate,qrSrc,project,projectInvoices));
  }
  const pages:string[]=[];
  for(let i=0;i<Math.max(rows.length,1);i+=10){
   const chunk=rows.slice(i,i+10);
   const bodyHtml=(chunk.length?documentTable(due?"Open invoices before project credits":"Invoice details",[{label:"Service",width:36},{label:"Issued",width:14},{label:"Net",width:16,align:"num"},{label:"Allocated",width:16,align:"num"},{label:"Balance",width:18,align:"num"}],chunk):"")+(i+10>=rows.length?documentTotals([{label:"Net billed",value:money(p.netBilled)},{label:"Payments credited",value:money(p.creditedPayments)},{label:"Remaining advance",value:money(p.remainingAdvance)},{label:"Collectible amount due",value:money(p.collectibleDue),emphasis:"balance"}])+'<p class="lv-doc-note">The project amount due includes applicable advances and write-offs. Individual balances are shown before these credits.</p>':"");
   pages.push(documentPage({title:due?"DUE BILL":"PROJECT STATEMENT",subtitle:p.projectCode,ref:data.report.ageReferenceDate,page:"Page "+(i/10+1)+" of "+Math.max(1,Math.ceil(rows.length/10)),fields:[["Project",p.projectName],["Client",p.client]],qrRequired:true,qrSrc,bodyHtml}));
  }
  return printable(p.projectCode,pages.join(""));
 }catch(e){return unavailable(e);}
}

