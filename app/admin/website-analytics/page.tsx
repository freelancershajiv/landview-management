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
 const {role}=await requirePortalSession(["admin", "manager"]);
 const detailed=role==="admin";
 const requested=Number((await searchParams).days);const days=[1,7,30,90].includes(requested)?requested:7;
 let report:VisitorReport|null=null;
 let connectionCode="unknown";
 try{report=await visitorAnalytics<VisitorReport>("report",{days,detail:detailed});}catch(error){connectionCode=error instanceof VisitorAnalyticsError?error.code:"unexpected-error";console.warn("[visitor-analytics] report unavailable:",connectionCode);}
 const count=(name:string)=>report?.events.find(r=>r.label===name)?.total||0;
 const checkedAt=new Intl.DateTimeFormat("en-BD",{timeZone:"Asia/Dhaka",dateStyle:"medium",timeStyle:"short"}).format(new Date());
 const lastDay=report?.days.at(-1)?.label;
 const recentAt=report?.recent?.[0]?.visited_at;
 return <main style={{padding:"clamp(12px,3vw,28px)",display:"grid",gap:16}}>
 <header><h1>Visitor Analytics 2.1</h1><p>Public website engagement · Bangladesh time · consent-based collection</p><Link href="/admin/website-leads">Website Leads</Link></header>
 <nav aria-label="Reporting period" style={{display:"flex",flexWrap:"wrap",gap:12}}>{[1,7,30,90].map(n=><Link key={n} aria-current={n===days?"page":undefined} href={"/admin/website-analytics?days="+n} style={{fontWeight:n===days?700:400}}>{n===1?"Today":n+" days"}</Link>)}</nav>
 {!report?<section role="status" style={{border:"1px solid currentColor",borderRadius:12,padding:16}}><h2>Analytics connection unavailable</h2><p>Collection is not verified. No zero-value metrics are shown until the independent analytics service responds.</p>{detailed&&<p>Connection status: {connectionCode}</p>}<form method="get"><input type="hidden" name="days" value={days}/><button type="submit" style={{padding:"8px 16px",border:"1px solid currentColor",borderRadius:8}}>Retry connection</button></form></section>:<>
 <section role="status" style={{border:"1px solid currentColor",borderRadius:12,padding:16,display:"flex",flexWrap:"wrap",justifyContent:"space-between",alignItems:"center",gap:12}}>
 <div><strong style={{color:"inherit"}}>Analytics service connected</strong><p style={{margin:"4px 0"}}>Report retrieved {checkedAt} (BD).</p>
 <p style={{margin:0}}>{recentAt?"Latest recorded visit: "+new Intl.DateTimeFormat("en-BD",{timeZone:"Asia/Dhaka",dateStyle:"medium",timeStyle:"short"}).format(new Date(recentAt))+" (BD).":lastDay?"Latest recorded day in this period: "+lastDay+".":"No consented page views in this period."}</p>
 {count("page_view")===0&&<p style={{margin:"4px 0 0"}}>No events does not mean the service is offline. Review a longer period or test the public website after allowing analytics.</p>}</div>
 <form method="get"><input type="hidden" name="days" value={days}/><button type="submit" style={{padding:"8px 16px",border:"1px solid currentColor",borderRadius:8}}>Refresh report</button></form>
 </section>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:12}}>{[["Page views",count("page_view")],["Contact clicks",count("phone")+count("email")+count("whatsapp")],["30-second engagement",count("engaged30")],["90% scroll",count("scroll90")]].map(([name,value])=><section key={name} style={{border:"1px solid currentColor",borderRadius:12,padding:16}}><p>{name}</p><strong style={{fontSize:"1.8rem"}}>{Number(value).toLocaleString("en-BD")}</strong></section>)}</div>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,280px),1fr))",gap:12}}><Breakdown title="Daily page views" rows={report.days}/><Breakdown title="Popular pages" rows={report.pages}/><Breakdown title="Countries (approximate)" rows={report.countries}/><Breakdown title="Device categories" rows={report.devices}/><Breakdown title="Traffic sources" rows={report.sources}/><Breakdown title="Engagement events" rows={report.events}/></div>
 {detailed&&<section style={{display:"grid",gap:16}}>
 <header><h2>Detailed public visits</h2><p>Latest 100 consented page visits within the selected period (maximum 30 days). Historical aggregate counts remain available for 90 days.</p></header>
 {!report.recent?<p role="status">Detailed analytics is not available from the service yet.</p>:<>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,230px),1fr))",gap:12}}><Breakdown title="Browser families" rows={report.browsers||[]}/><Breakdown title="Operating systems" rows={report.systems||[]}/><Breakdown title="Device models (where exposed)" rows={report.models||[]}/><Breakdown title="Approximate cities" rows={report.cities||[]}/></div>
 <div style={{border:"1px solid currentColor",borderRadius:12,overflowX:"auto"}}>
 <table style={{borderCollapse:"collapse",width:"100%",minWidth:1000,textAlign:"left",fontSize:"0.875rem"}}>
 <thead><tr>{["Visit time (BD)","Public page / source","Approx. location / IP prefix","Device / model","Browser / OS","Engagement"].map(h=><th key={h} scope="col" style={{padding:12,borderBottom:"1px solid currentColor"}}>{h}</th>)}</tr></thead>
 <tbody>{report.recent.map((v,index)=><tr key={v.visited_at+"-"+index} style={{borderBottom:"1px solid rgba(128,128,128,.3)"}}>
 <td style={{padding:12,whiteSpace:"nowrap"}}>{new Intl.DateTimeFormat("en-BD",{timeZone:"Asia/Dhaka",dateStyle:"medium",timeStyle:"short"}).format(new Date(v.visited_at))}</td>
 <td style={{padding:12}}><strong>{v.path}</strong><br/>{v.source}</td>
 <td style={{padding:12}}>{[v.city,v.region,v.country==="ZZ"?"":v.country].filter(Boolean).join(", ")||"Unavailable"}<br/>{v.masked_ip||"IP prefix unavailable"}<br/><small>ISP: unavailable from hosting provider</small></td>
 <td style={{padding:12}}>{v.device}<br/>{v.device_model||"Model not exposed"}</td>
 <td style={{padding:12}}>{[v.browser,v.browser_version].filter(Boolean).join(" ")}<br/>{v.os}</td>
 <td style={{padding:12}}>{[v.engaged30?"30s+ visible":"",v.scroll90?"90% scroll":v.scroll50?"50% scroll":"",v.phone?"Phone":"",v.email?"Email":"",v.whatsapp?"WhatsApp":""].filter(Boolean).join(" · ")||"Page view only"}</td>
 </tr>)}</tbody></table>
 {!report.recent.length&&<p style={{padding:16}}>No detailed visits recorded yet. Visitors must opt in to the updated analytics notice.</p>}</div>
 <p>Location is an approximate IP-based estimate, not GPS. A masked IP prefix may be shared by many devices. Device models are not guaranteed and are not used to identify a person.</p></>}
 </section>}
 <p>Counts represent events, not unique people. Contact clicks indicate intent, not confirmed inquiries. No personal identities, raw IPs or private ERP activity are stored.</p>
 </>}
 </main>
}
