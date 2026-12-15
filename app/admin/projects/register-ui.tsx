"use client";
import {useEffect,useState} from "react";
import {stageName,stages} from "@/lib/project-register";
import "./register-v6.css";

export const endpoint="/api/admin/project-register";
export async function request(url:string,body?:unknown,signal?:AbortSignal){
  const r=await fetch(url,{cache:"no-store",credentials:"same-origin",signal,...(body?{method:url===endpoint?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const j=await r.json().catch(()=>null);
  if(!r.ok||!j?.success||!j.data)throw Error(j?.error||"Request failed. Refresh and try again.");
  return j.data;
}
export function useResource<T>(url:string){
  const [revision,setRevision]=useState(0);
  const [result,set]=useState<{key:string;data?:T;error?:string}>({key:""});
  const key=url+"#"+revision;
  useEffect(()=>{
    if(!url)return;
    const ac=new AbortController();
    request(url,undefined,ac.signal).then(data=>{if(!ac.signal.aborted)set({key,data});}).catch(e=>{if(!ac.signal.aborted)set({key,error:e.message});});
    return ()=>ac.abort();
  },[key,url]);
  const refresh=()=>setRevision(v=>v+1);
  const data=result.key===key?result.data:undefined;
  const error=result.key===key&&result.error;
  const state=error?<div className="pr-alert" role="alert">{error} <button type="button" onClick={refresh}>Retry</button></div>:!data?<p role="status">Loading…</p>:null;
  return {data,state,refresh};
}
export function Stage({value}:{value:string}){
  return <span className="pr-stage" data-phase={stages.indexOf(value)}>{stageName(value)}</span>;
}
export const billingPath=(id:string,path="project")=>"/admin/billing/"+path+"?fileId="+encodeURIComponent(id);
export function External({href,children}:{href:string;children:React.ReactNode}){
  return href?<a href={href} target="_blank" rel="noopener noreferrer">{children} ↗</a>:null;
}
