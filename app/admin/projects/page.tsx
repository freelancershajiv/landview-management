"use client";
import Link from "next/link";
import {useState,useMemo,useRef} from "react";
import {drive,projectList,projectType,stages,stageName,pageSize,type Project,type Rights} from "@/lib/project-register";
import {billingPath,endpoint,External,Stage,useResource} from "./register-ui";

export default function Projects(){
  const {data,state,refresh}=useResource<{rows:Project[];rights:Rights}>(endpoint);
  const [scope,setScope]=useState("Ongoing"),[query,setQuery]=useState(""),[phase,setPhase]=useState(""),[type,setType]=useState("");
  const [page,setPage]=useState(1),[selected,select]=useState<Project>();
  const dialog=useRef<HTMLDialogElement>(null);
  const rows=data?.rows||[],rights=data?.rights;
  const types=Array.from(new Set(rows.map(projectType).filter(Boolean))).sort();
  const done=rows.filter(p=>p.lifecycle_phase==="Completed").length;
  const filtered=useMemo(()=>projectList(rows,scope,query,phase,type),[rows,scope,query,phase,type]);
  const total=filtered.length,pages=Math.max(1,Math.ceil(total/pageSize)),current=Math.min(page,pages),start=(current-1)*pageSize;
  const id=selected?.project_code||"",base="/admin/projects/"+encodeURIComponent(id);
  function reset(){setPage(1);setQuery("");setPhase("");setScope("Ongoing");setType("");}
  return <main className="pr6">
    <header><div><small>Project register</small><h1>Projects</h1></div>
      <div className="pr-tools"><button data-lv-button="secondary" onClick={refresh} disabled={!data}>Refresh</button>{rights?.create&&<Link className="pr-main" data-lv-button="primary" href="/admin/projects/new">+ New Project</Link>}</div>
    </header>
    {state}
    {data&&<>
    <div className="pr-switch" aria-label="Project status">{["All","Ongoing","Completed"].map((name,i)=>
      <button key={name} data-lv-button={scope===name?"primary":"secondary"} aria-pressed={scope===name} onClick={()=>{setScope(name);setPhase("");setPage(1);}}>{name} <strong>{[rows.length,rows.length-done,done][i]}</strong></button>)}</div>
    <section className="pr-box">
      <div className="pr-search">
        <input aria-label="Search projects" type="search" placeholder="File ID, client, phone or location" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/>
        <select aria-label="Filter by stage" value={phase} disabled={scope==="Completed"} onChange={e=>{setPhase(e.target.value);setPage(1);}}><option value="">All stages</option>{stages.filter(s=>scope==="All"||s!=="Completed").map(s=><option value={s} key={s}>{stageName(s)}</option>)}</select>
        <select aria-label="Filter by type" value={type} onChange={e=>{setType(e.target.value);setPage(1);}}><option value="">All types</option>{types.map(t=><option key={t}>{t}</option>)}</select>
        <button data-lv-button="secondary" onClick={reset}>Reset</button>
      </div>
      <div className="pr-grid pr-head" aria-hidden="true"><span>Project</span><span>Client</span><span>Location</span><span>Current stage</span><span>Actions</span></div>
      {filtered.slice(start,start+pageSize).map(p=>{
        const code=p.project_code,href="/admin/projects/"+encodeURIComponent(code);
        return <article key={code} className="pr-grid">
          <div className="pr-id"><Link prefetch={false} href={href}>{code}</Link><span>{projectType(p)||"—"}</span></div>
          <div className="pr-client"><strong>{p.client_name_snapshot||p.project_name||"—"}</strong>{p.project_name&&p.project_name!==p.client_name_snapshot&&<span>{p.project_name}</span>}</div>
          <div className="pr-location">{p.location||"—"}</div>
          <div className="pr-phase"><Stage value={p.lifecycle_phase}/></div>
          <div className="pr-tools"><Link data-lv-button="secondary" prefetch={false} aria-label={"Open "+code} href={href}>Open</Link><button data-lv-button="secondary" type="button" className="pr-more" title="Project actions" aria-label={"Actions for "+code} onClick={()=>{select(p);dialog.current?.showModal();}}>⋮</button></div>
        </article>;
      })}
      {!total&&<div className="pr-pad"><p>No matching projects in {scope.toLowerCase()}.</p><button onClick={()=>{reset();setScope("All");}}>Show all projects</button></div>}
      <div className="pr-foot"><span>{total?start+1:0}–{Math.min(start+pageSize,total)} of {total}</span><div className="pr-tools">
        <button disabled={current===1} onClick={()=>{setPage(current-1);window.scrollTo(0,0);}}>Previous</button>
        <span>{current} / {pages}</span><button disabled={current===pages} onClick={()=>{setPage(current+1);window.scrollTo(0,0);}}>Next</button></div>
      </div>
    </section></>}
    <dialog ref={dialog} aria-label="Project actions" onClick={e=>{if(e.target===dialog.current)dialog.current?.close();}}>
      <div className="pr-pad">
        <div className="pr-foot"><h2>{id}</h2><button onClick={()=>dialog.current?.close()}>Close</button></div>
        <p>{selected?.client_name_snapshot||selected?.project_name}</p>
        <div className="pr-options" onClick={()=>dialog.current?.close()}>
          <Link href={base}>Open project</Link>
          {rights?.admin&&<><Link href={base+"?tab=settings"}>Edit project</Link><Link href={base+"?tab=workflow"}>Change stage</Link></>}
          {rights?.billing&&<><Link href={base+"?tab=billing"}>Open billing</Link><Link href={billingPath(id,"invoice-center")}>Generate invoice</Link></>}
          {selected&&<External href={drive(selected)}>Open Drive</External>}
          {rights?.admin&&<Link href={"/admin/whatsapp?fileId="+encodeURIComponent(id)}>WhatsApp settings</Link>}
        </div>
      </div>
    </dialog>
  </main>;
}
