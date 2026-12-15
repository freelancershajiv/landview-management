// Cross-tab lock prevents two tabs from consuming the same rotating refresh token.
export async function withStaffSessionLock<T>(work:()=>Promise<T>):Promise<T>{
 return typeof navigator!=="undefined"&&navigator.locks?navigator.locks.request("landview-staff-session",work):work();
}
let pending:Promise<Response>|undefined;
export async function refreshBrowserSession():Promise<Response>{
 if(!pending){
  const request=withStaffSessionLock(()=>fetch("/api/session-refresh",{method:"GET",credentials:"same-origin",cache:"no-store"}));
  pending=request;
  void request.finally(()=>{if(pending===request)pending=undefined;}).catch(()=>undefined);
 }
 return (await pending).clone();
}
export async function signOutBrowserSession(){
 return withStaffSessionLock(async()=>{
  const response=await fetch("/api/d1",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"logout"})});
  const json=await response.json().catch(()=>null);
  if(!response.ok||!json?.success)throw Error(json?.error||"Could not sign out. Please retry.");
 });
}
