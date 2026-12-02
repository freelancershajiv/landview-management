"use client";
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import WhatsAppAccountInbox from "@/components/whatsapp-account-inbox";
import WhatsAppOperationsPanel from "@/components/whatsapp-operations-panel";
type View="overview"|"accounts"|"delivery"|"inbox"|"routing"|"logs"|"diagnostics";
type Queue={queue:string;pending:number;sending:number;failed:number;review:number;suppressed:number;unverified:number;sent_today:number};
type Reconciliation={groupTotal:number;groupRecords:Array<{visit_code:string;project_code:string|null;visit_date:string;status:string;reason:string}>;missingClients:Array<{visit_code:string;project_code:string;visit_date:string;verification_timing:string}>;projectsToReview:string[]};
type Summary={reconciliation?:Reconciliation;paused:boolean;queues:Queue[];missing:{active_missing:number;unverified_missing:number};accounts:{connected:number;active_owners:number};inbox:{unread:number;handoff:number;conversations:number};generatedAt:string};
const navigation:Array<{id:View;name:string;description:string}>= [
 {id:"overview",name:"Overview",description:"Delivery and connection summary"},
 {id:"accounts",name:"Accounts",description:"Linked devices, QR and resets"},
 {id:"delivery",name:"Delivery",description:"Queues, failed items and site visits"},
 {id:"inbox",name:"Client inbox",description:"Conversations and handoff"},
 {id:"routing",name:"Routing",description:"Rules, templates and destinations"},
 {id:"logs",name:"Message logs",description:"Recent outbox records"},
 {id:"diagnostics",name:"Diagnostics",description:"Connection history and conflicts"}
];
const url=(id:View)=>id==="overview"?"/admin/whatsapp":"/admin/whatsapp/"+id;
const queueNames:Record<string,string>={client:"Client notifications",employee_site:"Employee site visits",finance:"Finance",legacy_site:"Legacy site outbox"};
const fmt=(n:number)=>new Intl.NumberFormat("en-BD").format(n);
function num(n?:number){return typeof n==="number"?fmt(n):"—";}
export default function WhatsAppDashboard({view}:{view:View}){
 const [summary,setSummary]=useState<Summary|null>(null);const [error,setError]=useState("");const [loading,setLoading]=useState(true);
 const inflight=useRef(false);
 useEffect(()=>{
  let disposed=false;const controller=new AbortController();
  async function refresh(){
   if(inflight.current||disposed)return;inflight.current=true;
   try{const r=await fetch("/api/admin/whatsapp?mode=dashboard",{cache:"no-store",credentials:"same-origin",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(25000)])});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Summary unavailable");if(!disposed){setSummary(j.data);setError("");}}
   catch(e){if(!disposed)setError(e instanceof Error?e.message:"Summary unavailable");}
   finally{inflight.current=false;if(!disposed)setLoading(false);}
  }
  void refresh();const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void refresh();},15000);
  return()=>{disposed=true;controller.abort();window.clearInterval(timer);};
 },[]);
 const paused=summary?.paused!==false||Boolean(error);
 const queues=summary?.queues||[];
 const count=(key:keyof Omit<Queue,"queue">)=>summary?queues.reduce((s,q)=>s+Number(q[key]||0),0):undefined;
 const outstanding=summary?(count("pending")||0)+(count("sending")||0):undefined;
 const needsAttention=summary?(count("failed")||0)+(count("review")||0):undefined;
 const missing=summary?(summary.missing.active_missing+summary.missing.unverified_missing):undefined;
 return <main className="lv-wa-center">
  <header className="lv-wa-center-header"><div><p className="lv-wa-eyebrow">LAND VIEW / COMMUNICATIONS</p><h1>WhatsApp Center</h1><p>Accounts, delivery operations and client communication in one place.</p></div><div className="lv-wa-header-status" role="status"><span className={paused?"lv-wa-status-dot is-paused":"lv-wa-status-dot"} aria-hidden="true"/>{paused?"Sending paused / unverified":"Database delivery enabled"}<small>{summary?.generatedAt?"Updated "+new Date(summary.generatedAt).toLocaleTimeString("en-GB",{timeZone:"Asia/Dhaka"}):"Checking status"}</small></div></header>
  <nav className="lv-wa-center-nav" aria-label="WhatsApp sections">{navigation.map(item=><Link key={item.id} href={url(item.id)} aria-current={view===item.id?"page":undefined} className={view===item.id?"is-active":""}>{item.name}</Link>)}</nav>
  {paused&&<div className="lv-wa-maintenance" role="status"><strong>Delivery paused</strong><span>Manage accounts and inspect records safely. No sending or outbox retries from this dashboard until delivery is enabled and verified.</span></div>}
  {error&&<div className="lv-wa-maintenance" role="alert">Live summary could not be verified. {error} {summary?"Showing last known counts.":""}</div>}
  {view==="overview"?<>
   <div className="lv-wa-section-heading"><div><h2>Operational overview</h2><p>Database totals across all four delivery sources. Sent means recorded as sent, not confirmed read by the recipient.</p></div></div>
   <div className="lv-wa-kpi-grid">
    {[{label:"Connected sessions",value:summary?.accounts.connected,detail:"Active, open session owners",id:"accounts"},{label:"Waiting / sending",value:outstanding,detail:"All delivery sources",id:"delivery"},{label:"Failed / review",value:needsAttention,detail:"Requires attention",id:"delivery"},{label:"Recorded sent today",value:count("sent_today"),detail:"Bangladesh calendar day",id:"logs"},{label:"Unread messages",value:summary?.inbox.unread,detail:"Client inbox",id:"inbox"},{label:"Missing client updates",value:missing,detail:"Enabled projects · last 30 days",id:"delivery"}].map(k=><Link className="lv-wa-kpi" key={k.label} href={url(k.id as View)}><span>{k.label}</span><strong>{num(k.value)}</strong><small>{k.detail}</small></Link>)}
   </div>
   <section className="lv-wa-panel"><div className="lv-wa-section-heading"><div><h2>Delivery breakdown</h2><p>Current database counts; legacy outbox and employee site visits are separate sources.</p></div><Link href={url("delivery")} className="lv-wa-control">Open delivery</Link></div>
   <div className="lv-wa-table-wrap"><table><thead><tr>{["Delivery source","Queued","Sending","Failed","Review","Suppressed","Unverified","Sent today"].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{queues.map(q=><tr key={q.queue}><th scope="row">{queueNames[q.queue]||q.queue}</th>{[q.pending,q.sending,q.failed,q.review,q.suppressed,q.unverified,q.sent_today].map((n,i)=><td key={i}>{fmt(n)}</td>)}</tr>)}{!queues.length&&<tr><td colSpan={8}>{loading?"Loading delivery totals…":"Totals unavailable"}</td></tr>}</tbody></table></div></section>
   <section className="lv-wa-panel"><div className="lv-wa-section-heading"><div><h2>Needs attention</h2><p>Historical notifications are not automatically resent.</p></div></div><div className="lv-wa-attention-grid"><Link href="/admin/site-visits"><strong>Site visit reconciliation</strong><span>{num(summary?.missing.active_missing)} missing on active-number projects; {num(summary?.missing.unverified_missing)} on unverified-number projects.</span></Link><Link href={url("diagnostics")}><strong>Connection diagnostics</strong><span>{num(summary?.accounts.active_owners)} active session owners. Review disconnects and conflicts.</span></Link><Link href={url("inbox")}><strong>Client conversations</strong><span>{num(summary?.inbox.conversations)} conversations; {num(summary?.inbox.handoff)} in human handoff.</span></Link></div></section>
   {summary?.reconciliation&&<section className="lv-wa-panel"><div className="lv-wa-section-heading"><div><h2>Historical delivery review</h2><p>Read-only reconciliation. Records without reliable delivery or historical recipient evidence are not automatically resent.</p></div><Link href="/admin/site-visits" className="lv-wa-control">Open site visits</Link></div>
   <p>{summary.reconciliation.groupTotal} group records require review · {summary.reconciliation.missingClients.length} missing client notifications in the last 30 days · {summary.reconciliation.projectsToReview.length} active projects with outdated or mismatched number verification.</p>
   {!!summary.reconciliation.projectsToReview.length&&<p><strong>Verify project numbers:</strong> {summary.reconciliation.projectsToReview.join(", ")}</p>}
   {!!summary.reconciliation.missingClients.length&&<div className="lv-wa-table-wrap"><table><thead><tr><th>Missing client notification</th><th>Date</th><th>Recipient verification</th></tr></thead><tbody>{summary.reconciliation.missingClients.map(r=><tr key={r.visit_code}><th scope="row">{r.project_code} · {r.visit_code}</th><td>{r.visit_date}</td><td>{r.verification_timing==="verification_before_visit"?"Verified before visit":"After visit / unknown — hold"}</td></tr>)}</tbody></table></div>}
   <details style={{marginTop:12}}><summary>Group delivery history ({summary.reconciliation.groupTotal})</summary><div className="lv-wa-table-wrap"><table><thead><tr><th>Project / visit</th><th>Date</th><th>Status</th><th>Reason</th></tr></thead><tbody>{summary.reconciliation.groupRecords.map(r=><tr key={r.visit_code}><th scope="row">{r.project_code||"Unknown"} · {r.visit_code}</th><td>{r.visit_date}</td><td>{r.status}</td><td style={{whiteSpace:"normal",textAlign:"left",minWidth:180}}>{r.reason}</td></tr>)}</tbody></table></div></details>
   </section>}
   <section className="lv-wa-panel"><div className="lv-wa-section-heading"><div><h2>Management tools</h2><p>Choose a section to manage its functions.</p></div></div><div className="lv-wa-tools-grid">{navigation.filter(item=>item.id!=="overview").map(item=><Link key={item.id} href={url(item.id)}><strong>{item.name}</strong><span>{item.description}</span><small>Open section →</small></Link>)}</div></section>
  </>:view==="accounts"||view==="inbox"||view==="diagnostics"?<WhatsAppAccountInbox key={view} view={view}/>:<WhatsAppOperationsPanel key={view} view={view} paused={paused}/>}
 </main>;
}
