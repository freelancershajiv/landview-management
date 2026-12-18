"use client";
import {useCallback,useState,useEffect} from "react";
import {refreshBrowserSession,signOutBrowserSession,withStaffSessionLock} from "@/lib/staff-session-client";
import InvoiceCenter from "@/components/billing-invoice-center";
import Reports from "@/components/billing-financial-reports";
import Notifications from "@/components/d1-notifications";
import Payment from "@/components/d1-payment";
import Edit from "@/components/d1-edit";
import Directory from "@/components/d1-directory";
import ExecutiveRoleWorkspace from "@/components/executive-role-workspace";
import "./billing.css";

const api="/api/d1";
type Row=Record<string,any>;
const money=(value:number)=>"৳"+Number(value).toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
async function send(action:string,payload:Row={}){
 const r=await fetch(api,{method:"POST",headers:{"content-type":"application/json"},cache:"no-store",body:JSON.stringify({...payload,action})});
 const j=await r.json().catch(()=>null);
 if(!r.ok||!j?.success)throw Object.assign(Error(j?.error||"Service unavailable."),{status:r.status});
 return j;
}
function Login({load,live}:{load:()=>Promise<void>,live:boolean}){
 const [mode,setMode]=useState(()=>typeof window!=="undefined"&&new URLSearchParams(location.search).get("portal")==="client"?"client":"staff"),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 function switchTo(m:string){setMode(m);setError("");setNotice("");}
 async function submit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;
  const form=e.currentTarget,input=Object.fromEntries(new FormData(form));
  setBusy(true);setError("");setNotice("");
  try{
   if(mode==="change"&&input.newPassword!==input.confirm)throw Error("Passwords do not match.");
   const action=mode==="change"?"changePassword":mode==="client"?"clientLogin":"signIn";
   await withStaffSessionLock(()=>send(action,input));form.reset();
   if(mode==="change"){switchTo("staff");setNotice("Password changed. Sign in with your new password.");}
   else await load();
  }catch(e){if((e as {status?:number}).status===409){setMode("change");setError("Please set a new password before signing in.");}else setError(e instanceof Error?e.message:"Sign-in failed.");}
  finally{setBusy(false);}
 }
 return <main className="lvb lvb-entry"><section className="lvb-card">
 <a className="lvb-brand" href="https://www.landview.com.bd"><img width="48" height="48" alt="" src="/land-view-logo.svg"/> LAND VIEW</a>
 <h1>{mode==="change"?"Change password":"Billing sign-in"}</h1>
 <nav>{["staff","client"].map(m=><button key={m} onClick={()=>switchTo(m)} aria-pressed={mode===m}>{m==="client"?"Client":"Staff"}</button>)}</nav>
 {!live&&<p>Preview only. Use the live website to sign in.</p>}
 {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {mode==="change"&&<p>Employee passwords are managed by your administrator.</p>}
 <form key={mode} onSubmit={submit}><fieldset disabled={!live||busy}>
 {mode==="client"?<><label>File ID<input name="projectId" required placeholder="LV-000" autoComplete="username"/></label><label>Registered mobile number<input name="mobile" required type="tel" autoComplete="tel"/></label></>:<>
 <label>User ID<input required autoComplete="username" name="userId"/></label>
 <label>{mode==="change"?"Current password":"Password"}<input name="password" required type="password" autoComplete="current-password"/></label>
 {mode==="change"&&<><label>New password (12 characters or more)<input name="newPassword" type="password" minLength={12} autoComplete="new-password" required/></label><label>Confirm new password<input name="confirm" type="password" autoComplete="new-password" required/></label></>}</>}
 <button className="lvb-main" type="submit">{busy?"Checking…":mode==="change"?"Update password":"Sign in"}</button>
 </fieldset></form>
 {mode!=="client"&&<button className="lvb-link" onClick={()=>switchTo(mode==="change"?"staff":"change")}>{mode==="change"?"Back to sign-in":"Administrator / manager password change"}</button>}
 </section></main>;
}
function Receipts({rows}:{rows:Row[]}){
 const [q,setQ]=useState(""),[page,setPage]=useState(0);
 const match=rows.filter(r=>[r.projectCode,r.projectName,r.receiptCode,r.paymentCode,r.paymentDate].join(" ").toLowerCase().includes(q.toLowerCase())).sort((a,b)=>b.paymentDate.localeCompare(a.paymentDate));
 const start=Math.min(page,Math.max(0,Math.ceil(match.length/25)-1))*25;
 return <section className="lvb-card"><h2>Payment receipts · {match.length}</h2>
 <label>Search receipts<input value={q} onChange={e=>{setPage(0);setQ(e.target.value);}} placeholder="File ID, receipt or payment"/></label>
 <div className="lvb-table"><table><thead><tr>{["File","Project","Date","Payment","Received","Allocated","Advance","Receipt"].map(k=><th key={k}>{k}</th>)}</tr></thead>
 <tbody>{match.slice(start,start+25).map(r=><tr key={r.receiptId}><td>{r.projectCode}</td><td>{r.projectName}</td><td>{r.paymentDate}</td><td>{r.paymentMethod}</td><td>{money(r.amount)}</td><td>{money(r.allocated)}</td><td>{money(r.advance)}</td><td><a href={"/api/d1/document?kind=receipt&id="+encodeURIComponent(r.receiptId)} target="_blank" rel="noopener noreferrer">{r.receiptCode}</a></td></tr>)}</tbody></table></div>
 <nav><button disabled={!start} onClick={()=>setPage(start/25-1)}>Previous</button><span>{match.length?start+1:0}–{Math.min(match.length,start+25)} of {match.length}</span><button disabled={start+25>=match.length} onClick={()=>setPage(start/25+1)}>Next</button></nav></section>;
}
function IssuedCertificates(){
 const [rows,setRows]=useState<Row[]|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  fetch(api+"?view=certificates",{credentials:"same-origin",cache:"no-store",signal:controller.signal}).then(async r=>{
   const j=await r.json();
   if(!r.ok||!j?.success||!Array.isArray(j.data?.certificates))throw Error(j?.error||"Certificate list unavailable.");
   if(!controller.signal.aborted){setRows(j.data.certificates);setError("");}
  }).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Certificate list unavailable.");}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return ()=>controller.abort();
 },[revision]);
 return <section className="lvb-card"><h2>Issued certificates</h2><button disabled={loading} onClick={()=>{setLoading(true);setRevision(n=>n+1);}}>Refresh certificates</button>
 {loading&&<p role="status">Loading certificates…</p>}{error&&<p role="alert">{error}</p>}
 {rows&&<div className="lvb-table"><table><thead><tr><th>Certificate ID</th><th>Subject</th><th>Status</th><th>Issued</th><th>Access</th></tr></thead><tbody>{rows.map(c=><tr key={c.certificateId}><td>{c.certificateId}</td><td>{c.subject||c.category||c.type}</td><td>{c.status}</td><td>{c.issuedAt}</td><td>{c.verificationUrl?<a href={c.verificationUrl} target="_blank" rel="noreferrer">View certificate</a>:"—"}</td></tr>)}</tbody></table></div>}
 {!loading&&!error&&rows?.length===0&&<p>No certificates linked to this account yet. Contact administration about previously issued certificates.</p>}
 </section>;
}
function Portal({data}:{data:Row}){
 if(data.assigned)return <section className="lvb-card"><h2>Assigned projects</h2>{!data.assigned.length&&<p>No assigned projects.</p>}{data.assigned.map((p:Row)=><p key={p.project_code}>{p.project_code} · {p.project_name} · {p.lifecycle_phase}</p>)}</section>;
 return <section className="lvb-card"><h2>{data.project} · {data.name}</h2><p>{data.stage}</p><h2>Amount due · {money(data.due)}</h2><h3>Invoices</h3>{data.invoices.map((i:Row)=><p key={i.code}>{i.date} · {i.code} · {money(i.amount)}</p>)}<h3>Receipts</h3>{data.receipts.map((r:Row)=><p key={r.receipt_code}>{r.payment_date} · {money(r.amount)} · {r.receipt_path?<a href={r.receipt_path} rel="noreferrer" target="_blank">{r.receipt_code}</a>:r.receipt_code}</p>)}</section>;
}
export default function Workspace({live,embedded,fixedProjectId,onBusyChange,directorySection,initialBillCode}:{live:boolean;embedded?:string;directorySection?:"content"|"testimonial";fixedProjectId?:string;onBusyChange?:(v:boolean)=>void;initialBillCode?:string}){
 const [user,setUser]=useState<Row|null>(null),[data,setData]=useState<Row|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(""),[tab,setTab]=useState("invoices");
 const load=useCallback(async()=>{
  setError("");setBusy(true);
  try{
   // Embedded editors already load their own scoped data; reports need a full snapshot.
   const scopedEditor=embedded==="bill"||embedded==="payment"||embedded==="relief"||embedded==="directory"||embedded==="invoices";
   const ownLanding=!embedded&&!new URLSearchParams(location.search).has("tab");
   const read=()=>fetch(api+(scopedEditor?"":"?view=workspace"+(ownLanding?"&portal=1":"")),{cache:"no-store"});
   let r=await read();
   if(r.status===401){
    const refreshed=await refreshBrowserSession();
    if(refreshed.status===401){setData(null);setUser(null);return;}
    if(!refreshed.ok)throw Error("Session validation temporarily unavailable. Retry.");
    r=await read();
   }
   let j=await r.json();
   if(!r.ok||!j?.success||!j.user)throw Error(j?.error||"Workspace unavailable.");
   if(scopedEditor&&j.user.finance){
    // Authoritative identity controls visibility; existing APIs enforce edit permissions.
    j={...j,data:{}};
   }else if(scopedEditor){
    r=await fetch(api+"?view=workspace",{cache:"no-store"});
    j=await r.json();
   }
   if(!r.ok||!j?.success||!j.data||!j.user)throw Error(j?.error||"Workspace unavailable.");
   if(["admin","manager"].includes(j.user.role)&&!new URLSearchParams(location.search).has("tab")&&location.pathname==="/billing"){
    window.location.replace("/admin");return;
   }
   setUser(j.user);setData(j.data);
  }catch(e){setError(e instanceof Error?e.message:"Workspace unavailable.");}finally{setBusy(false);}
 },[embedded]);
 useEffect(()=>{setTab(new URLSearchParams(location.search).get("tab")||"invoices");if(live)void load();else setBusy(false);},[load,live]);
 useEffect(()=>{
  if(!user||embedded)return;
  const ping=async()=>{if(document.hidden)return;try{const r=await refreshBrowserSession();if(r.status===401){setData(null);setUser(null);}}catch{/* Network failure must not erase a valid session. */}};
  const timer=window.setInterval(()=>void ping(),240000);
  const visible=()=>{if(!document.hidden)void ping();};
  document.addEventListener("visibilitychange",visible);window.addEventListener("online",visible);
  return ()=>{window.clearInterval(timer);document.removeEventListener("visibilitychange",visible);window.removeEventListener("online",visible);};
 },[user,embedded]);
 async function logout(){setBusy(true);try{await signOutBrowserSession();setData(null);setUser(null);location.replace("/billing");}catch{setError("Could not sign out. Please retry.");}finally{setBusy(false);}}
 if(!user||!data)return busy?<p className="lvb-load">Loading LAND VIEW…</p>:<>{error&&<p className="lvb-load" role="alert">{error} <button onClick={()=>void load()}>Retry</button></p>}<Login load={load} live={live}/></>;
 if(!embedded&&(user.role==="client"||(user.role==="employee"&&Array.isArray(data.assigned))))return <ExecutiveRoleWorkspace user={user} data={data} busy={busy} error={error} onRefresh={()=>void load()} onLogout={()=>void logout()} certificates={<IssuedCertificates key={String(user.userId||user.name||user.role)}/>}/>;
 const docs=["admin","manager"].includes(user.role);
 const tabs=[["invoices","Invoice Center"],["monthly","Monthly ledger"],...(docs?[["receipts","Receipts"]]:[]),...(user.edit?[["payment","Record payment"],["bill","Bill editor"],["relief","Discounts & write-offs"],["whatsapp","WhatsApp"],["directory","Projects & website"]]:[])];
 const selected=embedded||(tabs.some(([id])=>id===tab)?tab:"invoices");
 if(embedded&&!tabs.some(([id])=>id===embedded))return <p>This account does not have permission for this action.</p>;
 const invoiceCenter=fixedProjectId&&data.invoiceCenter?{...data.invoiceCenter,rows:data.invoiceCenter.rows.filter((r:Row)=>r.projectCode===fixedProjectId)}:data.invoiceCenter;
 return <main className="lvb lvb-work">{!embedded&&<header className="lvb-card"><div className="lvb-bar"><a href="/billing" className="lvb-brand"><img width="42" height="42" alt="" src="/land-view-logo.svg"/>LAND VIEW</a>{docs&&<a href="/admin">Management dashboard</a>}<span>{user.name} · {user.role}</span><button disabled={busy} onClick={()=>void load()}>Refresh</button><button disabled={busy} onClick={()=>void logout()}>Sign out</button></div>
 {user.finance&&<nav>{tabs.map(([id,name])=><button key={id} aria-pressed={selected===id} onClick={()=>{setTab(id);history.replaceState(null,"","/billing?tab="+id);}}>{name}</button>)}</nav>}</header>}
 {error&&<p role="alert">{error}</p>}
 {!user.finance?<><Portal data={data}/><IssuedCertificates key={String(user.userId||user.name||user.role)}/></>:selected==="monthly"?<Reports preview={{live:true,report:data.report,loading:busy,onRefresh:load}}/>:selected==="receipts"?<Receipts rows={data.receipts}/>:selected==="whatsapp"?<Notifications initialCode={fixedProjectId}/>:selected==="directory"?<Directory onSave={load} initialType={directorySection??"project"}/>:selected==="payment"?<Payment onSave={load} fixedProjectId={fixedProjectId} onBusyChange={onBusyChange}/>:selected==="relief"||selected==="bill"?<Edit key={selected+initialBillCode} mode={selected} onSave={load} fixedProjectId={fixedProjectId} initialBillCode={initialBillCode} onBusyChange={onBusyChange}/>:<InvoiceCenter preview={{live:true,documents:docs,editable:user.role==="admin"&&user.edit===true,receipts:docs?data.receipts:undefined,scoped:!!fixedProjectId,serverPaged:embedded==="invoices",fixedProjectId,report:invoiceCenter,loading:busy,onRefresh:load}}/>}
 </main>;
}
