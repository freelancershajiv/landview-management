"use client";

import { officeAddress } from "@/lib/site-info";
import {useState,useEffect} from "react";
import {refreshBrowserSession} from "@/lib/staff-session-client";
type Row=Record<string,any>;
const sections=[["project","Projects"],["lead","Enquiries"],["content","Website"],["employee","Team"],["testimonial","Testimonials"]];
const columns:Record<string,string[]>={
 project:["project_name","client_name_snapshot","phone_number_snapshot","location","project_type","public_project_title","public_description","public_display","website_featured","cover_image_url","public_services"],
 employee:["name","designation","public_title","public_bio","photo_url","public_display"],
 lead:["status","admin_notes"],testimonial:["client_name","client_role","quote","published","featured"],content:["content"]};
const check=new Set(["public_display","website_featured","published","featured"]);
const label=(k:string)=>k.replaceAll("_"," ").replace("snapshot","").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/^./,s=>s.toUpperCase());
const nameOf=(r:Row)=>[r.project_code||r.employee_code||r.lead_code,r.project_name||r.name||r.client_name||"Website content"].filter(Boolean).join(" · ");
async function request(action:string,payment?:Row){
 const run=()=>fetch("/api/d1",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,payment}),cache:"no-store"});
 let r=await run();
 if(r.status===401){const token=await refreshBrowserSession();if(token.ok)r=await run();}
 const j=await r.json();
 if(!r.ok||!j.success)throw Error(j.error||"The directory is unavailable.");
 return j.data;
}
export default function Directory({onSave,initialType="project"}:{onSave:()=>void;initialType?:string}){
 const [type,setType]=useState(initialType),[data,setData]=useState<Record<string,Row[]>>({}),[id,setId]=useState(""),[busy,setBusy]=useState(true),[err,setErr]=useState(""),[notice,setNotice]=useState("");
 useEffect(()=>{request("directory").then(setData).catch(e=>setErr(e.message)).finally(()=>setBusy(false));},[]);
 const rows=data[type]||[],row=type==="content"?rows[0]:rows.find(r=>r.id===id);
 const creating=id==="new"&&["project","testimonial"].includes(type);
 const settings=type==="content"&&row?.content?JSON.parse(row.content):{};
 if(type==="content"&&row?.content)settings.general={...settings.general,officeAddress};
 async function save(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;
  const f=new FormData(e.currentTarget),fields:Row={};
  if(type==="content"){
   const content=JSON.parse(String(row?.content));
   for(const [key,v] of f.entries()){
    const [section,k]=key.split(".");
    if(typeof content[section]?.[k]==="string")content[section][k]=v;
   }
   content.general={...content.general,officeAddress};
   fields.content=JSON.stringify(content);
  }else for(const k of columns[type]){
   const v=check.has(k)?f.has(k):String(f.get(k)||"").trim();
   if(creating||v!==(check.has(k)?Boolean(row?.[k]):String(row?.[k]??"")))fields[k]=v;
  }
  if(!Object.keys(fields).length){setNotice("No changes to save.");return;}
  if(!window.confirm("Save changes to "+(row?nameOf(row):"the new "+type)+"?"))return;
  setBusy(true);setErr("");setNotice("");
  try{
   const result=await request("editDirectory",{type,id:row?.id,updated_at:row?.updated_at,code:f.get("code"),fields});
   if(!result?.saved)throw Error("Unable to confirm the change. Refresh before retrying.");
   setNotice("Saved.");setId(result.id);onSave();setData(await request("directory"));
  }catch(e){setErr(e instanceof Error?e.message:"Refresh and try again.");}finally{setBusy(false);}
 }
 return <section className="lvb-card"><h2>Projects &amp; website</h2>
 <nav>{sections.map(([k,name])=><button key={k} disabled={busy} onClick={()=>{setType(k);setId("");setNotice("");setErr("");}} aria-pressed={type===k}>{name}</button>)}</nav>
 {type!=="content"&&<label>Select {type}<select disabled={busy} value={id} onChange={e=>{setId(e.target.value);setErr("");setNotice("");}}><option value="">Choose a record ({rows.length})</option>{["project","testimonial"].includes(type)&&<option value="new">＋ New {type}</option>}{rows.map(r=><option key={r.id} value={r.id}>{nameOf(r)}</option>)}</select></label>}
 {err&&<p role="alert">{err}</p>}{notice&&<p role="status">{notice}</p>}
 {type==="lead"&&row&&<article><p>{[row.name,row.phone,row.email].filter(Boolean).join(" · ")}</p><p>{[row.project_location,row.project_type,row.proposed_floors,row.services].filter(Boolean).join(" · ")}</p><p>{row.message}</p></article>}
 {(row||creating)&&<form key={type+id+row?.updated_at} onSubmit={save}><fieldset disabled={busy} className="lvb-cols">
 {creating&&type==="project"&&<label>File ID<input required name="code" placeholder="LV-000" pattern="LV-[0-9]{3,10}"/></label>}
 {type==="content"?["general","homepage","footer","social"].flatMap(section=>Object.keys(settings[section]||{}).filter(k=>typeof settings[section][k]==="string").map(k=><label key={section+k}>{label(k)}<textarea rows={2} name={section+"."+k} defaultValue={settings[section][k]} readOnly={section==="general"&&k==="officeAddress"}/></label>)):columns[type].map(k=><label key={k}>{check.has(k)?<><input name={k} defaultChecked={!!row?.[k]} type="checkbox"/>{label(k)}</>:<>{label(k)}{["public_description","public_bio","admin_notes","quote"].includes(k)?<textarea rows={4} name={k} defaultValue={row?.[k]||""}/>:<input name={k} defaultValue={row?.[k]||""} required={["project_name","client_name_snapshot","name","client_name"].includes(k)}/>}</>}</label>)}
 </fieldset><button className="lvb-main" disabled={busy} type="submit">Save {type}</button></form>}
 {busy&&<p role="status">Loading…</p>}</section>;
}
