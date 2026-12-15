import {d1} from "@/lib/d1-server";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export async function GET(){
 const headers:Record<string,string>={"Cache-Control":"no-store","X-Robots-Tag":"noindex"};
 const commit=process.env.VERCEL_GIT_COMMIT_SHA;
 if(commit&&/^[a-f0-9]{40}$/.test(commit))headers["X-Landview-Release"]=commit;
 try{
  const s=await d1("status");
  if(!s?.ok||s.storage!=="cloudflare-d1")throw Error("Gateway offline");
  return Response.json({ready:true,backend:s.storage,editing:process.env.VERCEL_ENV==="production"&&s.mode==="live"},{headers});
 }catch{return Response.json({ready:false},{status:503,headers});}
}
