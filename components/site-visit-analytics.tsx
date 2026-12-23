"use client";
import {useRef,useState} from "react";

type Delivery={pending:number;running:number;sent:number;failed:number;review:number;skipped:number};
type Analytics={
 days:number;start:string;end:string;generatedAt:string;
 summary:{visits:number;projects:number;employees:number;verified:number;manual:number;other:number;inspected:number;issue_visits:number};
 daily:{day:string;visits:number;verified:number}[];
 employees:{code:string;name:string;visits:number;verified:number}[];
 schedule:{scheduled:number;completed:number;cancelled:number;open:number;overdue:number};
 delivery:{group:Delivery;client:Delivery};
};
const fmt=(v:number)=>Number(v||0).toLocaleString("en-GB");
const short=(v:string)=>new Date(v+"T00:00:00Z").toLocaleDateString("en-GB",{day:"2-digit",month:"short",timeZone:"UTC"});
const labels:[keyof Delivery,string][]=[["sent","Sent"],["pending","Queued"],["running","Sending"],["failed","Failed"],["review","Review required"],["skipped","Skipped"]];
export default function SiteVisitAnalytics(){
 const [open,setOpen]=useState(false),[days,setDays]=useState(30),[data,setData]=useState<Analytics|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState("");
 const generation=useRef(0);
 async function load(period:number){
  const id=++generation.current;setLoading(true);setError("");
  try{
   const response=await fetch("/api/site-visits?mode=analytics&days="+period,{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(30000)});
   const body=await response.json();
   if(!response.ok||!body?.success||body.data?.days!==period||!Array.isArray(body.data?.daily)||!Array.isArray(body.data?.employees)||!body.data?.summary||!body.data?.schedule||!body.data?.delivery?.group||!body.data?.delivery?.client)throw Error(body?.error||"Analytics could not be confirmed.");
   if(id===generation.current)setData(body.data);
  }catch(e){if(id===generation.current)setError(e instanceof Error?e.message:"Analytics could not be confirmed.");}
  finally{if(id===generation.current)setLoading(false);}
 }
 const max=Math.max(1,...(data?.daily.map(x=>x.visits)||[]));
 function toggle(){if(open){setOpen(false);return;}setOpen(true);if(!data&&!loading)void load(days);}
 return <section className="sva-analytics">
  <style>{`
  .sva-analytics{border:1px solid var(--lv-border-default,#34404a);border-radius:12px;padding:14px;background:var(--lv-surface-panel,transparent);min-width:0}
  .sva-analytics h2,.sva-analytics h3{margin:0;font-size:16px}.sva-analytics h3{font-size:14px;margin:12px 0 5px}
  .sva-analytics button,.sva-analytics select{min-height:40px;min-width:88px;border:1px solid var(--lv-border-default,#34404a);border-radius:7px;color:var(--lv-text-primary,#eee);background:var(--lv-surface-panel,#192027);padding:6px 10px;font:inherit}
  .sva-analytics button:disabled{opacity:.55}.sva-analytics-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
  .sva-analytics-controls{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px}.sva-analytics-controls label{font-size:12px}
  .sva-analytics p,.sva-analytics small{font-size:12px;color:var(--lv-text-muted,#9da8ad);margin:6px 0}
  .sva-analytics-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;margin-top:12px}
  .sva-analytics-card{border:1px solid var(--lv-border-default,#34404a);padding:12px;border-radius:8px;min-width:0}.sva-analytics-card span{display:block;font-size:12px;color:var(--lv-text-muted,#9da8ad)}.sva-analytics-card strong{font-size:22px;line-height:1.2;font-variant-numeric:tabular-nums}
  .sva-analytics-bars{display:flex;gap:3px;align-items:end;height:118px;border-bottom:1px solid var(--lv-border-default,#34404a);padding:4px 0;min-width:0}.sva-analytics-bar{height:100%;display:flex;align-items:end;flex:1;min-width:0;gap:0}.sva-analytics-bar>i{display:block;width:100%;min-height:0;background:var(--lv-brand-primary,#3ba169);border-radius:2px 2px 0 0}
  .sva-analytics-axis{display:flex;justify-content:space-between;font-size:11px;color:var(--lv-text-muted,#9da8ad)}
  .sva-analytics-table{overflow-x:auto}.sva-analytics table{width:100%;border-collapse:collapse;font-size:13px}.sva-analytics td,.sva-analytics th{text-align:left;padding:8px 6px;border-bottom:1px solid var(--lv-border-default,#34404a);white-space:nowrap}.sva-analytics td:nth-child(n+2),.sva-analytics th:nth-child(n+2){text-align:right;font-variant-numeric:tabular-nums}
  .sva-analytics details summary{cursor:pointer;font-size:12px;margin:9px 0}.sva-analytics .sva-analytics-error{color:var(--lv-danger,#dc746f)}
  `}</style>
  <div className="sva-analytics-head"><h2>Management analytics</h2><button type="button" aria-expanded={open} onClick={toggle}>{open?"Close":"Open analytics"}</button></div>
  {open&&<>
    <div className="sva-analytics-controls"><label htmlFor="sv-analytics-period">Period</label><select id="sv-analytics-period" value={days} disabled={loading} onChange={e=>{const value=Number(e.target.value);setDays(value);void load(value);}}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select><button type="button" disabled={loading} onClick={()=>void load(days)}>{loading?"Loading…":"Refresh analytics"}</button></div>
    {error&&<p role="alert" className="sva-analytics-error">{error}{data?" Previous snapshot shown below.":""}</p>}
    {data&&<>
      <p>{short(data.start)} – {short(data.end)} · Bangladesh dates · All recorded visits in range, not just the currently loaded list.</p>
      <div className="sva-analytics-cards">{[
       ["Recorded visits",data.summary.visits],["Projects visited",data.summary.projects],["Employees with visits",data.summary.employees],["GPS verified",data.summary.verified],["Admin manual",data.summary.manual],["Other / unverified",data.summary.other],["Inspections recorded",data.summary.inspected],["Visits with issue found",data.summary.issue_visits]
      ].map(([label,value])=><div key={String(label)} className="sva-analytics-card"><span>{label}</span><strong>{fmt(Number(value))}</strong></div>)}</div>
      <h3>Daily visits</h3>
      <div className="sva-analytics-bars" role="img" aria-label="Daily visit counts; exact counts available in the table below">{data.daily.map(day=><div className="sva-analytics-bar" key={day.day} title={short(day.day)+": "+fmt(day.visits)+" visits"}><i style={{height:(day.visits/max*100)+"%"}}/></div>)}</div>
      <div className="sva-analytics-axis"><span>{short(data.start)}</span><span>Peak: {fmt(max===1&&data.summary.visits===0?0:max)} visits/day</span><span>{short(data.end)}</span></div>
      <details><summary>Daily counts</summary><div className="sva-analytics-table"><table><thead><tr><th scope="col">Date</th><th scope="col">Visits</th><th scope="col">GPS verified</th></tr></thead><tbody>{data.daily.map(day=><tr key={day.day}><td>{short(day.day)}</td><td>{fmt(day.visits)}</td><td>{fmt(day.verified)}</td></tr>)}</tbody></table></div></details>
      <h3>Schedule outcomes</h3><p>Assignments due during this period. Overdue is a subset of open.</p>
      <div className="sva-analytics-cards">{[["Scheduled",data.schedule.scheduled],["Completed",data.schedule.completed],["Cancelled",data.schedule.cancelled],["Open",data.schedule.open],["Overdue",data.schedule.overdue]].map(([label,n])=><div key={String(label)} className="sva-analytics-card"><span>{label}</span><strong>{fmt(Number(n))}</strong></div>)}</div>
      <h3>WhatsApp delivery queue</h3><p>Durable queue jobs linked to visits in the selected period; legacy visits without a queue record are not counted.</p>
      <div className="sva-analytics-table"><table><thead><tr><th scope="col">State</th><th scope="col">Office group</th><th scope="col">Client / project group</th></tr></thead><tbody>{labels.map(([key,label])=><tr key={key}><td>{label}</td><td>{fmt(data.delivery.group[key])}</td><td>{fmt(data.delivery.client[key])}</td></tr>)}</tbody></table></div>
      <h3>Employee visit activity</h3><p>Up to 10 employees by recorded visit volume; visit count is not a performance or safety rating.</p>
      <div className="sva-analytics-table"><table><thead><tr><th scope="col">Employee</th><th scope="col">Visits</th><th scope="col">GPS verified</th></tr></thead><tbody>{data.employees.map((row,i)=><tr key={row.code+"-"+i}><td>{row.name} · {row.code}</td><td>{fmt(row.visits)}</td><td>{fmt(row.verified)}</td></tr>)}</tbody></table></div>
      <p>Snapshot: {new Date(data.generatedAt).toLocaleString("en-GB",{timeZone:"Asia/Dhaka"})} Bangladesh time.</p>
    </>}
    {loading&&!data&&<p role="status">Loading date-bounded counts…</p>}
  </>}
 </section>;
}
