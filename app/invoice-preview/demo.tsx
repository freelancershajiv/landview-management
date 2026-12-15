"use client";
import {useEffect,useState} from "react";
import ClassicInvoices from "@/components/classic-invoices";
import "../billing/billing.css";

const api="/api/invoice-preview";
const project={projectCode:"LV-9001",projectName:"Sample Residence",client:"Demo client",netBilled:35000,creditedPayments:20000,remainingAdvance:0,collectibleDue:15000};
const rows=["Architectural Design","Structural Design"].map((service,i)=>({
  ...project,clientName:project.client,invoiceCode:"DEMO-00"+(i+1),billCode:"DEMO-BILL-"+(i+1),invoiceId:String(i+1),
  issueDate:"2026-12-01",dueDate:"2026-12-15",category:"Engineering",service,
  rate:i?15000:20000,quantity:1,billed:i?15000:20000,discount:0,amount:i?15000:20000,
  allocated:i?0:20000,invoiceUnallocatedBalance:i?15000:0,projectCollectibleDue:15000,
  printable:true,advancesApplied:0,writeoffTotal:0,status:i?"issued" as const:"paid" as const,reminderEligible:false
}));
const receipts=[{projectCode:project.projectCode,receiptId:"r1",receiptCode:"SAMPLE-R1",paymentDate:"2026-12-02",amount:20000}];
type User={name:string;role:string};
function PrintSample({params}:{params:URLSearchParams}){
  const kind=params.get("kind"),id=params.get("id"),due=params.get("due")==="1";
  const receipt=kind==="receipt"&&id==="r1";
  const lines=kind==="invoice"?rows.filter(r=>r.invoiceId===id):kind==="statement"&&params.get("project")===project.projectCode?rows.filter(r=>!due||r.invoiceUnallocatedBalance>0):[];
  if(!receipt&&!lines.length)return <p>Sample document unavailable.</p>;
  return <article>
    <h1>{receipt?"Payment receipt":kind==="invoice"?"Invoice":due?"Due bill":"Project statement"}</h1>
    <p>{project.projectCode} · {project.projectName}</p>
    {receipt?<p>Sample receipt R1 · 2 December 2026 · BDT 20,000 received</p>:<>
    <table><thead><tr><th>Service</th><th>Net</th><th>Paid</th><th>Due (BDT)</th></tr></thead>
    <tbody>{lines.map(r=><tr key={r.invoiceId}><td>{r.service}</td><td>{r.amount}</td><td>{r.allocated}</td><td>{r.invoiceUnallocatedBalance}</td></tr>)}</tbody></table>
    <h3>Balance · BDT {lines.reduce((s,r)=>s+r.invoiceUnallocatedBalance,0).toLocaleString("en-BD")}</h3></>}
    <button onClick={()=>window.print()}>Print / Save PDF</button>
  </article>;
}
export default function Demo(){
  const [user,setUser]=useState<User|null>(null),[guest,setGuest]=useState(false),[busy,setBusy]=useState(true);
  const [params,setParams]=useState<URLSearchParams>(),[error,setError]=useState(""),[available,setAvailable]=useState(false);
  useEffect(()=>{
    const q=new URLSearchParams(location.search);setParams(q);
    if(q.has("kind"))return;
    fetch(api,{cache:"no-store"}).then(r=>r.json()).then(j=>{setAvailable(!!j.available);setUser(j.user||null);}).catch(()=>setAvailable(false)).finally(()=>setBusy(false));
  },[]);
  async function submit(body:object){
    setBusy(true);setError("");
    try{
      const r=await fetch(api,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
      const j=await r.json();
      if(!r.ok)throw Error(j.error||"Could not confirm sign-in.");
      setUser(j.user||null);
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <main className="lvb lvb-work demo-billing">
    <style>{`.demo-billing{max-width:960px;margin:5vh auto;padding:24px}.demo-billing form{display:grid;gap:16px;max-width:420px;margin:22px 0}.demo-billing label{display:grid;gap:6px}.demo-billing table{width:100%;text-align:left}.demo-billing th,.demo-billing td{padding:10px;border-bottom:1px solid #98aca5}.demo-billing a{text-decoration:underline}.demo-billing h1{font-size:24px;font-weight:700}.demo-billing p{margin:12px 0}.demo-billing header{border-bottom:2px solid #198366;padding-bottom:14px;margin-bottom:24px}@media print{.demo-billing button{display:none}.demo-billing{color:black;background:white}}`}</style>
    <header><strong>LAND VIEW · BILLING PREVIEW</strong><p>Sample data only · No live records or messages · Not valid for payment</p></header>
    {error&&<p role="alert">{error}</p>}
    {params?.has("kind")?<PrintSample params={params}/>:user||guest?<section>
      <div className="lvb-bar"><strong>{user?user.name+" · "+user.role+" · Staging":"Sample workspace"}</strong>
      <button disabled={busy} onClick={()=>{setError("");if(user)void submit({action:"logout"});else setGuest(false);}}>{user?"Sign out":"Back to sign-in"}</button></div>
      <ClassicInvoices demo report={{rows}} projects={[project]} receipts={receipts} busy={busy} onRefresh={()=>{setGuest(false);location.reload();}}/>
    </section>:<section className="lvb-card">
      <h1>Preview sign-in</h1>
      {available?<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);e.currentTarget.reset();void submit({action:"signIn",userId:f.get("userId"),password:f.get("password")});}}>
        <p>Use a staging staff account. Keep your live credentials on the live site.</p>
        <label>Staging user ID<input name="userId" required autoComplete="username"/></label>
        <label>Password<input type="password" name="password" required autoComplete="current-password"/></label>
        <button disabled={busy}>Sign in to preview</button>
      </form>:<p>{busy?"Checking staging sign-in…":"Staging sign-in unavailable. Sample invoices are available below."}</p>}
      <button onClick={()=>{setError("");setGuest(true);}}>View sample invoices without signing in</button>
      <p><a href="https://app.landview.com.bd/login">Live management sign-in</a></p>
    </section>}
  </main>;
}
