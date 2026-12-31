"use client";

import {useState} from "react";
import {createPortal} from "react-dom";
import {billingQrSvg} from "@/lib/billing-qr";
import type {Project} from "@/lib/project-register";

const website = "https://www.landview.com.bd/";
const qr = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(billingQrSvg(website));
export const disciplines = [
  ["Architectural Design","#009558","#e1f4eb"], ["Structural Design","#275bdf","#e4eefa"],
  ["Electrical Design","#f39a08","#fff2d9"], ["Plumbing Design","#00acbe","#dff5f7"],
  ["Fire Safety Design","#cf2343","#fce7eb"], ["Estimate & Costing","#844bcb","#f1e9fc"],
] as const;
const navy="#09192f", green="#046241", lime="#96d64a";
const shell = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Design book</title>
<style>
@font-face{font-family:Bangla;src:url(/fonts/noto-sans-bengali-400.woff2)}
@page{size:A4 landscape;margin:0}
body{margin:0;background:#ddd;font:12px 'Times New Roman',Times,'Liberation Serif',Bangla,serif;color:${navy}}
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

// Preserve the print size for ordinary values, fitting long project records to the panel.
function ProjectLine({x=42,y,value}:{x?:number;y:number;value:string}){
  return <text x={x} y={y} lengthAdjust="spacingAndGlyphs" ref={node=>{
    if(!node)return;
    node.removeAttribute("textLength");
    const width=400-x;
    if(node.getComputedTextLength()>width)node.setAttribute("textLength",String(width));
  }}>{value.trim()||"—"}</text>;
}

export function Cover({code,details:d,discipline:[title,color,tint]}:{
  code:string;details:Details;discipline:typeof disciplines[number]
}){

  // A4 in tenths of a millimetre. Keep binding and trim space inside each page,
  // so the preview matches print even when multiple disciplines are selected.
  return <svg viewBox="0 0 2970 2100" role="img" aria-label={code+" "+title} fill={navy}>
    {/* The 0.4 mm stroke sits entirely inside the binding and trim margins. */}
    <rect x="202" y="62" width="2706" height="1976" fill="none" stroke={navy} strokeWidth="4"/>
    <svg x="259" y="84" width="2592" height="1932" viewBox="0 0 842 627.7" overflow="hidden">
    <image href="/land-view-logo-full-white-mode.svg" x="-32" y="3" width="285" height="149"/>
    <path d="M180 0H842V97L270 146Z" fill={green}/>
    <path d="M249 0H842V94L337 137Z" fill={navy}/>
    <path d="M180 0H213L292 141L270 144Z" fill={color}/>
    <g strokeWidth=".5" fill="none">{Array.from({length:22},(_,i)=>{
      const x=628+i*10,y=143-(x-269)*49/573;
      return <path key={i} stroke="#478e88" d={`M${590+i*12} 0L${x} ${y}L${750+i*10} 0`}/>;
    })}</g>
    <text x="335" y="66" fill="white" fontWeight="bold" fontSize="40" letterSpacing="2.8">LAND VIEW</text>
    <text x="337" y="92" fill={lime} fontWeight="bold" fontSize="14" letterSpacing="2.05">ARCHITECTS &amp; ENGINEERS</text>
    <g transform="translate(0 10)">
      <g fontWeight="bold">
        <rect x="24" y="153" width="565" height="102" rx="6" fill={tint}/>
        <path d="M51 181h30" stroke={color} strokeWidth="4"/>
        <text x="94" y="186" fontSize="14" letterSpacing="3" fill={green}>DESIGN BOOK</text>
        <text x="52" y="234" fontSize="43" textLength={Math.min(title.length*27,510)}
          lengthAdjust="spacingAndGlyphs">{title.toUpperCase()}</text>
      </g>
      <g aria-label="File number">
      <text x="628" y="169" fontSize="13" fontWeight="bold" letterSpacing="1.4" fill={green}>FILE NO.</text>
      <Value x={720} y={169} width={98} size={26} value={code}/>
      <path d="M628 179H818" stroke={color} strokeWidth="1.5"/>
    </g>
    {[[ "Copy",d.copy],["Issue date",d.date.split("-").reverse().join("/")],["Revision",d.revision]].map(([key,value],i)=>
      <g key={key} transform={`translate(628 ${198+i*23})`}><text fontSize="14">{key}</text>
        {value?<Value x={92} y={0} width={100} value={value} size={15}/>:<path d="M92 1h98" stroke="#819198" strokeWidth=".6"/>}</g>)}
    <g stroke="#a5b8be" strokeWidth="1" fill="none">
      <rect x="24" y="286" width="394" height="181" rx="6"/>
      <rect x="434" y="286" width="384" height="181" rx="6"/>
    </g>
    <g fontSize="13" fontWeight="bold" fill={green} letterSpacing="2">
      <text x="42" y="311">PROJECT DETAILS</text>
      <text x="452" y="311">CONSULTANT</text>
    </g>
    <g fontSize="22" fontWeight="bold"><ProjectLine y={342} value={d.client}/></g>
    <g fontSize="15" fill="#23384d">
      <ProjectLine y={369} value={d.project}/>
      <path d="M42 382H400" stroke="#b9caca"/>
      <ProjectLine y={406} value={d.address}/>
      <text x="42" y="443" fill={green} fontWeight="bold">Mobile</text>
      <ProjectLine x={113} y={443} value={d.mobile}/>
    </g>
    <text x="452" y="342" fontWeight="bold" fontSize="19">Engr. Jamal Ahmed Bhuiyan (Rony)</text>
    <text x="452" y="365" fontSize="15" fill={green}>Managing Director &amp; Chief Consultant</text>
    <g fontSize="15.5" fill="#23384d">
      <text x="452" y="393">B.Sc. in Civil Engineering (FU)</text>
      <text x="452" y="412">M.Sc. in MESM (BUP) · M.Sc. in DEM Engg. (CUET)</text>
      <text x="452" y="435">Lecturer (Adjunct Faculty), Civil Engineering</text>
      <text x="452" y="453">Feni University</text>
    </g>
    </g>
    <g transform="translate(0 32.7)">
    <path fill={green} d="M0 477L842 464V596H0Z"/>
    <path fill={navy} d="M0 487L842 464V596H0Z"/>
    <path fill={color} d="M0 477L325 472L304 479L0 487Z"/>
    <path stroke="#506880" d="M290 508v66M500 508v66"/>
    <g textAnchor="middle" fontSize="15.5" fill="white">
      <g fontSize="13" fontWeight="bold" fill={lime} letterSpacing="1.6">
        <text x="205" y="521">WEBSITE</text>
        <text x="395" y="521">CONTACT</text>
        <text x="659" y="521">LAND VIEW</text>
      </g>
      <a href={website} target="_blank" rel="noopener noreferrer">
        <image href={qr} x="24" y="493" width="97" height="97"/>
        <text x="205" y="547">landview.com.bd</text>
        <text x="205" y="568">Scan to visit</text>
      </a>
      <a href="tel:+8801902500400"><text x="395" y="547">+88 01902 500 400</text></a>
      <a href="mailto:landviewcivil@gmail.com"><text x="395" y="568">landviewcivil@gmail.com</text></a>
      <text fontSize="14.5" x="659" y="547">2nd Floor of F.Rahman AC Market, SSK Road,</text>
      <text fontSize="14.5" x="659" y="568">Feni Sadar, Feni-3900, Bangladesh</text>
    </g>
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
    <p>Changes apply only to this preview. Print on A4 landscape at 100% scale. Margins are included (20 mm left, 6 mm on the other sides).</p>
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
