// Authenticate only Vercel-issued production tokens for this exact project.
const issuers=new Set(["https://oidc.vercel.com/land-view","https://oidc.vercel.com"]);
const audience="https://vercel.com/land-view";
const subject="owner:land-view:project:landview-management:environment:production";
const jwksCache=new Map();
function decodeSegment(value){
 if(!/^[A-Za-z0-9_-]+$/.test(value))throw Error("Invalid token encoding");
 return Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(value.length/4)*4,"=")),c=>c.charCodeAt(0));
}
function decodeJson(value){return JSON.parse(new TextDecoder().decode(decodeSegment(value)));}
async function signingKey(issuer,kid){
 let entry=jwksCache.get(issuer);
 if(!entry||entry.until<Date.now()){
  const response=await fetch(issuer+"/.well-known/jwks",{redirect:"error",signal:AbortSignal.timeout(4000)});
  if(!response.ok)throw Error("Signing keys unavailable");
  const data=await response.json();
  if(!Array.isArray(data.keys)||data.keys.length>100)throw Error("Invalid signing keys");
  entry={keys:data.keys,until:Date.now()+300000};jwksCache.set(issuer,entry);
 }
 const jwk=entry.keys.find(k=>k.kid===kid&&k.kty==="RSA"&&(!k.alg||k.alg==="RS256")&&(!k.use||k.use==="sig"));
 if(!jwk)throw Error("Unknown signing key");
 return crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
}
async function authorized(request){
 try{
  const value=request.headers.get("authorization")||"";
  if(!value.startsWith("Bearer ")||value.length>10000)return false;
  const parts=value.slice(7).split(".");
  if(parts.length!==3)return false;
  const h=decodeJson(parts[0]),p=decodeJson(parts[1]),now=Math.floor(Date.now()/1000);
  if(h.alg!=="RS256"||typeof h.kid!=="string"||h.kid.length>128||h.crit!==undefined)return false;
  if(!issuers.has(p.iss)||p.aud!==audience||p.sub!==subject||p.owner_id!=="team_kaC6Bl6jIOpm4fgjNsF9lFVg"||p.project_id!=="prj_7xFZxWNuu6AkGjkzQat3SbjvGZyH"||p.environment!=="production")return false;
  if(![p.iat,p.nbf,p.exp].every(Number.isSafeInteger)||p.exp<=now||p.nbf>now+30||p.iat>now+30||p.exp<=p.iat||p.exp-p.iat>3660)return false;
  const key=await signingKey(p.iss,h.kid);
  return await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decodeSegment(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1]));
 }catch{return false;}
}
const events=new Set(["page_view","phone","email","whatsapp","scroll50","scroll90","engaged30"]);
const devices=new Set(["mobile","desktop","tablet","unknown"]);
const sources=new Set(["direct","google","facebook","instagram","bing","youtube","other","internal"]);
const json=(value,status=200)=>Response.json(value,{status,headers:{"cache-control":"no-store"}});
const day=(offset=0)=>new Date(Date.now()+21600000-offset*86400000).toISOString().slice(0,10);
export default {async fetch(req,env){
 if(req.method!=="POST"||!await authorized(req))return json({error:"Unauthorized"},401);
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
