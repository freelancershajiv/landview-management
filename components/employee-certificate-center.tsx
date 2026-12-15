"use client";

import { useEffect, useState } from "react";
import styles from "@/app/admin/dashboard.module.css";

type CertificateRow = { certificateId:string; type:string; category?:string; subject:string; status:string; issuedAt:string; reference:string };

function dateText(value?:string){ if(!value)return"—"; const d=new Date(value); return Number.isNaN(d.getTime())?value:d.toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}); }
function statusClass(v:string){ const s=String(v||"").toLowerCase(); if(s==="active"||s==="issued"||s==="approved")return styles.complete; if(s==="rejected"||s==="revoked"||s==="deleted")return styles.paused; return styles.other; }

export default function EmployeeCertificateCenter(){
  const [certificates,setCertificates]=useState<CertificateRow[]>([]);
  const [notice,setNotice]=useState("");

  async function load(){
    setNotice("");
    try{
      const r=await fetch("/api/d1?view=certificates",{cache:"no-store",credentials:"same-origin"});
      const j=await r.json();
      if(!r.ok||!j?.success)throw new Error(j?.error||"Could not load certificates.");
      if(!Array.isArray(j?.data?.certificates))throw new Error("Incomplete certificate list.");
      setCertificates(j.data.certificates);
    }catch(e:any){setNotice(e?.message||"Could not load certificates.");}
  }
  useEffect(()=>{void load();},[]);

  return <section id="certificates" className={`${styles.projects} ec-section`} style={{marginTop:20}}>
    <div className={styles.projectHeader}><div><small className={styles.panelKicker}>CERTIFICATE CENTER</small><h2>My certificates <span>{certificates.length}</span></h2></div><div className={styles.projectTools}><button type="button" className={styles.refresh} onClick={()=>void load()}>Refresh certificates</button></div></div>
    {notice&&<div style={{padding:"12px 16px",borderBottom:"1px solid var(--theme-line-_333, #333)",fontSize:10,color:"var(--theme-ink-_bbb, #bbb)"}}>{notice}</div>}
    <div className={styles.tableWrap}><table><thead><tr><th>Certificate ID</th><th>Type</th><th>Subject</th><th>Status</th><th>Issued</th></tr></thead><tbody>{certificates.map((c,i)=><tr key={c.certificateId||i}><td><strong>{c.certificateId}</strong></td><td>{c.category||c.type}</td><td><span className={styles.projectName}>{c.subject||"Employee Certificate"}</span></td><td><span className={`${styles.status} ${statusClass(c.status)}`}><i/>{c.status||"Active"}</span></td><td>{dateText(c.issuedAt)}</td></tr>)}</tbody></table>{!certificates.length&&<div className={styles.empty}><h3>No issued certificates yet</h3><p>Once Admin issues an employee certificate, it will appear here automatically.</p></div>}</div>
  </section>;
}
