"use client";
import {Suspense,useEffect,useState} from "react";
import {useSearchParams} from "next/navigation";
import Projects from "@/app/admin/projects/page";
import Detail from "@/app/admin/projects/[projectId]/page";
const rows=Array.from({length:156},(_,i)=>({project_code:"LV-"+String(156-i).padStart(3,"0"),project_name:"Residential design project "+i,client_name_snapshot:"Example Client "+i,phone_number_snapshot:"01800000000",location:"Feni Sadar, Feni",project_type:i%2?"Commercial":"Residential",lifecycle_phase:i>=63?"Completed":i%2?"Design Stage":"Supervision / Construction Stage",updated_at:"today"}));
const rights={admin:true,create:true,billing:true,visits:true,workflow:true,documents:true};

function View(){
 const params=useSearchParams(),[ready,setReady]=useState(false);
 useEffect(()=>{
 const old=window.fetch;
 window.fetch=async(input,init)=>{
 const url=new URL(input instanceof Request?input.url:String(input),location.href),view=url.searchParams.get("view");
 if(url.pathname!=="/api/admin/project-register"&&url.pathname!=="/api/billing/project-statement"&&url.pathname!=="/api/lifecycle")return old(input,init);
 const data=url.pathname.includes("project-statement")?{project:{code:"LV-156"},totals:{billedNetAfterAdjustments:5000,receivedPayments:4000,remainingAdvanceAfterOffsets:0,amountDue:1000,engineeringDue:1000,otherDue:0,supervisionDue:0},invoices:[],payments:[]}:view==="workflow"?{tasks:[{task_code:"T1",status:"Pending",task_title:"Architecture",progress:0}],people:[]}:view==="visits"?{visits:[{code:"V1",purpose:"Inspection"}]}:view==="documents"?{docs:[]}:url.searchParams.get('code')?{project:rows[0],rights}:{rows,rights};
 return Response.json({success:true,data});
 };setReady(true);
 return ()=>{window.fetch=old};
 },[]);
 const [width,setWidth]=useState(1200);
 return <div style={{maxWidth:"100%",padding:8,margin:"auto",width:width+16}}>
 <p>Sample data only · <button onClick={()=>setWidth(320)}>Mobile 320</button> · <button onClick={()=>setWidth(390)}>Mobile 390</button> · <button onClick={()=>setWidth(1200)}>Desktop</button> · <a href="?tab=overview">Open dashboard</a> · <a href="?list=1">Register</a></p>
 {ready&&(params.get("tab")?<Detail/>:<Projects/>)}</div>
}
export default function Sample(){return <Suspense><View/></Suspense>}
