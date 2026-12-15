"use client";
import {useEffect,useState} from "react";

type Contact={code:string;number:string;verified:boolean;enabled:boolean};
type Status={enabled:boolean;siteConfigured:boolean;projects:Contact[];
  health:{sender:string;seen:number;verified:number;connected:number;sending:number;group_ok:number|null}[];
  recent:{id:string;project_code:string;kind:string;status:string;attempts:number;created:number;note:string|null}[]};
const when=(t:number)=>new Date(t*1000).toLocaleString("en-GB",{timeZone:"Asia/Dhaka",dateStyle:"medium",timeStyle:"short"});
const today=()=>new Date(Date.now()+21600000).toISOString().slice(0,10);
async function call(action:string,args:Record<string,unknown>={}){
 const res=await fetch("/api/d1",{method:"POST",headers:{"content-type":"application/json"},cache:"no-store",body:JSON.stringify({action:"whatsapp",payment:{action,...args}})});
 const j=await res.json().catch(()=>null);
 if(!res.ok||!j?.success)throw Error(j?.error||"Could not confirm the result. Check recent deliveries before retrying.");
 return j.data;
}
async function asPhoto(file:File){
 if(!file.size)return null;
 if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>15*1024*1024)throw Error("Use a JPEG, PNG or WebP photo under 15 MB.");
 const bitmap=await createImageBitmap(file);
 try{
  const canvas=document.createElement("canvas");
  const ratio=Math.min(1,1280/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.floor(bitmap.width*ratio));canvas.height=Math.max(1,Math.floor(bitmap.height*ratio));
  const context=canvas.getContext("2d");if(!context)throw Error("Cannot prepare this image.");
  context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  for(const quality of [0.84,0.68,0.5]){
   const image=canvas.toDataURL("image/jpeg",quality).split(",")[1];
   if(image?.length<=1050000)return image;
  }
  throw Error("Choose a smaller photo.");
 }finally{bitmap.close();}
}

export default function Notifications({initialCode=""}:{initialCode?:string}){
 const [info,setInfo]=useState<Status|null>(null),[busy,setBusy]=useState(false),[code,setCode]=useState(initialCode);
 const [error,setError]=useState(""),[message,setMessage]=useState("");
 const project=info?.projects.find(p=>p.code===code);
 async function refresh(){
  setBusy(true);setError("");
  try{setInfo(await call("status"));}catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 useEffect(()=>{void refresh();},[]);
 async function permission(enable:boolean){
  if(!project||busy)return;
  if(!window.confirm(enable?"Does the client for "+code+" consent to invoice and payment alerts at +"+project.number+"? This will verify the number and enable future updates.":"Stop all pending and future client alerts for "+code+"?"))return;
  setBusy(true);setError("");setMessage("");
  try{
   await call(enable?"optIn":"optOut",{projectCode:code,number:project.number,confirmed:true});
   setMessage(enable?"Number verified. Future client alerts are enabled.":"Client alerts are off.");await refresh();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 async function visit(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(!project||busy)return;
  const form=e.currentTarget,fields=new FormData(form);
  const summary=String(fields.get("summary")||"").trim(),date=String(fields.get("date")),photo=fields.get("image");
  if(!window.confirm("Send this update"+(photo instanceof File&&photo.size?" and photo":"")+" to the Site Visit group from EMP-0004?\n\n"+code+" · "+date+"\n"+summary))return;
  setBusy(true);setError("");setMessage("");
  try{
   const image=photo instanceof File?await asPhoto(photo):null;
   const r=await call("visit",{projectCode:code,date,summary,image,confirmed:true});
   setMessage(r.queued?"Site update queued. Check recent deliveries for confirmation.":"This update is already recorded.");form.reset();await refresh();
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 return <section className="lvb-card">
  <div className="lvb-bar"><h2 style={{marginRight:"auto"}}>WhatsApp notifications</h2><button disabled={busy} onClick={()=>void refresh()}>{busy?"Checking…":"Refresh status"}</button></div>
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {info&&<>
   <p>{info.enabled?"Delivery enabled":"Delivery paused"} · {info.projects.filter(p=>p.verified).length} verified projects · Reminders are manual in the Invoice Center.</p>
   <div className="lvb-cols" style={{margin:"16px 0"}}>
   {["EMP-0002","EMP-0004"].map(sender=>{
    const h=info.health.find(v=>v.sender===sender);
    const status=!h||h.seen<Date.now()/1000-100?"Waiting for the bot":!h.connected?"Disconnected":!h.verified?"Sender mismatch":!h.sending?"Paused":"Connected";
    return <div key={sender} style={{background:"var(--lvb-soft)",borderRadius:10,padding:14,marginBottom:8}}><strong>{sender} · {sender==="EMP-0002"?"Billing":"Site visits"}</strong><p>{status}{h&&" · "+when(h.seen)}</p>
    {h?.group_ok===0&&<p>Group not verified. Group messages are held.</p>}</div>;
   })}</div>
   <h3>Project notifications</h3>
   <label>Project<select disabled={busy} value={code} onChange={e=>{setCode(e.target.value);setMessage("");setError("");}}>
    <option value="">Choose a project</option>{info.projects.map(p=><option key={p.code} value={p.code}>{p.code} · {p.verified?"Verified":p.enabled?"Check number":"Off"}</option>)}
   </select></label>
   {project&&<div key={code}>
    <p>{project.number?"+"+project.number:"No valid mobile number on file"} · {project.verified?"New invoices and payments are enabled.":project.enabled?"Verify this number before sending client alerts.":"Client alerts are off."}</p>
    <nav>{!project.verified&&<button disabled={busy||!project.number} onClick={()=>void permission(true)}>Verify and enable with consent</button>}
    {project.enabled&&<button disabled={busy} onClick={()=>void permission(false)}>Turn off client alerts</button>}</nav>
    <details style={{marginTop:20}}><summary style={{cursor:"pointer",fontWeight:600}}>Send a site visit update</summary>
     <p>Only the Site Visit group receives this update. EMP-0004 sends it.</p>
     {!info.siteConfigured&&<p role="alert">Site Visit group unavailable.</p>}
     <form onSubmit={visit}><fieldset disabled={!info.enabled||busy||!info.siteConfigured}>
     <label>Visit date<input type="date" name="date" defaultValue={today()} max={today()} required/></label>
     <label>Visit summary<textarea name="summary" rows={3} required minLength={3} maxLength={1300}/></label>
     <label>Photo (optional)<input type="file" name="image" accept="image/jpeg,image/png,image/webp"/></label>
     <button className="lvb-main">Review and send</button></fieldset></form>
    </details>
   </div>}
   <h3 style={{marginTop:24}}>Recent deliveries</h3>
   <p>Sent means WhatsApp acknowledged the message. Review means delivery was uncertain and automatic retries stopped.</p>
   {!info.recent.length?<p style={{marginTop:12}}>No new notifications yet.</p>:<div className="lvb-table"><table><thead><tr>{["Dhaka time","Project","Alert","Status","Attempts","Note"].map(c=><th key={c}>{c}</th>)}</tr></thead>
    <tbody>{info.recent.map(r=><tr key={r.id}><td>{when(r.created)}</td><td>{r.project_code}</td><td>{r.kind}</td><td>{r.status}</td><td>{r.attempts}</td><td>{r.note||"—"}</td></tr>)}</tbody></table></div>}
  </>}
 </section>;
}
