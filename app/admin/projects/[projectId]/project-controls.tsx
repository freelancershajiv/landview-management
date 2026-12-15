"use client";
import {useState} from "react";
import {stages,stageName,type Project,type Rights} from "@/lib/project-register";
import {endpoint,useResource,Stage} from "../register-ui";

type Person={id:string;employee_code:string;name:string;member:boolean;status:string};
type Task={task_code:string;task_title:string;assigned_employee_id:string;status:string;progress:number;description:string;start_date:string;due_date:string;updated_at:string};
type Props={p:Project;rights:Rights;busy:boolean;save:(body:object,lifecycle?:boolean)=>void};
export function ProjectControls({p,rights,busy,save}:Props){
  const [phase,setPhase]=useState(p.lifecycle_phase);
  const [expanded,setExpanded]=useState(false);
  const {data,state}=useResource<{tasks:Task[];people:Person[]}>(expanded ? endpoint+"?code="+encodeURIComponent(p.project_code)+"&view=handover" : "");
  const done=data?.tasks.filter(t=>t.status==="Completed").length||0;
  return <section className="pr-box pr-pad" id="project-stage">
      <div className="pr-foot"><h2>Project stage</h2><Stage value={p.lifecycle_phase}/></div>
      {rights.admin&&<form onSubmit={e=>{
        e.preventDefault();
        const reason=new FormData(e.currentTarget).get("reason");
        if(window.confirm("Change "+p.project_code+" from "+stageName(p.lifecycle_phase)+" to "+stageName(phase)+"?"))save({action:"setProjectPhase",phase,reason,expectedVersion:p.updated_at},true);
      }}>
        <div className="pr-form"><label>Stage<select value={phase} onChange={e=>setPhase(e.target.value)}>{stages.map(s=><option key={s} value={s} disabled={s==="Completed"&&p.lifecycle_phase!=="Handover"&&p.lifecycle_phase!=="Completed"}>{stageName(s)}</option>)}</select></label>
        <label>Reason (optional)<input name="reason" maxLength={1000}/></label></div>
        <button className="pr-main" disabled={busy||phase===p.lifecycle_phase}>Change stage</button>
        <p>Completion requires handover, settled billing, closed tasks and documents on file. Stage changes do not send WhatsApp messages.</p>
      </form>}
      <details onToggle={e=>setExpanded(e.currentTarget.open)}>
        <summary>Project team and handover</summary>
        {expanded&&state}
        {data&&<>
          <details><summary>Project team · {data.people.filter(r=>r.member).length} assigned</summary>
            <p>Membership controls employee access to this file.</p>
            {data.people.filter(r=>r.member||rights.admin&&r.status==="Active").map(r=><div key={r.id} className="pr-line">
              <strong>{r.name} · {r.employee_code}</strong>{rights.admin&&<button disabled={busy} onClick={()=>{
                if(window.confirm((r.member?"Remove ":"Add ")+r.name+(r.member?" from ":" to ")+p.project_code+"?"))save({action:"member",employee:r.id,active:!r.member});
              }}>{r.member?"Remove from team":"Add to team"}</button>}
            </div>)}
          </details>
          <div className="pr-foot"><h3>Service tasks for handover</h3><strong>{done} / {data.tasks.length} completed</strong></div>
          {!data.tasks.length&&<p>No service tasks recorded.</p>}
          {data.tasks.map(t=>{
            const person=data.people.find(r=>r.id===t.assigned_employee_id);
            return <details key={t.task_code}><summary>{t.task_title} · {person?.name||"Unassigned"} · {t.status} ({t.progress||0}%)</summary>
              {rights.admin?<form onSubmit={e=>{
                e.preventDefault();
                const f=new FormData(e.currentTarget);
                save({action:"task",task:t.task_code,version:t.updated_at,employee:f.get("employee"),changes:{status:f.get("status"),progress:Number(f.get("progress")),start_date:f.get("start_date"),due_date:f.get("due_date"),description:f.get("description")}});
              }}><fieldset disabled={busy}><div className="pr-form">
                <label>Assigned to<select name="employee" defaultValue={t.assigned_employee_id||""}><option value="">Unassigned</option>
                {data.people.filter(r=>r.status==="Active"||r.id===t.assigned_employee_id).map(r=><option key={r.id} value={r.id}>{r.name} · {r.employee_code}</option>)}</select></label>
                <label>Status<select name="status" defaultValue={t.status||"Pending"}>{Array.from(new Set(["Draft","Pending","In Progress","Blocked","Completed",t.status].filter(Boolean))).map(s=><option key={s}>{s}</option>)}</select></label>
                <label>Progress (%)<input type="number" min={0} max={100} required name="progress" defaultValue={t.progress||0}/></label>
                <label>Start date<input type="date" name="start_date" defaultValue={t.start_date?.slice(0,10)||""}/></label>
                <label>Due date<input type="date" name="due_date" defaultValue={t.due_date?.slice(0,10)||""}/></label>
                <label>Notes<textarea name="description" defaultValue={t.description||""} maxLength={5000}/></label>
              </div><button className="pr-main">Save task</button></fieldset></form>:<p>{t.description} {t.due_date}</p>}
            </details>;
          })}
        </>}
      </details>
  </section>;
}
