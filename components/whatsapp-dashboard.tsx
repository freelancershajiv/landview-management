"use client";
import Link from "next/link";
import {useCallback,useEffect,useState} from "react";
import "./whatsapp-erp.css";
type View="overview"|"accounts"|"delivery"|"inbox"|"groups"|"rules"|"templates"|"reports"|"logs"|"diagnostics"|"settings"|"routing";
type Row={id:string;kind:string;module:string;event:string;project_code:string;reference:string;amount:string|null;status:string;attempts:number;note:string|null;provider:string|null;created:number;changed:number;next_try:number;sender:string;target:string|null};
type Health={sender:string;connected:number;verified:number;sending:number;seen:number;group_ok:number|null};
type Count={module:string;kind:string;status:string;n:number};
type Overview={controls:{enabled:number;scheduled_reminders:number};health:Health[];counts:Count[];sentToday:number;history:{day:string;status:string;n:number}[];employees:{employee_code:string}[];generatedAt:number};
type Group={installed:boolean;revision:number;legacy:boolean;visits:boolean;billing:boolean;code:string;name:string;group:string;groupEnabled:boolean;clientEnabled:boolean;clientVerified:boolean};
type Detail={id:string;status:string;body:string|null;target:string|null;exact:boolean;provider:string|null;note:string|null;reference:string;attempts:number};
type Audit={id:number;actor:string;action:string;reference:string;created:number};
const sections:[string,[View,string,string][]][]=[
 ["Operations",[["overview","Overview","▦"],["accounts","Connected accounts","◉"],["delivery","Delivery center","➤"],["inbox","Client history","▤"]]],
 ["Configuration",[["groups","Projects & groups","♧"],["rules","Automation rules","⇄"],["templates","Message templates","▧"]]],
 ["Administration",[["reports","Reports","▥"],["logs","Audit log","☷"],["diagnostics","Diagnostics","◈"],["settings","Settings","⚙"]]]
];
const modules:Record<string,string>={"project-management":"Project Management",billing:"Billing","site-visit":"Site Visit","manual-reminder":"Manual reminder"};
const date=(n:number)=>n?new Date(n*1000).toLocaleString("en-GB",{timeZone:"Asia/Dhaka",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}):"—";
const format=(n:number)=>n.toLocaleString("en-BD");
const human=(v:string)=>v.replaceAll("-"," ").replaceAll("_"," ");
const href=(v:View)=>v==="overview"?"/admin/whatsapp":"/admin/whatsapp/"+v;
async function api<T>(action:string,fields:Record<string,unknown>={}):Promise<T>{
 const r=await fetch("/api/d1",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",cache:"no-store",body:JSON.stringify({action:"whatsapp",payment:{action,...fields}}),signal:AbortSignal.timeout(30000)});
 const j=await r.json().catch(()=>null);if(!r.ok||!j?.success)throw Error(j?.error||"Live WhatsApp data unavailable.");return j.data;
}
function State({value}:{value:string}){return <span className={"we-state we-"+value}>{human(value)}</span>}
function empty(message:string){return <p className="we-empty">{message}</p>}
const descriptions:Record<string,string>={overview:"Live connections, notification queues and operations in one place.",accounts:"Read-only sender health from existing D1 heartbeats.",delivery:"Search all Cloudflare D1 outbound notifications and inspect delivery evidence.",inbox:"Verified client notification history. Incoming chat migration is not yet available.",groups:"Link a WhatsApp group to one project. Direct client messages stay separate.",rules:"Inspect the active sender and notification policies.",templates:"Review the production message format and authorized text.",reports:"Seven-day delivery activity and all-time outcomes.",logs:"Administrator actions and delivery records.",diagnostics:"Database policy and sender heartbeat health.",settings:"Global delivery policy. Manual overdue reminders remain manual."};
const example="💰 *Payment Update | LV-XXX*\n\nCheque Cashed: ৳200,000.00\nDate: 15 Dec 2026\nCategory: Cheque\nReceived From: [Payer]\nFor: [Cheque reference]\n\n*Current Balance: ৳[Balance]*";
export default function WhatsAppDashboard({view:raw}:{view:View}){
 const view=raw==="routing"?"groups":raw;
 const [overview,setOverview]=useState<Overview|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [items,setItems]=useState<Row[]>([]),[more,setMore]=useState(false),[groups,setGroups]=useState<Group[]>([]),[audit,setAudit]=useState<Audit[]>([]);
 const [status,setStatus]=useState("all"),[module,setModule]=useState("all"),[q,setQ]=useState(""),[search,setSearch]=useState(""),[page,setPage]=useState(0),[detail,setDetail]=useState<Detail|null>(null),[mobile,setMobile]=useState(false);
 const refresh=useCallback(async()=>{
  setBusy(true);setError("");
  try{
   const jobs:Promise<unknown>[]=[api<Overview>("erpOverview").then(setOverview)];
   if(["delivery","inbox","logs"].includes(view))jobs.push(api<{items:Row[];more:boolean}>("erpList",{status,module:view==="inbox"?"billing":module,q:search,page}).then(v=>{setItems(view==="inbox"?v.items.filter(x=>x.kind==="payment"||x.kind==="invoice"):v.items);setMore(v.more)}));
   if(view==="groups")jobs.push(api<{items:Group[]}>("erpGroups").then(v=>setGroups(v.items)));
   if(view==="logs")jobs.push(api<{items:Audit[]}>("erpAudit").then(v=>setAudit(v.items)));
   await Promise.all(jobs);
  }catch(e){setError(e instanceof Error?e.message:"Unable to load data.");}finally{setBusy(false);}
 },[view,status,module,search,page]);
 useEffect(()=>{void refresh()},[refresh]);
 const inspect=async(row:Row)=>{setError("");try{setDetail(await api<Detail>("erpDetail",{id:row.id}))}catch(e){setError(e instanceof Error?e.message:"Message unavailable")}};
 const count=(...statuses:string[])=>overview?.counts.filter(x=>statuses.includes(x.status)).reduce((n,x)=>n+x.n,0)??0;
 const connected=overview?.health.filter(h=>h.connected&&h.verified&&h.seen>=Date.now()/1000-120).length??0;
 const exportCsv=()=>{const fields=["id","project_code","module","event","sender","status","attempts","amount","reference","provider","note"] as const;const safe=(v:unknown)=>'"'+String(v??"").replace(/^([=+@-])/,"'$1").replaceAll('"','""')+'"';const blob=new Blob([[fields.join(","),...items.map(r=>fields.map(k=>safe(r[k])).join(","))].join("\r\n")],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="landview-whatsapp-page-"+(page+1)+".csv";a.click();URL.revokeObjectURL(url)};
 const queueTable=<div className="we-scroll"><table><thead><tr>{["Project / event","Sender","Status","Attempts","Created","Actions"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{items.map(r=><tr key={r.id}><td><strong>{r.project_code||"—"} · {human(r.event)}</strong><small>{modules[r.module]||r.module} {r.amount?" · ৳"+Number(r.amount).toLocaleString("en-US",{minimumFractionDigits:2}):""}</small></td><td>{r.sender}</td><td><State value={r.status}/></td><td>{r.attempts}</td><td>{date(r.created)}</td><td><button onClick={()=>void inspect(r)}>View</button></td></tr>)}</tbody></table>{!items.length&&empty(busy?"Loading records…":"No matching records in this page.")}</div>;
 return <main className="we-shell">
  <aside className={"we-side "+(mobile?"we-open":"")} aria-label="WhatsApp ERP navigation"><div className="we-brand">LAND VIEW<small>WHATSAPP ERP CENTER</small></div>{sections.map(([label,links])=><div key={label}><h4>{label}</h4>{links.map(([id,name,icon])=><Link key={id} href={href(id)} className={view===id?"we-active":""} aria-current={view===id?"page":undefined}><span>{icon}</span>{name}</Link>)}</div>)}</aside>
  <div className="we-main"><header className="we-header"><div><button className="we-menu" onClick={()=>setMobile(v=>!v)} aria-label="Toggle navigation">☰</button><small>COMMUNICATIONS / WHATSAPP ERP</small><h1>{sections.flatMap(x=>x[1]).find(x=>x[0]===view)?.[1]}</h1><p>{descriptions[view]}</p></div><div className="we-actions"><State value={!overview?"unverified":overview.controls.enabled?"enabled":"paused"}/><button disabled={busy} onClick={()=>void refresh()}>↻ Refresh</button></div></header>
  {error&&<div className="we-alert" role="alert">{error}</div>}
  {!overview&&busy&&empty("Loading live Cloudflare D1 data…")}
  {view==="overview"&&<><div className="we-kpis">{[["Verified online",connected,"accounts"],["Sent today",overview?.sentToday??0,"delivery"],["In queue",count("pending","reserved","sending"),"delivery"],["Needs attention",count("failed","review"),"delivery"],["Suppressed",count("suppressed"),"logs"]].map(([label,n,v])=><Link href={href(v as View)} key={label} className="we-card"><small>{label}</small><strong>{overview?format(Number(n)):"—"}</strong><span>Open section →</span></Link>)}</div><section className="we-panel"><h2>Delivery breakdown</h2><p>Provider sent status does not mean the recipient received or read the message.</p><div className="we-scroll"><table><thead><tr><th>Module</th><th>Queued</th><th>Sent</th><th>Failed / review</th><th>Suppressed</th></tr></thead><tbody>{Object.entries(modules).map(([id,name])=>{const c=(...s:string[])=>overview?.counts.filter(r=>r.module===id&&s.includes(r.status)).reduce((n,r)=>n+r.n,0)??0;return <tr key={id}><td>{name}</td><td>{overview?c("pending","reserved","sending"):"—"}</td><td>{overview?c("sent"):"—"}</td><td>{overview?c("failed","review"):"—"}</td><td>{overview?c("suppressed"):"—"}</td></tr>})}</tbody></table></div></section><section className="we-panel"><h2>Sender health</h2>{overview?.health.map(h=><div className="we-line" key={h.sender}><strong>{h.sender}</strong><State value={h.connected&&h.verified&&Date.now()/1000-h.seen<120?"connected":"unverified"}/><span>Last heartbeat {date(h.seen)}</span></div>)}<Link href={href("accounts")}>Inspect sender health →</Link></section></>}
  {view==="accounts"&&<section className="we-panel"><h2>Sender accounts</h2><p>Heartbeat data only. This screen does not contact, wake, pair or reset a WhatsApp device.</p>{["EMP-0002","EMP-0004"].map(id=>{const h=overview?.health.find(x=>x.sender===id);return <div key={id} className="we-line"><div><strong>{id}</strong><small>{id==="EMP-0002"?"Admin / Finance":"Site Visit"}</small></div><State value={h?.connected&&h.verified&&Date.now()/1000-h.seen<120?"connected":"unverified"}/><span>Heartbeat {date(h?.seen??0)}</span><span>{h?.sending?"Sending permitted":"Sending not verified"}</span></div>})}<p>Account pairing and reset controls are withheld until the individual sender endpoints can be verified safely.</p></section>}
  {["delivery","inbox","logs"].includes(view)&&<section className="we-panel"><h2>{view==="inbox"?"Outbound client notification history":"Message history"}</h2>{view==="inbox"&&<p>Inbound conversations and manual replies are not available in the current D1 migration. No legacy service is called.</p>}<form className="we-filters" onSubmit={e=>{e.preventDefault();setPage(0);setSearch(q)}}><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Project code / message ID"/><button>Search</button><select value={status} onChange={e=>{setPage(0);setStatus(e.target.value)}}>{["all","pending","reserved","sending","sent","failed","review","suppressed"].map(s=><option key={s} value={s}>{human(s)}</option>)}</select>{view!=="inbox"&&<select value={module} onChange={e=>{setPage(0);setModule(e.target.value)}}><option value="all">All modules</option>{Object.entries(modules).map(([id,n])=><option key={id} value={id}>{n}</option>)}</select>}<button type="button" onClick={exportCsv} disabled={!items.length}>Export CSV</button></form>{queueTable}<div className="we-actions"><button disabled={page===0||busy} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1}</span><button disabled={!more||busy} onClick={()=>setPage(p=>p+1)}>Next</button></div></section>}
  {view==="groups"&&<ProjectGroups groups={groups} refresh={refresh}/>}
  {view==="rules"&&<section className="we-panel"><h2>Production automation rules</h2>{[["Project income / expense / cheque","EMP-0002","Project-specific group","Automatic on committed approved entry"],["Billing payment","EMP-0002","Finance group / verified client / selected project group","Automatic on committed payment"],["Issued invoice","EMP-0002","Verified opted-in client / selected project group","Automatic on issue"],["Project visit alert","EMP-0002","Selected project group","Date and reference"],["Site visit","EMP-0004","Configured site group","Authorized visit submission; photo and caption"],["Overdue reminder","EMP-0002","Verified opted-in client","Manual only"]].map(r=><div className="we-line" key={r[0]}><div><strong>{r[0]}</strong><small>{r[2]}</small></div><span>{r[1]}</span><span>{r[3]}</span></div>)}<p>Set optional project-group copies in Projects & groups. Group visit alerts contain only the date and reference.</p></section>}
  {view==="templates"&&<section className="we-panel"><h2>Project finance · approved format</h2><pre className="we-message">{example}</pre><p>Example placeholders only. Authorized message text is archived for new deliveries and visible in Delivery Center. Live template editing is not enabled to protect required financial fields.</p><Link href={href("delivery")}>Open real message history →</Link></section>}
  {view==="reports"&&<section className="we-panel"><h2>Seven-day status activity</h2><p>Counts by date of latest recorded state change (Bangladesh time).</p><div className="we-scroll"><table><thead><tr><th>Date</th><th>Status</th><th>Count</th></tr></thead><tbody>{overview?.history.map((r,i)=><tr key={i}><td>{r.day}</td><td><State value={r.status}/></td><td>{r.n}</td></tr>)}</tbody></table></div></section>}
  {view==="logs"&&<section className="we-panel"><h2>Administrator audit log</h2><div className="we-scroll"><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Reference</th></tr></thead><tbody>{audit.map(a=><tr key={a.id}><td>{date(a.created)}</td><td>{a.actor}</td><td>{human(a.action)}</td><td>{a.reference}</td></tr>)}</tbody></table>{!audit.length&&empty("No new ERP administrator actions recorded.")}</div></section>}
  {view==="diagnostics"&&<section className="we-panel"><h2>Live health</h2><div className="we-line"><strong>Cloudflare D1 notification authority</strong><State value={overview?"connected":"unverified"}/></div>{overview?.health.map(h=><div className="we-line" key={h.sender}><strong>{h.sender}</strong><State value={h.connected&&h.verified&&Date.now()/1000-h.seen<120?"connected":"unverified"}/><span>Group readiness: {h.group_ok===1?"verified":h.group_ok===0?"not verified":"unknown"}</span><span>Heartbeat {date(h.seen)}</span></div>)}<p>Group readiness refers to the sender’s configured default group, not every project group. Exact project membership is checked before sending.</p></section>}
  {view==="settings"&&<section className="we-panel"><h2>Delivery policy</h2><div className="we-line"><div><strong>Outbound delivery</strong><small>Existing delivery policy. Manage individual destinations under Projects & groups.</small></div><State value={overview?overview.controls.enabled?"enabled":"paused":"unverified"}/><span>Read-only · existing setting preserved</span></div><div className="we-line"><strong>Overdue reminders</strong><span>Manual only · Invoice Center</span></div><div className="we-line"><strong>Database</strong><span>Cloudflare D1</span></div></section>}
  </div>{detail&&<div className="we-overlay" role="dialog" aria-modal="true" aria-label="Message details" onClick={()=>setDetail(null)}><section className="we-modal" onClick={e=>e.stopPropagation()}><div className="we-line"><h2>Message details</h2><button onClick={()=>setDetail(null)}>Close</button></div><State value={detail.status}/><p>Reference: {detail.reference}</p><p>Destination: {detail.target||"Not retained"} · Attempts: {detail.attempts}</p><p>{detail.provider?"Provider acknowledgement: "+detail.provider:"No provider acknowledgement"}</p>{detail.note&&<p>{detail.note}</p>}{detail.body?<><small>{detail.exact?"Authorized message text":"Current preview — may change before sending"}</small><pre className="we-message">{detail.body}</pre></>:empty("Historical text was not retained, or current delivery validation failed. No reconstructed text is shown.")}</section></div>}
 </main>
}

type Match={shortId:string;title:string;members:number;fingerprint:string};
const switches=[
 ["visits","Site visits","Date and visit reference only. Photos stay with existing recipients."],
 ["billing","Billing","Issued invoices and posted payments, including amounts and receipt numbers."],
 ["finance","Project finance","Income, expenses and cheques. Includes transaction details, parties and balances."]
] as const;
function ProjectGroups({groups,refresh}:{groups:Group[];refresh:()=>Promise<void>}){
 const [query,search]=useState(""),[filter,select]=useState("All"),[edit,open]=useState<Group|null>(null);
 const [notice,report]=useState("");
 const state=(g:Group)=>g.legacy?"Existing":g.visits||g.billing||g.groupEnabled?"Active":g.revision?"Paused":"Unlinked";
 const list=groups.filter(g=>(filter==="All"||filter===state(g))&&[g.code,g.name,g.group].join(" ").toLowerCase().includes(query.toLowerCase().trim()));
 if(edit)return <RouteEditor project={edit} close={()=>open(null)} saved={async()=>{
   report(edit.code+" settings saved. No test message was sent.");open(null);await refresh();
 }}/>;
 return <section className="we-panel we-projects">
  <h2>Project groups</h2>
  <p>Add EMP-0002 to your WhatsApp group. Select a project, then pick the group by name. No renaming required.</p>
  {notice&&<p role="status">{notice}</p>}
  <input aria-label="Search projects" placeholder="Search project, file number or group" value={query} onChange={e=>search(e.target.value)}/>
  <div className="we-filters">{["All","Active","Unlinked","Paused","Existing"].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>select(f)}>{f} · {f==="All"?groups.length:groups.filter(g=>state(g)===f).length}</button>)}</div>
  {!list.length&&<p>No matching projects.</p>}
  {list.map(g=><div className="we-project" key={g.code}>
   <div><strong>{g.code}</strong><small>{g.name}</small></div>
   <div>{g.group}<small>{[g.visits&&"Visits",g.billing&&"Billing",g.groupEnabled&&"Finance"].filter(Boolean).join(" · ")||state(g)} · Direct messages {g.clientEnabled?(g.clientVerified?"verified":"unverified"):"off"}</small></div>
   {!g.installed?<span>Read only</span>:g.legacy?<span>Existing route preserved</span>:<button onClick={()=>{report("");open(g)}}>{g.revision?"Manage":"Link group"}</button>}
  </div>)}
 </section>
}
function RouteEditor({project:g,close,saved}:{project:Group;close:()=>void;saved:()=>Promise<void>}){
 const [flags,set]=useState({visits:g.visits,billing:g.billing,finance:g.groupEnabled});
 const [match,show]=useState<Match|null>(null),[confirmed,confirm]=useState(false),[busy,wait]=useState(false),[error,fail]=useState("");
 const [choices,list]=useState<Match[]|null>(null),[query,search]=useState("");
 const visible=choices?.filter(c=>(c.title+" "+c.shortId).toLowerCase().includes(query.trim().toLowerCase()));
 const paused=!Object.values(flags).some(Boolean);
 const submit=async(save:boolean)=>{
  wait(true);fail("");
  try{
   if(save){
    await api("erpSaveRoute",{projectCode:g.code,revision:g.revision,confirmed,...flags,fingerprint:match?.fingerprint});
    await saved();
   }else{
    show(null);confirm(false);list(null);search("");
    list((await api<{items:Match[]}>("erpGroupChoices",{projectCode:g.code})).items);
   }
  }catch(e){confirm(false);fail(e instanceof Error?e.message:"Refresh to verify the current settings.")}
  finally{wait(false)}
 };
 return <section className="we-panel we-projects">
  <button disabled={busy} onClick={close}>← Project groups</button>
  <h2>{g.code} · {g.name}</h2>
  {g.revision>0&&<p>Current destination · {g.group}</p>}
  <h3>1. Select a WhatsApp group</h3>
  <p>Choose from groups EMP-0002 has joined. Check the members in WhatsApp before sharing updates.</p>
  <button disabled={busy} onClick={()=>void submit(false)}>{busy?"Working…":choices?"Refresh groups":"Show my groups"}</button>
  {choices&&<div className="we-picker">
   <input type="search" aria-label="Search WhatsApp groups" placeholder="Search by name or last six ID digits" value={query} onChange={e=>search(e.target.value)}/>
   <div className="we-options" role="group" aria-label="WhatsApp groups">
    {visible?.map(c=><button key={c.fingerprint} disabled={busy} aria-pressed={match?.fingerprint===c.fingerprint}
      onClick={()=>{show(c);confirm(false);fail("")}}>
      <bdi>{c.title}</bdi><span>{c.members} members · …{c.shortId}</span>
    </button>)}
   </div>
   {!visible?.length&&<p>{choices.length?"No matching groups.":"No groups available. Add EMP-0002 to your group, then refresh."}</p>}
  </div>}
  {match&&<p className="we-match" role="status">Selected <strong><bdi>{match.title}</bdi></strong> · {match.members} members · …{match.shortId}</p>}
  <h3>2. Choose future updates</h3>
  {switches.map(([key,label,description])=><label className="we-choice" key={key}><input type="checkbox" disabled={busy} checked={flags[key]} onChange={e=>{set({...flags,[key]:e.target.checked});confirm(false)}}/><span><strong>{label}</strong><small>{description}</small></span></label>)}
  <h3>3. Review</h3>
  <p>{paused?"Group updates off":switches.filter(([k])=>flags[k]).map(([,label])=>label).join(" · ")+" → "+(match?match.title+" · …"+match.shortId:"Select a group first")}</p>
  <label className="we-choice"><input type="checkbox" disabled={busy||(paused?!g.revision:!match)} checked={confirmed} onChange={e=>confirm(e.target.checked)}/>{paused?"Pause all group updates for this project.":"I checked the members and authorize sharing these details with this group."}</label>
  {error&&<p role="alert">{error}</p>}
  <button className="we-apply" disabled={busy||!confirmed||(paused?!g.revision:!match)} onClick={()=>void submit(true)}>{busy?"Working…":paused?"Pause updates":"Save group settings"}</button>
  <p>Manual reminders, direct messages and the internal site visit group stay unchanged.</p>
 </section>
}
