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
 const find=entry=>entry?.keys.find(k=>k.kid===kid&&k.kty==="RSA"&&(!k.alg||k.alg==="RS256")&&(!k.use||k.use==="sig"));
 let jwk=entry&&entry.until>Date.now()?find(entry):undefined;
 if(!jwk){
  // New key IDs trigger a refresh instead of waiting for the old JWKS cache.
  const url=issuer+"/.well-known/jwks";
  let response;
  try {response=await fetch(url,{redirect:"follow",signal:AbortSignal.timeout(8000)});}
  catch {reject("jwks-fetch");throw Error("Signing keys unavailable");}
  if(response.url&&new URL(response.url).hostname!=="oidc.vercel.com"){reject("jwks-redirect");throw Error("Signing keys unavailable");}
  if(!response.ok){reject("jwks-http-"+response.status);throw Error("Signing keys unavailable");}
  let data;
  try {data=await response.json();}catch{reject("jwks-json");throw Error("Signing keys unavailable");}
  if(!Array.isArray(data.keys)||data.keys.length>100){reject("jwks-format");throw Error("Invalid signing keys");}
  entry={keys:data.keys,until:Date.now()+300000};jwksCache.set(issuer,entry);
  jwk=find(entry);
 }
 if(!jwk){reject("jwks-unknown-key");throw Error("Unknown signing key");}
 try{return await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);}
 catch{reject("jwks-import");throw Error("Invalid signing key");}
}
function reject(reason){console.warn("[visitor-analytics-auth]",reason);return false;}
async function authorized(request){
 let stage="decode";
 try{
  const value=request.headers.get("authorization")||"";
  if(!value.startsWith("Bearer ")||value.length>10000)return reject("missing-token");
  const parts=value.slice(7).split(".");
  if(parts.length!==3)return reject("token-format");
  const h=decodeJson(parts[0]),p=decodeJson(parts[1]),now=Math.floor(Date.now()/1000);
  if(h.alg!=="RS256"||typeof h.kid!=="string"||h.kid.length>128||h.crit!==undefined)return reject("header");
  if(!issuers.has(p.iss))return reject("issuer");
  if(p.aud!==audience)return reject("audience");
  if(p.sub!==subject)return reject("subject");
  if(p.owner_id!=="team_kaC6Bl6jIOpm4fgjNsF9lFVg")return reject("owner");
  if(p.project_id!=="prj_7xFZxWNuu6AkGjkzQat3SbjvGZyH")return reject("project");
  if(p.environment!=="production")return reject("environment");
  // nbf is optional under JWT NumericDate rules. If not issued, iat is the earliest valid time.
  const notBefore=p.nbf===undefined?p.iat:p.nbf;
  if(![p.iat,notBefore,p.exp].every(Number.isSafeInteger))return reject("time-format");
  if(p.exp<=now)return reject("expired");
  if(notBefore>now+30||p.iat>now+30)return reject("not-yet-valid");
  // Bound actual usable age rather than rejecting an otherwise valid provider token
  // with a longer declared expiry. Never accept beyond the provider expiry.
  if(p.exp<=p.iat||now-p.iat>3660)return reject("token-lifetime");
  stage="signing-key";
  const key=await signingKey(p.iss,h.kid);
  stage="signature";
  return await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,decodeSegment(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1])) || reject("signature");
 }catch{return reject(stage);}
}
const events=new Set(["page_view","phone","email","whatsapp","scroll50","scroll90","engaged30"]);
const devices=new Set(["mobile","desktop","tablet","unknown"]);
const sources=new Set(["direct","google","facebook","instagram","bing","youtube","other","internal"]);
const json=(value,status=200)=>Response.json(value,{status,headers:{"cache-control":"no-store"}});
const detailId=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const safeText=(value,max,pattern)=>typeof value==="string"&&value.length<=max&&pattern.test(value)?value:"";
const geo=value=>safeText(value,72,/^[\p{L}\p{M}\p{N} .,'’()\-]+$/u);
const model=value=>safeText(value,60,/^[A-Za-z0-9][A-Za-z0-9 ._+-]{0,59}$/);
const masked=value=>{
 if(typeof value!=="string")return "";
 if(/^\d{1,3}\.\d{1,3}\.\d{1,3}\.0\/24$/.test(value)&&value.split(".").slice(0,3).every(n=>Number(n)<=255))return value;
 if(/^[0-9a-f]{1,4}:[0-9a-f]{1,4}:[0-9a-f]{1,4}::\/48$/i.test(value))return value.toLowerCase();
 return "";
};
const browsers=new Set(["Samsung Internet","Edge","Opera","Firefox","Chrome","Safari","Unknown"]);
const systems=new Set(["Android","iOS/iPadOS","Windows","ChromeOS","macOS","Linux","Unknown"]);
const day=(offset=0)=>new Date(Date.now()+21600000-offset*86400000).toISOString().slice(0,10);
export default {async fetch(req,env){
 if(req.method!=="POST"||!await authorized(req))return json({error:"Unauthorized"},401);
 const route=new URL(req.url).pathname;
 try{
 const raw=await req.text();if(raw.length>2048)return json({error:"Invalid request"},413);
 const b=JSON.parse(raw);
 if(route==="/record"){
 if(!events.has(b.event)||typeof b.path!=="string"||b.path.length>180||!/^\/(?:[a-z0-9-]+\/?){0,4}$/i.test(b.path)||!devices.has(b.device)||!sources.has(b.source)||!/^[A-Z]{2}$/.test(b.country))return json({error:"Invalid event"},400);
 if(b.version===2){
  if(typeof b.pageId!=="string"||!detailId.test(b.pageId))return json({error:"Invalid page identifier"},400);
  if(b.event==="page_view"){
   // The insert trigger increments the existing aggregate exactly once.
   await env.DB.prepare("INSERT INTO visit_details(id,day,visited_at,path,country,region,city,masked_ip,device,device_model,browser,browser_version,os,source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING")
    .bind(b.pageId,day(),new Date().toISOString(),b.path,b.country,geo(b.region),geo(b.city),masked(b.maskedIp),b.device,model(b.model),browsers.has(b.browser)?b.browser:"Unknown",safeText(b.browserVersion,4,/^[0-9]+$/),systems.has(b.os)?b.os:"Unknown",b.source).run();
  }else{
   // Event is an enumerated column name; trigger increments only on first transition.
   await env.DB.prepare("UPDATE visit_details SET "+b.event+"=1 WHERE id=? AND path=? AND day>=? AND "+b.event+"=0").bind(b.pageId,b.path,day(1)).run();
  }
  return json({ok:true});
 }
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
 const result={ok:true,events:rows[0].results,days:rows[1].results,pages:rows[2].results,countries:rows[3].results,devices:rows[4].results,sources:rows[5].results};
 if(b.detail===true){
  const detailSince=since>day(29)?since:day(29);
  const [recent,browserRows,osRows,modelRows,cityRows]=await env.DB.batch([
   "SELECT visited_at,path,country,region,city,masked_ip,device,device_model,browser,browser_version,os,source,phone,email,whatsapp,scroll50,scroll90,engaged30 FROM visit_details WHERE day>=? ORDER BY day DESC,visited_at DESC LIMIT 100",
   "SELECT browser AS label,COUNT(*) AS total FROM visit_details WHERE day>=? GROUP BY browser ORDER BY total DESC LIMIT 15",
   "SELECT os AS label,COUNT(*) AS total FROM visit_details WHERE day>=? GROUP BY os ORDER BY total DESC LIMIT 15",
   "SELECT device_model AS label,COUNT(*) AS total FROM visit_details WHERE day>=? AND device_model<>'' GROUP BY device_model ORDER BY total DESC LIMIT 20",
   "SELECT city||', '||country AS label,COUNT(*) AS total FROM visit_details WHERE day>=? AND city<>'' GROUP BY city,country ORDER BY total DESC LIMIT 20"
  ].map(q=>env.DB.prepare(q).bind(detailSince)));
  Object.assign(result,{recent:recent.results,browsers:browserRows.results,systems:osRows.results,models:modelRows.results,cities:cityRows.results,detailRetentionDays:30,ispAvailable:false});
 }
 return json(result);
 }
 return json({error:"Not found"},404);
 }catch{return json({error:"Analytics unavailable"},503)}
 },async scheduled(_event,env){await env.DB.batch([env.DB.prepare("DELETE FROM visit_details WHERE day<?").bind(day(29)),env.DB.prepare("DELETE FROM daily_events WHERE day<?").bind(day(89))]);}};
