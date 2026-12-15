import { NextRequest, NextResponse } from "next/server";
import { managementData } from "@/lib/d1-management";
import { requireLocalSession, roleOf } from "@/lib/local-session";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store, max-age=0"}});
async function session(request:NextRequest){
 const user=await requireLocalSession(request);
 if(!user)return 401;
 if(!["admin","manager"].includes(roleOf(user)))return 403;
 return 200;
}
function failure(error:unknown){
 const message=error instanceof Error?error.message:"Proposal request failed.";
 return json({success:false,error:message},/session/i.test(message)?401:/permission|access required/i.test(message)?403:409);
}
export async function GET(request:NextRequest){
 try{
 const status=await session(request);if(status!==200)return json({success:false,error:"Management access required."},status);
 const proposalCode=request.nextUrl.searchParams.get("proposalId");if(!proposalCode||proposalCode.length>200)return json({success:false,error:"Proposal ID is required."},400);
 return json({success:true,data:await managementData("proposalPreview",{input:{proposalCode}})});
 }catch(error){return failure(error);}
}
export async function POST(request:NextRequest){
 if(request.headers.get("origin")!==request.nextUrl.origin)return json({success:false,error:"Invalid request origin."},403);
 try{
 const status=await session(request);if(status!==200)return json({success:false,error:"Management access required."},status);
 const input=await request.json();
 const proposalCode=typeof input.proposalId==="string"?input.proposalId.trim():"";
 if(!proposalCode||proposalCode.length>200)return json({success:false,error:"Proposal ID is required."},400);
 return json({success:true,data:await managementData("proposalConvert",{input:{proposalCode,expectedUpdatedAt:input.expectedUpdatedAt}})});
 }catch(error){return failure(error);}
}
