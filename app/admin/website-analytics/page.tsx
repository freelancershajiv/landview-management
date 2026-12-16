import Link from "next/link";
import { requirePortalSession } from "@/lib/server-auth";
import { visitorAnalytics, VisitorAnalyticsError, type VisitorReport, type ReportRow } from "@/lib/visitor-analytics-server";
export const dynamic="force-dynamic";
const label:Record<string,string>={page_view:"Page views",phone:"Phone clicks",email:"Email clicks",whatsapp:"WhatsApp clicks",scroll50:"50% scroll",scroll90:"90% scroll",engaged30:"30-second engagement"};
function Breakdown({title,rows}:{title:string;rows:ReportRow[]}){
 const max=Math.max(1,...rows.map(r=>r.total));
 return <section style={{border:"1px solid currentColor",borderRadius:12,padding:16,minWidth:0}}><h2 style={{fontSize:"1rem",marginBottom:12}}>{title}</h2>{rows.length?rows.map(r=><div key={r.label} style={{marginBottom:12}}><div style={{display:"flex",justifyContent:"space-between",gap:8,overflowWrap:"anywhere"}}><span>{label[r.label]||r.label}</span><strong>{r.total.toLocaleString("en-BD")}</strong></div><div aria-hidden="true" style={{height:5,marginTop:5,borderRadius:3,background:"rgba(128,128,128,.15)"}}><div style={{height:5,width:(r.total/max*100)+"%",background:"#21845b",borderRadius:3}}/></div></div>):<p>No recorded events in this period.</p>}</section>
}
export default async function WebsiteAnalytics({searchParams}:{searchParams:Promise<{days?:string}>}){
 await requirePortalSession(["admin", "manager"]);
 const requested=Number((await searchParams).days);const days=[1,7,30,90].includes(requested)?requested:7;
 let report:VisitorReport|null=null;
 let connectionCode="unknown";
 try{report=await visitorAnalytics<VisitorReport>("report",{days});}catch(error){connectionCode=error instanceof VisitorAnalyticsError?error.code:"unexpected-error";console.warn("[visitor-analytics] report unavailable:",connectionCode); }
 const count=(name:string)=>report?.events.find(r=>r.label===name)?.total||0;
 return <main style={{padding:"clamp(12px,3vw,28px)",display:"grid",gap:16}}>
 <header><h1>Visitor Analytics</h1><p>Public website engagement · Bangladesh time · consent-based, aggregate data</p><Link href="/admin/website-leads">Website Leads</Link></header>
 <nav aria-label="Reporting period" style={{display:"flex",flexWrap:"wrap",gap:12}}>{[1,7,30,90].map(n=><Link key={n} aria-current={n===days?"page":undefined} href={"/admin/website-analytics?days="+n} style={{fontWeight:n===days?700:400}}>{n===1?"Today":n+" days"}</Link>)}</nav>
 {!report?<section role="status" style={{border:"1px solid currentColor",borderRadius:12,padding:16}}><h2>Analytics connection unavailable</h2><p>Collection is not verified. No zero-value metrics are shown until the independent analytics service responds.</p><p>Connection status: {connectionCode}</p></section>:<>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:12}}>{[["Page views",count("page_view")],["Contact clicks",count("phone")+count("email")+count("whatsapp")],["30-second engagement",count("engaged30")],["90% scroll",count("scroll90")]].map(([name,value])=><section key={name} style={{border:"1px solid currentColor",borderRadius:12,padding:16}}><p>{name}</p><strong style={{fontSize:"1.8rem"}}>{Number(value).toLocaleString("en-BD")}</strong></section>)}</div>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,280px),1fr))",gap:12}}><Breakdown title="Daily page views" rows={report.days}/><Breakdown title="Popular pages" rows={report.pages}/><Breakdown title="Countries (approximate)" rows={report.countries}/><Breakdown title="Device categories" rows={report.devices}/><Breakdown title="Traffic sources" rows={report.sources}/><Breakdown title="Engagement events" rows={report.events}/></div>
 <p>Counts represent events, not unique people. Contact clicks indicate intent, not confirmed inquiries. No personal identities, raw IPs or private ERP activity are stored.</p>
 </>}
 </main>
}
