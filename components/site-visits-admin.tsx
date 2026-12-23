"use client";

import { inspectionAreas,inspectionStates } from "@/lib/site-visit-inspection.mjs";
import { recoverable } from "@/lib/site-visit-recovery";
import SiteVisitAnalytics from "@/components/site-visit-analytics";
import LinkedWorkAction from "@/components/linked-work-action";


import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Row = Record<string, any>;
function dateText(v:any){const d=new Date(String(v||""));return Number.isNaN(d.getTime())?"—":d.toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"});}

function deliveryStatus(visit:Row){return String(visit.WhatsApp_Publish_Status||"unverified").toLowerCase();}
function groupNeedsRetry(visit:Row){return ["failed","skipped"].includes(deliveryStatus(visit));}
function clientStatus(visit:Row){return String(visit.WhatsApp_Client_Status||"unverified").toLowerCase();}
function clientNeedsRetry(visit:Row){return ["failed","missing"].includes(clientStatus(visit));}
function needsRetry(visit:Row){return groupNeedsRetry(visit)||clientNeedsRetry(visit);}
function deliveryLabel(visit:Row){const status=deliveryStatus(visit);return "Group: "+(status==="sent"?"Sent":groupNeedsRetry(visit)?"Needs retry":status==="queued"?"Queued":status==="sending"?"Sending":status==="review"?"Review required":"Unverified");}
function clientLabel(visit:Row){const s=clientStatus(visit);return (visit.WhatsApp_Project_Group?"Project group: ":"Client: ")+(({sent:"Sent",pending:"Queued",sending:"Sending",missing:"Not queued",failed:"Failed",disabled:"Disabled",inactive:"Inactive number",suppressed:"Suppressed",review:"Review required",unverified:"Unverified"} as Record<string,string>)[s]||s);}
function allSent(visit:Row){return deliveryStatus(visit)==="sent"&&["sent","disabled","inactive","suppressed"].includes(clientStatus(visit));}

export default function SiteVisitsAdmin({canDelete=false,canRetry=false}:{canDelete?:boolean;canRetry?:boolean}){
  const [visits,setVisits]=useState<Row[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [query,setQuery]=useState("");
  const [projectFilter,setProjectFilter]=useState("all");
  const [selected,setSelected]=useState<Row|null>(null);
  const [deletingId,setDeletingId]=useState("");
  const [retryingId,setRetryingId]=useState("");
  const [deliveryFilter,setDeliveryFilter]=useState("all");
  const [view,setView]=useState({full:false,page:1});
  const viewRef=useRef(view);
  const recovered=useRef(new Set<string>());
  const loadGeneration=useRef(0);
  const revisionRef=useRef("");
  const [hasMore,setHasMore]=useState(false);
  const PAGE_SIZE=50;

  function changeView(full:boolean,page=1){
    if(viewRef.current.full===full&&viewRef.current.page===page)return;
    viewRef.current={full,page};
    ++loadGeneration.current;revisionRef.current="";
    setView(viewRef.current);setVisits([]);setSelected(null);setHasMore(false);setLoading(true);
  }
  function globalFilter(value:string){setDeliveryFilter(value);if(value!=="all")changeView(true);}
  function recentView(){setQuery("");setProjectFilter("all");setDeliveryFilter("all");changeView(false,1);}

  const load=useCallback(async()=>{
    const generation=++loadGeneration.current;
    const current=viewRef.current;
    setLoading(true);setError("");
    try{
      const revision=current.full?"":revisionRef.current;
      const url=current.full?"/api/site-visits":"/api/site-visits?page="+current.page+"&pageSize="+PAGE_SIZE+(revision?"&revision="+encodeURIComponent(revision):"");
      const r=await fetch(url,{cache:"no-store",credentials:"same-origin"});
      const j=await r.json();
      if(!r.ok||!j?.success)throw new Error(j?.error||"Could not load Site Visits.");
      if(generation!==loadGeneration.current)return;
      if(!current.full&&j.data?.unchanged===true){
        if(!revision||j.data.revision!==revision)throw new Error("Invalid site visit revision.");
        return;
      }
      const items=current.full?j.data:j.data?.items;
      if(!Array.isArray(items))throw new Error("Invalid site visit list.");
      revisionRef.current=!current.full&&typeof j.data?.revision==="string"?j.data.revision:"";
      setVisits(items);setHasMore(!current.full&&j.data?.hasMore===true);
      setSelected(previous=>previous?items.find((item:Row)=>item.Visit_ID===previous.Visit_ID)||null:null);
    }catch(e:any){if(generation===loadGeneration.current)setError(e?.message||"Could not load Site Visits.");}
    finally{if(generation===loadGeneration.current)setLoading(false);}
  }, []);
  // Resume only marked pre-send timeouts after a process restart. D1 is
  // authoritative and the POST handler checks eligibility and claims again.
  useEffect(()=>{
    if(!canRetry || loading || retryingId || deletingId || recovered.current.size>=3)return;
    const timer=setTimeout(()=>{
      for(const visit of visits){
        const visitId=String(visit.Visit_ID||"");
        if(!visitId || recovered.current.has(visitId))continue;
        const group=recoverable(visit.Created_At,visit.WhatsApp_Publish_Status,visit.WhatsApp_Publish_Reason,Number(visit.WhatsApp_Attempt_Count),"group");
        const client=recoverable(visit.Created_At,visit.WhatsApp_Client_Status,visit.WhatsApp_Client_Reason,Number(visit.WhatsApp_Client_Attempts),"client");
        if(!group && !client)continue;
        recovered.current.add(visitId);
        setRetryingId(visitId);
        const destination=group?(client?"both":"group"):"client";
        void fetch("/api/admin/site-visits/retry-whatsapp",{
          method:"POST",credentials:"same-origin",cache:"no-store",
          headers:{"Content-Type":"application/json"},body:JSON.stringify({visitId,destination,recovery:true})
        }).then(response=>{if(!response.ok)throw Error();})
          .catch(()=>setNotice("Automatic retry could not be confirmed. Check the refreshed delivery status."))
          .finally(async()=>{revisionRef.current="";await load();setRetryingId("");});
        break;
      }
    },1500);
    return ()=>clearTimeout(timer);
  },[canRetry,loading,retryingId,deletingId,visits,load]);
  useEffect(() => {
    void load();
    return ()=>{++loadGeneration.current;};
  }, [load,view.full,view.page]);
  useEffect(() => {
    const onVisitCreated = () => { void load(); };
    window.addEventListener("landview:site-visit-created", onVisitCreated);
    return () => window.removeEventListener("landview:site-visit-created", onVisitCreated);
  }, [load]);

  async function deleteVisit(visit:Row){
    const visitId=String(visit?.Visit_ID||"").trim();
    if(!canDelete||!visitId||deletingId)return;
    const confirmed=window.confirm(`Delete Site Visit ${visitId}?\n\nThis removes the Site Visit record from LAND VIEW. This action cannot be undone.`);
    if(!confirmed)return;

    setDeletingId(visitId);setError("");setNotice("");
    try{
      const r=await fetch("/api/admin/site-visits/remove",{
        method:"POST",
        credentials:"same-origin",
        cache:"no-store",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({visitId,confirmation:"DELETE_SITE_VISIT"}),
      });
      const j=await r.json().catch(()=>null);
      if(!r.ok||!j?.success)throw new Error(j?.error||"Could not delete Site Visit.");
      setVisits(current=>current.filter(item=>String(item.Visit_ID)!==visitId));
      setSelected(null);
      setNotice(`${visitId} deleted successfully.`);
      if(!viewRef.current.full)await load();
    }catch(e:any){setError(e?.message||"Could not delete Site Visit.");}
    finally{setDeletingId("");}
  }

  async function retryWhatsApp(visit:Row,destination:"group"|"client"|"both"){
    const visitId=String(visit.Visit_ID||"");
    if(!canRetry||!needsRetry(visit)||retryingId||!visitId)return;
    if(destination!=="group"&&!window.confirm("Recover the client notification for "+visitId+" using the current verified project WhatsApp number? Already sent messages will not be resent."))return;
    setRetryingId(visitId);setError("");setNotice("");
    try{
      const response=await fetch("/api/admin/site-visits/retry-whatsapp",{
        method:"POST",credentials:"same-origin",cache:"no-store",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({visitId,destination}),
      });
      const result=await response.json().catch(()=>null);
      await load();
      if(!response.ok||!result?.success)throw new Error(result?.error||"WhatsApp retry failed.");
      const group=result.data?.status; const client=result.data?.client;
      const summaries:string[]=[];
      if(destination!=="client")summaries.push(group==="sent"?"Group sent through "+result.data.senderEmployeeId:group==="queued"?"Group queued for verified employee":"Group not sent: "+(result.data?.reason||group));
      if(destination!=="group")summaries.push("Client: "+(client?.status||"unverified")+(client?.reason?" — "+client.reason:""));
      if((destination!=="client"&&!["sent","queued"].includes(group))||(destination!=="group"&&!["sent","queued"].includes(client?.status)))setError(visitId+" · "+summaries.join(" · "));
      else setNotice(visitId+" · "+summaries.join(" · "));
    }catch(e:any){setError(e?.message||"WhatsApp retry failed.");}
    finally{setRetryingId("");}
  }

  const retryCount=visits.filter(needsRetry).length;
  const queuedCount=visits.filter(v=>["queued","sending"].includes(deliveryStatus(v))).length;
  const reviewCount=visits.filter(v=>deliveryStatus(v)==="review").length;
  const sentCount=visits.filter(allSent).length;
  const unverifiedCount=visits.filter(v=>deliveryStatus(v)==="unverified").length;
  const projects=useMemo(()=>Array.from(new Set(visits.map(v=>String(v.Project_ID||"")).filter(Boolean))).sort(),[visits]);
  const filtered=useMemo(()=>{
    const q=query.trim().toLowerCase();
    return visits.filter(v=>{
      const matchProject=projectFilter==="all"||String(v.Project_ID)===projectFilter;
      const hay=[v.Visit_ID,v.Project_ID,v.Project_Name,v.Client_Name,v.Employee_ID,v.Employee_Name,v.Purpose,v.Problem_Details,v.Location,v.Status].join(" ").toLowerCase();
      const matchDelivery=deliveryFilter==="all"||(deliveryFilter==="retry"?needsRetry(v):deliveryFilter==="sent"?allSent(v):deliveryFilter==="queued"?["queued","sending"].includes(deliveryStatus(v)):deliveryStatus(v)===deliveryFilter);
      return matchProject && matchDelivery && (!q||hay.includes(q));
    });
  },[visits,query,projectFilter,deliveryFilter]);

  return <section className="site-visits-admin">
    <style>{`
      .site-visits-admin{color:var(--theme-ink-_eef2f5, #eef2f5);display:grid;gap:16px}.sva-hero{padding:24px 26px;border:1px solid var(--theme-line-_303a44, #303a44);border-radius:18px;background:radial-gradient(circle at 90% 0%,var(--theme-bg-rgba_214_31_38__16_, rgba(214,31,38,.16)),transparent 28%),linear-gradient(135deg,var(--theme-bg-_171e25, #171e25),var(--theme-bg-_0c1116, #0c1116));position:relative;overflow:hidden}.sva-hero:after{content:"SITE";position:absolute;right:18px;bottom:8px;color:var(--theme-ink-rgba_255_255_255__035_, rgba(255,255,255,.035));font-size:76px;font-weight:900;letter-spacing:-.08em}.sva-hero small{color:#ff666c;font-size:8px;font-weight:900;letter-spacing:.2em}.sva-hero h1{margin:7px 0 0;font-size:30px}.sva-hero p{margin:8px 0 0;color:var(--theme-ink-_89959f, #89959f);font-size:10px;line-height:1.55;max-width:680px}.sva-toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.sva-search,.sva-select{height:40px;border:1px solid var(--theme-line-_34404a, #34404a);border-radius:8px;background:var(--theme-bg-_0b1116, #0b1116);color:var(--theme-ink-_fff, #fff);padding:0 12px;font-size:10px;outline:none}.sva-search{flex:1;min-width:220px}.sva-select{min-width:170px}.sva-toolbar button{height:40px;border:1px solid var(--theme-line-_34404a, #34404a);border-radius:8px;background:var(--theme-bg-_151c23, #151c23);color:var(--theme-ink-_fff, #fff);padding:0 12px;font-size:9px;font-weight:900;cursor:pointer}.sva-list{display:grid;gap:10px}.sva-row{border:1px solid var(--theme-line-_2d3740, #2d3740);border-radius:13px;background:linear-gradient(160deg,var(--theme-bg-_11171d, #11171d),var(--theme-bg-_0d1217, #0d1217));overflow:hidden}.sva-row-main{padding:16px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:15px;cursor:pointer}.sva-row:hover{border-color:var(--theme-line-_414c56, #414c56)}.sva-row h3{margin:0;font-size:13px}.sva-row-meta{display:flex;gap:7px;flex-wrap:wrap;margin-top:7px}.sva-pill{padding:5px 7px;border-radius:999px;background:var(--theme-bg-_19222a, #19222a);color:var(--theme-ink-_98a5af, #98a5af);font-size:7px;font-weight:900}.sva-pill.red{background:var(--theme-bg-_32171a, #32171a);color:var(--lv-danger, #a92c33)}.sva-row-purpose{margin-top:10px;color:var(--theme-ink-_b5bfc7, #b5bfc7);font-size:9px;line-height:1.5}.sva-status{align-self:start;padding:5px 8px;border-radius:999px;background:var(--theme-bg-_173827, #173827);color:var(--theme-ink-_a8dfbb, #a8dfbb);font-size:7px;font-weight:900}.sva-details{border-top:1px solid var(--theme-line-_29333c, #29333c);padding:15px 16px;background:var(--theme-bg-_0e141a, #0e141a)}.sva-detail-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.sva-detail-grid>div{border:1px solid var(--theme-line-_2a343d, #2a343d);border-radius:8px;background:var(--theme-bg-_11181f, #11181f);padding:11px}.sva-detail-grid span{display:block;color:var(--theme-ink-_7d8994, #7d8994);font-size:7px;text-transform:uppercase;letter-spacing:.08em}.sva-detail-grid strong{display:block;margin-top:5px;font-size:10px;color:var(--theme-ink-_eef2f5, #eef2f5);white-space:pre-wrap}.sva-photos{display:flex;gap:10px;margin-top:14px;flex-wrap:wrap}.sva-photo{width:180px;height:130px;border:1px solid var(--theme-line-_33414c, #33414c);border-radius:9px;overflow:hidden;background:var(--theme-bg-_080d11, #080d11);display:block}.sva-photo img{width:100%;height:100%;object-fit:cover}.sva-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:16px;padding-top:14px;border-top:1px solid var(--theme-line-_29333c, #29333c)}.sva-delete{height:38px;border:1px solid #7e2b31;border-radius:8px;background:#35171a;color:#ffb2b5;padding:0 13px;font-size:8px;font-weight:900;letter-spacing:.04em;cursor:pointer}.sva-delete:hover{background:#4a1d21}.sva-delete:disabled{opacity:.55;cursor:not-allowed}@media(max-width:700px){.sva-detail-grid{grid-template-columns:1fr}.sva-photo{width:100%;max-width:280px}.sva-actions{justify-content:stretch}.sva-delete{width:100%}}
      .sva-wa-summary{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.sva-wa-summary button,.sva-wa-retry{min-height:36px;padding:8px 12px;border:1px solid var(--lv-border-default);border-radius:8px;font:inherit;font-weight:800;cursor:pointer;background:var(--lv-surface-panel);color:var(--lv-text-primary)}.sva-wa-summary button[aria-pressed="true"]{outline:2px solid var(--lv-text-primary);outline-offset:1px}.sva-wa-retry{background:#b91c1c;color:#fff;border-color:#b91c1c}.sva-wa-retry:disabled{opacity:.6;cursor:wait}.sva-wa-state{display:flex;flex-wrap:wrap;gap:6px;align-items:center;justify-content:flex-end}.sva-wa-state .sva-wa-badge{font-size:11px;font-weight:800;border-radius:6px;padding:5px 8px;background:var(--lv-surface-panel);border:1px solid var(--lv-border-default);color:var(--lv-text-primary)}.sva-wa-badge.retry{color:var(--lv-danger);border-color:var(--lv-danger)}.sva-wa-badge.sent{color:var(--lv-success)}.sva-wa-reason{font-size:11px;line-height:1.5;color:var(--lv-text-muted);overflow-wrap:anywhere;margin-top:8px}.sva-wa-retry-row{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;padding:0 16px 12px}.sva-wa-summary .needs-retry{color:var(--lv-danger)}@media(max-width:700px){.sva-wa-state{justify-content:flex-start}.site-visits-admin .sva-row-main{grid-template-columns:1fr}.sva-wa-retry-row .sva-wa-retry{width:100%}}
    `}</style>

    <div className="sva-hero"><small>SITE SUPERVISION</small><h1>Site Visits</h1><p>Review field reports submitted by Employees. Each record is linked to its project and can be viewed by Admin, Manager and the relevant Client.</p></div>
    {error&&<div className="sva-details" style={{border:"1px solid var(--theme-line-_6c292e, #6c292e)",borderRadius:9,color:"var(--theme-ink-_ffaaa5, #ffaaa5)"}}>{error}</div>}
    {notice&&<div className="sva-details" style={{border:"1px solid #28553a",borderRadius:9,color:"#a8dfbb"}}>{notice}</div>}
    <SiteVisitAnalytics/>
    <div className="sva-toolbar" aria-label="Site visit view"><button type="button" disabled={loading||!view.full} onClick={recentView}>Recent / paged visits</button><button type="button" disabled={loading||view.full} onClick={()=>changeView(true)}>All visits &amp; global search</button><span aria-live="polite">{view.full?"All records · global search and delivery counts":"Page "+view.page+" · 50 visits per page. Select all visits for global search and counts."}</span></div>
    <div className="sva-wa-summary" aria-label="WhatsApp delivery filters">
      <button type="button" aria-pressed={deliveryFilter==="all"} onClick={()=>globalFilter("all")}>All visits{view.full?" · "+visits.length:""}</button>
      <button type="button" className="needs-retry" aria-pressed={deliveryFilter==="retry"} onClick={()=>globalFilter("retry")}>{view.full?<>Needs retry · {retryCount}</>:"Needs retry"}</button>
      <button type="button" aria-pressed={deliveryFilter==="queued"} onClick={()=>globalFilter("queued")}>Group queue{view.full?" · "+queuedCount:""}</button>
      <button type="button" aria-pressed={deliveryFilter==="review"} onClick={()=>globalFilter("review")}>Review required{view.full?" · "+reviewCount:""}</button>
      <button type="button" aria-pressed={deliveryFilter==="sent"} onClick={()=>globalFilter("sent")}>No outstanding delivery{view.full?" · "+sentCount:""}</button>
      <button type="button" aria-pressed={deliveryFilter==="unverified"} onClick={()=>globalFilter("unverified")}>Unverified{view.full?" · "+unverifiedCount:""}</button>
    </div>
    <div className="sva-toolbar">
      <input className="sva-search" value={query} onChange={e=>{setQuery(e.target.value);if(e.target.value.trim())changeView(true);}} placeholder="Search all visits, projects, clients, employees, problems…"/>
      <select className="sva-select" value={projectFilter} onChange={e=>{setProjectFilter(e.target.value);if(e.target.value!=="all")changeView(true);}}><option value="all">All projects</option>{projects.map(p=><option key={p} value={p}>{p}</option>)}</select>
      <button type="button" onClick={()=>void load()}>{loading?"Loading…":"Refresh"}</button>
      <span style={{marginLeft:"auto",color:"var(--theme-ink-_7d8994, #7d8994)",fontSize:9}}>{filtered.length} {view.full?"visits":"visits on page"}</span>
    </div>
    {!view.full&&<div className="sva-toolbar" aria-label="Pagination"><button type="button" disabled={loading||view.page<=1||!!retryingId||!!deletingId} onClick={()=>changeView(false,view.page-1)}>Previous</button><span>Page {view.page}</span><button type="button" disabled={loading||!hasMore||!!retryingId||!!deletingId} onClick={()=>changeView(false,view.page+1)}>Next</button></div>}
    <div className="sva-list">
      {filtered.map(visit=>{
        const open=selected?.Visit_ID===visit.Visit_ID;
        const visitUrl="/api/site-visits/media?visitId="+encodeURIComponent(visit.Visit_ID)+"&kind=visit";
        const problemUrl="/api/site-visits/media?visitId="+encodeURIComponent(visit.Visit_ID)+"&kind=problem";
        return <article className="sva-row" key={visit.Visit_ID}>
          <div className="sva-row-main" onClick={()=>setSelected(open?null:visit)}>
            <div><h3>{visit.Project_ID} · {visit.Purpose||"Site Visit"}</h3><div className="sva-row-meta"><span className="sva-pill">{dateText(visit.Visit_Date)}</span><span className="sva-pill">{visit.Employee_Name||visit.Employee_ID||"Employee"}</span>{visit.Client_Name&&<span className="sva-pill">{visit.Client_Name}</span>}{visit.Location&&<span className="sva-pill">{visit.Location}</span>}{visit.Visit_Photo_Available&&<span className="sva-pill red">VISIT PHOTO</span>}{visit.Problem_Photo_Available&&<span className="sva-pill red">PROBLEM PHOTO</span>}</div><div className="sva-row-purpose">{visit.Problem_Details||visit.Action_Required||"No problem details recorded."}</div></div>
            <div className="sva-wa-state"><span className="sva-status">{visit.Status||"Completed"}</span><span className={"sva-wa-badge "+(groupNeedsRetry(visit)?"retry":deliveryStatus(visit)==="sent"?"sent":"")}>{retryingId===String(visit.Visit_ID)?"Retrying…":deliveryLabel(visit)}</span><span className={"sva-wa-badge "+(clientNeedsRetry(visit)?"retry":clientStatus(visit)==="sent"?"sent":"")}>{clientLabel(visit)}</span></div>
          </div>
          {(needsRetry(visit)||deliveryStatus(visit)==="review"||clientStatus(visit)==="review")&&<div style={{padding:"0 16px 10px"}}>
            <div className="sva-wa-reason">{(groupNeedsRetry(visit)||deliveryStatus(visit)==="review")?(visit.WhatsApp_Publish_Reason||"Group delivery failed.")+" · Attempts: "+Number(visit.WhatsApp_Attempt_Count||0)+" · Sender: "+(visit.Employee_ID||"Unassigned"):""} {clientNeedsRetry(visit)||clientStatus(visit)==="review"?(visit.WhatsApp_Client_Reason||"Client notification requires review."):""}</div>
          </div>}
          {canRetry&&needsRetry(visit)&&<div className="sva-wa-retry-row">{groupNeedsRetry(visit)&&<button className="sva-wa-retry" data-lv-button="danger" type="button" disabled={Boolean(retryingId)||!visit.Employee_ID} onClick={()=>void retryWhatsApp(visit,"group")}>{retryingId===String(visit.Visit_ID)?"RETRYING…":"RETRY GROUP"}</button>}{clientNeedsRetry(visit)&&<button className="sva-wa-retry" data-lv-button="danger" type="button" disabled={Boolean(retryingId)} onClick={()=>void retryWhatsApp(visit,"client")}>{visit.WhatsApp_Project_Group?"RETRY PROJECT GROUP":"RETRY CLIENT ONLY"}</button>}</div>}
          {open&&<div className="sva-details">
            <div className="sva-detail-grid"><div><span>Purpose</span><strong>{visit.Purpose||"—"}</strong></div><div><span>Employee</span><strong>{visit.Employee_Name||visit.Employee_ID||"—"}</strong></div><div><span>Problem / Observation</span><strong>{visit.Problem_Details||"—"}</strong></div><div><span>Action Required</span><strong>{visit.Action_Required||"—"}</strong></div><div><span>Notes</span><strong>{visit.Notes||"—"}</strong></div><div><span>Created</span><strong>{dateText(visit.Created_At)}</strong></div></div>
            {(visit.Visit_Photo_Available||visit.Problem_Photo_Available)&&<div className="sva-photos">{Array.from({length:Math.min(8,Number(visit.Visit_Photo_Count)||Number(Boolean(visit.Visit_Photo_Available)))},(_,index)=>{const url=visitUrl+"&index="+index;return <a className="sva-photo" key={"Visit-"+index} href={url} target="_blank" rel="noreferrer"><img loading="lazy" decoding="async" src={url} alt={"Site visit "+(index+1)} /></a>;})}{Array.from({length:Math.min(8,Number(visit.Problem_Photo_Count)||Number(Boolean(visit.Problem_Photo_Available)))},(_,index)=>{const url=problemUrl+"&index="+index;return <a className="sva-photo" key={"Problem-"+index} href={url} target="_blank" rel="noreferrer"><img loading="lazy" decoding="async" src={url} alt={"Problem evidence "+(index+1)} /></a>;})}</div>}
            {visit.Inspection&&<section aria-label="Engineering inspection" style={{display:"grid",gap:8,padding:12,border:"1px solid var(--lv-control-border)",borderRadius:8}}>
              <strong>Internal engineering observations</strong><small>Field observations, not a formal engineering sign-off.</small>
              <div className="sva-detail-grid">{inspectionAreas.map(area=><div key={area.id}><span>{area.label}</span><strong>{inspectionStates.find(state=>state.id===visit.Inspection.checks?.[area.id])?.label||"Not observed"}</strong></div>)}</div>
              <div className="sva-detail-grid"><div><span>Findings</span><strong>{visit.Inspection.findings||"—"}</strong></div><div><span>Follow-up required</span><strong>{visit.Inspection.followUp||"—"}</strong></div></div>
            </section>}
            <div className="sva-actions" aria-label="Visit reports"><a data-lv-button="primary" href={"/api/site-visits?mode=report&copy=internal&visitId="+encodeURIComponent(visit.Visit_ID)} target="_blank" rel="noopener noreferrer">Open internal report</a><a data-lv-button="secondary" href={"/api/site-visits?mode=report&copy=client&visitId="+encodeURIComponent(visit.Visit_ID)} target="_blank" rel="noopener noreferrer">Open client copy</a></div>
            <LinkedWorkAction projectCode={visit.Project_ID} title={"Follow up site visit — "+visit.Visit_ID} source={"Site visit: "+visit.Visit_ID} label="Create follow-up"/>
            {canDelete&&<div className="sva-actions"><button className="sva-delete" type="button" disabled={deletingId===String(visit.Visit_ID)} onClick={()=>void deleteVisit(visit)}>{deletingId===String(visit.Visit_ID)?"DELETING…":"DELETE SITE VISIT"}</button></div>}
          </div>}
        </article>;
      })}
      {!loading&&!filtered.length&&<div style={{padding:"50px",textAlign:"center",color:"var(--theme-ink-_77848e, #77848e)",border:"1px dashed var(--theme-line-_34404a, #34404a)",borderRadius:12}}>No Site Visits match the current filter.</div>}
    </div>
  </section>;
}
