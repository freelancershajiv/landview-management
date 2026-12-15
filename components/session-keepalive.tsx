"use client";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { refreshBrowserSession } from "@/lib/staff-session-client";
const KEEPALIVE_MS=4*60*1000;
export default function SessionKeepAlive(){
 const pathname=usePathname();
 const active=/^\/(admin|projectmanagement)(?:\/|$)/.test(pathname);
 useEffect(()=>{
  if(!active||window.location.hostname!=="app.landview.com.bd")return;
  let stopped=false,last=0;
  const ping=async()=>{
   if(stopped||document.hidden||Date.now()-last<30000)return;
   last=Date.now();
   try{await refreshBrowserSession();}catch{/* Preserve the open form on a temporary failure. */}
  };
  void ping();
  const timer=window.setInterval(()=>void ping(),KEEPALIVE_MS);
  const visible=()=>{if(!document.hidden)void ping();};
  document.addEventListener("visibilitychange",visible);
  window.addEventListener("focus",visible);
  window.addEventListener("online",visible);
  return()=>{stopped=true;window.clearInterval(timer);document.removeEventListener("visibilitychange",visible);window.removeEventListener("focus",visible);window.removeEventListener("online",visible);};
 },[active]);
 return null;
}
