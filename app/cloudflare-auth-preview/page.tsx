"use client";
import {useEffect,useState} from "react";
import Link from "next/link";

type User={name:string;username:string;role:string};
type Invoice={invoiceCode:string;projectCode:string;service:string;issueDate:string;amount:number;allocated:number;status:string};
type Snapshot={snapshotDate:string;summary:{invoiceCount:number;invoiceValue:number;collectibleDue:number};rows:Invoice[]};
const api="/api/cloudflare-auth-preview";
const money=(n:number)=>new Intl.NumberFormat("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
async function call(action:string,input:Record<string,unknown>={}){
 const r=await fetch(api,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...input,action}),cache:"no-store"});
 const data=await r.json();if(!r.ok||!data.success)throw Object.assign(Error(data.error||"Request failed."),{status:r.status});return data;
}
export default function CloudflareAuthPreview(){
 const [user,setUser]=useState<User|null>(null),[username,setUsername]=useState(""),[password,setPassword]=useState(""),[next,setNext]=useState(""),[confirm,setConfirm]=useState(""),[changing,setChanging]=useState(false),[busy,setBusy]=useState(true),[error,setError]=useState(""),[notice,setNotice]=useState(""),[snapshot,setSnapshot]=useState<Snapshot|null>(null),[query,setQuery]=useState(""),[page,setPage]=useState(0);
 useEffect(()=>{let alive=true;fetch(api,{cache:"no-store"}).then(async r=>{if(r.ok){const j=await r.json();if(alive&&j.success)setUser(j.user);}else if(r.status===401){try{const j=await call("refresh");if(alive)setUser(j.user);}catch{/* Fresh login is required. */}}}).catch(()=>{if(alive)setError("Could not check Cloudflare session.");}).finally(()=>{if(alive)setBusy(false);});return()=>{alive=false;};},[]);
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");setNotice("");try{
 if(changing){if(next!==confirm)throw Error("New passwords do not match.");await call("changePassword",{userId:username,password,newPassword:next});setChanging(false);setNotice("Staging password changed. Sign in with your new preview password.");setNext("");setConfirm("");}
 else {const j=await call("signIn",{userId:username,password});setUser(j.user);}
 }catch(e){setError(e instanceof Error?e.message:"Login failed.");if((e as {status?:number}).status===409)setChanging(true);}finally{setPassword("");setBusy(false);}}
 async function loadInvoices(){setBusy(true);setError("");try{
 let r=await fetch(api+"?view=invoices",{cache:"no-store"});if(r.status===401){const j=await call("refresh");setUser(j.user);r=await fetch(api+"?view=invoices",{cache:"no-store"});}
 const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Snapshot unavailable.");setSnapshot(j.data);setPage(0);
 }catch(e){setError(e instanceof Error?e.message:"Invoice load failed.");}finally{setBusy(false);}}
 async function logout(){setBusy(true);setError("");try{await call("logout");setUser(null);setSnapshot(null);}catch(e){setError(e instanceof Error?e.message:"Logout failed.");}finally{setBusy(false);}}
 const rows=(snapshot?.rows||[]).filter(r=>[r.invoiceCode,r.projectCode,r.service,r.status].join(" ").toLowerCase().includes(query.toLowerCase()));
 return <main className="max-w-6xl mx-auto p-4 md:p-8 space-y-4">
 <header><p className="font-semibold text-sm text-emerald-600">LAND VIEW · CLOUDFLARE STAGING</p><h1 className="text-2xl font-bold">Independent login preview</h1><p className="opacity-75 text-sm">Uses the 14 December 2026 account snapshot. Password changes are disabled until cutover. Billing is read-only.</p></header>
 {error&&<p role="alert" className="text-red-600">{error}</p>}{notice&&<p role="status">{notice}</p>}
 {!user?<form className="space-y-3 max-w-md rounded-lg border border-current/20 p-4" onSubmit={submit}>
 <label className="block">User ID<input required autoComplete="username" className="block w-full rounded border bg-transparent p-2" value={username} onChange={e=>setUsername(e.target.value)}/></label>
 <label className="block">{changing?"Current password":"Password"}<input required type="password" autoComplete="current-password" className="block w-full rounded border bg-transparent p-2" value={password} onChange={e=>setPassword(e.target.value)}/></label>
 {changing&&<><label className="block">New password (12+ characters)<input required minLength={12} type="password" autoComplete="new-password" className="block w-full rounded border bg-transparent p-2" value={next} onChange={e=>setNext(e.target.value)}/></label><label className="block">Confirm new password<input required type="password" autoComplete="new-password" className="block w-full rounded border bg-transparent p-2" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label></>}
 <button disabled={busy} className="rounded bg-emerald-700 text-white px-4 py-2 disabled:opacity-50" type="submit">{changing?"Change preview password":"Sign in to Cloudflare"}</button>
 <button disabled={busy} className="block underline text-sm" type="button" onClick={()=>{setChanging(v=>!v);setError("");setPassword("");setNext("");setConfirm("");}}>{changing?"Back to sign in":"Change preview password"}</button>
 </form>:<>
 <div className="rounded-lg border border-current/20 p-4 space-y-3"><p><strong>{user.name}</strong> — {user.role}</p><p className="text-sm">Authenticated by Cloudflare D1, not Supabase.</p><div className="flex flex-wrap gap-3">{user.role==="admin"&&<Link href="/cloudflare-auth-preview/billing" prefetch={false} className="rounded bg-emerald-700 text-white px-4 py-2">Open Billing Workspace</Link>}{user.role==="admin"&&<button disabled={busy} onClick={loadInvoices} className="rounded bg-emerald-700 text-white px-4 py-2 disabled:opacity-50">Load Cloudflare invoices</button>}<button disabled={busy} onClick={logout} className="rounded border px-4 py-2">Sign out</button></div></div>
 {snapshot&&<section className="space-y-3"><h2 className="font-semibold">Invoice snapshot — {snapshot.snapshotDate}</h2><div className="grid grid-cols-1 sm:grid-cols-3 gap-2">{[["Invoices",String(snapshot.summary.invoiceCount)],["Value","BDT "+money(snapshot.summary.invoiceValue)],["Collectible due","BDT "+money(snapshot.summary.collectibleDue)]].map(([k,v])=><div key={k} className="rounded border p-3"><div className="text-sm opacity-75">{k}</div><strong>{v}</strong></div>)}</div><label>Search invoices<input className="block rounded border bg-transparent p-2" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{["Invoice","Project","Service","Date","Amount","Allocated","Status"].map(h=><th key={h} className="text-left p-2">{h}</th>)}</tr></thead><tbody>{rows.slice(page*25,page*25+25).map(r=><tr key={r.invoiceCode} className="border-t"><td className="p-2">{r.invoiceCode}</td><td className="p-2">{r.projectCode}</td><td className="p-2">{r.service}</td><td className="p-2">{r.issueDate}</td><td className="p-2 text-right">{money(r.amount)}</td><td className="p-2 text-right">{money(r.allocated)}</td><td className="p-2">{r.status}</td></tr>)}</tbody></table></div><div className="flex items-center gap-3"><button disabled={!page} onClick={()=>setPage(p=>p-1)} className="border rounded px-3 py-1 disabled:opacity-40">Previous</button><span>{rows.length?page*25+1:0}–{Math.min(rows.length,(page+1)*25)} of {rows.length}</span><button disabled={(page+1)*25>=rows.length} onClick={()=>setPage(p=>p+1)} className="border rounded px-3 py-1 disabled:opacity-40">Next</button></div></section>}
 </>}
 </main>;
}
