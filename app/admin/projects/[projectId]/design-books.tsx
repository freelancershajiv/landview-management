"use client";

import {useState} from "react";
import {createPortal} from "react-dom";
import {billingQrSvg} from "@/lib/billing-qr";
import type {Project} from "@/lib/project-register";

const website = "https://www.landview.com.bd/";
const qr = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(billingQrSvg(website));
export const disciplines = [
  ["Architectural Design","#009558"], ["Structural Design","#275bdf"],
  ["Electrical Design","#f39a08"], ["Plumbing Design","#00acbe"],
  ["Fire Safety Design","#cf2343"], ["Estimate & Costing","#844bcb"],
] as const;
const navy="#09192f", green="#046241", lime="#96d64a";
const shell = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Design book</title>
<style>
@font-face{font-family:Bangla;src:url(/fonts/noto-sans-bengali-400.woff2)}
@page{size:A4 landscape;margin:0}
body{margin:0;background:#ddd;font:12px Arial,Bangla,sans-serif;color:${navy}}
body>svg{display:block;width:100%;height:auto;background:white;break-inside:avoid}
body>svg+svg{margin-top:10px}
@media print{body{background:white;print-color-adjust:exact;-webkit-print-color-adjust:exact}
body>svg{width:297mm;height:210mm}body>svg+svg{margin:0;break-before:page}}
</style></head><body></body></html>`;

type Details={client:string;project:string;address:string;mobile:string;copy:string;date:string;revision:string};
function Value({x,y,width,value,size=12}:{x:number;y:number;width:number;value:string;size?:number}){
  const text=value.trim()||"—";
  const fit=Math.min(size,width/(text.length*0.58));
  return <text x={x} y={y} fontSize={Math.max(fit,10)} fontWeight={size>14?700:400}
    textLength={fit<10?width:undefined} lengthAdjust="spacingAndGlyphs">{text}</text>;
}

export function Cover({code,details:d,discipline:[title,color]}:{
  code:string;details:Details;discipline:typeof disciplines[number]
}){
  const rows=[["Project name",d.project],["Project address",d.address],["Mobile number",d.mobile]];
  // A4 in tenths of a millimetre. Keep binding and trim space inside each page,
  // so the preview matches print even when multiple disciplines are selected.
  return <svg viewBox="0 0 2970 2100" role="img" aria-label={code+" "+title} fill={navy}>
    {/* The 0.4 mm stroke sits entirely inside the binding and trim margins. */}
    <rect x="256" y="62" width="2652" height="1976" fill="none" stroke={navy} strokeWidth="4"/>
    <svg x="286" y="84" width="2592" height="1932" viewBox="0 0 842 627.7" overflow="hidden">
    <image href="/land-view-logo-full-white-mode.svg" x="0" y="21" width="215" height="117"/>
    <path d="M180 0H842V97L270 146Z" fill={green}/>
    <path d="M249 0H842V94L337 137Z" fill={navy}/>
    <path d="M180 0H213L292 141L270 144Z" fill={color}/>
    <g strokeWidth=".5" fill="none">{Array.from({length:43},(_,i)=>{
      const x=362+i*11.4,y=143-(x-269)*49/573;
      return <path key={i} stroke="#478e88" d={`M${255+i*13} 0L${x} ${y}L${536+i*10} 0`}/>;
    })}</g>
    <g transform="translate(0 15)">
      <g fontWeight="bold">
      <path stroke={color} strokeWidth="3" d="M48 180h31M48 267h130"/>
      <text x="90" y="183" fontSize="10" letterSpacing="3" fill={green}>DESIGN BOOK</text>
      <text x="46" y="242" fontFamily="Georgia, 'Times New Roman', serif" fontSize="43"
        textLength={Math.min(title.length*27,555)} lengthAdjust="spacingAndGlyphs">{title.toUpperCase()}</text>
    </g>
    <path d="M623 148v102M459 291v158M48 379h381M48 412h381M48 445h381" stroke="#c6d1d7" strokeWidth=".6"/>
    <path d="M178 267H795" stroke={navy} strokeWidth=".7"/>
    <g aria-label="File number">
      <text x="645" y="169" fontSize="10" fontWeight="bold" letterSpacing="1.4" fill={green}>FILE NO.</text>
      <Value x={715} y={169} width={80} size={21} value={code}/>
      <path d="M645 179H795" stroke={color} strokeWidth="1.5"/>
    </g>
    {[[ "Copy",d.copy],["Issue date",d.date.split("-").reverse().join("/")],["Revision",d.revision]].map(([key,value],i)=>
      <g key={key} transform={`translate(645 ${198+i*23})`}><text fontSize="10">{key}</text>
        {value?<Value x={70} y={0} width={82} value={value} size={11}/>:<path d="M70 1h80" stroke="#819198" strokeWidth=".6"/>}</g>)}
    <g fill={green} fontSize="10" fontWeight="bold" letterSpacing="2.4">
      <text x="48" y="298">PROJECT DETAILS</text><text x="490" y="298">CONSULTANT</text>
    </g>
    <Value x={48} y={331} width={381} value={d.client} size={17}/>
    {rows.map(([key,value],i)=><g key={key} transform={`translate(48 ${369+i*33})`}>
      <text fontSize="10" fill="#4c6076">{key}</text><Value x={104} y={0} width={274} value={value}/>
    </g>)}
    <text x="490" y="331" fontWeight="bold" fontSize="15">Engr. Jamal Ahmed Bhuiyan (Rony)</text>
    <text x="490" y="353" fill={green}>Managing Director &amp; Chief Consultant</text>
    <g fontSize="11" fill="#40556b">
      <text x="490" y="382">B.Sc. in Civil Engineering (FU)</text>
      <text x="490" y="401">M.Sc. in MESM (BUP) · M.Sc. in DEM Engg. (CUET)</text>
      <text x="490" y="424">Lecturer (Adjunct Faculty), Civil Engineering</text>
      <text x="490" y="441">Feni University</text>
    </g>
    </g>
    <g transform="translate(0 32.7)">
    <path fill={green} d="M0 477L842 464V596H0Z"/>
    <path fill={navy} d="M0 487L842 464V596H0Z"/>
    <path fill={color} d="M0 477L325 472L304 479L0 487Z"/>
    <path stroke="#486276" strokeWidth=".6" d="M300 515v51M509 515v51"/>
    <g fill={lime} fontSize="9" fontWeight="bold" letterSpacing="2">
      <text x="144" y="524">VISIT WEBSITE</text><text x="323" y="524">CONTACT</text><text x="532" y="524">LAND VIEW</text>
    </g>
    <g fill="white" fontSize="11">
      <a href={website} target="_blank" rel="noopener noreferrer"><image href={qr} x="48" y="500" width="78" height="78"/>
        <text x="144" y="549" fontWeight="bold" fontSize="14">landview.com.bd</text>
        <text x="144" y="565" fontSize="10">Scan or tap the QR code</text></a>
      <a href="tel:+8801902500400"><text x="340" y="547">+88 01902 500 400</text></a>
      <a href="mailto:landviewcivil@gmail.com"><text x="340" y="565">landviewcivil@gmail.com</text></a>
      <text x="548" y="547">2nd Floor of F.Rahman AC Market, SSK Road,</text>
      <text x="548" y="565">Feni Sadar, Feni-3900, Bangladesh</text>
    </g>
    <g stroke={lime} fill="none"><path d="M323 557h11v8h-11z m0 0 5.5 5 5.5-5M536 548Q529 540 536 537Q543 540 536 548Z"/>
      <circle cx="536" cy="541" r="1"/><path fill={lime} d="M323 538l3-1 2 4-2 1 4 3 1-2 3 2-1 3q-9 0-10-10Z"/></g>
    </g>
    </svg>
  </svg>;
}

export default function DesignBooks({p}:{p:Project}){
  const [doc,setDoc]=useState<Document|null>(null);
  const [selection,select]=useState("Structural Design");
  const [details,set]=useState<Details>({client:p.client_name_snapshot||"",project:p.project_name||"",
    address:p.location||"",mobile:p.phone_number_snapshot||"",date:"",revision:"",copy:"Client"});
  const pages=disciplines.filter(([name])=>selection==="all"||name===selection);
  const inputs=[["client","Client name"],["project","Project name"],["address","Project address"],
    ["mobile","Mobile number"],["date","Issue date"],["revision","Revision"]] as const;
  async function print(){
    if(!doc)return;
    await doc.fonts.ready;
    doc.defaultView?.print();
  }
  return <section className="pr-box pr-pad">
    <h2>Design book covers</h2>
    <p>Changes apply only to this preview. Print on A4 landscape at 100% scale. Margins are included (25.4 mm left, 6 mm on the other sides).</p>
    <div className="pr-form">
      <label>Design book<select value={selection} onChange={e=>select(e.target.value)}>
        {disciplines.map(([name])=><option key={name}>{name}</option>)}<option value="all">All six covers</option>
      </select></label>
      <label>Copy<select value={details.copy} onChange={e=>set({...details,copy:e.target.value})}>
        <option>Client</option><option>Office</option><option>Site</option>
      </select></label>
      {inputs.map(([key,label])=><label key={key}>{label}
        <input type={key==="date"?"date":"text"} value={details[key]} maxLength={key==="revision"?14:120}
          onChange={e=>set({...details,[key]:e.target.value})}/>
      </label>)}
    </div>
    <button type="button" className="pr-main" disabled={!doc} onClick={print}>Print / Save PDF ({pages.length})</button>
    <iframe title="Design book print preview" srcDoc={shell} onLoad={e=>setDoc(e.currentTarget.contentDocument)}
      style={{width:"100%",aspectRatio:"297/210",display:"block",border:0,marginTop:16}}/>
    {doc&&createPortal(pages.map(item=><Cover key={item[0]} discipline={item} details={details} code={p.project_code}/>),doc.body)}
  </section>;
}
