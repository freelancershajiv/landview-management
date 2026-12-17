"use client";
import {Suspense, useContext, type ReactNode} from "react";
import {usePathname,useSearchParams} from "next/navigation";
import dynamic from "next/dynamic";
import {BillingDocumentScope} from "@/components/billing-document-scope";

const Workspace=dynamic(()=>import("@/app/billing/workspace"),{loading:()=> <p>Loading billing…</p>});
type Scope={fixedProjectId:string;onBusyChange:(busy:boolean)=>void};
export function ManageBill(props:Scope){return <Workspace live embedded="bill" {...props}/>;}
export function ManagePayment(props:Scope){return <Workspace live embedded="payment" {...props}/>;}
export function ManageInvoice(){
  const scope=useContext(BillingDocumentScope);
  return <Workspace live embedded="invoices" fixedProjectId={scope?.projectId}/>;
}

const tools: Record<string,string>={
  "invoice-center":"invoices","invoices":"invoices","bills":"bill","service-payments":"payment","writeoffs":"relief",
  "full-bill-editor":"bill","direct-bill":"bill","add-bill":"bill","reports":"monthly"
};
export function ManageWebsite(){
  return <Suspense fallback={<p>Loading website content…</p>}><ScopedTool path="/admin/website" tool="directory"/></Suspense>;
}

// Embed D1 billing tools only. WhatsApp routes must render their own page.
export default function ManagementBilling({children}:{children:ReactNode}){
  const path=usePathname();
  const match=/^\/admin\/(?:billing|finance)\/([^/]+)\/?$/.exec(path);
  const tool=match?tools[match[1]]:undefined;
  if(!tool)return <>{children}</>;
  return <Suspense fallback={<p>Loading…</p>}><ScopedTool path={path} tool={tool}/></Suspense>;
}

function ScopedTool({path,tool}:{path:string;tool:string}){
  const params=useSearchParams();
  const raw=(params.get("fileId")||params.get("projectId")||"").trim().toUpperCase();
  const digits=/^(?:LV-?)?(\d+)$/.exec(raw)?.[1];
  if(raw&&!digits)return <p role="alert">Invalid file ID. Select a project again.</p>;
  const file=digits?"LV-"+digits.replace(/^0+(?=\d)/,"").padStart(3,"0"):undefined;
  if(tool==="directory"){
    const section=params.get("section")==="testimonial"?"testimonial":"content";
    return <Workspace key={section} live embedded="directory" directorySection={section}/>;
  }
  const initialBillCode=tool==="bill"?params.get("billCode")?.trim().slice(0,150):undefined;
  return <Workspace key={path+file+initialBillCode} live embedded={tool} fixedProjectId={file} initialBillCode={initialBillCode}/>;
}
