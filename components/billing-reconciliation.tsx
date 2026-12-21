"use client";
import {useState} from "react";
import Link from "next/link";
import {refreshBrowserSession} from "@/lib/staff-session-client";

type Evidence=Record<string,unknown>;
type Event={caseId:string;caseFingerprint:string;decision:string;reason:string;actor:string;at:string;projectCode:string;reference:string;type:string;recorded:string;expected:string};
type Case={caseId:string;fingerprint:string;type:string;projectCode:string;reference:string;date:string;recorded:string;expected:string;difference:string;evidence:Evidence;suggestion:string;link:Evidence|null;review:string;history:Event[]};
type Snapshot={snapshotAt:string;complete:boolean;cases:Case[];history:Event[];canReview:boolean};
const names:Record<string,string>={invoice_amount:"Invoice amount mismatch",historical_paid:"Historical paid allocation gap",ledger_link:"Missing / inconsistent ledger entry",ledger_reference:"Existing ledger reference review"};
const money=(value:string)=>"৳"+Number(value).toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
const cell=(v:unknown)=>{const s=String(v??"");return '"'+(/^[\s]*[=+@-]/.test(s)||/^[\t\r\n]/.test(s)?"'"+s:s).replaceAll('"','""')+'"';};
function download(data:Case[]){
 const rows=[["Project","Issue","Reference","Date","Recorded BDT","Compared BDT","Difference BDT","Evidence review","Recommendation"],...data.map(c=>[c.projectCode,names[c.type],c.reference,c.date,c.recorded,c.expected,c.difference,c.review,c.suggestion])];
 const url=URL.createObjectURL(new Blob(["\ufeff"+rows.map(r=>r.map(cell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;a.download="LAND-VIEW-reconciliation.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function request(init?:RequestInit){
 const path="/api/d1?view=reconciliation";
 let r=await fetch(path,{cache:"no-store",...init});
 if(r.status===401&&(await refreshBrowserSession()).ok)r=await fetch(path,{cache:"no-store",...init});
 const j=await r.json();
 if(!r.ok||!j.success)throw Error(j.error||"Reconciliation unavailable.");
 return j.data;
}
function EvidenceView({value}:{value:unknown}){
 if(Array.isArray(value))return value.length?<div>{value.map((x,i)=><div key={i} className="rc-record"><EvidenceView value={x}/></div>)}</div>:<span>None</span>;
 if(value&&typeof value==="object")return <dl className="rc-evidence">{Object.entries(value).map(([k,v])=><div key={k}><dt>{k.replaceAll("_"," ").replace(/([a-z])([A-Z])/g,"$1 $2")}</dt><dd><EvidenceView value={v}/></dd></div>)}</dl>;
 return <span>{value==null||value===""?"—":String(value)}</span>;
}
export default function BillingReconciliation(){
 const [data,setData]=useState<Snapshot|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[filter,setFilter]=useState("all"),[review,setReview]=useState("all"),[query,setQuery]=useState(""),[selected,setSelected]=useState(""),[reason,setReason]=useState(""),[confirm,setConfirm]=useState(false);
 async function load(){
  setBusy(true);setError("");setNotice("");setSelected("");setReason("");setConfirm(false);
  try{const next=await request();if(!next.complete||!Array.isArray(next.cases))throw Error("Incomplete reconciliation snapshot.");setData(next);}
  catch(e){setData(null);setError(e instanceof Error?e.message:"Unable to load reconciliation.");}finally{setBusy(false);}
 }
 const chosen=data?.cases.find(c=>c.caseId===selected);
 const visible=(data?.cases??[]).filter(c=>(filter==="all"||filter===c.type)&&(review==="all"||review===c.review)&&(!query.trim()||(c.projectCode+" "+c.reference).toLowerCase().includes(query.trim().toLowerCase())));
 async function save(decision:string){
  if(busy||!chosen||!data?.canReview||reason.trim().length<10||!confirm)return;
  setBusy(true);setError("");setNotice("");
  try{
   await request({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"reconciliationReview",payment:{caseId:chosen.caseId,fingerprint:chosen.fingerprint,decision,reason,submissionKey:crypto.randomUUID()}})});
   setSelected("");setReason("");setConfirm(false);setData(null);
   const refreshed=await request();if(!refreshed.complete||!Array.isArray(refreshed.cases))throw Error("Review recorded; reload the worklist to verify.");
   setData(refreshed);setNotice(decision==="link"?"Existing ledger reference restored. No new money posted.":"Evidence review recorded. Financial balances unchanged.");
  }catch(e){setError(e instanceof Error?e.message:"Unable to confirm review. Refresh before retrying.");setData(null);}finally{setBusy(false);}
 }
 return <section className="ic-panel rc" id="financial-reconciliation">
 <style>{`.rc{margin:18px 0}.rc h2{font-size:1.15rem;margin:0}.rc p{margin:8px 0}.rc-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0}.rc-toolbar label{display:flex;flex-direction:column;font-size:.82rem;gap:4px}.rc input,.rc select,.rc textarea,.rc button{border:1px solid #cbd5e1;border-radius:6px;padding:8px;background:var(--background,#fff);color:inherit}.rc button{cursor:pointer;font-weight:600}.rc button:disabled{opacity:.5;cursor:not-allowed}.rc-evidence{display:grid;gap:5px;margin:0}.rc-evidence>div{display:grid;grid-template-columns:minmax(100px,1fr) minmax(0,2fr);gap:8px;overflow-wrap:anywhere}.rc-evidence dt{text-transform:capitalize;font-size:.78rem;color:#64748b}.rc-evidence dd{margin:0;font-size:.85rem}.rc-record,.rc-detail{border:1px solid #cbd5e1;border-radius:8px;padding:12px;margin:8px 0}.rc textarea{width:100%;min-height:90px}.rc label{font-weight:500}.rc .ic-table{overflow:auto}.rc .ic-table td{vertical-align:top}.rc-summary{font-size:.85rem;color:#64748b}.rc-check{display:flex;gap:8px;align-items:flex-start;margin:12px 0}.rc-check input{margin-top:4px}.rc-actions{display:flex;gap:8px;flex-wrap:wrap}.rc-value{white-space:nowrap}`}</style>
 <h2>Financial Reconciliation · 2.2</h2>
 <p className="rc-summary">Review invoice differences, historical settlements and payment-to-ledger references. These exceptions are not additional client debt.</p>
 <div className="rc-toolbar"><button disabled={busy} type="button" onClick={()=>void load()}>{busy?"Working…":data?"Refresh worklist":"Open reconciliation worklist"}</button>{data&&<button disabled={busy||!visible.length} type="button" onClick={()=>download(visible)}>Export CSV for Excel</button>}</div>
 {error&&<p role="alert" className="ic-error">{error}</p>}{notice&&<p role="status" className="ic-notice">{notice}</p>}
 {data&&<><div className="ic-stats">{Object.entries(names).map(([key,name])=><div key={key}><span>{name}</span><strong>{data.cases.filter(c=>c.type===key).length}</strong></div>)}<div><span>Open evidence reviews</span><strong>{data.cases.filter(c=>c.review==="open").length}</strong></div></div>
 <p className="rc-summary">Snapshot: {new Date(data.snapshotAt).toLocaleString("en-BD",{timeZone:"Asia/Dhaka"})} · Reviewed exceptions stay visible until the underlying discrepancy is resolved.</p>
 <div className="rc-toolbar"><label>Project / reference<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="LV-178"/></label><label>Issue<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All issues</option>{Object.entries(names).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Evidence status<select value={review} onChange={e=>setReview(e.target.value)}><option value="all">All</option><option value="open">Open</option><option value="reviewed">Reviewed</option><option value="rejected">Rejected</option></select></label></div>
 <div className="ic-table"><table><thead><tr><th>Project / record</th><th>Issue</th><th>Recorded</th><th>Compared</th><th>Difference</th><th>Review</th></tr></thead><tbody>{visible.map(c=><tr key={c.caseId}><td><Link href={"/admin/billing/invoice-center?fileId="+encodeURIComponent(c.projectCode)}>{c.projectCode}</Link><small>{c.reference}</small></td><td>{names[c.type]}</td><td className="rc-value">{money(c.recorded)}</td><td className="rc-value">{money(c.expected)}</td><td className="rc-value">{money(c.difference)}</td><td><button type="button" disabled={busy} onClick={()=>{setSelected(c.caseId);setReason("");setConfirm(false);}}>{c.review==="open"?"Review evidence":c.review}</button></td></tr>)}</tbody></table></div>
 {!visible.length&&<p>No matching exceptions.</p>}
 {chosen&&<div className="rc-detail"><div className="rc-actions"><strong>{chosen.projectCode} · {chosen.reference} · {names[chosen.type]}</strong><button type="button" onClick={()=>{setSelected("");setConfirm(false);setReason("");}}>Close</button></div><p>{chosen.suggestion}</p><p>Before: {money(chosen.recorded)} · Comparison: {money(chosen.expected)}. Reviewing does not change balances; restoring a link changes only reference metadata.</p><EvidenceView value={chosen.evidence}/>
 {data.canReview&&<><label>Original evidence / reason<textarea maxLength={1000} value={reason} onChange={e=>{setReason(e.target.value);setConfirm(false);}} placeholder="Receipt, approved discount, bank reference or reason for rejection (at least 10 characters)"/></label><label className="rc-check"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>I have checked the original supporting evidence and understand this is not a new payment.</label><div className="rc-actions"><button disabled={busy||!confirm||reason.trim().length<10} type="button" onClick={()=>void save("reviewed")}>Record evidence review</button><button disabled={busy||!confirm||reason.trim().length<10} type="button" onClick={()=>void save("rejected")}>Reject evidence</button>{chosen.link&&<button disabled={busy||!confirm||reason.trim().length<10} type="button" onClick={()=>void save("link")}>Restore existing ledger link</button>}</div></>}
 {!data.canReview&&<p>Only administrators can record evidence reviews or restore links.</p>}
 </div>}
 <details><summary>Audit history · {data.history.length} entries</summary>{[...data.history].reverse().map((h,i)=><div className="rc-record" key={h.at+":"+i}><strong>{h.projectCode} · {h.reference} · {h.decision}</strong><p>{h.reason}</p><small>{h.actor} · {new Date(h.at).toLocaleString("en-BD",{timeZone:"Asia/Dhaka"})}</small></div>)}</details>
 </>}
 </section>;
}
