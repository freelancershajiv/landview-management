"use client";

import DashboardBrand from "@/components/dashboard-brand";

import { useEffect, useMemo, useState } from "react";
import { landViewApi, type SessionUser } from "@/lib/api";
import styles from "@/app/admin/dashboard.module.css";

type Row = Record<string, any>;
export type EmployeeCommandView = "dashboard" | "projects" | "records";

const ASSIGNMENT_KEYS = [
  "Assigned_Teams", "Assigned Teams", "Assigned_Team", "Assigned Team",
  "Assigned_Employees", "Assigned Employees", "Assigned_Employee_ID", "Assigned Employee ID",
  "Employee_ID", "Employee ID", "Team_Members", "Team Members",
];

function pick(row: Row, keys: string[]) {
  for (const key of keys) if (row?.[key] !== undefined && row?.[key] !== null && row?.[key] !== "") return row[key];
  return "";
}
function text(value: unknown) { return String(value ?? "").trim(); }
function lower(value: unknown) { return text(value).toLowerCase(); }
function normalizeId(value: unknown) { const raw=text(value).toUpperCase(); const digits=raw.replace(/\D/g,""); return digits?`LV-${Number(digits)}`:raw; }
function projectId(row: Row) { return normalizeId(pick(row,["Project_ID","Project ID","ProjectId","File_ID","File ID"])); }
function dateText(value: unknown) { if(!value)return "—"; const d=new Date(String(value)); return Number.isNaN(d.getTime())?String(value):d.toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}); }
function statusClass(status:string){ const s=lower(status); if(s.includes("complete"))return styles.complete; if(s.includes("progress")||s.includes("active"))return styles.active; if(s.includes("blocked")||s.includes("hold"))return styles.paused; return styles.other; }
function assignmentText(row: Row) { return text(pick(row, ASSIGNMENT_KEYS)); }
function assignedToEmployee(row: Row, employeeId: string) {
  const target = text(employeeId).toUpperCase();
  if (!target) return false;
  const raw = assignmentText(row).toUpperCase();
  if (!raw) return false;
  const tokens = raw.split(/[;,|/\n]+/).map(v=>v.trim()).filter(Boolean);
  return tokens.some(token => token === target || token.includes(target));
}

export default function EmployeeCommandCenter({view="dashboard"}:{view?:EmployeeCommandView}){
  const [user,setUser]=useState<SessionUser|null>(null);
  const [rawProjects,setRawProjects]=useState<Row[]>([]);
  const [visits,setVisits]=useState<Row[]>([]);
  const [documents,setDocuments]=useState<Row[]>([]);
  const [attendance,setAttendance]=useState<Row[]>([]);
  const [drawings,setDrawings]=useState<Row[]>([]);
  const [loading,setLoading]=useState(true);
  const [refreshing,setRefreshing]=useState(false);
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [updated,setUpdated]=useState<Date|null>(null);

  async function load(silent=false){
    if(silent)setRefreshing(true); else setLoading(true);
    setError("");
    try{
      const [session,p,v,d,a,dr]=await Promise.all([
        landViewApi.getSession().catch(()=>null),
        landViewApi.getProjects().catch(()=>[]),
        landViewApi.getSiteVisits().catch(()=>[]),
        landViewApi.getDocuments().catch(()=>[]),
        landViewApi.getErpRecords("attendance").catch(()=>[]),
        landViewApi.getErpRecords("drawings").catch(()=>[]),
      ]);
      setUser(session?.user||null); setRawProjects(p||[]); setVisits(v||[]); setDocuments(d||[]); setAttendance(a||[]); setDrawings(dr||[]);
      setUpdated(new Date());
    }catch(e:any){ setError(e?.message||"Unable to load employee command center."); }
    finally{setLoading(false);setRefreshing(false);}
  }
  useEffect(()=>{void load();},[]);

  const name=text(user?.name||user?.Name||user?.username||user?.Username)||"Employee";
  const employeeId=text(user?.employeeId||user?.Employee_ID||user?.userId||user?.User_ID).toUpperCase();
  const hasAssignmentMetadata=useMemo(()=>rawProjects.some(p=>Boolean(assignmentText(p))),[rawProjects]);
  const projects=useMemo(()=>{
    if(!employeeId) return [];
    return hasAssignmentMetadata ? rawProjects.filter(p=>assignedToEmployee(p,employeeId)) : rawProjects;
  },[rawProjects,employeeId,hasAssignmentMetadata]);
  const assignedProjectIds=useMemo(()=>new Set(projects.map(projectId).filter(Boolean)),[projects]);
  const scopedVisits=useMemo(()=>visits.filter(v=>assignedProjectIds.has(projectId(v))),[visits,assignedProjectIds]);
  const scopedDocuments=useMemo(()=>documents.filter(d=>assignedProjectIds.has(projectId(d))),[documents,assignedProjectIds]);
  const scopedDrawings=useMemo(()=>drawings.filter(d=>assignedProjectIds.has(projectId(d))),[drawings,assignedProjectIds]);

  const activeProjects=useMemo(()=>projects.filter(p=>!["completed","inactive","cancelled"].includes(lower(pick(p,["Status","status"])))),[projects]);
  const term=query.trim().toLowerCase();
  const filteredProjects=projects.filter(p=>[projectId(p),pick(p,["Project_Name","Project Name","Client_Name"]),pick(p,["Location","Project_Location"]),pick(p,["Status","status"])].join(" ").toLowerCase().includes(term));

  if(loading)return <div className={styles.skeleton} role="status"><span/><span/><span/><span/><span/><span/></div>;

  const title=view==="dashboard"?"My work":view==="projects"?"My projects":"Field & files";

  return <div className={styles.root+" employee-command-root"} id={`employee-${view}`}>
    <style>{`
      .portal-employee .employee-command-header{
        margin:0 0 14px;padding:24px 26px;border:1px solid var(--theme-line-_303a44, #303a44);border-radius:18px;
        background:radial-gradient(circle at 88% 10%,var(--theme-bg-rgba_214_31_38__16_, rgba(214,31,38,.16)),transparent 28%),linear-gradient(135deg,var(--theme-bg-_171e25, #171e25) 0%,var(--theme-bg-_10161c, #10161c) 58%,var(--theme-bg-_0c1116, #0c1116) 100%);
        box-shadow:0 16px 35px var(--theme-shadow-rgba_0_0_0__18_, rgba(0,0,0,.18));position:relative;overflow:hidden
      }
      .portal-employee .employee-command-header:after{
        content:"TEAM";position:absolute;right:20px;bottom:14px;color:var(--theme-ink-rgba_255_255_255__035_, rgba(255,255,255,.035));font-size:72px;line-height:1;font-weight:900;letter-spacing:-.08em;pointer-events:none
      }
      .portal-employee .employee-command-header h1{font-size:32px;letter-spacing:-.04em}
      .portal-employee .employee-command-header .timestamp{font-size:9px;color:var(--theme-ink-_78848f, #78848f)}
      .portal-employee .employee-command-metric{
        border:1px solid var(--theme-line-_2d3841, #2d3841)!important;border-radius:13px!important;background:linear-gradient(145deg,var(--theme-bg-_151b21, #151b21),var(--theme-bg-_0d1217, #0d1217))!important;min-height:118px!important;padding:15px 16px!important;gap:9px!important
      }
      .portal-employee .employee-command-metric:hover{transform:translateY(-2px);border-color:var(--theme-line-_414b55, #414b55)!important;box-shadow:0 12px 25px var(--theme-shadow-rgba_0_0_0__16_, rgba(0,0,0,.16))}
      .portal-employee .employee-command-module,.portal-employee .employee-command-panel,.portal-employee .employee-command-table{
        border:1px solid var(--theme-line-_2d3740, #2d3740)!important;border-radius:15px!important;background:linear-gradient(160deg,var(--theme-bg-_11171d, #11171d),var(--theme-bg-_0d1217, #0d1217))!important;box-shadow:0 10px 28px var(--theme-shadow-rgba_0_0_0__08_, rgba(0,0,0,.08))
      }
      .portal-employee .employee-command-module{padding:16px}
      .portal-employee .employee-command-module p{font-size:10px;color:var(--theme-ink-_8f9ba5, #8f9ba5)}
      .portal-employee .employee-command-panel{padding:16px}
      .portal-employee .employee-command-panel .panelTop{margin-bottom:4px}
      .portal-employee .employee-command-panel .panelTop h2{font-size:14px}
      .portal-employee .employee-command-table .projectHeader{padding:18px 17px;background:var(--theme-bg-rgba_255_255_255__012_, rgba(255,255,255,.012))}
      .portal-employee .employee-command-table table th{background:var(--theme-bg-_11181f, #11181f)!important}
      .portal-employee .employee-command-table table td{background:var(--theme-bg-_10161c, #10161c)!important}
      .portal-employee .employee-command-table .projectTools input{background:var(--theme-bg-_0b1014, #0b1014)!important;border-color:var(--theme-line-_33404a, #33404a)!important}
      @media(max-width:900px){
        .portal-employee .employee-command-header{padding:20px}
        .portal-employee .employee-command-header:after{font-size:50px}
      }
      @media(max-width:600px){
        .portal-employee .employee-command-header{padding:17px 15px;border-radius:13px}
        .portal-employee .employee-command-header h1{font-size:26px}
        .portal-employee .employee-command-header .timestamp{max-width:100%;font-size:8px;overflow-wrap:anywhere}
        .portal-employee .employee-command-header .actions{width:auto;margin-left:auto}
        .portal-employee .employee-command-header .refresh{min-height:38px;padding:9px 11px}
        .portal-employee .employee-command-table,.portal-employee .employee-command-panel,.portal-employee .employee-command-module{border-radius:11px!important}
      }
      @media(min-width:901px){
        .employee-command-root .ec-summary-metrics{grid-template-columns:repeat(4,minmax(0,1fr))}
        .employee-command-root .ec-summary-modules{grid-template-columns:repeat(2,minmax(0,1fr))}
      }
      .ec-grid2{display:grid;grid-template-columns:1.35fr .9fr;gap:20px}.ec-list{display:grid;gap:10px;margin-top:18px}.ec-row{display:grid;grid-template-columns:38px minmax(0,1fr) auto;align-items:center;gap:12px;padding:13px 14px;border:1px solid var(--theme-line-_3d3d3d, #3d3d3d);border-radius:9px;background:var(--theme-bg-_252525, #252525);color:var(--theme-ink-_f2f2f2, #f2f2f2)}.ec-row strong,.ec-row small{display:block}.ec-row strong{font-size:12px}.ec-row small{margin-top:4px;color:var(--theme-ink-_aaa, #aaa);font-size:10px}.ec-icon{width:34px;height:34px;display:grid;place-items:center;border-radius:8px;background:var(--theme-bg-_3a2c2b, #3a2c2b);color:var(--theme-ink-_ff8479, #ff8479);font-size:10px;font-weight:800}.ec-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:18px}.ec-card{padding:14px;border:1px solid var(--theme-line-_3d3d3d, #3d3d3d);border-radius:9px;background:var(--theme-bg-_252525, #252525)}.ec-card strong{display:block;color:var(--theme-ink-_f3f3f3, #f3f3f3);font-size:11px}.ec-card small{display:block;margin-top:5px;color:var(--theme-ink-_999, #999);font-size:9px}.ec-card a{display:inline-block;margin-top:10px;color:var(--theme-ink-_ff8479, #ff8479);font-size:10px}.ec-note{margin:0 0 14px;padding:11px 13px;border:1px solid var(--theme-line-_33404a, #33404a);border-radius:9px;background:var(--theme-bg-_182029, #182029);color:var(--theme-ink-_aebbc5, #aebbc5);font-size:10px}.ec-summary-card{cursor:default}@media(max-width:1000px){.ec-grid2{grid-template-columns:1fr}}@media(max-width:650px){.ec-cards{grid-template-columns:1fr}.ec-row{grid-template-columns:32px minmax(0,1fr) auto;gap:9px;padding:11px 12px}.ec-row strong{font-size:11px;overflow-wrap:anywhere}.ec-row small{font-size:9px;overflow-wrap:anywhere}.ec-row>b{font-size:10px;white-space:nowrap}}
    `}</style>

    <header className={styles.header+" employee-command-header"}>
      <div>{view==="dashboard" ? <DashboardBrand workspace="Employee workspace" /> : <span className={styles.eyebrow}>LAND VIEW TEAM</span>}<h1>{title}<span>.</span></h1><span className={styles.timestamp}>{refreshing?"Updating your assignments…":updated?`Updated ${updated.toLocaleTimeString("en-BD",{hour:"2-digit",minute:"2-digit",timeZone:"Asia/Dhaka"})} · ${name} · ${employeeId||"—"}`:"Employee workspace"}</span></div>
      <div className={styles.actions}><button type="button" className={styles.refresh} onClick={()=>void load(true)} disabled={refreshing}><span>↻</span>{refreshing?"Updating…":"Refresh"}</button></div>
    </header>

    {error&&<div className={styles.error}>{error}</div>}
    {hasAssignmentMetadata&&<div className="ec-note">Project access is validated against each project&apos;s assigned team. Only records from assigned projects are shown.</div>}

    {view==="dashboard"&&<>
      <section className={styles.metrics+" ec-summary-metrics"}>
        <div className={`${styles.metric} ec-summary-card employee-command-metric`}><span className={styles.metricTitle}>Assigned projects</span><strong>{projects.length}</strong><small>{activeProjects.length} active assignments</small></div>
        <div className={`${styles.metric} ec-summary-card`}><span className={styles.metricTitle}>Site visits</span><strong>{scopedVisits.length}</strong><small>Assigned-project records</small></div>
        <div className={`${styles.metric} ec-summary-card`}><span className={styles.metricTitle}>Project files</span><strong>{scopedDocuments.length+scopedDrawings.length}</strong><small>{scopedDrawings.length} drawing records</small></div>
        <div className={`${styles.metric} ec-summary-card`}><span className={styles.metricTitle}>Attendance</span><strong>{attendance.length}</strong><small>Recorded entries</small></div>
      </section>

      <section className={styles.moduleGrid+" ec-summary-modules"}>
        <div className={`${styles.moduleCard} ec-summary-card employee-command-module`}><span className={styles.moduleIcon}>01</span><div><small>PROJECTS TAB</small><strong>Assigned projects</strong><p>{projects.length} projects currently pass the team-assignment check.</p></div><b>→</b></div>
        <div className={`${styles.moduleCard} ec-summary-card`}><span className={styles.moduleIcon}>02</span><div><small>FIELD & FILES TAB</small><strong>Operational records</strong><p>Site visits, attendance, documents and drawings are available in their dedicated tab.</p></div><b>→</b></div>
      </section>

    </>}

    {view==="projects"&&<section className={styles.projects+" employee-command-table"}><div className={styles.projectHeader}><div><small className={styles.panelKicker}>ASSIGNED TEAM ACCESS</small><h2>My projects <span>{projects.length}</span></h2></div><div className={styles.projectTools}><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search project, client, location…"/></div></div><div className={styles.tableWrap}><table><thead><tr><th>File ID</th><th>Project / Client</th><th>Location</th><th>Status</th><th>Assigned team</th></tr></thead><tbody>{filteredProjects.map((p,index)=>{const id=projectId(p);const status=text(pick(p,["Status","status"]))||"Active";return <tr key={id||index}><td><strong>{id||"—"}</strong></td><td><span className={styles.projectName}>{text(pick(p,["Project_Name","Project Name","Client_Name"]))||"LAND VIEW Project"}</span></td><td>{text(pick(p,["Location","Project_Location"]))||"—"}</td><td><span className={`${styles.status} ${statusClass(status)}`}><i/>{status}</span></td><td>{assignmentText(p)||employeeId||"—"}</td></tr>})}</tbody></table>{!filteredProjects.length&&<div className={styles.empty}><h3>No assigned projects found</h3><p>Projects without this employee in Assigned Teams are intentionally hidden.</p></div>}</div></section>}


    {view==="records"&&<>
      <div className="ec-grid2">
        <section className={styles.attentionPanel}><div className={styles.panelTop}><div><small className={styles.panelKicker}>FIELD OPERATIONS</small><h2>Site visits</h2></div><strong className={styles.attentionBadge}>{scopedVisits.length}</strong></div><div className="ec-list">{scopedVisits.slice(-12).reverse().map((v,index)=><div className="ec-row" key={text(pick(v,["Visit_ID"]))||index}><span className="ec-icon">⌖</span><div><strong>{projectId(v)||"Project"}</strong><small>{text(pick(v,["Visit_Type","Visit_Purpose","Purpose"]))||"Site visit"} · {dateText(pick(v,["Visit_Date","Date"]))}</small></div><b>{text(pick(v,["Progress"]))||""}</b></div>)}{!scopedVisits.length&&<div className="ec-row"><span className="ec-icon">—</span><div><strong>No site visits for assigned projects</strong></div></div>}</div></section>
        <section className={styles.healthPanel}><div className={styles.panelTop}><div><small className={styles.panelKicker}>TIME & ATTENDANCE</small><h2>Recent attendance</h2></div><strong>{attendance.length}</strong></div><div className="ec-list">{attendance.slice(-10).reverse().map((a,index)=><div className="ec-row" key={text(pick(a,["Attendance_ID"]))||index}><span className="ec-icon">◷</span><div><strong>{dateText(pick(a,["Attendance_Date","Date"]))}</strong><small>{text(pick(a,["Check_In"]))||"—"} – {text(pick(a,["Check_Out"]))||"—"}</small></div><b>{text(pick(a,["Status"]))||"Present"}</b></div>)}{!attendance.length&&<div className="ec-row"><span className="ec-icon">—</span><div><strong>No attendance records</strong></div></div>}</div></section>
      </div>

      <section className={styles.collection+" employee-command-panel"}><div className={styles.panelTop}><div><small className={styles.panelKicker}>ASSIGNED PROJECT FILES</small><h2>Documents & drawings</h2></div><span>{scopedDocuments.length + scopedDrawings.length} records</span></div><div className="ec-cards">{scopedDocuments.slice(-10).reverse().map((d,index)=>{const url=text(pick(d,["File_URL","URL","Document_URL"]));return <div className="ec-card" key={text(pick(d,["Document_ID"]))||index}><strong>{text(pick(d,["Document_Name","Name","File_Name"]))||"Document"}</strong><small>{projectId(d)||"Project"} · {dateText(pick(d,["Document_Date","Created_At"]))}</small>{url&&<a href={url} target="_blank" rel="noreferrer">Open file ↗</a>}</div>})}{scopedDrawings.slice(-10).reverse().map((d,index)=>{const url=text(pick(d,["Drive_URL","File_URL","URL"]));return <div className="ec-card" key={`drawing-${text(pick(d,["Drawing_ID"]))||index}`}><strong>{text(pick(d,["Drawing_Title","Title"]))||"Drawing"}</strong><small>{projectId(d)||"Project"} · Rev {text(pick(d,["Revision"]))||"—"}</small>{url&&<a href={url} target="_blank" rel="noreferrer">Open drawing ↗</a>}</div>})}{!scopedDocuments.length&&!scopedDrawings.length&&<div className="ec-card"><strong>No project files available for assigned projects</strong></div>}</div></section>
    </>}
  </div>;
}
