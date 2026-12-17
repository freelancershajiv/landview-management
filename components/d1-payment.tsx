"use client";
import {useEffect,useState} from "react";
import {refreshBrowserSession} from "@/lib/staff-session-client";
type Options={projects:{id:string;project_code:string;project_name:string}[];accounts:{id:string;account_code:string;account_name:string}[];mode:string};
type Quote={revision:number;amount:string;allocated:string;unallocated:string;collectible:string;lines:{billId:string;billCode:string;invoiceCode:string;service:string;amount:string}[]};
const api="/api/d1";
async function call(action:string,payment?:unknown){
 const send=()=>fetch(api,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,payment}),cache:"no-store"});
 let r=await send();
 if(r.status===401){const fresh=await refreshBrowserSession();if(!fresh.ok)throw Error("Session expired. Sign in again.");r=await send();}
 const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||"Payment service unavailable.");return j.data;
}
const fmt=(s:string)=>"৳"+Number(s).toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
export default function Payment({onSave,fixedProjectId,onBusyChange}:{onSave:()=>void;fixedProjectId?:string;onBusyChange?:(v:boolean)=>void}){
 const [options,setOptions]=useState<Options|null>(null),[projectId,setProject]=useState(""),[accountId,setAccount]=useState(""),[category,setCategory]=useState("Engineering Bill"),[method,setMethod]=useState("Cash"),[amount,setAmount]=useState(""),[date,setDate]=useState(()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Dhaka",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())),[notes,setNotes]=useState(""),[busy,setBusy]=useState(true),[error,setError]=useState(""),[quote,setQuote]=useState<Quote|null>(null),[message,setMessage]=useState(""),[submissionKey,setKey]=useState("");
 useEffect(()=>{let active=true;call("billingOptions").then(o=>{if(active){if(o.mode!=="live")throw Error("Payment recording unavailable.");if(fixedProjectId){
    const selected=o.projects.find((p:{project_code:string})=>p.project_code===fixedProjectId);
    if(!selected)throw Error("The selected project is unavailable.");
    setProject(selected.id);
   }
   setOptions(o);setAccount(o.accounts[0]?.id||"");}}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setBusy(false);});return()=>{active=false;};},[fixedProjectId]);
 useEffect(()=>{onBusyChange?.(busy);return ()=>onBusyChange?.(false);},[busy,onBusyChange]);
 const [dueBill,setDueBill]=useState<{id:string;reference:string;remaining:string;current:boolean}|null>(null),[useDue,setUseDue]=useState(false);
 const [bills,setBills]=useState<{billId:string;service:string;category:string;due:number}[]>([]),[target,setTarget]=useState("");
 useEffect(()=>{let current=true;setTarget("");setBills([]);setDueBill(null);setUseDue(false);if(projectId&&accountId)call("reliefOptions",{projectId,accountId}).then(o=>{if(current){setBills(o.bills);setDueBill(o.dueBill??null);}}).catch(()=>{if(current)setError("Refresh the project to load individual services.");});return ()=>{current=false;};},[projectId,accountId]);
 const update=()=>{setQuote(null);setMessage("");setKey("");};
 const payload=()=>({projectId,accountId,category,method,amount,paymentDate:date,notes,targets:!useDue&&target?[{billId:target,amount}]:[],...(useDue&&dueBill?{dueBillId:dueBill.id}:{}),revision:quote?.revision,submissionKey:submissionKey||crypto.randomUUID()});
 async function calculate(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");setMessage("");setQuote(null);try{const p=payload();setKey(p.submissionKey);setQuote(await call("billingQuote",p));}catch(e){setError(e instanceof Error?e.message:"Could not plan payment.");}finally{setBusy(false);}}
 async function save(){if(!quote||!submissionKey)return;setBusy(true);setError("");setMessage("");try{const r=await call("billingSubmit",payload());if(r?.saved!==true)throw Error("Payment could not be confirmed. Refresh before retrying.");setMessage("Payment saved · "+r.receiptCode+" · Allocated "+fmt(r.allocated)+" · Advance "+fmt(r.unallocated));setQuote(null);setKey("");setAmount("");setNotes("");setTarget("");setUseDue(false);if(dueBill)void call("reliefOptions",{projectId,accountId}).then(o=>{setDueBill(o.dueBill??null);setBills(o.bills);}).catch(()=>setDueBill(null));if(!fixedProjectId)setProject("");onSave();}catch(e){setError(e instanceof Error?e.message:"Payment could not be confirmed.");}finally{setBusy(false);}}
 const field="block w-full border border-current/20 rounded-lg bg-transparent p-2 mt-1";
 return <section className="rounded-xl border border-current/20 p-4 md:p-6 space-y-4" style={{background:"var(--lv-surface-panel)"}}>
 <div><h2 className="text-xl font-bold">Record payment</h2><p className="text-sm opacity-80">Review the allocation before saving. A confirmed payment creates a receipt and a ledger entry.</p></div>
 {error&&<p role="alert" className="text-red-600">{error}</p>}{message&&<p role="status" className="text-green-600">{message}</p>}
 {options&&<form onSubmit={calculate} className="space-y-4"><fieldset disabled={busy} className="grid grid-cols-1 md:grid-cols-2 gap-4">
 <label>Project<select className={field} disabled={!!fixedProjectId} required value={projectId} onChange={e=>{setProject(e.target.value);update();}}><option value="">Select project</option>{options.projects.map(p=><option key={p.id} value={p.id}>{p.project_code} · {p.project_name}</option>)}</select></label>
 <label>Billing category<select className={field} value={category} onChange={e=>{setCategory(e.target.value);setTarget("");update();}}>{["Engineering Bill","Supervision Bill","Other Services Bill"].map(v=><option key={v}>{v}</option>)}</select></label>
 {dueBill&&<div className="md:col-span-2"><label><input type="checkbox" checked={useDue} disabled={!dueBill.current||Number(dueBill.remaining)<=0} onChange={e=>{setUseDue(e.target.checked);setTarget("");update();}}/> Record against Due Bill · {dueBill.reference} · {fmt(dueBill.remaining)} {!dueBill.current&&" (refresh required)"}</label><a className="block underline mt-1" target="_blank" rel="noopener noreferrer" href={"/api/d1/statement?due=1&project="+encodeURIComponent(options.projects.find(p=>p.id===projectId)?.project_code||"")+"&id="+encodeURIComponent(dueBill.id)}>Open Due Bill</a></div>}
 <label>Allocate to<select className={field} disabled={useDue} value={target} onChange={e=>{setTarget(e.target.value);update();}}><option value="">Automatic allocation</option>{bills.filter(b=>b.category===(category==="Engineering Bill"?"engineering":category==="Supervision Bill"?"supervision":"other")).map(b=><option key={b.billId} value={b.billId}>{b.service} · {fmt(String(b.due))}</option>)}</select></label>
 <label>Amount (BDT)<input className={field} required inputMode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" value={amount} onChange={e=>{setAmount(e.target.value);update();}}/></label>
 <label>Payment date<input className={field} required type="date" value={date} onChange={e=>{setDate(e.target.value);update();}}/></label>
 <label>Payment method<select className={field} value={method} onChange={e=>{setMethod(e.target.value);update();}}>{["Cash","Bank Transfer","Cheque","bKash","Nagad","Other"].map(v=><option key={v}>{v}</option>)}</select></label>
 <label>Deposit account<select className={field} required value={accountId} onChange={e=>{setAccount(e.target.value);update();}}>{options.accounts.map(a=><option key={a.id} value={a.id}>{a.account_name}</option>)}</select></label>
 <label className="md:col-span-2">Notes<input className={field} maxLength={500} value={notes} onChange={e=>{setNotes(e.target.value);update();}}/></label>
 </fieldset><button className="rounded border px-4 py-2 font-semibold" disabled={busy} type="submit">Calculate allocation</button></form>}
 {quote&&<div className="border rounded-lg p-4 space-y-3"><div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[["Payment",quote.amount],["Collectible before payment",quote.collectible],["Invoice allocation",quote.allocated],["Remaining advance",quote.unallocated]].map(([k,v])=><div key={k}><p className="text-sm opacity-75">{k}</p><strong>{fmt(v)}</strong></div>)}</div>{quote.lines.map(line=><div key={line.billId} className="flex justify-between border-t py-2"><span>{line.billCode} · {line.service}</span><strong>{fmt(line.amount)}</strong></div>)}<button className="rounded bg-emerald-700 text-white px-4 py-2 font-semibold disabled:opacity-50" disabled={busy} onClick={()=>void save()}>Confirm payment and issue receipt</button></div>}
 {busy&&<p role="status">Checking Cloudflare transaction…</p>}
 </section>;
}
