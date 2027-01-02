"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import DueBillButton from "@/components/due-bill-button";
import {useParams,useSearchParams} from "next/navigation";
import {useState,Suspense,type FormEvent} from "react";
import {drive,safeUrl,settingsFields,projectType,stages,stageName,type Project,type Rights} from "@/lib/project-register";
import type {ProjectStatementV43} from "@/lib/project-statement-v43";
import {billingPath,endpoint,External,Stage,request,useResource} from "../register-ui";
import {ProjectControls} from "./project-controls";

const DesignBooks=dynamic(()=>import("./design-books"));

type Props={p:Project;rights:Rights};
const money=(n:number)=>"৳"+n.toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
const view=(p:Project,name:string)=>endpoint+"?code="+encodeURIComponent(p.project_code)+"&view="+name;

function Fields({items}:{items:[string,unknown][]}){
  return <dl className="pr-fields">{items.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{String(v??"").trim()||"—"}</dd></div>)}</dl>;
}

function Billing({p}:{p:Project}){
  const id=p.project_code;
  const {data,state,refresh}=useResource<ProjectStatementV43>("/api/billing/project-statement?projectId="+encodeURIComponent(id));
  const t=data?.totals;
  return <section className="pr-box pr-pad">
    <div className="pr-foot"><h2>Billing</h2><div className="pr-tools">
      <Link href={billingPath(id)}>Manage billing</Link><Link className="pr-main" data-lv-button="primary" href={billingPath(id,"invoice-center")}>Invoice Center</Link><button onClick={refresh}>Refresh</button>
    </div></div>
    {state}
    {data&&t&&data.project.code===id&&<>
      <Fields items={[["Net billed",money(t.billedNetAfterAdjustments)],["Payments",money(t.receivedPayments)],["Remaining advance",money(t.remainingAdvanceAfterOffsets)],["Outstanding",money(t.amountDue)]]}/>
      <h3>Invoices</h3>
      {([["engineering","Engineering Bill",t.engineeringDue],["other","Other Services Bill",t.otherDue],["supervision","Supervision Bill",t.supervisionDue]] as const).map(([key,label,amount])=>
        <div className="pr-line" key={key}><div><strong>{label}</strong><p>Due {money(amount)}</p></div>
          <Link href={billingPath(id,"invoice-center")+"&category="+key}>View invoices</Link>
        </div>)}
      <details><summary>Services and discounts ({data.invoices.length})</summary>{data.invoices.map((r,i)=><div key={i} className="pr-line"><div><strong>{r.service}</strong><p>{r.billCode} · {r.billDate}</p></div><div>Net {money(r.net)}{r.directDiscount>0&&<p>Discount {money(r.directDiscount)}</p>}</div></div>)}</details>
      <details><summary>Payment history ({data.payments.length})</summary>{data.payments.map(r=><div key={r.paymentCode} className="pr-line"><div>{r.date} · {r.method}<p>{r.paymentCode} {r.receiptCode}</p></div><strong>{money(r.amount)}</strong></div>)}</details>
      <div className="pr-tools"><External href={"/api/d1/statement?project="+id}>Project statement</External>{t.amountDue>0.009&&<DueBillButton projectCode={id} label="Due bill"/>}</div>
    </>}
    {data&&data.project.code!==id&&<p role="alert">The billing record did not match this file.</p>}
  </section>;
}

function Visits({p}:{p:Project}){
  const {data,state}=useResource<{visits:{code:string;date:string;purpose:string;by:string;notes:string;action:string;status:string;photo:boolean;problem:boolean}[]}>(view(p,"visits"));
  return <section className="pr-box pr-pad"><div className="pr-foot"><h2>Site visits</h2><Link href="/admin/site-visits">Schedule & history</Link></div>
    {state}{data&&!data.visits.length&&<p>No visits recorded.</p>}
    {data?.visits.map(v=><article key={v.code} className="pr-entry"><small>{v.date} · {v.code} {v.status}</small><h3>{v.purpose||"Site visit"}</h3>
      {v.by&&<p>{v.by}</p>}{v.notes&&<p>{v.notes}</p>}{v.action&&<p>Follow-up · {v.action}</p>}
      <div className="pr-tools">{v.photo&&<External href={"/api/site-visits/media?kind=visit&visitId="+encodeURIComponent(v.code)}>Visit photo</External>}
      {v.problem&&<External href={"/api/site-visits/media?kind=problem&visitId="+encodeURIComponent(v.code)}>Issue photo</External>}</div>
    </article>)}
  </section>;
}
function Files({p}:{p:Project}){
  const {data,state}=useResource<{docs:Record<string,string>[]}>(view(p,"documents"));
  return <>{state}{data&&!data.docs.length&&<p>No registered files.</p>}{data?.docs.map((r,i)=><div key={i} className="pr-line"><div>{r.title||r.document_type}<p>{r.document_date} {r.workflow_status}</p></div><External href={safeUrl(r.drive_file_url)}>Open</External></div>)}</>;
}
function Overview({p,rights}:Props){
  const [files,setFiles]=useState(false);
  return <section className="pr-box pr-pad">
    <h2>Project details</h2>
    <Fields items={[["Client",p.client_name_snapshot],["Phone",p.phone_number_snapshot],["Location",p.location],["Project type",projectType(p)],["Area",p.project_area_text||p.plot_area],["Floors",p.number_of_stories_text||p.floors],["Start date",p.start_date],["Referred by",p.referred_by]]}/>
    {p.notes&&<p>{p.notes}</p>}
    <h3>Delivery stages</h3><div className="pr-track">{stages.map((s,i)=><div key={s} aria-current={p.lifecycle_phase===s?"step":undefined}><strong>{stageName(s)}</strong><p>{i<3?p[["design_stage_status","approval_stage_status","supervision_stage_status"][i]]:i===stages.indexOf(p.lifecycle_phase)?"Current":i<stages.indexOf(p.lifecycle_phase)?"Completed":"Pending"}</p></div>)}</div>
    <div className="pr-tools">
      <External href={drive(p)}>Project Drive</External><External href={safeUrl(p.location_tag)}>Map</External>
      {rights.documents&&<><Link href={"/admin/projects/"+p.project_code+"/references"}>Reference images</Link><External href={safeUrl(p.documents_folder_url)}>Documents folder</External><External href={safeUrl(p.invoices_folder_url)}>Invoices folder</External></>}
    </div>
    {rights.documents&&<details onToggle={e=>setFiles(e.currentTarget.open)}><summary>Registered documents</summary>{files&&<Files p={p}/>}</details>}
  </section>;
}

function Settings({p,rights,save,busy}:{save:(body:object)=>void;busy:boolean}&Props){
  const code=p.project_code;
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const changes=Object.fromEntries(Array.from(new FormData(e.currentTarget)).filter(([k,v])=>String(v).trim()!==String(p[k]??"")));
    if(!Object.keys(changes).length)return window.alert("No changes to save.");
    const notice="phone_number_snapshot" in changes?" WhatsApp alerts will pause until you verify the new phone number.":"";
    if(window.confirm("Save changes to "+code+"?"+notice))save({action:"edit",version:p.updated_at,changes});
  }
  return <section className="pr-box pr-pad"><h2>Settings</h2>
    {rights.admin?<><div className="pr-tools">
      <Link href={"/admin/whatsapp?fileId="+code}>WhatsApp settings</Link>
      <Link href={"/admin/projects/locations?project="+code}>Structured address</Link>
      <Link href={"/admin/public-portfolio?project="+code}>Website management</Link>
    </div><p>Website · {p.public_display?"Shown":"Hidden"} · WhatsApp alerts · {p.whatsapp_updates_enabled?"Enabled":"Off"}</p>
    <form onSubmit={submit}><fieldset disabled={busy}><legend>Edit project</legend>
      <div className="pr-form">{settingsFields.map(([key,name])=><label key={key}>{name}
        {key==="notes"?<textarea name={key} rows={3} defaultValue={String(p[key]??"")}/>:<input name={key} type={key==="start_date"?"date":key.endsWith("_url")?"url":"text"} defaultValue={String(p[key]??"")}/>}
      </label>)}</div>
      <button className="pr-main" data-lv-button="primary" type="submit">{busy?"Saving…":"Save changes"}</button>
    </fieldset></form></>:<p>Contact an administrator to change project settings.</p>}
  </section>;
}
function Dashboard({code}:{code:string}){
  const params=useSearchParams();
  const requested=params.get("tab")||"overview";
  const tab=({workflow:"overview",team:"settings",finance:"billing",activity:"overview",documents:"overview"} as Record<string,string>)[requested]||requested;
  const {data,state,refresh}=useResource<{project:Project;rights:Rights}>(endpoint+"?code="+encodeURIComponent(code));
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  async function save(body:object,lifecycle=false){
    if(busy)return;
    setBusy(true);setError("");setNotice("");
    try{
      await request(lifecycle?"/api/lifecycle":endpoint,{...body,code,projectId:code});
      setNotice("Saved · "+code);refresh();
    }catch(e){setError(e instanceof Error?e.message:"Unable to confirm this change.");}
    finally{setBusy(false);}
  }
  const p=data?.project,rights=data?.rights;
  const tabs=[["overview","Overview"],...(rights?.documents?[["design-books","Design Books"]]:[]),...(rights?.billing?[["billing","Billing"]]:[]),...(rights?.visits?[["visits","Site Visits"]]:[]),["settings","Settings"]];
  return <main className="pr6">
    <Link className="pr-back" href="/admin/projects">← Projects</Link>
    {state}
    {p&&rights&&<>
      <header><div><small>{p.project_code}</small><h1>{p.project_name||p.client_name_snapshot||code}</h1><p>{p.client_name_snapshot} · {p.location}</p></div>
        <div className="pr-tools"><Stage value={p.lifecycle_phase}/>{rights.documents&&<><Link href={"/admin/office-registers?file="+code}>Client documents</Link><Link href={"/admin/office-registers?kind=books&file="+code}>Book register</Link></>}{rights.billing&&<Link className="pr-main" data-lv-button="primary" href={billingPath(code,"invoice-center")}>Generate invoice</Link>}</div>
      </header>
      <nav className="pr-switch" aria-label="Project tabs">{tabs.map(([k,name])=><Link key={k} href={"?tab="+k} prefetch={false} scroll={false} data-lv-button={tab===k?"primary":"secondary"} aria-current={tab===k?"page":undefined} onClick={e=>{if(busy)e.preventDefault();else{setNotice("");setError("");}}}>{name}</Link>)}</nav>
      {error&&<p role="alert" className="pr-alert">{error} <button onClick={()=>{setError("");refresh();}}>Refresh</button></p>}
      {notice&&<p role="status">{notice}</p>}
      {tab==="design-books"&&rights.documents&&p.project_code===code?<DesignBooks key={code} p={p}/>:tab==="billing"&&rights.billing?<Billing p={p}/>:tab==="visits"&&rights.visits?<Visits p={p}/>:tab==="settings"?<>
        {rights.handover&&<ProjectControls p={p} rights={rights} save={save} busy={busy}/>}
        <Settings p={p} rights={rights} save={save} busy={busy}/>
      </>:<Overview p={p} rights={rights}/>}
    </>}
  </main>;
}
export default function ProjectPage(){
  const params=useParams<{projectId:string}>();
  const code=String(params.projectId||"").toUpperCase().replace(/^(?:LV-?)?(\d+)$/,(_,n:string)=>"LV-"+n.padStart(3,"0"));
  return <Suspense fallback={<p>Loading project…</p>}><Dashboard key={code} code={code}/></Suspense>;
}
