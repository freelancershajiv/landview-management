"use client";
import {Suspense,useState} from "react";
import {useSearchParams} from "next/navigation";
import Link from "next/link";
import {request,useResource} from "../projects/register-ui";
import {collectionAge,monthRecords,todayBD,stage,label,gaps,filtersFor,type Fields,type OfficeRow} from "@/lib/office-register";
import "./office.css";

type Data={presses?:{name:string;contact:string;address:string;active:number}[]|null;archived?:{code:string;reason:string}[];projects:Fields[];rows:OfficeRow[];edit:boolean;actor:string};
type Selection={batch?:OfficeRow[];row?:OfficeRow;action:string;token:string};
const titles:Fields={bulk:"Combined delivery",add:"New entry",ready:"Mark ready",handover:"Handover",correct:"Correct record",attach:"Upload evidence",view:"Record details",reprint:"Reprint",notify:"Retry notification"};
const types=["Land Deed","Khatian","Mutation","DCR","Land Tax Receipt","Mouza Map","NID","Power of Attorney","Previous Approved Plan","Other"];
const bookTypes=["Architectural Design","Structural Design","Electrical Design","Plumbing Design","Fire Safety","Combined Design Book","Other"];
const docs=["Originals held","Copies held","Digital held","Pending return","Partially returned","Returned","Overdue","Incomplete"];
const books=["In Printing","Ready for Delivery","Partially delivered","Delivered","Overdue","Incomplete"];
const reference=(r:OfficeRow)=>r.book_code||r.register_code;
const left=(r:OfficeRow)=>Number(r.copies||r.quantity)-r.meta.out;
const time=(d:string)=>new Date(d).toLocaleString("en-GB",{timeZone:"Asia/Dhaka"});
function download(rows:OfficeRow[],projects:Map<string,Fields>,book:boolean){
  const columns=book?["revision","sent_to_print_date","printer_name","paper","binding","sheets","cost","engineer","expected","collected","ready_date","delivered_date","delivered_to","delivered_by","source"]:["document_type","number","issued","document_form","submitted","contact","received_date","received_by","cabinet","rack","folder","return_due","returned_date","returned_to"];
  const table=[["File ID","Client","Reference","Item","Status","Total","Released","Remaining",...columns,"Notes","Updated","Movement history"],
    ...rows.map(r=>{
      const p=projects.get(r.project_id);
      return [p?.project_code,p?.client_name_snapshot,reference(r),r.book_type||r.document_name,label(r,book),r.copies||r.quantity,r.meta.out,left(r),...columns.map(k=>r[k]),r.notes,r.updated_at,
        r.meta.history.map(e=>[e.at,e.actor,e.action,e.amount,e.recipient,e.staff,e.reason].join(" · ")).join("\n")];
    })];
  const csv=table.map(row=>row.map(v=>'"'+String(v??"").replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"').join(",")).join("\r\n");
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));
  link.download=(book?"Books-":"Documents-")+todayBD()+".csv";link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
function Sign(){
  const [line,draw]=useState("");
  function point(e:React.PointerEvent<SVGSVGElement>,op:string){
    const rect=e.currentTarget.getBoundingClientRect();
    const x=Math.round(480*(e.clientX-rect.left)/rect.width),y=Math.round(160*(e.clientY-rect.top)/rect.height);
    if(x>=0&&x<=480&&y>=0&&y<=160)draw(prev=>prev.length<17980?prev+op+x+" "+y:prev);
  }
  return <div className="or-sign">Recipient signature · optional
    <input type="hidden" name="signature" value={line}/>
    <svg viewBox="0 0 480 160" aria-label="Recipient signature pad" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);point(e,"M");}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))point(e,"L");}}>
      <path d={line} stroke="#16354d" strokeWidth="3" fill="none"/>
    </svg>
    <button type="button" onClick={()=>draw("")}>Clear signature</button>
  </div>;
}
function Presses({data,url,refresh}:{data:Data;url:string;refresh:()=>void}){
 const [key,set]=useState(""),[error,warn]=useState(""),[busy,wait]=useState(false);
 const press=data.presses?.find(p=>p.name===key);
 return <details className="or-noprint"><summary>Manage printing presses</summary>
   <select aria-label="Printer" value={key} onChange={e=>set(e.target.value)}><option value="">New printing press</option>
     {data.presses?.map(p=><option key={p.name} value={p.name}>{p.name}{p.active?"":" (inactive)"}</option>)}</select>
   <form key={key} onSubmit={async e=>{
     e.preventDefault();const form=new FormData(e.currentTarget);wait(true);
     try{await request(url,{action:"press",...Object.fromEntries(form),active:form.has("active")});set("");refresh();}
     catch{warn("Could not confirm printing press. Refresh and check the list.");}finally{wait(false);}
   }}><fieldset disabled={busy}>
     <label>Name<input name="name" required readOnly={!!key} maxLength={160} defaultValue={key}/></label>
     <label>Contact<input name="contact" maxLength={160} defaultValue={press?.contact}/></label>
     <label>Address<input name="address" maxLength={160} defaultValue={press?.address}/></label>
     <label>Active<input type="checkbox" name="active" defaultChecked={!press||!!press.active}/></label>
     <button>Save printing press</button>
   </fieldset></form><p role="alert">{error}</p>
 </details>;
}
function Monthly({rows,book,month}:{rows:OfficeRow[];book:boolean;month:string}){
 const summary=new Map<string,{cost:number;sets:number;missing:number}>();
 let received=0,released=0;
 for(const r of rows){
   const created=book?r.sent_to_print_date:r.received_date;
   if(!month||created?.startsWith(month)){
     received+=Number(r.quantity||r.copies);
     const name=r.printer_name||"Unassigned",v=summary.get(name)||{cost:0,sets:0,missing:0};
     v.cost+=Math.round(Number(r.cost||0)*100);v.sets+=Number(r.copies);if(!r.cost)v.missing++;
     summary.set(name,v);
   }
   const moves=r.meta.history.filter(e=>e.action==="handover");
   released+=moves.length?moves.reduce((n,e)=>n+(e.date.startsWith(month)?e.amount:0),0):
     (r.delivered_date||r.returned_date||"").startsWith(month)?r.meta.out:0;
 }
 return <div className="or-report"><h2>{month||"All dates"} · {received} {book?"sets ordered":"received"} · {released} {book?"delivered":"returned"}</h2>
   {book&&<><strong>Recorded printing cost · BDT {([...summary.values()].reduce((s,x)=>s+x.cost,0)/100).toFixed(2)}</strong>
   {[...summary].map(([name,x])=><p key={name}>{name} · {x.sets} sets · BDT {(x.cost/100).toFixed(2)} {x.missing>0&&" · "+x.missing+" orders missing cost"}</p>)}</>}
 </div>;
}

export default function Registers(){return <Suspense fallback={<p>Opening registers…</p>}><Workspace/></Suspense>;}
function Workspace(){
  const params=useSearchParams(),file=params.get("file")||"";
  const [book,toggle]=useState(params.get("kind")==="books");
  return <section className="lv-office">
    <small>LAND VIEW / PROJECTS</small>
    <h1>{book?"Design Book Register":"Client Document Register"}</h1>
    <div className="or-tools">{["Client documents","Design books"].map((name,i)=>
      <button key={name} aria-pressed={book===!!i} onClick={()=>toggle(!!i)}>{name}</button>)}</div>
    <Register key={String(book)+file} book={book} file={file}/>
  </section>;
}
function Register({book,file}:{book:boolean;file:string}){
  const url="/api/admin/office-registers?kind="+(book?"books":"documents");
  const {state,data,refresh}=useResource<Data>(url);
  const [query,search]=useState(""),[scope,scopeTo]=useState(file),[filter,choose]=useState("");
  const [entry,open]=useState<Selection|null>(null);
  const params=useSearchParams();
  const [age,limit]=useState(Number(params.get("age"))||0),[month,period]=useState("");
  const [selected,pick]=useState<string[]>([]);
  const [days,setDays]=useState(30);
  const [message,notify]=useState("");
  if(!data)return state;
  const projects=new Map(data.projects.map(p=>[p.id,p]));
  const batch=data.rows.filter(r=>selected.includes(r.id));
  const rows=(month?monthRecords(data.rows,month,book):data.rows).filter(r=>{
    if(book&&age&&collectionAge(r)!==age)return false;
    const p=projects.get(r.project_id);
    return (!scope||scope===p?.project_code)&&[...Object.values(r),p?.project_code,p?.project_name,p?.client_name_snapshot].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  });
  const visible=rows.filter(r=>!filter||filtersFor(r,book,days).includes(filter));
  const start=(action:string,row?:OfficeRow)=>open({action,row,token:crypto.randomUUID()});
  if(entry)return <Editor key={entry.token} {...{entry,book,url,data,start,scope}} close={result=>{
    open(null);notify(result);
    if(result){pick([]);search("");choose("");period("");limit(0);refresh();}
  }}/>;
  return <>
    <div className="or-tools">
      <input type="search" aria-label="Search register" placeholder="File ID, client, reference or item" value={query} onChange={e=>search(e.target.value)}/>
      {scope&&<button onClick={()=>scopeTo("")}>{scope} ×</button>}
      <button onClick={refresh}>Refresh</button>
      {data.edit&&<button className="or-primary" onClick={()=>start("add")}>+ {book?"Add design book":"Receive documents"}</button>}
    </div>
    <div className="or-tools"><label>Report month<input type="month" value={month} onChange={e=>period(e.target.value)}/></label>
      {month&&<button onClick={()=>period("")}>All dates</button>}
      {book&&<label>Awaiting collection<select value={age} onChange={e=>limit(Number(e.target.value))}>
        <option value="0">All ages</option><option value="7">7–14 days</option><option value="15">15–29 days</option><option value="30">30+ days</option></select></label>}
    </div>
    {book&&data.edit&&<Presses {...{data,url,refresh}}/>}
    {book&&!!data.archived?.length&&<details className="or-noprint"><summary>Archived duplicates · {data.archived.length}</summary>{data.archived.map(a=><p key={a.code}>{a.code} · {a.reason}</p>)}</details>}
    {book&&<label className="or-noprint">Overdue after this many days if no expected date is set (from ready date or print order)
      <select value={days} onChange={e=>setDays(Number(e.target.value))}>{[7,14,30,45,60,90].map(n=><option key={n}>{n}</option>)}</select></label>}
    <div className="or-counts">{["",...(book?books:docs)].map(s=>
      <button key={s} aria-pressed={filter===s} onClick={()=>choose(s)}><b>{s?rows.filter(r=>filtersFor(r,book,days).includes(s)).length:rows.length}</b>{s||"All records"}</button>)}</div>
    <div className="or-tools"><strong>{visible.length} records · {visible.reduce((n,r)=>n+left(r),0)} {book?"sets pending":"items held"}</strong>
      <button onClick={()=>download(visible,projects,book)}>Excel CSV</button><button onClick={()=>window.print()}>Print / PDF</button>
    </div>
    <Monthly rows={visible} book={book} month={month}/>
    {book&&batch.length>0&&<div className="or-tools"><button className="or-primary" disabled={batch.length<2}
      onClick={()=>open({action:"bulk",batch,row:batch[0],token:crypto.randomUUID()})}>Deliver together · {batch.length}</button>
      <button onClick={()=>pick([])}>Clear selection</button><span>Select 2–12 ready books for the same File ID.</span></div>}
    <div role="status">{message}</div>
    {!visible.length&&<p>No matching records.</p>}
    {visible.map(r=>{
      const p=projects.get(r.project_id),pending=left(r),printing=book&&stage(r,true)==="In Printing";
      return <article key={r.id}>
        <div>{book&&data.edit&&pending>0&&!printing&&<label className="or-select or-noprint"><input type="checkbox" checked={selected.includes(r.id)}
          disabled={!selected.includes(r.id)&&(batch.length>=12||!!batch.length&&batch[0].project_id!==r.project_id)}
          onChange={e=>pick(e.target.checked?[...selected,r.id]:selected.filter(id=>id!==r.id))}/> Select for delivery</label>}
        <Link href={"/admin/projects/"+p?.project_code}>{p?.project_code}</Link><br/>{p?.client_name_snapshot||p?.project_name}</div>
        <div><strong>{book?r.book_type:r.document_name}</strong> · {book?r.revision:r.document_form}<br/>{reference(r)}<br/>{pending} of {r.copies||r.quantity} remaining</div>
        <div><strong>{label(r,book)}</strong>{book&&collectionAge(r)>0&&<b className="or-late"> · {collectionAge(r)}+ days</b>}<br/>{filtersFor(r,book,days).includes("Overdue")&&<b className="or-late">Overdue · </b>}
          {pending?(book?r.expected||r.ready_date||r.sent_to_print_date:r.return_due||r.received_date):r.delivered_date||r.returned_date}</div>
        <div>{book&&<span>WhatsApp · {r.wa}</span>}{gaps(r,book).length>0&&<p className="or-late">Incomplete · {gaps(r,book).length} missing</p>}</div>
        <div className="or-actions"><button onClick={()=>start("view",r)}>Details</button>
          {data.edit&&pending>0&&<button className="or-primary" onClick={()=>start(printing?"ready":"handover",r)}>{printing?"Mark ready":book?"Deliver":"Return"}</button>}
          {book&&data.edit&&<button onClick={()=>start("reprint",r)}>Reprint</button>}</div>
      </article>;
    })}
  </>;
}

function Editor({book,entry,data,url,close,start,scope}:{book:boolean;entry:Selection;data:Data;url:string;close:(message:string)=>void;start:(action:string,row:OfficeRow)=>void;scope:string}){
  const {row:r,action,token}=entry;
  const bulk=action==="bulk";
  const [lang,language]=useState("en");
  const add=action==="add",copy=action==="reprint",details=action==="view",edit=action==="correct";
  const [code,setCode]=useState(data.projects.find(p=>p.id===r?.project_id)?.project_code||scope);
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[count,setCount]=useState(1);
  const project=data.projects.find(p=>p.project_code===code);
  const today=todayBD();
  const input=(key:string,name:string,type="text",required=false,fallback="",max?:string|number)=>
    <label>{name}{required?" *":""}<input name={key} type={type} required={required} maxLength={160} list={key==="printer_name"?"or-presses":key==="book_type"?"or-books":key.startsWith("document_type")?"or-types":undefined}
      min={type==="number"?(key==="cost"?0:1):undefined} step={key==="cost"?".01":undefined} max={max}
      defaultValue={copy&&["expected","sent_to_print_date","cost"].includes(key)?fallback:r?.[key]??fallback}/></label>;
  const api=url+"&lang="+lang+"&id="+encodeURIComponent(r?.id||"");
  const back=()=>r&&!details?start("view",r):close("");
  async function save(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy||!data.edit||details)return;
    const form=new FormData(e.currentTarget);
    const body={...Object.fromEntries(form),lines:entry.batch?.map(x=>({id:x.id,version:x.updated_at,amount:form.get("sets-"+x.id)})),action,token,code,id:copy?undefined:r?.id,updated_at:r?.updated_at,source:r?.book_code,
      items:!book&&add?Array.from({length:count},(_,i)=>Object.fromEntries(["document_name","document_type","document_form","number","issued","quantity"].map(k=>[k,form.get(k+i)]))):undefined};
    setBusy(true);setError("");
    try{
      if(action==="attach"){
        for(const [k,v] of Object.entries(body))if(typeof v==="string")form.set(k,v);
        const response=await fetch(url,{method:"POST",body:form,credentials:"same-origin"});
        const result=await response.json();
        if(!response.ok||!result.success)throw Error(result.error||"Upload failed.");
        close(result.data.message);
      }else close((await request(url,body)).message);
    }catch(err){setError(err instanceof Error?err.message:"Save failed.");setBusy(false);}
  }
  return <form onSubmit={save}>
    <div className="or-tools"><button type="button" disabled={busy} onClick={bulk?()=>close(""):back}>← Back</button><h2>{titles[action]} {r&&" · "+reference(r)}</h2></div>
    {r&&<p><strong>{code} · {project?.client_name_snapshot}</strong> · {r.book_type||r.document_name} · {label(r,book)} · {left(r)} remaining</p>}
    {details&&r?<div className="or-detail">
      <div className="or-tools">
        <label>Slip language<select value={lang} onChange={e=>language(e.target.value)}><option value="en">English</option><option value="bn">বাংলা</option></select></label>
        <a href={api+"&print=original"} target="_blank" rel="noreferrer">{book?"Printing order":"Receiving receipt"}</a>
        {!left(r)&&!r.meta.history.some(e=>e.action==="handover")&&<a href={api+"&print=legacy"} target="_blank" rel="noreferrer">{book?"Delivery challan":"Return receipt"}</a>}
        {data.edit&&<><button type="button" onClick={()=>start("correct",r)}>Correct record</button>
          <button type="button" onClick={()=>start("attach",r)}>Upload scan / proof</button>
          {book&&r.meta.noticeVersion===1&&r.delivery_status==="Ready for Delivery"&&["Not queued","failed","suppressed","Unavailable"].includes(r.wa)&&<button type="button" onClick={()=>start("notify",r)}>Retry notification</button>}</>}
      </div>
      {gaps(r,book).length>0&&<p className="or-late">Missing · {gaps(r,book).join(", ")}</p>}
      <dl>{Object.entries(r).filter(([k,v])=>!["meta","remarks","id","project_id"].includes(k)&&v!=null&&v!=="").map(([k,v])=><div key={k}><dt>{k.replaceAll("_"," ")}</dt><dd>{String(v)}</dd></div>)}</dl>
      <h2>Activity · Bangladesh time</h2>
      <p>Created by {r.created_by_text||"Unknown"} · {time(r.created_at)}</p>
      {[...r.meta.history].reverse().map(e=><details key={e.id}>
        <summary>{time(e.at)} · {e.actor} · {titles[e.action]||e.action} {e.amount?e.amount+" to "+e.recipient:""}</summary>
        {e.reason&&<p>{e.reason}</p>}
        {e.file&&<a href={api+"&file="+e.id}>Download evidence</a>}
        {["handover","correct"].includes(e.action)&&<a href={api+"&print="+e.id} target="_blank" rel="noreferrer">{e.group?"Combined challan":e.action==="correct"?"Corrected slip":book?"Delivery challan":"Return receipt"} · Print / PDF</a>}
        <p>{e.date} · {e.staff} {e.recipient}</p>
        <dl>{Object.entries(e.values).filter(([k,v])=>v&&!["id","project_id"].includes(k)).map(([k,v])=><div key={k}><dt>{k.replaceAll("_"," ")}</dt><dd>{String(v)}</dd></div>)}</dl>
      </details>)}
    </div>:<>
      <datalist id="or-presses">{data.presses?.filter(p=>p.active).map(p=><option key={p.name}>{p.name}</option>)}</datalist>
      <datalist id="or-types">{types.map(t=><option key={t}>{t}</option>)}</datalist>
      <datalist id="or-books">{bookTypes.map(t=><option key={t}>{t}</option>)}</datalist>
      <fieldset disabled={busy}>
        {add&&<label>File ID *<input required list="or-projects" value={code} placeholder="LV-…" onChange={e=>setCode(e.target.value.toUpperCase())}/>
          <datalist id="or-projects">{data.projects.map(p=><option key={p.id} value={p.project_code}>{p.client_name_snapshot}</option>)}</datalist>{project?.client_name_snapshot} {project?.project_name}</label>}
        {(add||copy||edit)&&(book?<>
          {input("book_type","Book type or title","text",true)}
          {input("revision","Revision")}{input("copies","Sets","number",true,"1",9999)}
          {input("paper","Paper size","text",false,"A3")}{input("sheets","Sheets per set","number")}
          {input("binding","Binding")}{input("printer_name","Printing press")}
          {input("cost","Printing cost (BDT)","number")}{input("engineer","Responsible engineer")}
          {input("sent_to_print_date","Sent for printing","date",!edit||!!r?.sent_to_print_date,edit?"":today,today)}
          {input("expected","Expected delivery","date")}
        </>:<>
          {input("received_date","Received on","date",true,today,today)}{input("received_by","Received by","text",true,edit?"":data.actor)}
          {input("submitted","Submitted by")}{input("contact","Contact number","tel")}{input("return_due","Expected return","date")}
          {input("cabinet","Cabinet")}{input("rack","Rack")}{input("folder","File / folder")}
          {Array.from({length:count},(_,i)=>{
            const k=edit?"":String(i);
            return <fieldset key={i}><legend>Document {i+1}</legend>
              {input("document_type"+k,"Type or custom category")}{input("document_name"+k,"Document name","text",true)}
              {input("number"+k,"Document number")}{input("issued"+k,"Issue date","date",false,"",today)}
              <label>Form *<select name={"document_form"+k} defaultValue={r?.document_form||"Copy"}>{["Original","Copy","Certified Copy","Digital"].map(s=><option key={s}>{s}</option>)}</select></label>
              {input("quantity"+k,"Quantity","number",true,"1",9999)}
            </fieldset>;
          })}
          {add&&<div className="or-actions"><button type="button" disabled={count>=20} onClick={()=>setCount(count+1)}>+ Add document</button>
            {count>1&&<button type="button" onClick={()=>setCount(count-1)}>Remove last</button>}</div>}
        </>)}
        {edit&&book&&r&&stage(r,true)!=="In Printing"&&<>
          {input("printed_date","Printed on","date",false,"",today)}
          {input("collected_from_printer_date","Collected from printer","date",false,"",today)}
          {input("ready_date","Ready on","date",true,"",today)}
          {r.delivery_status==="Delivered"&&<>
            {input("delivered_date","Final delivery date","date",true,"",today)}
            {input("delivered_to","Final recipient","text",true)}
            {input("delivered_by","Released by","text",true)}
          </>}
        </>}
        {action==="ready"&&input("printed_date","Printed on","date",true,today,today)}
        {action==="ready"&&r?.meta.noticeVersion===1&&<label>WhatsApp language<select name="language" defaultValue="bn"><option value="bn">বাংলা</option><option value="en">English</option></select></label>}
        {bulk&&entry.batch?.map(x=><label key={x.id}>{x.book_type} · {reference(x)} · {left(x)} remaining
          <input required name={"sets-"+x.id} type="number" min="1" max={left(x)} defaultValue={left(x)}/></label>)}
        {(action==="ready"||action==="handover"||bulk)&&<>
          {input("date",action==="ready"?"Collected / ready on":"Handover date","date",true,today,today)}
          {input("staff",action==="ready"?"Collected by":"Released by","text",true,data.actor)}
          {action==="handover"&&r&&<>{input("amount",book?"Sets to deliver":"Quantity to return","number",true,String(left(r)),left(r))}{input("recipient",book?"Delivered to":"Returned to","text",true)}</>}
          {bulk&&input("recipient","Delivered to","text",true)}
          {(bulk||action==="handover")&&<Sign/>}
          {(bulk||action==="handover")&&book&&<p>Billing clearance is checked on save. <Link href={"/admin/billing/invoice-center?fileId="+code}>Review billing</Link></p>}
        </>}
        {action==="attach"&&<label>PDF, JPG or PNG · 3.5 MB maximum<input type="file" name="file" required accept="application/pdf,image/jpeg,image/png"/></label>}
        {(edit||copy||action==="attach")&&input("reason",action==="attach"?"Evidence description":"Reason","text",true)}
        {add&&error.startsWith("Possible duplicate")&&<label><input type="checkbox" name="confirmDuplicate" value="yes" required/>I checked the register and this is a separate item.</label>}
        {action==="ready"&&r?.meta.noticeVersion!==1&&<p>Existing book entry. No WhatsApp message will be sent.</p>}
        {(action==="ready"||action==="notify")&&r?.meta.noticeVersion===1&&<p>Saving requests one WhatsApp update using this project’s billing notification settings. Existing requests are deduplicated.</p>}
        {(add||edit||copy)&&<label>Remarks<textarea name="notes" rows={3} maxLength={1200} defaultValue={r?.notes||""}/></label>}
      </fieldset>
      {error&&<p role="alert">{error}</p>}
      <div className="or-tools"><button className="or-primary" disabled={busy||!project}>{busy?"Saving…":add?"Save entry":titles[action]}</button></div>
    </>}
  </form>;
}
