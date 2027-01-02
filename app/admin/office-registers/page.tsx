"use client";
import {useState} from "react";
import {request,useResource} from "../projects/register-ui";
import {bookStages,documentStages,stage,type Fields} from "@/lib/office-register";
import "./office.css";

type Data={projects:Fields[];rows:Fields[];edit:boolean};
export default function Registers(){
  const [book,toggle]=useState(false);
  return <section className="lv-office">
    <small>PROJECTS / OFFICE RECORDS</small>
    <h1>Registers</h1>
    <div className="or-tools">{["Client Documents","Design Books"].map((name,i)=>
      <button key={name} aria-pressed={book===!!i} onClick={()=>toggle(!!i)}>{name}</button>)}</div>
    <Register key={String(book)} book={book}/>
  </section>;
}
function Register({book}:{book:boolean}){
  const url="/api/admin/office-registers?kind="+(book?"books":"documents");
  const {state,data,refresh}=useResource<Data>(url);
  const [query,search]=useState(""),[filter,choose]=useState("");
  const [entry,open]=useState<Fields|null>(null);
  const [message,notify]=useState("");
  if(!data)return state;
  const projects=new Map(data.projects.map(p=>[p.id,p]));
  const rows=data.rows.filter(r=>[...Object.values(r),...Object.values(projects.get(r.project_id)||{})]
    .join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const visible=rows.filter(r=>!filter||stage(r,book)===filter);
  if(entry)return <Editor {...{entry,book,url,data}} close={saved=>{
    open(null);
    if(saved){notify("Record saved.");search("");choose("");refresh();}
  }}/>;
  return <>
    <div className="or-tools">
      <input type="search" aria-label="Search register" placeholder="File ID, client, reference or item" value={query} onChange={e=>search(e.target.value)}/>
      <button onClick={refresh}>Refresh</button>
      {data.edit&&<button className="or-primary" onClick={()=>{notify("");open({token:crypto.randomUUID()});}}>
        + {book?"Add design book":"Receive document"}</button>}
    </div>
    <div className="or-tools">{["",...(book?bookStages:documentStages)].map(s=>
      <button key={s} aria-pressed={filter===s} onClick={()=>choose(s)}>{s||"All"} · {s?rows.filter(r=>stage(r,book)===s).length:rows.length}</button>)}</div>
    <div role="status">{message}</div>
    {!visible.length&&<p>No matching records.</p>}
    {visible.map(r=>{
      const project=projects.get(r.project_id);
      return <article key={r.id}>
        <div><strong>{project?.project_code||"Unlinked"}</strong><br/>{project?.client_name_snapshot||project?.project_name}</div>
        <div><strong>{book?r.book_type:r.document_name}</strong> × {book?r.copies:r.quantity}
          <br/>{book?r.revision:r.document_form} · {r.book_code||r.register_code}</div>
        <div><strong>{stage(r,book)}</strong><br/>{book?r.delivered_date||r.ready_date||r.sent_to_print_date:r.returned_date||r.received_date}</div>
        <button onClick={()=>{notify("");open(r);}}>{data.edit?"View / Edit":"View"}</button>
      </article>;
    })}
  </>;
}
function Editor({book,entry,data,url,close}:{book:boolean;entry:Fields;data:Data;url:string;close:(saved:boolean)=>void}){
  const stages=book?bookStages:documentStages;
  const initial=entry.id?stage(entry,book):stages[0];
  const [status,setStatus]=useState(initial);
  const [code,setCode]=useState(data.projects.find(p=>p.id===entry.project_id)?.project_code||"");
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const today=new Date(Date.now()+21600000).toISOString().slice(0,10);
  const input=(key:string,label:string,type="text",required=true,fallback="")=>
    <label>{label}{required?" *":""}<input name={key} type={type} required={required} maxLength={200}
      min={type==="number"?1:undefined} max={type==="date"?today:type==="number"?9999:undefined}
      defaultValue={entry[key]||(type==="date"&&!entry.id?today:fallback)}/></label>;
  const project=data.projects.find(p=>p.project_code===code);
  return <form onSubmit={async e=>{
    e.preventDefault();
    if(busy||!data.edit)return;
    const body={...Object.fromEntries(new FormData(e.currentTarget)),code,status,id:entry.id,updated_at:entry.updated_at,token:entry.token};
    setBusy(true);setError("");
    try{await request(url,body);close(true);}
    catch(err){setError(err instanceof Error?err.message:"Save failed.");setBusy(false);}
  }}>
    <h2>{entry.book_code||entry.register_code||(book?"New design book":"Receive document")}</h2>
    <fieldset disabled={busy||!data.edit}>
      <label>File ID *<input required list="or-projects" value={code} readOnly={!!entry.id} placeholder="LV-…" onChange={e=>setCode(e.target.value.toUpperCase())}/>
        <datalist id="or-projects">{data.projects.map(p=><option key={p.id} value={p.project_code}>{p.client_name_snapshot}</option>)}</datalist>
        {project?.client_name_snapshot} {project?.project_name}</label>
      <label>Status *<select value={status} onChange={e=>setStatus(e.target.value)}>
        {stages.map((s,i)=><option disabled={i<stages.indexOf(initial)} key={s}>{s}</option>)}</select></label>
      {book?<>
        {input("book_type","Book type or title")}
        {input("revision","Revision","text",false)}
        {input("copies","Copies","number",true,"1")}
        {input("printer_name","Printing press","text",false)}
        {input("sent_to_print_date","Sent for printing","date",!entry.id||!!entry.sent_to_print_date)}
        {status!==stages[0]&&input("ready_date","Ready for delivery on","date")}
        {status==="Delivered"&&<>
          {input("delivered_date","Delivery date","date")}
          {input("delivered_to","Delivered to")}
          {input("delivered_by","Delivered by")}
        </>}
      </>:<>
        {input("document_name","Document name or number")}
        {input("document_type","Document type","text",false)}
        <label>Form *<select name="document_form" defaultValue={entry.document_form||"Copy"}>
          {["Original","Copy","Certified Copy","Digital"].map(s=><option key={s}>{s}</option>)}</select></label>
        {input("quantity","Quantity","number",true,"1")}
        {input("received_date","Received on","date")}
        {input("received_by","Received by")}
        {status==="Returned"&&<>
          {input("returned_date","Returned on","date")}
          {input("returned_to","Returned to")}
        </>}
      </>}
      <label>Remarks<textarea name="remarks" maxLength={1200} rows={3} placeholder={book?"Paper size, binding or delivery notes":"Submitted by, storage location or notes"} defaultValue={entry.remarks||""}/></label>
    </fieldset>
    {error&&<p role="alert">{error}</p>}
    <div className="or-tools"><button type="button" disabled={busy} onClick={()=>close(false)}>Back to list</button>
      {data.edit&&<button className="or-primary" disabled={busy||!project}>{busy?"Saving…":"Save record"}</button>}</div>
  </form>;
}
