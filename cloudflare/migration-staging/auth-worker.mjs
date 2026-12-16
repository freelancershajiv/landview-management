// Isolated preview auth service. Never bind the business database here.
import { compare, hash as hashPassword } from "./vendor/bcrypt.mjs";
const DUMMY_HASH="$2y$10$yN9ABgevatwEm/UElVkxC.FGe57LkqGbZzhN38.zr1FV65VpSQTwG";
const ACCESS_TTL=900, REFRESH_TTL=400*24*60*60, WINDOW=900, ACCOUNT_LIMIT=8, GLOBAL_LIMIT=120;
const encoder=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
const unhex=s=>Uint8Array.from(s.match(/../g),v=>parseInt(v,16));
const hash=async v=>hex(await crypto.subtle.digest("SHA-256",encoder.encode(v)));
const token=prefix=>prefix+hex(crypto.getRandomValues(new Uint8Array(32)));
const validToken=(v,prefix)=>typeof v==="string"&&v.startsWith(prefix)&&/^[a-f0-9]{64}$/.test(v.slice(prefix.length));
const normalize=v=>typeof v==="string"?v.trim().toLowerCase():"";
function respond(status,data,error){
 return new Response(JSON.stringify(status===200?{success:true,data}:{success:false,error}),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}});
}
export async function verifyService(request,body,env,now=Math.floor(Date.now()/1000)){
 const key=env.AUTH_PREVIEW_SERVICE_KEY,stamp=request.headers.get("x-landview-auth-time")||"",signature=request.headers.get("x-landview-auth-signature")||"",nonce=request.headers.get("x-landview-auth-nonce")||"";
 if(typeof key!=="string"||!/^[a-f0-9]{64}$/.test(key)||!/^\d{10}$/.test(stamp)||!/^[a-f0-9]{64}$/.test(signature)||!/^[a-f0-9]{32}$/.test(nonce)||Math.abs(now-Number(stamp))>45)return false;
 const k=await crypto.subtle.importKey("raw",unhex(key),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
 return crypto.subtle.verify("HMAC",k,unhex(signature),encoder.encode("landview-auth-preview:v2\n"+stamp+"\n"+nonce+"\nPOST\n/auth\n"+await hash(body)));
}
function publicIdentity(row){
 return {userId:row.user_key,username:row.normalized_username,role:row.role,name:row.full_name,employeeId:row.employee_code||"",mustChangePassword:row.must_change_password===1};
}
const enabled=(row)=>row&&row.active===1&&row.confirmed===1;
const sessionUser=(row)=>enabled(row)&&row.must_change_password===0;
async function throttle(db,key,now,limit){
 const bucket=await hash(key);
 const row=await db.prepare(
 "INSERT INTO auth_login_throttle(bucket_hash,failed_attempts,window_started_at,locked_until) VALUES(?,1,?,NULL) ON CONFLICT(bucket_hash) DO UPDATE SET failed_attempts=CASE WHEN window_started_at<=? THEN 1 ELSE failed_attempts+1 END,window_started_at=CASE WHEN window_started_at<=? THEN excluded.window_started_at ELSE window_started_at END WHERE window_started_at<=? OR failed_attempts<? RETURNING failed_attempts"
 ).bind(bucket,now,now-WINDOW,now-WINDOW,now-WINDOW,limit).first();
 return !!row;
}
async function createSession(db,row,now){
 const access=token("lvca_"),refresh=token("lvcr_"),id=crypto.randomUUID();
 const [accessHash,refreshHash]=await Promise.all([hash(access),hash(refresh)]);
 // Recheck active and password-change status inside the insert.
 const session=await db.prepare("INSERT INTO auth_sessions(id,user_key,access_token_hash,refresh_token_hash,credential_version,created_at,expires_at,refresh_expires_at) SELECT ?,user_key,?,?,credential_version,?,?,? FROM auth_credentials WHERE user_key=? AND credential_version=? AND active=1 AND confirmed=1 AND must_change_password=0 RETURNING id").bind(id,accessHash,refreshHash,now,now+ACCESS_TTL,now+REFRESH_TTL,row.user_key,row.credential_version).first();
 if(!session)return respond(401,null,"Invalid credentials or account unavailable.");
 return respond(200,{accessToken:access,refreshToken:refresh,expiresIn:ACCESS_TTL,refreshExpiresIn:REFRESH_TTL,user:publicIdentity(row),backend:"cloudflare-auth-staging"});
}
export async function authAction(input,db,now=Math.floor(Date.now()/1000)){
 if(!input||typeof input!=="object"||Array.isArray(input))return respond(400,null,"Invalid request.");
 if(input.action==="health"){
  const row=await db.prepare("SELECT COUNT(*) n,SUM(CASE WHEN active=1 AND confirmed=1 THEN 1 ELSE 0 END) active FROM auth_credentials").bind().first();
  // Exercise the deployed bcrypt implementation without touching any account.
  const bcryptRejects=!(await compare("landview-health-invalid-fixture",DUMMY_HASH));
  const ready=row?.n===7&&row?.active===7&&bcryptRejects;
  return ready?respond(200,{ready:true,backend:"cloudflare-auth-staging"}):respond(503,null,"Authentication datastore check failed.");
 }
 if(input.action==="signIn"){
  const username=normalize(input.userId),password=input.password;
  if(!username||username.length>128||typeof password!=="string"||!password||encoder.encode(password).length>72)return respond(400,null,"Invalid credentials.");
  if(!await throttle(db,"global",now,GLOBAL_LIMIT)||!await throttle(db,"login:"+username,now,ACCOUNT_LIMIT))return respond(429,null,"Too many sign-in attempts. Try again later.");
  const row=await db.prepare("SELECT user_key,normalized_username,password_hash,role,full_name,employee_code,active,confirmed,must_change_password,credential_version FROM auth_credentials WHERE normalized_username=?").bind(username).first();
  const valid=await compare(password,row?.password_hash||DUMMY_HASH);
  if(!valid||!enabled(row))return respond(401,null,"Invalid credentials or account unavailable.");
  if(row.must_change_password===1)return row.role==="employee"?respond(403,null,"Contact your administrator to reset your password."):respond(409,null,"Password change required.");
  return createSession(db,row,now);
 }
 if(input.action==="changePassword"){
  const username=normalize(input.userId),password=input.password,next=input.newPassword;
  if(!username||username.length>128||typeof password!=="string"||!password||encoder.encode(password).length>72||typeof next!=="string"||Array.from(next).length<12||encoder.encode(next).length>72||!next.trim()||next===password)return respond(400,null,"New password must be different and contain at least 12 characters (maximum 72 UTF-8 bytes).");
  if(!await throttle(db,"global",now,GLOBAL_LIMIT)||!await throttle(db,"login:"+username,now,ACCOUNT_LIMIT))return respond(429,null,"Too many attempts. Try again later.");
  const row=await db.prepare("SELECT user_key,password_hash,role,active,confirmed,credential_version FROM auth_credentials WHERE normalized_username=?").bind(username).first();
  const valid=await compare(password,row?.password_hash||DUMMY_HASH);
  if(!valid||!enabled(row))return respond(401,null,"Invalid credentials or account unavailable.");
  if(row.role==="employee")return respond(403,null,"Employee passwords are managed by the administrator.");
  const nextHash=await hashPassword(next,10);
  // The credential version invalidates every existing session immediately.
  // Atomic compare-and-swap prevents two concurrent changes from overwriting each other.
  const updated=await db.prepare("UPDATE auth_credentials SET password_hash=?,must_change_password=0,credential_version=credential_version+1 WHERE user_key=? AND credential_version=? AND active=1 AND confirmed=1 AND role<>'employee' RETURNING user_key").bind(nextHash,row.user_key,row.credential_version).first();
  if(!updated)return respond(409,null,"Account changed concurrently. Sign in again.");
  return respond(200,{passwordChanged:true,signInRequired:true});
 }
 if(input.action==="getUser"){
  if(!validToken(input.accessToken,"lvca_"))return respond(401,null,"Invalid session.");
  const row=await db.prepare("SELECT c.user_key,c.normalized_username,c.role,c.full_name,c.employee_code,c.active,c.confirmed,c.must_change_password FROM auth_sessions s JOIN auth_credentials c ON c.user_key=s.user_key WHERE s.access_token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND s.credential_version=c.credential_version").bind(await hash(input.accessToken),now).first();
  if(!sessionUser(row))return respond(401,null,"Invalid session.");
  return respond(200,{authenticated:true,user:publicIdentity(row)});
 }
 if(input.action==="refresh"){
  if(!validToken(input.refreshToken,"lvcr_"))return respond(401,null,"Invalid session.");
  const oldHash=await hash(input.refreshToken),access=token("lvca_"),refresh=token("lvcr_");
  const [accessHash,refreshHash]=await Promise.all([hash(access),hash(refresh)]);
  // Atomic compare-and-swap: only one concurrent request can rotate this token.
  const row=await db.prepare("UPDATE auth_sessions SET access_token_hash=?,refresh_token_hash=?,expires_at=?,refresh_expires_at=? WHERE refresh_token_hash=? AND revoked_at IS NULL AND refresh_expires_at>? AND EXISTS(SELECT 1 FROM auth_credentials c WHERE c.user_key=auth_sessions.user_key AND c.credential_version=auth_sessions.credential_version AND c.active=1 AND c.confirmed=1 AND c.must_change_password=0) RETURNING user_key,expires_at,credential_version").bind(accessHash,refreshHash,now+ACCESS_TTL,now+REFRESH_TTL,oldHash,now).first();
  if(!row)return respond(401,null,"Invalid session.");
  const user=await db.prepare("SELECT user_key,normalized_username,role,full_name,employee_code,active,confirmed,must_change_password FROM auth_credentials WHERE user_key=? AND credential_version=?").bind(row.user_key,row.credential_version).first();
  if(!sessionUser(user))return respond(401,null,"Invalid session.");
  return respond(200,{accessToken:access,refreshToken:refresh,expiresIn:row.expires_at-now,refreshExpiresIn:REFRESH_TTL,user:publicIdentity(user),backend:"cloudflare-auth-staging"});
 }
 if(input.action==="logout"){
  const value=validToken(input.refreshToken,"lvcr_")?input.refreshToken:validToken(input.accessToken,"lvca_")?input.accessToken:null;
  if(value)await db.prepare("UPDATE auth_sessions SET revoked_at=? WHERE "+(value.startsWith("lvcr_")?"refresh_token_hash":"access_token_hash")+"=? AND revoked_at IS NULL").bind(now,await hash(value)).run();
  return respond(200,{loggedOut:true});
 }
 return respond(400,null,"Unsupported authentication action.");
}
export async function handleRequest(request,env){
 const url=new URL(request.url);
 if(request.method!=="POST"||url.pathname!=="/auth"||url.search)return respond(404,null,"Not found.");
 if(env.ENABLE_AUTH_PREVIEW!=="true")return respond(503,null,"Authentication preview disabled.");
 try{
  const length=request.headers.get("content-length");
  if(length&&Number(length)>8192)return respond(413,null,"Request too large.");
  const reader=request.body?.getReader();if(!reader)return respond(400,null,"Invalid request.");
  const chunks=[];let bytes=0;
  while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>8192){await reader.cancel();return respond(413,null,"Request too large.");}chunks.push(part.value);}
  const raw=new Uint8Array(bytes);let offset=0;for(const part of chunks){raw.set(part,offset);offset+=part.byteLength;}const body=new TextDecoder("utf-8",{fatal:true}).decode(raw);
  if(!await verifyService(request,body,env))return respond(401,null,"Unauthorized.");
  let input;
  try{input=JSON.parse(body);}catch{return respond(400,null,"Invalid request.");}
  // Reject replayed service requests atomically, including concurrent duplicates.
  const nonce=request.headers.get("x-landview-auth-nonce"),now=Math.floor(Date.now()/1000);
  const used=await env.AUTH_DB.prepare("INSERT INTO auth_request_nonces(nonce,expires_at) VALUES(?,?) ON CONFLICT(nonce) DO NOTHING RETURNING nonce").bind(nonce,now+100).first();
  if(!used)return respond(401,null,"Unauthorized.");
  await env.AUTH_DB.prepare("DELETE FROM auth_request_nonces WHERE nonce IN (SELECT nonce FROM auth_request_nonces WHERE expires_at<=? LIMIT 100)").bind(now).run();
  if(env.ENABLE_AUTH_LOGIN!=="true"&&!["health","getUser"].includes(input?.action))return respond(503,null,"Login preview not enabled.");
  if(input?.action==="changePassword"&&env.ENABLE_AUTH_PASSWORD_CHANGES!=="true")return respond(503,null,"Password changes disabled until cutover.");
  if(input?.action==="billingStatus"){
   if(!env.BILLING)return respond(503,null,"Billing service unavailable.");
   return respond(200,await env.BILLING.status());
  }
  if(input?.action==="receiptVerification"){if(!env.BILLING)return respond(503,null,"Billing service unavailable.");try{return respond(200,await env.BILLING.receiptVerification({token:input.token}));}catch{return respond(503,null,"Receipt unavailable.");}}
  if(["billingOptions","billingQuote","billingSubmit","reliefOptions","reliefQuote","reliefSubmit","billSubmit","billingDocument"].includes(input?.action)){
   if(!env.BILLING)return respond(503,null,"Billing service unavailable.");
   const auth=await authAction({action:"getUser",accessToken:input.accessToken},env.AUTH_DB,now);
   if(auth.status!==200)return respond(401,null,"Invalid session.");
   const verified=await auth.json(),actor=verified.data?.user;
   if(actor?.role!=="admin")return respond(403,null,"Administrator required.");
   try{
    const data=input.action==="billingOptions"?await env.BILLING.options(actor):input.action==="billingQuote"?await env.BILLING.quote(input.payment,actor):input.action==="billingSubmit"?await env.BILLING.submit(input.payment,actor):input.action==="reliefOptions"?await env.BILLING.reliefOptions(input.payment,actor):input.action==="reliefQuote"?await env.BILLING.reliefQuote(input.payment,actor):input.action==="reliefSubmit"?await env.BILLING.reliefSubmit(input.payment,actor):input.action==="billSubmit"?await env.BILLING.billSubmit(input.payment,actor):await env.BILLING.document(input.payment,actor);
    return respond(200,data);
   }catch{return respond(409,null,"Billing transaction could not be verified. Refresh balances and check payment details.");}
  }
  return await authAction(input,env.AUTH_DB,now);
 }catch{return respond(503,null,"Authentication service temporarily unavailable.");}
}
export default {fetch:handleRequest};

export { throttle, hash as tokenHash, token as newToken };
