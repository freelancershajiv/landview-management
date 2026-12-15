"use client";
import {useState} from "react";
import Admin from "@/components/erp8-review-admin";
import Employee from "@/components/erp8-review-employee";
import Client from "@/components/erp8-review-client";
type Role="admin"|"employee"|"client";
const names={admin:"Admin & Manager",employee:"Employee",client:"Client"};
const menus={admin:["Dashboard","Projects","Proposals","Billing & invoices","Project management","Site visits","Certificates","WhatsApp ERP","Employees","Website content","Settings & access"],employee:["Dashboard","Assigned projects","Site visits","New site","Field & files","Certificates","My profile"],client:["Dashboard","Project progress","Invoices & payments","Documents","Site visits","Certificates","Contact LAND VIEW"]};
export default function ReviewWorkspace(){
 const [role,setRole]=useState<Role>("admin");
 const [entered,setEntered]=useState(false);
 const [open,setOpen]=useState(false);
 const [notice,setNotice]=useState("");
 const [dark,setDark]=useState(false);
 function changeTheme(){const next=document.documentElement.dataset.theme!=="dark";document.documentElement.dataset.theme=next?"dark":"light";setDark(next);}
 if(!entered)return <div className="lv8-review-entry"><div className="lv8-review-entry-card"><img src="/land-view-logo.svg" width={76} height={76} alt="LAND VIEW logo"/><h1>LAND VIEW ERP 8.0</h1><p>Architects &amp; Engineers · Protected visual review</p><p>This preview uses fictional data. You have reached the Vercel-protected review; no ERP password is required here.</p><button onClick={()=>setEntered(true)}>Enter dashboard preview</button></div></div>;
 return <div className="lv8-review">
  <aside className={"lv8-review-side"+(open?" open":"")}><div className="lv8-review-brand"><img src="/land-view-logo.svg" width={42} height={42} alt="LAND VIEW logo"/><div><strong>LAND VIEW</strong><small>Architects &amp; Engineers</small></div></div><p>{names[role]} workspace</p><nav aria-label="Sample navigation">{menus[role].map((item,i)=><button key={item} aria-current={i===0?"page":undefined} onClick={()=>{setNotice(i===0?"":"Visual review only — this module is not connected to production.");setOpen(false);}}>{item}</button>)}</nav></aside>
  <div className="lv8-review-main"><header className="lv8-review-top"><button className="lv8-review-menu" aria-label="Toggle navigation" onClick={()=>setOpen(!open)}>☰</button><strong>ERP 8.0 · Visual review</strong><div className="lv8-review-controls"><label>Role <select value={role} onChange={event=>{setRole(event.target.value as Role);setNotice("");setOpen(false);}}>{Object.entries(names).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><button onClick={changeTheme}>{dark?"Light":"Dark"} mode</button><button onClick={()=>setEntered(false)}>Exit</button></div></header><p className="lv8-review-banner">Preview only · Sample records · Live ERP actions disabled. {notice}</p>
  <section className={"lv8-review-dashboard "+(role==="admin"?"portal-admin":role==="employee"?"portal-employee":"lv-client-shell")} onClickCapture={event=>{const target=event.target as HTMLElement;const action=target.closest("a,button");if(!action)return;if(action.tagName==="A"&&(action.getAttribute("href")||"").startsWith("#"))return;if(action.tagName==="BUTTON"&&/refresh/i.test(action.textContent||""))return;event.preventDefault();event.stopPropagation();setNotice("Visual review only — no live action was performed.");}}>
  {role==="admin"?<Admin/>:role==="employee"?<Employee view="dashboard"/>:<Client/>}</section></div>
 </div>;
}
