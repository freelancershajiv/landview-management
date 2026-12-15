"use client";
import {useContext, useEffect, useState, type ReactNode} from "react";
import {usePathname} from "next/navigation";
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
  "invoice-center":"invoices","invoices":"invoices","service-payments":"payment","writeoffs":"relief",
  "full-bill-editor":"bill","direct-bill":"bill","add-bill":"bill","reports":"monthly"
};
// Render the existing D1 posting and notification tools within the original sidebar.
export default function ManagementBilling({children}:{children:ReactNode}){
  const path=usePathname();
  const match=/^\/admin\/(?:billing|finance)\/([^/]+)\/?$/.exec(path);
  const tool=/^\/admin\/whatsapp(?:\/|$)/.test(path)?"whatsapp":match?tools[match[1]]:undefined;
  const [file,setFile]=useState("");
  useEffect(()=>{
    const raw=new URLSearchParams(window.location.search).get("fileId")?.trim().toUpperCase()||"";
    setFile(/^LV-\d+$/.test(raw)?raw:"");
  },[path]);
  if(!tool)return <>{children}</>;
  return <Workspace key={path+file} live embedded={tool} fixedProjectId={file||undefined}/>;
}
