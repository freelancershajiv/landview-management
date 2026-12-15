const events=new Set(["page_view","phone","email","whatsapp","scroll50","scroll90","engaged30"]);
const devices=new Set(["mobile","desktop","tablet","unknown"]);
const sources=new Set(["direct","google","facebook","instagram","bing","youtube","other","internal"]);
const json=(value,status=200)=>Response.json(value,{status,headers:{"cache-control":"no-store"}});
const day=(offset=0)=>new Date(Date.now()+21600000-offset*86400000).toISOString().slice(0,10);
export default {async fetch(req,env){
 if(req.method!=="POST"||!env.SERVICE_KEY||req.headers.get("authorization")!=="Bearer "+env.SERVICE_KEY)return json({error:"Unauthorized"},401);
 const route=new URL(req.url).pathname;
 try{
 const raw=await req.text();if(raw.length>2048)return json({error:"Invalid request"},413);
 const b=JSON.parse(raw);
 if(route==="/record"){
 if(!events.has(b.event)||typeof b.path!=="string"||b.path.length>180||!/^\/(?:[a-z0-9-]+\/?){0,4}$/i.test(b.path)||!devices.has(b.device)||!sources.has(b.source)||!/^[A-Z]{2}$/.test(b.country))return json({error:"Invalid event"},400);
 await env.DB.prepare("INSERT INTO daily_events(day,path,event,country,device,source,total) VALUES(?,?,?,?,?,?,1) ON CONFLICT(day,path,event,country,device,source) DO UPDATE SET total=total+1").bind(day(),b.path,b.event,b.country,b.device,b.source).run();
 return json({ok:true});
 }
 if(route==="/report"){
 const since=day(([1,7,30,90].includes(b.days)?b.days:7)-1);
 const queries=[
 "SELECT event AS label,SUM(total) AS total FROM daily_events WHERE day>=? GROUP BY event ORDER BY total DESC",
 "SELECT day AS label,SUM(total) AS total FROM daily_events WHERE day>=? AND event='page_view' GROUP BY day ORDER BY day",
 "SELECT path AS label,SUM(total) AS total FROM daily_events WHERE day>=? AND event='page_view' GROUP BY path ORDER BY total DESC LIMIT 30",
 "SELECT country AS label,SUM(total) AS total FROM daily_events WHERE day>=? AND event='page_view' GROUP BY country ORDER BY total DESC LIMIT 20",
 "SELECT device AS label,SUM(total) AS total FROM daily_events WHERE day>=? AND event='page_view' GROUP BY device ORDER BY total DESC",
 "SELECT source AS label,SUM(total) AS total FROM daily_events WHERE day>=? AND event='page_view' GROUP BY source ORDER BY total DESC"];
 const rows=await env.DB.batch(queries.map(q=>env.DB.prepare(q).bind(since)));
 return json({ok:true,events:rows[0].results,days:rows[1].results,pages:rows[2].results,countries:rows[3].results,devices:rows[4].results,sources:rows[5].results});
 }
 return json({error:"Not found"},404);
 }catch{return json({error:"Analytics unavailable"},503)}
 },async scheduled(_event,env){await env.DB.prepare("DELETE FROM daily_events WHERE day<?").bind(day(89)).run();}};
