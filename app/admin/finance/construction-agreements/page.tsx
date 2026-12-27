"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import "./construction-agreements.css";
import { ownerPackages } from "@/lib/construction-agreements.mjs";

type Party="owner"|"contractor";
type Kind="slab"|"finishing";
type PackageType=keyof typeof ownerPackages;
type Source={id:string;party:Party;reference:string;label:string;amount:number;rate:number;quantity:number;unit:string;counterparty:string};
type Data={project:{code:string;name:string;client:string;location:string};sources:Source[]};
const api="/api/billing/construction-agreements";
const money=(n:number)=>"BDT "+n.toLocaleString("en-BD",{minimumFractionDigits:2,maximumFractionDigits:2});
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Dhaka",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const normalize=(raw:string)=>{const m=raw.trim().toUpperCase().match(/^(?:LV[\s_-]*)?0*(\d{1,8})$/);return m&&Number(m[1])>0?"LV-"+m[1].padStart(3,"0"):"";};
export default function ConstructionAgreements(){
  const [project,setProject]=useState("");
  const [party,setParty]=useState<Party>("owner");
  const [kind,setKind]=useState<Kind>("slab");
  const [documentLanguage,setDocumentLanguage]=useState<"en"|"bn">("en");
  const [packageType,setPackageType]=useState<PackageType|"">("");
  const [data,setData]=useState<Data|null>(null);
  const [source,setSource]=useState("");
  const [quantity,setQuantity]=useState("1");
  const [proposedAmount,setProposedAmount]=useState("");
  const [materials,setMaterials]=useState("engaging");
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const [unit,setUnit]=useState("");
  const [reference,setReference]=useState("");
  const [start,setStart]=useState("");
  const [end,setEnd]=useState("");
  const controller=useRef<AbortController|null>(null);
  const open=useCallback(async(raw:string,nextParty:Party,preferred="")=>{
    const code=normalize(raw);
    controller.current?.abort();setData(null);setSource("");setConfirmed(false);setPackageType("");setError("");
    if(!code){setLoading(false);setError("Enter a valid File ID.");return;}
    const abort=new AbortController();controller.current=abort;
    setProject(code);setParty(nextParty);setLoading(true);
    try{
      const res=await fetch(api+"?project="+encodeURIComponent(code)+"&party="+nextParty,{credentials:"same-origin",cache:"no-store",signal:abort.signal});
      const result=await res.json();
      if(!res.ok||!result?.success||result.data?.project?.code!==code)throw Error(result?.error||"Could not load billing records.");
      if(abort.signal.aborted)return;
      const loaded=result.data as Data;setData(loaded);
      setSource(loaded.sources.some(s=>s.id===preferred)?preferred:loaded.sources.length===1?loaded.sources[0].id:"");
      setReference(code+"/CW/"+today().replace(/-/g,"")+"/"+crypto.randomUUID().slice(0,8).toUpperCase());
      setStart(today());setEnd(today());setUnit("");
    }catch(err){if(!abort.signal.aborted)setError(err instanceof Error?err.message:"Could not load billing records.");}
    finally{if(!abort.signal.aborted)setLoading(false);}
  },[]);
  useEffect(()=>{
    const q=new URLSearchParams(window.location.search);
    const nextParty=q.get("party")==="contractor"?"contractor":"owner";
    setParty(nextParty);
    if(q.get("fileId"))void open(q.get("fileId")||"",nextParty,q.get("contractId")||"");
    return ()=>controller.current?.abort();
  },[open]);
  const selected=data?.sources.find(s=>s.id===source);
  const current=!!data&&normalize(project)===data.project.code;
  const unbilled=source==="unbilled";
  const amount=unbilled?Number(proposedAmount):selected?party==="owner"?selected.amount:Number(quantity)*selected.rate:0;
  const pkg=party==="owner"&&packageType?ownerPackages[packageType]:null;
  const validPackage=party==="contractor"||!!pkg;
  const validSource=unbilled?amount>0&&amount<=1000000000:!!selected&&amount>0&&(party==="owner"||Number(quantity)>0&&Number(quantity)<=selected.quantity);
  const changeKind=(value:Kind)=>{setKind(value);setUnit("");setConfirmed(false);};
  const changeMonth=(value:string)=>{
    setUnit(value);setConfirmed(false);
    if(/^\d{4}-\d{2}$/.test(value)){const [y,m]=value.split("-").map(Number);setStart(value+"-01");setEnd(value+"-"+String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,"0"));}
  };
  return <main className="lv-ca">
    <header className="lv-ca-head"><div><h1>Construction Agreements</h1><p>English proposal letters and deeds, linked to project billing.</p></div><Link href="/admin/billing">Billing overview</Link></header>
    <form className="lv-ca-card lv-ca-picker" onSubmit={event=>{event.preventDefault();void open(project,party);}}>
      <label>File ID<input required value={project} onChange={event=>{setProject(event.target.value);setConfirmed(false);}} placeholder="LV-157" /></label>
      <label>Parties<select value={party} onChange={event=>{const v=event.target.value as Party;setParty(v);setData(null);setSource("");setConfirmed(false);if(normalize(project))void open(project,v);}}><option value="owner">Owner / Client – LAND VIEW</option><option value="contractor">LAND VIEW – Labour Contractor</option></select></label>
      <button type="submit" data-lv-button="primary" disabled={loading}>{loading?"Loading…":"Open project"}</button>
    </form>
    {error&&<p role="alert" className="lv-ca-error">{error}</p>}
    {data&&!current&&<p role="status">Open the entered File ID to switch projects.</p>}
    {current&&data&&<>
      <section className="lv-ca-card lv-ca-identity"><div><strong>{data.project.code} · {data.project.client||data.project.name}</strong><p>{[data.project.name,data.project.location].filter(Boolean).join(" · ")}</p></div><Link href={party==="owner"?"/admin/billing/project?fileId="+encodeURIComponent(data.project.code):"/projectmanagement/contractors?projectId="+encodeURIComponent(data.project.code)}>{party==="owner"?"Open project bills":"Open contractor register"}</Link></section>
      <form key={data.project.code+party} className="lv-ca-card lv-ca-form" action={api} method="post" target="_blank" rel="noopener" onChange={()=>setConfirmed(false)}>
        <input type="hidden" name="project" value={data.project.code}/><input type="hidden" name="party" value={party}/>
        <h2>1. Contract package & billing basis</h2>
        <div className="lv-ca-language">
          <label>Document language / নথির ভাষা<select name="language" value={documentLanguage} onChange={event=>setDocumentLanguage(event.target.value as "en"|"bn")}>
            <option value="en">English</option><option value="bn">বাংলা (Bangla)</option>
          </select></label>
          <p>{documentLanguage==="bn"?"প্রস্তাবপত্র ও চুক্তিপত্র বাংলায় তৈরি হবে। কাজের বিবরণ, ঠিকানা ও স্পেসিফিকেশন বাংলায় লিখুন; নিবন্ধিত নাম ও বিলের রেফারেন্স অপরিবর্তিত থাকবে।":"Both proposal and deed will use English. Registered billing references and entered details are preserved."}</p>
        </div>
        {party==="owner"?<div className="lv-ca-package-picker">
          <p>Choose the contractual scope. Either package can be billed roof-slab-wise or monthly.</p>
          <div className="lv-ca-packages" role="group" aria-label="Client contract package">
            {(Object.entries(ownerPackages) as [PackageType,(typeof ownerPackages)[PackageType]][]).map(([key,item])=><label key={key} className={"lv-ca-package"+(packageType===key?" selected":"")}>
              <input type="radio" name="packageType" value={key} checked={packageType===key} required onChange={()=>{setPackageType(key);setSource("");setConfirmed(false);}}/>
              <span><strong>{item.title}</strong><small>{key==="construction"?"Owner supplies all construction materials. LAND VIEW executes and supervises the work.":"LAND VIEW supplies all materials for the agreed scope, executes and supervises the work."}</small></span>
            </label>)}
          </div>
        </div>:<p className="lv-ca-note">Labour subcontract — separate from the two owner contract packages.</p>}
        <div className="lv-ca-grid">
          <label>Billing basis<select name="kind" value={kind} onChange={event=>changeKind(event.target.value as Kind)}><option value="slab">Roof Slab Agreement (Slab-wise)</option><option value="finishing">Finishing Agreement (Monthly)</option></select></label>
          <label>{kind==="slab"?"Roof / floor identification":"Billing month"}{kind==="slab"?<input name="unit" required maxLength={80} value={unit} onChange={e=>setUnit(e.target.value)} placeholder={documentLanguage==="bn"?"যেমন: দ্বিতীয় তলার ছাদ":"e.g. Second Floor Roof Slab"}/>:<input name="unit" required type="month" value={unit} onChange={e=>changeMonth(e.target.value)}/>}</label>
          <label className="lv-ca-wide">{party==="owner"?"Select the bill covering the complete package for this slab / month":"Select the configured labour contract"}<select name="source" value={source} required onChange={event=>{setSource(event.target.value);setQuantity("1");setConfirmed(false);}}><option value="">Choose a billing reference</option>{data.sources.map(s=><option key={s.id} value={s.id}>{s.label} — {party==="owner"?money(s.amount)+" · "+s.reference:money(s.rate)+"/"+s.unit+" · "+s.quantity+" "+s.unit}</option>)}{party==="owner"&&<option value="unbilled">New proposal only (not yet billed)</option>}</select></label>
          {party==="owner"&&<p className="lv-ca-note lv-ca-wide">Select only the bill that covers the entire selected package for the named slab or month. A separate design fee, supervision-only fee, material-only invoice or part payment is not the package value.</p>}
          {unbilled&&<label>Proposed fixed amount (BDT)<input name="proposedAmount" type="number" value={proposedAmount} onChange={e=>setProposedAmount(e.target.value)} min=".01" max="1000000000" step=".01" required /></label>}
          {party==="contractor"&&<label>Quantity for this slab / month {selected?"("+selected.unit+")":""}<input name="quantity" type="number" min=".001" max={selected?.quantity||100000000} step=".001" required value={quantity} onChange={e=>setQuantity(e.target.value)}/></label>}
          <div className="lv-ca-amount"><span>{unbilled?"Proposed value":"Agreement value"}</span><strong>{validSource?money(amount):"—"}</strong><small>{party==="contractor"?"Selected contract rate × this work quantity.":"Selected bill's effective net value for the whole package, not the outstanding balance."}</small></div>
          <label>Document reference<input name="reference" value={reference} onChange={e=>setReference(e.target.value)} maxLength={50} required placeholder="Unique reference"/></label>
          <label>Counterparty address<input name="counterpartyAddress" maxLength={180} required placeholder={documentLanguage==="bn"?"পূর্ণ ঠিকানা":"Full address"}/></label>
          <label>Commencement date<input name="start" type="date" value={start} onChange={e=>setStart(e.target.value)} required/></label>
          <label>Completion date<input name="end" type="date" value={end} onChange={e=>setEnd(e.target.value)} min={start} required/></label>
        </div>
        {!data.sources.length&&<p className="lv-ca-note">{party==="owner"?"No positive service bills are available. You may print an unbilled proposal; a deed requires a linked billing record.":"No configured labour contractor is available. Add the contractor with its quantity, unit and agreed rate in the contractor register first."}</p>}
        <h2>2. Scope & payment terms</h2>
        <div className="lv-ca-grid">
          <label className="lv-ca-wide">Included work<textarea name="scope" maxLength={550} required rows={3} placeholder={documentLanguage==="bn"?(kind==="slab"?"শাটারিং, রড বাঁধাই, ঢালাই, কিউরিং ও সম্মত কাজের বিবরণ লিখুন।":"গাঁথুনি, প্লাস্টার, টাইলস, রং ও অন্যান্য সম্মত ফিনিশিং কাজ লিখুন।"):(kind==="slab"?"Specify shuttering, reinforcement, casting, curing and the exact agreed works.":"Specify masonry, plaster, tiles, paint or other agreed finishing works.")}/></label>
          <label className="lv-ca-wide">Excluded work (if any)<textarea name="exclusions" maxLength={240} rows={2}/></label>
          {party==="owner"?<>
            <input type="hidden" name="materials" value={pkg?.materials||""}/>
            <div className="lv-ca-amount"><span>Material supply responsibility</span><strong>{pkg?pkg.materialSupplier:"Choose a package"}</strong><small>{pkg?packageType==="complete"?"Included in the package price.":"Excluded from the package price.":"The selected package determines the material supplier."}</small></div>
            <label>{packageType==="complete"?"Material specification / BOQ reference":"Material specification / details (optional)"}<input name="materialDetails" maxLength={220} required={packageType==="complete"} placeholder={documentLanguage==="bn"?"সম্মত গ্রেড, ব্র্যান্ড অথবা স্বাক্ষরিত BOQ রেফারেন্স":"Agreed grades, brands or signed BOQ reference"}/></label>
          </>:<>
            <label>Material supply<select name="materials" value={materials} onChange={e=>setMaterials(e.target.value)}><option value="engaging">Engaging party supplies materials</option><option value="executing">Executing party supplies materials</option><option value="split">Shared / specified allocation</option></select></label>
            <label>Material details<input name="materialDetails" maxLength={220} required={materials==="split"} placeholder={documentLanguage==="bn"?"কে কোন নির্মাণসামগ্রী সরবরাহ করবে":"Specify who supplies which items"}/></label>
          </>}
          <label>Payment due after acceptance (days)<input name="dueDays" type="number" min="0" max="365" step="1" required placeholder="Agree days"/></label>
          <label>Retention (%)<input name="retention" type="number" min="0" max="100" step=".001" required placeholder="0 if none"/></label>
          <label>Defect correction period (days)<input name="defects" type="number" min="0" max="3650" step="1" required placeholder="Agree days"/></label>
        </div>
        <h2>3. Print documents</h2>
        <p className="lv-ca-note">Printing uses the current billing source and never issues a new bill or changes an existing one. Confirm all terms and retain the signed copies separately. A new proposal can be printed before billing, but its deed must use a registered source.</p>
        <label className="lv-ca-check"><input name="confirmed" type="checkbox" value="yes" checked={confirmed} required onChange={event=>{event.stopPropagation();setConfirmed(event.target.checked);}}/> I confirm the selected record, full package value, named slab/month and terms match this specific work; the document reference is unique for this agreement.</label>
        <div className="lv-ca-actions">
          <button type="submit" name="print" value="proposal" data-lv-button="secondary" disabled={!validPackage||!validSource||!confirmed}>{documentLanguage==="bn"?"প্রস্তাবপত্র প্রিন্ট":"Print proposal letter"}</button>
          <button type="submit" name="print" value="deed" data-lv-button="secondary" disabled={!validPackage||!validSource||!confirmed||unbilled}>{documentLanguage==="bn"?"চুক্তিপত্র প্রিন্ট":"Print deed"}</button>
          <button type="submit" name="print" value="both" data-lv-button="primary" disabled={!validPackage||!validSource||!confirmed||unbilled}>{documentLanguage==="bn"?"প্রস্তাবপত্র + চুক্তিপত্র প্রিন্ট":"Print proposal + deed"}</button>
        </div>
      </form>
    </>}
  </main>;
}
