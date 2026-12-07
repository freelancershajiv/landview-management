// Service-token authenticated. No pairing QR, phone number or credential values in diagnostics.
const respond=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
function secretKey(){const modern=Deno.env.get("SUPABASE_SECRET_KEYS");if(modern){try{const k=JSON.parse(modern);if(k?.default)return String(k.default);}catch{}}const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");if(!key)throw Error("Server configuration unavailable");return key;}
async function db(path:string,init:RequestInit={}){
 const key=secretKey(),headers=new Headers(init.headers);headers.set("apikey",key);headers.set("content-type","application/json");if(key.split(".").length===3)headers.set("authorization","Bearer "+key);
 const r=await fetch(Deno.env.get("SUPABASE_URL")+"/rest/v1/"+path,{...init,headers,signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error("Session database operation failed");return r.json();
}
// Share only currently running token lookups within this isolate. Never cache
// authorization decisions after completion: sequential requests recheck revocation.
const tokenChecks = new Map<string, Promise<boolean>>();
async function verifyTokenHash(hash: string): Promise<boolean> {
  const existing = tokenChecks.get(hash);
  if (existing) return existing;
  const pending = (async () => {
    const rows = await db(`whatsapp_bot_tokens?select=enabled&token_hash=eq.${encodeURIComponent(hash)}&enabled=eq.true&limit=1`, { method: "GET", signal: AbortSignal.timeout(15000) });
    return Array.isArray(rows) && rows.length === 1 && rows[0]?.enabled === true;
  })();
  // Bound the number of concurrent distinct hashes kept in memory; never skip verification.
  if (tokenChecks.size >= 64) return pending;
  tokenChecks.set(hash, pending);
  try { return await pending; }
  finally { if (tokenChecks.get(hash) === pending) tokenChecks.delete(hash); }
}

Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return respond({success:false,error:"Method not allowed"},405);
 try{
  const token=String(req.headers.get("x-land-view-bot-token")||"").trim();if(!token||token.length>512)return respond({success:false,error:"Unauthorized"},401);
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
  const hash=Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,"0")).join("");
  // Roll out only after the service-only RPC migration and privilege tests pass.
  // Never automatically replay a write via the legacy path on RPC failure.
  const i=await req.json().catch(()=>null);
  const action=String(i?.action||"");
  const sessionActions=["acquire","heartbeat","release","authGet","authSet","authSetMany","authDelete","authReset","diagnostics","authGetMany","authDeleteMany"];
  const candidateSession=action==="diagnostics"?null:String(i?.sessionId||"");
  const candidateOwner=action==="diagnostics"?null:String(i?.ownerId||"");
  const validSession=action==="diagnostics"||(/^[A-Za-z0-9_-]{1,160}$/.test(candidateSession||"")&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidateOwner||""));
  if(Deno.env.get("WHATSAPP_AUTHORIZED_SESSION_RPC_V1")==="true"&&sessionActions.includes(action)&&validSession){
    const result=await db("rpc/landview_whatsapp_authorized_session_v1",{method:"POST",body:JSON.stringify({p_token_hash:hash,p_action:action,p_session:candidateSession,p_owner:candidateOwner,p_payload:i.payload||{}})});
    if(result?.authorized===false)return respond({success:false,error:"Unauthorized"},401);
    if(result?.authorized!==true||!("data" in result))throw Error("Invalid session operation response");
    return respond({success:true,data:result.data});
  }
  if(!await verifyTokenHash(hash))return respond({success:false,error:"Unauthorized"},401);
  if(!i)throw Error("Invalid request body");
  if(action==="conversationSettings"){const operation=String(i.operation||"");if(!["get","update"].includes(operation))return respond({success:false,error:"Unsupported conversation operation"},400);return respond({success:true,data:await db("rpc/landview_whatsapp_conversation_settings",{method:"POST",body:JSON.stringify({p_action:operation,p_input:i.payload||{}})})});}
  if(action==="dashboard")return respond({success:true,data:await db("rpc/landview_whatsapp_dashboard_summary",{method:"POST",body:"{}"})});
  if(action==="inbox"){const sub=String(i.operation||"");if(!["status","settings","manualReply","markRead"].includes(sub))return respond({success:false,error:"Unsupported inbox operation"},400);return respond({success:true,data:await db("rpc/landview_whatsapp_inbox_control",{method:"POST",body:JSON.stringify({p_action:sub,p_input:i.payload||{}})})});}
  if(!["acquire","heartbeat","release","authGet","authSet","authSetMany","authDelete","authReset","diagnostics"].includes(action))return respond({success:false,error:"Unsupported action"},400);
  const session=action==="diagnostics"?null:String(i.sessionId||"");const owner=action==="diagnostics"?null:String(i.ownerId||"");
  if(action!=="diagnostics"&&(!/^[A-Za-z0-9_-]{1,160}$/.test(session||"")||!/^[0-9a-f-]{36}$/i.test(owner||"")))return respond({success:false,error:"Invalid ownership request"},400);
  const data=await db("rpc/landview_whatsapp_session_control",{method:"POST",body:JSON.stringify({p_action:action,p_session:session,p_owner:owner,p_payload:i.payload||{}})});
  return respond({success:true,data});
 }catch{return respond({success:false,error:"Session control unavailable"},503);}
});