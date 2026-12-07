"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { landViewApi, ProjectServiceFolderInfo } from "@/lib/api";
import { ErrorState, Field, LoadingState, Money, PageHeader, formatDate, pick } from "@/components/lv-ui";
import WhatsAppNumberCheck from "@/components/whatsapp-number-check";
import { notifyClientProjectStage } from "@/lib/client-project-whatsapp";
import { PROJECT_SERVICE_FOLDERS, uploadProjectFile } from "@/lib/project-service-folders";
import WorkflowStage from "@/components/workflow-stage";
import ProjectReceiptHistory from "@/components/project-receipt-history";
import ProjectNextAction from "./project-next-action";

const WORKFLOW_ORDER = [
  "Architectural Design",
  "Structural Design",
  "3D Design Exterior",
  "Electrical Design",
  "Plumbing Design",
  "Estimate & Costing",
  "Plan Approval Design",
  "Soil Test",
  "Digital Survey",
  "Municipality File Pass",
  "Site Supervision",
];

type Tab = "overview" | "workflow" | "team" | "finance" | "visits" | "documents" | "references" | "activity";
type FinanceCategory = { name:string; bill:number; discount:number; paid:number; due:number };
type LiveFinance = { categories:FinanceCategory[]; billed:number; paid:number; due:number; status:string; sourceUpdatedAt?:string };

const css = `
.pc{display:grid;gap:18px}.pc-tabs{display:flex;gap:6px;overflow:auto;padding:6px;border:1px solid var(--theme-line-rgba_255_255_255__09_, rgba(255,255,255,.09));border-radius:12px;background:var(--theme-bg-_151515, #151515);position:sticky;top:0;z-index:8}.pc-tabs button,.pc-tabs .pc-tab-link{border:0;background:transparent;color:var(--theme-ink-_aaa, #aaa);padding:11px 14px;border-radius:8px;font-size:11px;font-weight:700;white-space:nowrap;cursor:pointer}.pc-tabs button:hover,.pc-tabs .pc-tab-link:hover{color:var(--theme-ink-_fff, #fff);background:var(--theme-bg-_222, #222)}.pc-tabs button.active,.pc-tabs .pc-tab-link{background:var(--lv-brand-primary,#d61f26);color:#fff}.pc-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.pc-stat{padding:18px;border:1px solid var(--theme-line-rgba_255_255_255__09_, rgba(255,255,255,.09));border-radius:11px;background:var(--theme-bg-_242424, #242424)}.pc-stat span{display:block;color:var(--theme-ink-_999, #999);font-size:9px;text-transform:uppercase;letter-spacing:.1em}.pc-stat strong{display:block;margin-top:8px;color:var(--theme-ink-_fff, #fff);font-size:20px;overflow-wrap:anywhere}.pc-stat small{display:block;margin-top:5px;color:var(--theme-ink-_aaa, #aaa);font-size:9px}.pc-panel{padding:20px;border:1px solid var(--theme-line-rgba_255_255_255__09_, rgba(255,255,255,.09));border-radius:12px;background:var(--theme-bg-_242424, #242424)}.pc-panel-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}.pc-panel-head span{color:#ef493b;font-size:9px;font-weight:800;letter-spacing:.1em;text-transform:uppercase}.pc-panel-head h2{margin:3px 0 0;color:var(--theme-ink-_fff, #fff);font-size:18px}.pc-two{display:grid;grid-template-columns:1.4fr 1fr;gap:14px}.pc-workflow{display:grid;gap:9px}.pc-progress{height:7px;background:var(--theme-bg-_333, #333);border-radius:10px;overflow:hidden}.pc-progress span{display:block;height:100%;background:#ef493b}.pc-progress-copy{display:flex;justify-content:space-between;color:var(--theme-ink-_aaa, #aaa);font-size:10px;margin-top:7px}.pc-list{display:grid;gap:8px}.pc-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px;border:1px solid var(--theme-line-rgba_255_255_255__07_, rgba(255,255,255,.07));border-radius:8px;background:var(--theme-bg-_1e1e1e, #1e1e1e)}.pc-row strong{color:var(--theme-ink-_eee, #eee);font-size:11px}.pc-row small{display:block;color:var(--theme-ink-_888, #888);font-size:9px;margin-top:3px}.pc-badge{padding:5px 8px;border-radius:5px;background:var(--theme-bg-_333, #333);color:var(--theme-ink-_bbb, #bbb);font-size:9px;white-space:nowrap}.pc-badge.red{background:var(--theme-bg-_472824, #472824);color:var(--theme-ink-_ff9a91, #ff9a91)}.pc-badge.green{background:var(--theme-bg-_223b2c, #223b2c);color:var(--theme-ink-_a7dfba, #a7dfba)}.pc-actions{display:flex;gap:8px;flex-wrap:wrap}.pc-empty{padding:30px;text-align:center;color:var(--theme-ink-_888, #888);font-size:11px}.service-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.service-card{padding:12px;border:1px solid var(--theme-line-rgba_255_255_255__08_, rgba(255,255,255,.08));border-radius:9px;background:var(--theme-bg-_1d1d1d, #1d1d1d)}.service-card-head{display:flex;align-items:center;justify-content:space-between;gap:8px}.service-card-head strong{color:var(--theme-ink-_eee, #eee);font-size:10px}.service-card-head a{font-size:9px;color:var(--theme-ink-_ef766c, #ef766c)}.service-upload{display:flex;gap:7px;margin-top:10px}.service-upload input{min-width:0;width:100%;font-size:9px;color:var(--theme-ink-_999, #999)}.service-upload button{border:1px solid var(--theme-line-_555, #555);background:var(--theme-bg-_2c2c2c, #2c2c2c);color:var(--theme-ink-_eee, #eee);border-radius:6px;padding:7px 9px;font-size:9px}.pc-table{width:100%;border-collapse:collapse}.pc-table th,.pc-table td{padding:10px;border-bottom:1px solid var(--theme-line-_383838, #383838);text-align:left;font-size:10px;color:var(--theme-ink-_ccc, #ccc)}.pc-table th{color:var(--theme-ink-_888, #888);text-transform:uppercase;letter-spacing:.08em;font-size:8px}.pc-table a{color:var(--theme-ink-_ef766c, #ef766c)}.pc-note{color:var(--theme-ink-_888, #888);font-size:9px;line-height:1.6}.pc-edit{margin-top:0}.pc-danger{border:1px solid var(--theme-line-_67352f, #67352f)!important;color:var(--theme-ink-_ff8177, #ff8177)!important;background:var(--theme-bg-_2b1d1b, #2b1d1b)!important}.pc-finance-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.pc-finance-card{padding:16px;border:1px solid var(--theme-line-rgba_255_255_255__08_, rgba(255,255,255,.08));border-radius:10px;background:var(--theme-bg-_1c1c1c, #1c1c1c)}.pc-finance-card>span{display:block;color:#ef493b;font-size:8px;font-weight:800;letter-spacing:.1em;text-transform:uppercase}.pc-finance-line{display:flex;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid var(--theme-line-_333, #333);font-size:10px;color:var(--theme-ink-_aaa, #aaa)}.pc-finance-line:last-child{border-bottom:0}.pc-finance-line strong{color:var(--theme-ink-_eee, #eee)}.pc-live{display:flex;align-items:center;gap:7px;color:var(--theme-ink-_9ccea8, #9ccea8);font-size:9px}.pc-live i{width:6px;height:6px;border-radius:50%;background:var(--theme-bg-_7fc49b, #7fc49b)}.pc-stage-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:14px}.pc-stage-card{padding:14px;border:1px solid var(--theme-line-rgba_255_255_255__08_, rgba(255,255,255,.08));border-radius:10px;background:var(--theme-bg-_1d1d1d, #1d1d1d)}.pc-stage-card span{display:block;color:var(--theme-ink-_888, #888);font-size:8px;text-transform:uppercase;letter-spacing:.1em}.pc-stage-card strong{display:block;margin-top:7px;color:var(--theme-ink-_eee, #eee);font-size:12px}.pc-stage-card.active{border-color:var(--theme-line-rgba_214_31_38__5_, rgba(214,31,38,.5))}.pc-stage-note{margin-top:10px;color:var(--theme-ink-_888, #888);font-size:9px;line-height:1.5}.pc-status-due{color:var(--theme-ink-_ff9a91, #ff9a91)!important}.pc-status-paid{color:var(--theme-ink-_a7dfba, #a7dfba)!important}
.pc-edit-section{margin:0 16px 16px;padding:14px;border:1px solid var(--theme-line-rgba_255_255_255__08_, rgba(255,255,255,.08));border-radius:10px;background:var(--theme-bg-_1b1b1b, #1b1b1b)}.pc-edit-section-head{display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin-bottom:4px}.pc-edit-section-head strong{color:var(--theme-ink-_fff, #fff);font-size:12px}.pc-edit-section-head small{color:var(--theme-ink-_7f8a93, #7f8a93);font-size:9px}.pc-edit .form-grid{padding:10px 0 2px}.pc-edit .form-field textarea{min-height:92px}.public-project-toggle{display:flex;align-items:center;gap:10px;min-height:41px;color:var(--theme-ink-_cdd4d9, #cdd4d9);font-size:10px}.public-project-toggle input{width:17px;height:17px;accent-color:#ef493b}
@media(max-width:1000px){.pc-grid{grid-template-columns:repeat(2,1fr)}.pc-two{grid-template-columns:1fr}.service-grid,.pc-finance-grid{grid-template-columns:1fr}}
@media(max-width:600px){.pc-grid{grid-template-columns:1fr 1fr}.pc-tabs{border-radius:8px}.pc-panel{padding:15px}}
`;

function idOf(row:any, keys:string[]){ return pick(row, keys, ""); }
function normalizeFinanceId(value:unknown){ const raw=String(value||"").trim().toUpperCase(); if(!raw)return ""; const digits=raw.replace(/\D/g,""); return digits?`LV-${Number(digits)}`:raw; }
function moneyNumber(value:unknown){ const n=Number(String(value??0).replace(/,/g,"").replace(/[^0-9.-]/g,"")); return Number.isFinite(n)?n:0; }
function projectFromFileList(rows:string[][],projectId:string){
  const target=normalizeFinanceId(projectId);
  const row=rows.find(r=>normalizeFinanceId(r[0])===target && String(r[1]||"").trim());
  if(!row)return null;
  return {Project_ID:target,Project_Name:String(row[1]||"").trim(),Client_Name:String(row[1]||"").trim(),Phone_Number:String(row[3]||"").trim(),Location:String(row[2]||"").trim(),Floors:String(row[4]||"").trim(),Project_Type:String(row[5]||"").trim(),Plot_Area:String(row[6]||"").trim(),__source:"File List"};
}
function financeFromSummary(rows:string[][],projectId:string,updatedAt?:string):LiveFinance|null{
  const target=normalizeFinanceId(projectId); const row=rows.find(r=>normalizeFinanceId(r[0])===target); if(!row)return null;
  const categories:FinanceCategory[]=[
    {name:"Engineering",bill:moneyNumber(row[3]),discount:moneyNumber(row[4]),paid:moneyNumber(row[5]),due:moneyNumber(row[6])},
    {name:"Supervision",bill:moneyNumber(row[7]),discount:moneyNumber(row[8]),paid:moneyNumber(row[9]),due:moneyNumber(row[10])},
    {name:"Others",bill:moneyNumber(row[11]),discount:moneyNumber(row[12]),paid:moneyNumber(row[13]),due:moneyNumber(row[14])},
    {name:"Design Books",bill:moneyNumber(row[15]),discount:moneyNumber(row[16]),paid:moneyNumber(row[17]),due:moneyNumber(row[18])},
  ];
  const billed=categories.reduce((sum,c)=>sum+c.bill-c.discount,0); const paid=categories.reduce((sum,c)=>sum+c.paid,0); const due=moneyNumber(row[19]);
  return {categories,billed,paid,due,status:String(row[20]||"").trim()||(due>0?"Due":billed>0?"Settled":"No issued bills"),sourceUpdatedAt:updatedAt};
}

export default function ProjectDetailPage(){
  const params=useParams<{projectId:string}>(); const router=useRouter(); const projectId=decodeURIComponent(String(params.projectId||""));
  const [tab,setTab]=useState<Tab>("overview"); const [project,setProject]=useState<any>(null); const [contractBilling,setContractBilling]=useState<any>(null); const [employees,setEmployees]=useState<any[]>([]); const [assigned,setAssigned]=useState<string[]>([]); const [billing,setBilling]=useState<any>(null); const [liveFinance,setLiveFinance]=useState<LiveFinance|null>(null); const [drive,setDrive]=useState<any>(null); const [serviceFolders,setServiceFolders]=useState<ProjectServiceFolderInfo[]>([]); const [visits,setVisits]=useState<any[]>([]); const [documents,setDocuments]=useState<any[]>([]); const [tasks,setTasks]=useState<any[]>([]); const [folderFiles,setFolderFiles]=useState<Record<string,File|null>>({}); const [uploadingFolder,setUploadingFolder]=useState(""); const [loading,setLoading]=useState(true); const [error,setError]=useState(""); const [editing,setEditing]=useState(false); const [draft,setDraft]=useState<any>({}); const [savingTeam,setSavingTeam]=useState(false); const [savingProject,setSavingProject]=useState(false);

  async function load(){
    setLoading(true); setError("");
    try{
      const [fileList,legacyProject,allEmp,assignedEmp,bill,folder,services,sv,docs,allTasks,contractResponse]=await Promise.all([
        landViewApi.getFinanceSheet("File List"), landViewApi.getProject(projectId).catch(()=>null), landViewApi.getEmployees().catch(()=>[]), landViewApi.getProjectEmployees(projectId).catch(()=>[]), landViewApi.getProjectBilling(projectId).catch(()=>null), landViewApi.getProjectDriveFolder(projectId).catch(()=>null), landViewApi.getProjectServiceFolders(projectId).catch(()=>null), landViewApi.getSiteVisits(projectId).catch(()=>[]), landViewApi.getDocuments(projectId).catch(()=>[]), landViewApi.getErpRecords("tasks"), fetch(`/api/project-billing?fileId=${encodeURIComponent(projectId)}`,{credentials:"same-origin",cache:"no-store"}).catch(()=>null),
      ]);
      const fileListProject=projectFromFileList(fileList.rows,projectId); const p=legacyProject||fileListProject; if(!p)throw new Error("Project not found in LV Auto Invoice File List.");
      setProject(p); setDraft(p); const contractJson=contractResponse?await contractResponse.json().catch(()=>null):null; const summary=contractJson?.success?contractJson.data?.sheets?.find((sheet: { tab: string })=>sheet.tab==="Summary"):null; setContractBilling(contractJson?.success?contractJson?.data?.commercial||null:null); setEmployees(allEmp); setAssigned(assignedEmp.map((e:any)=>idOf(e,["Employee_ID","Employee ID","EmployeeId"])).filter(Boolean)); setBilling(bill); setLiveFinance(summary?financeFromSummary(summary.rows,projectId,summary.updatedAt):null); setDrive(folder||services||null); setServiceFolders(services?.folders||[]); setVisits(sv); setDocuments(docs);
      setTasks((allTasks||[]).filter((t:any)=>normalizeFinanceId(idOf(t,["Project_ID","Project ID","ProjectId"]))===normalizeFinanceId(projectId)));
    }catch(e:any){ setError(e?.message||"Could not load project."); } finally{ setLoading(false); }
  }
  useEffect(()=>{ if(projectId) void load(); },[projectId]);

  const orderedTasks=useMemo(()=>[...tasks].sort((a,b)=>{
    const at=String(idOf(a,["Task_Title","Task Title","Title"])); const bt=String(idOf(b,["Task_Title","Task Title","Title"]));
    const ai=WORKFLOW_ORDER.indexOf(at); const bi=WORKFLOW_ORDER.indexOf(bt); return (ai<0?999:ai)-(bi<0?999:bi)||at.localeCompare(bt);
  }),[tasks]);
  const completed=orderedTasks.filter(task=>String(idOf(task,["Status","status"])).toLowerCase()==="completed").length;
  const progress=orderedTasks.length?Math.round(completed/orderedTasks.length*100):0;
  const assignedPeople=employees.filter((e:any)=>assigned.includes(idOf(e,["Employee_ID","Employee ID","EmployeeId"]))); const folderMap=new Map(serviceFolders.map(f=>[f.name,f]));

  async function saveEdit(e:FormEvent){ e.preventDefault(); if(savingProject)return; setSavingProject(true); try{
    const stageFields = ["Design_Stage_Status","Approval_Stage_Status","Supervision_Stage_Status"] as const;
    const changes = stageFields.filter((field)=>String((project as any)?.[field] ?? "") !== String((draft as any)?.[field] ?? ""));
    await landViewApi.updateProject(projectId,draft);
    const failures:string[]=[];
    for (const field of changes) {
      try { await notifyClientProjectStage({ projectId, projectName:(draft as any)?.Project_Name || (project as any)?.Project_Name, clientName:(draft as any)?.Client_Name || (project as any)?.Client_Name, field, value:(draft as any)?.[field] }); }
      catch(notifyError:any){ failures.push(notifyError?.message || "WhatsApp delivery failed."); }
    }
    setEditing(false); await load();
    if(failures.length) setError(`Project saved, but ${failures.length} client WhatsApp update${failures.length===1?"":"s"} could not be delivered: ${failures[0]}`);
  }catch(e:any){setError(e?.message||"Update failed.")}finally{setSavingProject(false)} }
  async function saveTeam(){ setSavingTeam(true); try{ await landViewApi.updateProjectEmployees(projectId,assigned); await load(); }catch(e:any){setError(e?.message||"Could not update team.")}finally{setSavingTeam(false)} }
  async function uploadToFolder(folderName:string){ const file=folderFiles[folderName]; if(!file)return; setUploadingFolder(folderName); try{ await uploadProjectFile(projectId,folderName,file); setFolderFiles(v=>({...v,[folderName]:null})); await load(); }catch(e:any){setError(e?.message||"Upload failed.")}finally{setUploadingFolder("")} }
  async function remove(){ if(!window.confirm(`Delete ${projectId}? This deletes the project row.`))return; try{ await landViewApi.deleteProject(projectId); router.push("/admin/projects"); }catch(e:any){setError(e?.message||"Delete failed.")} }

  if(loading)return <LoadingState label="Loading project command center..."/>; if(error&&!project)return <ErrorState message={error} onRetry={load}/>;
  const title=idOf(project,["Project_Name","Project Name","Name","Project_Type","Project Type"])||projectId; const billed=liveFinance?.billed??Number(billing?.totalBill||0); const paid=liveFinance?.paid??Number(billing?.totalPaid||0); const due=liveFinance?.due??Number(billing?.due||0); const collection=billed>0?Math.max(0,Math.round(paid/billed*100)):0;
  const tabs:Array<[Tab,string]>=[["overview","Overview"],["workflow","Workflow"],["team","Team"],["finance","Finance"],["visits","Site Visits"],["documents","Documents"],["references","Reference Images"],["activity","Activity"]];

  return <><style dangerouslySetInnerHTML={{__html:css}}/><div className="pc">
    <PageHeader eyebrow={`PROJECT COMMAND CENTER · ${projectId}`} title={title} description={`${idOf(project,["Client_Name","Client Name","Client"])||"No client"} · ${idOf(project,["Location","Address"])||"Location not set"}`} action={<div className="pc-actions"><Link className="btn" data-lv-button="secondary" href="/admin/projects">← Projects</Link><button className="btn btn-dark" data-lv-button="primary" onClick={()=>setEditing(v=>!v)}>{editing?"Close editor":"Edit project"}</button></div>}/>
    <div className="pc-tabs" role="tablist">{tabs.map(([key,label])=>key==="references"?<Link key={key} href={`/admin/projects/${encodeURIComponent(projectId)}/references`} className="pc-tab-link" data-lv-button="secondary">{label}</Link>:<button type="button" role="tab" aria-selected={tab===key} key={key} className={tab===key?"active":""} data-lv-button={tab===key?"primary":"secondary"} onClick={()=>setTab(key)}>{label}{key==="workflow"?` · ${progress}%`:key==="documents"?` · ${documents.length}`:key==="visits"?` · ${visits.length}`:key==="finance"&&liveFinance?` · ${liveFinance.status}`:""}</button>)}</div>

    {editing&&<form className="card form-card compact pc-edit" onSubmit={saveEdit}>
      <div className="section-title">
        <div><span>PROJECT MASTER DATA</span><h2>Edit all project details</h2></div>
        <span className="pc-note">Project ID: {projectId} · ID is protected because bills, payments, documents and team links use it.</span>
      </div>

      <div className="pc-edit-section">
        <div className="pc-edit-section-head"><strong>Client & project</strong><small>Core project information, referral and site details.</small></div>
        <div className="form-grid">
          <Field label="PROJECT NAME"><input value={String(draft?.Project_Name ?? "")} onChange={e=>setDraft((v:any)=>({...v,Project_Name:e.target.value}))}/></Field>
          <Field label="CLIENT NAME"><input value={String(draft?.Client_Name ?? "")} onChange={e=>setDraft((v:any)=>({...v,Client_Name:e.target.value}))}/></Field>
          <Field label="PHONE"><input value={String(draft?.Phone_Number ?? "")} onChange={e=>setDraft((v:any)=>({...v,Phone_Number:e.target.value}))}/><WhatsAppNumberCheck phoneNumber={String(draft?.Phone_Number ?? "")} /></Field>
          <Field label="REFERRED BY"><input value={String(draft?.Referred_By ?? "")} onChange={e=>setDraft((v:any)=>({...v,Referred_By:e.target.value}))}/></Field>
          <Field label="REF. CONTACT"><input value={String(draft?.Ref_Contact ?? "")} onChange={e=>setDraft((v:any)=>({...v,Ref_Contact:e.target.value}))}/></Field>
          <Field label="PROJECT TYPE"><input value={String(draft?.Project_Type ?? "")} onChange={e=>setDraft((v:any)=>({...v,Project_Type:e.target.value}))}/></Field>
          <Field label="LOCATION"><input value={String(draft?.Location ?? "")} onChange={e=>setDraft((v:any)=>({...v,Location:e.target.value}))}/></Field>
          <Field label="LOCATION TAG"><input value={String(draft?.Location_Tag ?? "")} onChange={e=>setDraft((v:any)=>({...v,Location_Tag:e.target.value}))}/></Field>
          <Field label="SITE LATITUDE"><input type="number" step="any" value={String(draft?.Site_Latitude ?? "")} onChange={e=>setDraft((v:any)=>({...v,Site_Latitude:e.target.value}))} placeholder="Google Maps latitude" /></Field>
          <Field label="SITE LONGITUDE"><input type="number" step="any" value={String(draft?.Site_Longitude ?? "")} onChange={e=>setDraft((v:any)=>({...v,Site_Longitude:e.target.value}))} placeholder="Google Maps longitude" /></Field>
          <Field label="SITE GEOFENCE RADIUS (M)"><input type="number" min="25" max="1000" value={String(draft?.Site_Geofence_Radius_M ?? 150)} onChange={e=>setDraft((v:any)=>({...v,Site_Geofence_Radius_M:e.target.value}))}/></Field>
          <Field label="PROJECT AREA"><input value={String(draft?.Project_Area ?? "")} onChange={e=>setDraft((v:any)=>({...v,Project_Area:e.target.value}))}/></Field>
          <Field label="PLOT AREA"><input type="number" value={String(draft?.Plot_Area ?? "")} onChange={e=>setDraft((v:any)=>({...v,Plot_Area:e.target.value}))}/></Field>
          <Field label="FLOORS / STORIES"><input value={String(draft?.Number_of_Stories ?? draft?.Floors ?? "")} onChange={e=>setDraft((v:any)=>({...v,Number_of_Stories:e.target.value,Floors:e.target.value}))}/></Field>
          <Field label="START DATE"><input type="date" value={String(draft?.Start_Date ?? "")} onChange={e=>setDraft((v:any)=>({...v,Start_Date:e.target.value}))}/></Field>
             <Field label="COMPLETION YEAR"><input value={String(draft?.Completion_Year ?? "")} onChange={e=>setDraft((v:any)=>({...v,Completion_Year:e.target.value}))}/></Field>
          <Field label="NOTES"><textarea rows={3} value={String(draft?.Notes ?? "")} onChange={e=>setDraft((v:any)=>({...v,Notes:e.target.value}))}/></Field>
        </div>
      </div>

      <div className="pc-edit-section">
        <div className="pc-edit-section-head"><strong>Google Drive & system links</strong><small>Update the stored folder references used by the project workspace.</small></div>
        <div className="form-grid">
          <Field label="DRIVE FOLDER ID"><input value={String(draft?.Drive_Folder_ID ?? "")} onChange={e=>setDraft((v:any)=>({...v,Drive_Folder_ID:e.target.value}))}/></Field>
          <Field label="DRIVE FOLDER URL"><input value={String(draft?.Drive_Folder_URL ?? "")} onChange={e=>setDraft((v:any)=>({...v,Drive_Folder_URL:e.target.value}))}/></Field>
          <Field label="DOCUMENTS FOLDER ID"><input value={String(draft?.Documents_Folder_ID ?? "")} onChange={e=>setDraft((v:any)=>({...v,Documents_Folder_ID:e.target.value}))}/></Field>
          <Field label="DOCUMENTS FOLDER URL"><input value={String(draft?.Documents_Folder_URL ?? "")} onChange={e=>setDraft((v:any)=>({...v,Documents_Folder_URL:e.target.value}))}/></Field>
          <Field label="INVOICES FOLDER ID"><input value={String(draft?.Invoices_Folder_ID ?? "")} onChange={e=>setDraft((v:any)=>({...v,Invoices_Folder_ID:e.target.value}))}/></Field>
          <Field label="INVOICES FOLDER URL"><input value={String(draft?.Invoices_Folder_URL ?? "")} onChange={e=>setDraft((v:any)=>({...v,Invoices_Folder_URL:e.target.value}))}/></Field>
          <Field label="CLIENT USER ID"><input value={String(draft?.Client_User_ID ?? "")} onChange={e=>setDraft((v:any)=>({...v,Client_User_ID:e.target.value}))}/></Field>
          <Field label="CLIENT USERNAME"><input value={String(draft?.Client_Username ?? "")} onChange={e=>setDraft((v:any)=>({...v,Client_Username:e.target.value}))}/></Field>
        </div>
      </div>

      <div className="pc-edit-section">
        <div className="pc-edit-section-head"><strong>Public website</strong><small>Everything shown on the public project profile can be maintained here.</small></div>
        <div className="form-grid">
          <Field label="SHOW ON PUBLIC WEBSITE"><label className="public-project-toggle"><input type="checkbox" checked={Boolean(draft?.Public_Display)} onChange={e=>setDraft((v:any)=>({...v,Public_Display:e.target.checked}))}/><span>{draft?.Public_Display ? "Visible on the public website" : "Hidden from the public website"}</span></label></Field>
          <Field label="PUBLIC DISPLAY ORDER"><input type="number" value={String(draft?.Public_Display_Order ?? 0)} onChange={e=>setDraft((v:any)=>({...v,Public_Display_Order:e.target.value}))}/></Field>
          <Field label="PUBLIC PROJECT TITLE"><input value={String(draft?.Public_Project_Title ?? "")} onChange={e=>setDraft((v:any)=>({...v,Public_Project_Title:e.target.value}))}/></Field>
          <Field label="PROJECT CATEGORY"><input value={String(draft?.Project_Category ?? "")} onChange={e=>setDraft((v:any)=>({...v,Project_Category:e.target.value}))}/></Field>
          <Field label="COVER IMAGE URL"><input value={String(draft?.Cover_Image_URL ?? "")} onChange={e=>setDraft((v:any)=>({...v,Cover_Image_URL:e.target.value}))}/></Field>
          <Field label="GALLERY IMAGES"><textarea rows={4} value={String(draft?.Gallery_Images ?? "")} onChange={e=>setDraft((v:any)=>({...v,Gallery_Images:e.target.value}))}/></Field>
          <Field label="PUBLIC SERVICES"><textarea rows={4} value={String(draft?.Public_Services ?? "")} onChange={e=>setDraft((v:any)=>({...v,Public_Services:e.target.value}))}/></Field>
          <Field label="PUBLIC DESCRIPTION"><textarea rows={5} value={String(draft?.Public_Description ?? "")} onChange={e=>setDraft((v:any)=>({...v,Public_Description:e.target.value}))}/></Field>
        </div>
      </div>

      <div className="pc-edit-section">
        <div className="pc-edit-section-head"><strong>Billing / legacy fields</strong><small>These are stored project-level values; live billing totals continue to come from the billing records.</small></div>
        <div className="form-grid">
          <Field label="DESIGN BILL / PROJECT BILL"><input type="number" value={String(draft?.Design_Bill ?? "")} onChange={e=>setDraft((v:any)=>({...v,Design_Bill:e.target.value}))}/></Field>
          <Field label="PROJECT ID"><input value={projectId} disabled title="Project ID is protected"/></Field>
          <div className="pc-note" style={{gridColumn:"1 / -1"}}>Site Visit photos require GPS verification inside this registered geofence. Enter the project's latitude/longitude from the correct Google Maps site pin.</div>
        </div>
      </div>

      <div className="form-actions"><button type="button" onClick={remove} className="btn pc-danger" data-lv-button="danger">Delete project</button><span className="pc-note">Created: {formatDate(project?.Created_Date)} · Updated: {formatDate(project?.Updated_At)}</span><button type="button" className="btn" data-lv-button="secondary" onClick={()=>setDraft(project)}>Reset changes</button><button className="btn btn-dark" data-lv-button="primary" disabled={savingProject}>{savingProject?"Saving...":"Save all project details"}</button></div>
    </form>}

    {tab==="overview"&&<><ProjectNextAction key={projectId} projectId={projectId} openDocuments={()=>setTab("documents")}/><section className="pc-grid">
      <div className="pc-stat"><span>Current stage</span><strong>{idOf(project,["Current_Stage","Current Stage"])||"Design Stage"}</strong><small>{formatDate(project.Start_Date||project["Start Date"])}</small></div>
      <div className="pc-stat"><span>Workflow progress</span><strong>{progress}%</strong><small>{completed} of {orderedTasks.length} required services completed</small></div>
      <div className="pc-stat"><span>Outstanding</span><strong><Money value={due}/></strong><small><Money value={paid}/> received · live finance</small></div>
      <div className="pc-stat"><span>Assigned team</span><strong>{assignedPeople.length}</strong><small>{documents.length} documents · {visits.length} visits</small></div>
    </section><div className="pc-two"><section className="pc-panel"><div className="pc-panel-head"><div><span>PROJECT CONTROL</span><h2>Workflow health</h2></div><button className="btn btn-small" data-lv-button="secondary" onClick={()=>setTab("workflow")}>Open workflow →</button></div><div className="pc-progress"><span style={{width:`${progress}%`}}/></div><div className="pc-progress-copy"><span>{completed} of {orderedTasks.length} done</span><span>{orderedTasks.length-completed} remaining · {progress}%</span></div><div className="pc-list" style={{marginTop:16}}>{orderedTasks.length?orderedTasks.slice(0,5).map((task,i)=>{const stage=String(idOf(task,["Task_Title","Task Title","Title"]));const s=String(idOf(task,["Status","status"])||"Pending");return <div className="pc-row" key={String(task.Task_ID||stage)}><div><strong>{String(i+1).padStart(2,"0")} · {stage}</strong><small>{idOf(task,["Assigned_Employee_ID","Assigned Employee ID"])||"Unassigned"}</small></div><span className={`pc-badge ${s==="Completed"?"green":s==="Blocked"?"red":""}`}>{s}</span></div>}):<div className="pc-empty">No billed services are configured for workflow yet.</div>}</div></section>
      <section className="pc-panel"><div className="pc-panel-head"><div><span>COMMERCIAL</span><h2>Project finance</h2></div><button className="btn btn-small" data-lv-button="secondary" onClick={()=>setTab("finance")}>Details →</button></div><div className="pc-list"><div className="pc-row"><strong>Net billed</strong><strong><Money value={billed}/></strong></div><div className="pc-row"><strong>Total received</strong><strong><Money value={paid}/></strong></div><div className="pc-row"><strong>Outstanding</strong><strong><Money value={due}/></strong></div><div className="pc-row"><strong>Account status</strong><span className={`pc-badge ${due>0?"red":"green"}`}>{liveFinance?.status||(due>0?"Due":billed>0?"Settled":"No issued bills")}</span></div></div></section></div></>}

    <section className="pc-panel">
      <div className="pc-panel-head"><div><span>PROJECT LIFECYCLE</span><h2>Three-stage delivery</h2></div><span className={idOf(project,["Site_Visit_Eligible"]) ? "pc-badge green" : "pc-badge"}>{idOf(project,["Site_Visit_Eligible"]) ? "Site Visits Active" : "Site Visits Closed"}</span></div>
      <div className="pc-stage-grid">
        <div className={"pc-stage-card "+(idOf(project,["Current_Stage"])==="Design Stage"?"active":"")}><span>Stage 01</span><strong>Design · {idOf(project,["Design_Stage_Status"])||"Pending"}</strong></div>
        <div className={"pc-stage-card "+(idOf(project,["Current_Stage"])==="Approval Stage"?"active":"")}><span>Stage 02</span><strong>Approval · {idOf(project,["Approval_Stage_Status"])||"Pending"}</strong></div>
        <div className={"pc-stage-card "+(idOf(project,["Current_Stage"])==="Supervision / Construction"?"active":"")}><span>Stage 03</span><strong>Supervision / Construction · {idOf(project,["Supervision_Stage_Status"])||"Completed"}</strong></div>
      </div>
      <div className="pc-stage-note">Employee Site Visits only show projects whose Supervision / Construction stage is not completed.</div>
    </section>

    {tab==="workflow"&&<section className="pc-panel"><div className="pc-panel-head"><div><span>BILLING-DRIVEN DELIVERY</span><h2>Project workflow</h2></div><div className="pc-actions"><button className="btn btn-small" data-lv-button="secondary" onClick={load}>Sync / Refresh</button></div></div><div className="pc-progress"><span style={{width:`${progress}%`}}/></div><div className="pc-progress-copy"><span>{completed} of {orderedTasks.length} completed</span><span>{progress}% overall</span></div><p className="pc-note">Only services billed to this project are counted. Completing 3 of 6 required services = 50% project workflow.</p><div className="pc-workflow" style={{marginTop:16}}>{orderedTasks.length?orderedTasks.map((task,index)=>{const stage=String(idOf(task,["Task_Title","Task Title","Title"]));return <WorkflowStage key={String(task.Task_ID)} task={task} title={stage} index={index} employees={employees} onSaved={record=>setTasks(rows=>rows.map(row=>String(row.Task_ID)===String(record.Task_ID)?record:row))}/>}):<div className="pc-empty">No workflow services were found in Engineering, Supervision or Other Bills for this project.</div>}</div></section>}

    {tab==="team"&&<section className="pc-panel"><div className="pc-panel-head"><div><span>PEOPLE & ASSIGNMENTS</span><h2>Project team</h2></div><button className="btn btn-small" data-lv-button="secondary" disabled={savingTeam} onClick={saveTeam}>{savingTeam?"Saving...":"Save team"}</button></div><div className="check-list">{employees.length?employees.map((e:any)=>{const id=idOf(e,["Employee_ID","Employee ID","EmployeeId"]);return <label key={id}><input type="checkbox" checked={assigned.includes(id)} onChange={ev=>setAssigned(v=>ev.target.checked?[...v,id]:v.filter(x=>x!==id))}/><span><strong>{idOf(e,["Employee_Name","Employee Name","Name"])||id}</strong><small>{id} · {idOf(e,["Position","Department"])||"Team member"}</small></span></label>}):<p className="pc-empty">No employees available.</p>}</div></section>}

    {tab==="finance"&&<><section className="pc-panel"><div className="pc-panel-head"><div><span>FINANCE & ACCOUNTS</span><h2>Live commercial position</h2></div><div className="pc-actions"><span className="pc-live"><i/>Project billing linked</span><Link className="btn btn-small" data-lv-button="secondary" href={`/admin/billing/project?fileId=${encodeURIComponent(projectId)}`}>Open Project Billing →</Link></div></div><section className="pc-grid"><div className="pc-stat"><span>Net billed</span><strong><Money value={billed}/></strong><small>After discounts</small></div><div className="pc-stat"><span>Received</span><strong><Money value={paid}/></strong><small>All deposits</small></div><div className="pc-stat"><span>Outstanding</span><strong><Money value={due}/></strong><small className={due>0?"pc-status-due":"pc-status-paid"}>{liveFinance?.status||(due>0?"Due":billed>0?"Settled":"No issued bills")}</small></div><div className="pc-stat"><span>Collection</span><strong>{collection}%</strong><small>Received ÷ net billed</small></div></section>{liveFinance?<><div className="pc-finance-grid" style={{marginTop:14}}>{liveFinance.categories.map(category=><div className="pc-finance-card" key={category.name}><span>{category.name}</span><div className="pc-finance-line"><span>Bill</span><strong><Money value={category.bill}/></strong></div><div className="pc-finance-line"><span>Discount</span><strong><Money value={category.discount}/></strong></div><div className="pc-finance-line"><span>Deposit</span><strong><Money value={category.paid}/></strong></div><div className="pc-finance-line"><span>Due</span><strong className={category.due>0?"pc-status-due":"pc-status-paid"}><Money value={category.due}/></strong></div></div>)}</div><p className="pc-note" style={{marginTop:14}}>These figures come from the billing records for {normalizeFinanceId(projectId)}.</p></>:<div className="pc-empty">Project billing totals could not be loaded for {normalizeFinanceId(projectId)}.</div>}</section><div className="pc-panel" style={{marginTop:14}}><div className="pc-panel-head"><div><span>CONTRACT BILLING</span><h2>Services, milestones & unbilled value</h2></div><span className="pc-badge">{contractBilling?.contractStatus||"No contract data"}</span></div>{contractBilling?.services?.length?<><div className="pc-grid">{[["Contract",contractBilling.totals.contract],["Issued",contractBilling.totals.billed],["Paid",contractBilling.totals.paid],["Current due",contractBilling.totals.due],["Unbilled",contractBilling.totals.unbilled]].map(([label,value]:any)=><div className="pc-stat" key={label}><span>{label}</span><strong><Money value={Number(value||0)}/></strong></div>)}</div><div style={{overflowX:"auto",marginTop:14}}><table className="pc-table"><thead><tr><th>Service</th><th>Workflow</th><th>Contract</th><th>Issued</th><th>Paid</th><th>Due</th><th>Unbilled</th><th>Next milestone</th></tr></thead><tbody>{contractBilling.services.map((service:any,index:number)=><tr key={service.serviceName+"-"+index}><td>{service.serviceName}</td><td>{service.workflowStatus}</td><td><Money value={service.contractNet}/></td><td><Money value={service.billed}/></td><td><Money value={service.paid}/></td><td><Money value={service.due}/></td><td><Money value={service.unbilled}/></td><td>{service.nextBilling?service.nextBilling.milestone+" · "+service.nextBilling.status:"—"}</td></tr>)}</tbody></table></div><p className="pc-note" style={{marginTop:12}}>Contract and unbilled amounts are separate from issued receivables and received payments.</p></>:<div className="pc-empty">No converted contract or service milestones are available for this project.</div>}</div><ProjectReceiptHistory projectId={projectId} /></>}

    {tab==="visits"&&<section className="pc-panel"><div className="pc-panel-head"><div><span>SITE CONTROL</span><h2>Site visits</h2></div><span className="pc-badge">{visits.length} records</span></div>{visits.length?<div style={{overflowX:"auto"}}><table className="pc-table"><thead><tr><th>Date</th><th>Engineer</th><th>Purpose</th><th>Status</th></tr></thead><tbody>{visits.map((v:any,i)=><tr key={i}><td>{formatDate(v.Visit_Date||v.Date||v.Created_At)}</td><td>{idOf(v,["Employee_Name","Engineer","Visited_By"])||"—"}</td><td>{idOf(v,["Purpose","Notes","Description"])||"—"}</td><td>{idOf(v,["Status","status"])||"Recorded"}</td></tr>)}</tbody></table></div>:<div className="pc-empty">No site visits recorded for this project.</div>}</section>}

    {tab==="documents"&&<><section className="pc-panel"><div className="pc-panel-head"><div><span>DOCUMENT CONTROL</span><h2>Registered documents</h2></div><span className="pc-badge">{documents.length} files</span></div>{documents.length?<div className="pc-list">{documents.map((d:any,i)=><div className="pc-row" key={i}><div><strong>{idOf(d,["Document_Name","Document Name","Name"])||`Document ${i+1}`}</strong><small>{idOf(d,["Document_Type","Document Type","Category"])||"Project document"} · {formatDate(d.Document_Date||d.Date||d.Created_At)}</small></div>{idOf(d,["File_URL","File URL","URL"])&&<a href={idOf(d,["File_URL","File URL","URL"])} target="_blank" rel="noreferrer">Open ↗</a>}</div>)}</div>:<div className="pc-empty">No registered documents yet.</div>}</section><section className="pc-panel"><div className="pc-panel-head"><div><span>GOOGLE DRIVE</span><h2>Project service folders</h2></div></div><div className="service-grid">{PROJECT_SERVICE_FOLDERS.map(folderName=>{const folder=folderMap.get(folderName);const selected=folderFiles[folderName];return <div className="service-card" key={folderName}><div className="service-card-head"><strong>{folderName}</strong>{folder?.url&&<a href={folder.url} target="_blank" rel="noreferrer">Open folder ↗</a>}</div><div className="service-upload"><input type="file" onChange={e=>setFolderFiles(v=>({...v,[folderName]:e.target.files?.[0]||null}))}/><button type="button" data-lv-button="secondary" disabled={!selected||uploadingFolder===folderName} onClick={()=>uploadToFolder(folderName)}>{uploadingFolder===folderName?"Uploading...":"Upload"}</button></div></div>})}</div></section></>}

    {tab==="activity"&&<section className="pc-panel"><div className="pc-panel-head"><div><span>PROJECT RECORDS</span><h2>Activity summary</h2></div></div><div className="pc-list"><div className="pc-row"><div><strong>Workflow</strong><small>Billing-defined service delivery records</small></div><span className="pc-badge">{completed}/{orderedTasks.length} · {progress}%</span></div><div className="pc-row"><div><strong>Documents</strong><small>Registered project files and uploads</small></div><span className="pc-badge">{documents.length}</span></div><div className="pc-row"><div><strong>Site visits</strong><small>Supervision and field records</small></div><span className="pc-badge">{visits.length}</span></div><div className="pc-row"><div><strong>Finance source</strong><small>{liveFinance?"Project billing linked":"Project billing summary unavailable"}</small></div><span className={`pc-badge ${due>0?"red":"green"}`}>{liveFinance?.status||(due>0?"Due":billed>0?"Settled":"No issued bills")}</span></div><div className="pc-row"><div><strong>Assigned employees</strong><small>Current project team</small></div><span className="pc-badge">{assignedPeople.length}</span></div></div></section>}
  </div></>;
}
