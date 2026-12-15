import {pathToFileURL} from "node:url";
const origin="https://app.landview.com.bd";
const shaPattern=/^[a-f0-9]{40}$/;
export function releaseMatches(response,body,sha){
 return response.status===200&&response.headers.get("x-landview-release")===sha&&
 body?.ready===true&&body.backend==="cloudflare-d1"&&body.editing===true;
}
export function adminRedirects(response){
 if(![302,303,307,308].includes(response.status))return false;
 try{const url=new URL(response.headers.get("location"),origin);return url.origin===origin&&url.pathname==="/login";}catch{return false;}
}
export async function verifyProduction(sha,{request=fetch,delay=ms=>new Promise(r=>setTimeout(r,ms)),attempts=24}={}){
 if(!shaPattern.test(sha))throw Error("Invalid expected release SHA");
 for(let i=0;i<attempts;i++){
  try{
   const options={redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(10000)};
   const health=await request(origin+"/api/d1/health",options);
   const body=await health.json();
   if(releaseMatches(health,body,sha)){
    const admin=await request(origin+"/admin",{...options,signal:AbortSignal.timeout(10000)});
    if(!adminRedirects(admin))throw Error("Admin sign-in gate failed");
    return;
   }
  }catch(e){
   if(e.message==="Admin sign-in gate failed")throw e;
  }
  if(i+1<attempts)await delay(10000);
 }
 throw Error("Exact production release and D1 editing health could not be verified");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 verifyProduction(process.argv[2]).then(()=>console.log("Exact production release verified")).catch(e=>{console.error(e.message);process.exitCode=1;});
