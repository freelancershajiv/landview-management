"use client";
import {Suspense,useEffect,useState} from "react";
import {useSearchParams} from "next/navigation";
import Link from "next/link";
import {refreshBrowserSession} from "@/lib/staff-session-client";
import styles from "./page.module.css";
type PlanRow={date:string;label:string;amount:string};
type EventRow={kind:string;id:string;reference:string;date:string;status:string;amount:string};
type History={key:string;kind:string;at:string;actor:string;note:string;collectible:string;schedule?:PlanRow[];total?:string;month?:string;entries?:EventRow[];entryFingerprint?:string;revision:number};
type Due={id:string;reference:string;issuedAt:string;superseded:boolean;current:boolean;amount:string;paid:string;remaining:string;path:string};
type Receipt={id:string;receipt_code:string;payment_date:string;amount:string;status:string;printable:boolean};
type Snapshot={project:string;revision:number;collectible:string;page:number;more:boolean;canEdit:boolean;due:Due[];receipts:Receipt[];timeline:EventRow[];plans:History[];checkpoints:History[];masterLinks:{category:string;path:string}[]};
async function read(path:string,init:RequestInit={}){let r=await fetch(path,{cache:"no-store",...init});if(r.status===401&&(await refreshBrowserSession()).ok)r=await fetch(path,{cache:"no-store",...init});return r;}
const money=(value:string)=>"৳"+Number(value).toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
const date=(value:string)=>value?.slice(0,10)||"—";
const share=(path:string,ref:string)=>"https://wa.me/?text="+encodeURIComponent("LAND VIEW Architects & Engineers · "+ref+"\nVerify: https://app.landview.com.bd"+path);
function Lifecycle(){
 const params=useSearchParams(),initial=params.get("fileId")||"";
 const [project,setProject]=useState(initial),[data,setData]=useState<Snapshot|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[note,setNote]=useState(""),[planNote,setPlanNote]=useState(""),[month,setMonth]=useState(""),[plan,setPlan]=useState<PlanRow[]>([]),[selected,setSelected]=useState<string[]>([]),[sharePaths,setSharePaths]=useState<Record<string,string>>({});
 async function load(code:string,page=1){
  if(!/^LV-\d{1,10}$/.test(code)){setError("Enter a file ID such as LV-178.");return;}
  setBusy(true);setError("");setData(null);setSelected([]);setSharePaths({});setNote("");setPlanNote("");
  try{const r=await read("/api/d1?view=lifecycle&project="+encodeURIComponent(code)+"&page="+page,{cache:"no-store"}),j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Could not load project.");setData(j.data);setPlan(j.data.plans[0]?.schedule||[]);}
  catch(e){setError(e instanceof Error?e.message:"Could not load project.");}finally{setBusy(false);}
 }
 useEffect(()=>{if(!initial)return;const timer=window.setTimeout(()=>void load(initial),0);return ()=>window.clearTimeout(timer);},[initial]);
 async function save(kind:"plan"|"checkpoint"){
  const reason=kind==="plan"?planNote:note;
  if(!data||busy||reason.trim().length<12)return;
  setBusy(true);setError("");
  try{
   const previous=(kind==="plan"?data.plans:data.checkpoints)[0]?.key??null;
   const r=await read("/api/d1",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"billingLifecycleSave",payment:{project:data.project,kind,previous,revision:data.revision,submissionKey:crypto.randomUUID(),note:reason,...(kind==="plan"?{schedule:plan}:{month})}})});
   const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Save not confirmed. Refresh before retrying.");
   await load(data.project,data.page);
  }catch(e){setError(e instanceof Error?e.message:"Save not confirmed. Refresh before retrying.");}finally{setBusy(false);}
 }
 async function receiptShare(id:string){
  if(!data)return;
  setBusy(true);setError("");
  try{const r=await read("/api/d1/document?kind=receipt&share=1&id="+encodeURIComponent(id),{cache:"no-store"}),j=await r.json();if(!r.ok||j.project!==data.project||!/^\/verify\/receipt\/[a-zA-Z0-9_-]+$/.test(j.path))throw Error("Receipt verification unavailable.");setSharePaths(p=>({...p,[id]:j.path}));}
  catch{setError("Receipt verification unavailable.");}finally{setBusy(false);}
 }
 const printUrl=data?"/api/d1/statement?kind=receipts&project="+encodeURIComponent(data.project)+selected.map(id=>"&receipt="+encodeURIComponent(id)).join(""):"";
 return <main className={styles.root}>
 <header><div><h1>Billing lifecycle</h1><p>Due Bills, payment schedules, receipts and financial history</p></div><Link href="/admin/billing/invoice-center">Invoice Center</Link></header>
 <form onSubmit={e=>{e.preventDefault();void load(project.trim().toUpperCase());}}><label>Project file ID<input value={project} onChange={e=>setProject(e.target.value.toUpperCase())} placeholder="LV-178" required/></label><button disabled={busy}>Open project</button></form>
 {busy&&<p role="status">Loading or saving…</p>}{error&&<p role="alert" className={styles.error}>{error}</p>}
 {data&&<>
 <section><h2>{data.project} · Collectible balance</h2><strong className={styles.amount}>{money(data.collectible)}</strong><div className={styles.actions}><a target="_blank" rel="noreferrer" href={"/api/d1/statement?kind=all&project="+data.project}>Print all invoices</a><Link href={"/admin/billing/invoice-center?fileId="+data.project}>Manage bills & payments</Link>{data.masterLinks.map(m=><a key={m.category} target="_blank" rel="noreferrer" href={share(m.path,data.project+" "+m.category+" invoice")}>Share {m.category} invoice</a>)}</div></section>
 <section><h2>Due Bill history</h2><div className={styles.table}><table><thead><tr><th>Reference</th><th>Issued</th><th>Status</th><th>At issue</th><th>Paid against bill</th><th>Remaining at issue less payments</th><th>Actions</th></tr></thead><tbody>{data.due.map(d=><tr key={d.id}><td>{d.reference}</td><td>{date(d.issuedAt)}</td><td>{d.superseded?"Superseded":d.current?"Current":"Needs refresh"}</td><td>{money(d.amount)}</td><td>{money(d.paid)}</td><td>{money(d.remaining)}</td><td><a target="_blank" rel="noreferrer" href={"/api/d1/statement?due=1&project="+data.project+"&id="+d.id}>Print</a> · <a target="_blank" rel="noreferrer" href={share(d.path,d.reference)}>Share</a></td></tr>)}</tbody></table>{!data.due.length&&<p>No Due Bills issued.</p>}</div><div className={styles.actions}><button disabled={busy||data.page<=1} onClick={()=>void load(data.project,data.page-1)}>Previous</button><span>Page {data.page}</span><button disabled={busy||!data.more} onClick={()=>void load(data.project,data.page+1)}>Next</button></div><p>Reissue a stale Due Bill from Invoice Center. Historical issue amounts remain unchanged.</p></section>
 <section><h2>Installment schedule</h2><p>Planned payment milestones only. These do not create bills, ledger entries or reminders.</p>{data.plans[0]&&<p>Last recorded: {date(data.plans[0].at)} · Scheduled {money(data.plans[0].total||"0")} {data.plans[0].collectible!==data.collectible&&" · Balance changed; review schedule"}</p>}
 {plan.map((row,i)=><div className={styles.plan} key={i}>{(["date","label","amount"] as const).map(k=><label key={k}>{k==="label"?"Milestone":k==="amount"?"Amount (BDT)":"Date"}<input disabled={!data.canEdit||busy} type={k==="date"?"date":"text"} inputMode={k==="amount"?"decimal":undefined} value={row[k]} onChange={e=>setPlan(p=>p.map((r,j)=>j===i?{...r,[k]:e.target.value}:r))}/></label>)}{data.canEdit&&<button disabled={busy} onClick={()=>setPlan(p=>p.filter((_,j)=>j!==i))}>Remove</button>}</div>)}
 {data.canEdit&&<button disabled={busy||plan.length>=24} onClick={()=>setPlan(p=>[...p,{date:"",label:"",amount:""}])}>Add milestone</button>}
 {data.canEdit&&<><label>Reason for schedule revision<textarea value={planNote} onChange={e=>setPlanNote(e.target.value)} maxLength={500}/></label><button disabled={busy||planNote.trim().length<12} onClick={()=>void save("plan")}>Save installment revision</button></>}
 {data.plans.length>0&&<details><summary>Schedule revisions ({data.plans.length})</summary>{data.plans.map(p=><div key={p.key}><b>{date(p.at)} · {money(p.total||"0")}</b> · {p.note}<ul>{p.schedule?.map((r,i)=><li key={i}>{r.date} · {r.label} · {money(r.amount)}</li>)}</ul></div>)}</details>}
 </section>
 <section><h2>Payment receipts</h2><p>Select issued receipts to print or save one combined PDF (up to 30).</p>{selected.length>0&&<a target="_blank" rel="noreferrer" href={printUrl}>Print selected receipts ({selected.length})</a>}
 <div className={styles.table}><table><thead><tr><th>Select</th><th>Receipt</th><th>Date</th><th>Amount</th><th>Status</th><th>Actions</th></tr></thead><tbody>{data.receipts.map(r=><tr key={r.id}><td><input aria-label={"Select "+r.receipt_code} type="checkbox" checked={selected.includes(r.id)} disabled={!r.printable||(!selected.includes(r.id)&&selected.length>=30)} onChange={e=>setSelected(s=>e.target.checked?[...s,r.id]:s.filter(i=>i!==r.id))}/></td><td>{r.receipt_code}</td><td>{date(r.payment_date)}</td><td>{money(r.amount)}</td><td>{r.status}</td><td>{r.printable&&<><a target="_blank" rel="noreferrer" href={"/api/d1/document?kind=receipt&id="+r.id}>Print</a> · {sharePaths[r.id]?<a target="_blank" rel="noreferrer" href={share(sharePaths[r.id],r.receipt_code)}>Share via WhatsApp</a>:<button disabled={busy} onClick={()=>void receiptShare(r.id)}>Prepare verification link</button>}</>}</td></tr>)}</tbody></table>{!data.receipts.length&&<p>No receipts recorded.</p>}</div></section>
 <section><h2>Financial timeline</h2><p>Recorded amounts are not additive balances. Historical and inactive entries are retained.</p><div className={styles.table}><table><thead><tr><th>Date</th><th>Event</th><th>Reference</th><th>Status</th><th>Recorded amount</th></tr></thead><tbody>{data.timeline.map(r=><tr key={r.kind+r.id}><td>{r.date||"—"}</td><td>{r.kind}</td><td>{r.reference}</td><td>{r.status}</td><td>{money(r.amount)}</td></tr>)}</tbody></table></div></section>
 <section><h2>Monthly audit checkpoints</h2><p>Archive a reviewed project month without locking the ledger. Later financial adjustments remain possible.</p><Link href="/admin/billing/invoice-center#financial-reconciliation">Review reconciliation exceptions</Link>
 {data.canEdit&&<><label>Completed month<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label><label>Reason / review evidence<textarea value={note} onChange={e=>setNote(e.target.value)} minLength={12} maxLength={500}/></label><div className={styles.actions}><button disabled={busy||!month||note.trim().length<12} onClick={()=>void save("checkpoint")}>Archive reviewed month</button></div></>}
 {data.checkpoints.map(c=><details key={c.key}><summary>{c.month} · Archived {date(c.at)} · Revision {c.revision}</summary><p>{c.note} · {c.entries?.length||0} recorded events</p><p>Fingerprint: {c.entryFingerprint}</p><ul>{c.entries?.map(r=><li key={r.kind+r.id}>{r.date} · {r.kind} · {r.reference} · {money(r.amount)}</li>)}</ul></details>)}</section>
 </>}
 </main>;
}
export default function Page(){return <Suspense fallback={<p>Loading billing lifecycle…</p>}><Lifecycle/></Suspense>;}
