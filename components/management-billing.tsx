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
// Render the existing D1 posting and notification tools within the original sidebar.
export default function ManagementBilling({children}:{children:ReactNode}){
  const path=usePathname();
  const match=/^\/admin\/(?:billing|finance)\/([^/]+)\/?$/.exec(path);
  const tool=/^\/admin\/(website|public-testimonials)\/?$/.test(path)?"directory":/^\/admin\/whatsapp(?:\/|$)/.test(path)?"whatsapp":match?tools[match[1]]:undefined;
  if(!tool)return <>{children}</>;
  return <Suspense fallback={<p>Loading…</p>}><ScopedTool path={path} tool={tool}/></Suspense>;
}

function ScopedTool({path,tool}:{path:string;tool:string}){
  const params=useSearchParams();
  const raw=(params.get("fileId")||params.get("projectId")||"").trim().toUpperCase();
  const digits=/^(?:LV-?)?(\d+)$/.exec(raw)?.[1];
  if(raw&&!digits)return <p role="alert">Invalid file ID. Select a project again.</p>;
  const file=digits?"LV-"+digits.replace(/^0+(?=\d)/,"").padStart(3,"0"):undefined;
  return <Workspace key={path+file} live embedded={tool} fixedProjectId={file}/>;
}
