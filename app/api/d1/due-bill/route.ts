import {NextRequest,NextResponse} from "next/server";
import {headers,requireReader,unavailable} from "@/lib/d1-documents";
import {d1} from "@/lib/d1-server";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const origin="https://app.landview.com.bd";
const invalid=(message:string,status:number)=>new NextResponse(message,{status,headers});

// The user's click submits a native, same-origin form. GET requests (including
// prefetches, crawlers and print refreshes) can never issue a Due Bill.
export async function POST(request:NextRequest){
 if(process.env.VERCEL_ENV!=="production"||request.headers.get("host")!=="app.landview.com.bd"||request.headers.get("origin")!==origin)
  return invalid("Invalid request origin.",403);
 if(request.headers.get("content-type")?.split(";")[0].trim()!=="application/x-www-form-urlencoded")
  return invalid("Invalid Due Bill request.",400);
 try{
  const accessToken=await requireReader(request);
  const body=await request.text();
  if(body.length>128)return invalid("Invalid Due Bill request.",400);
  const form=new URLSearchParams(body);
  const project=form.get("project");
  if(!project||!/^LV-\d{1,10}$/.test(project)||Array.from(form).length!==1)
   return invalid("Invalid project.",400);
  // The unchanged ledger applies admin/write permissions, reconciliation and
  // idempotent issue/reopen logic; no new financial posting path is introduced.
  const doc=await d1("dueBillIssue",{accessToken,payment:{project}});
  if(doc?.projectCode!==project||typeof doc.id!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(doc.id))
   throw Error("Due Bill unavailable.");
  // 303 guarantees printing, refresh and browser history use a read-only GET.
  const target=new URL("/api/d1/statement",origin);
  target.search=new URLSearchParams({due:"1",project,id:doc.id}).toString();
  return NextResponse.redirect(target,{status:303,headers});
 }catch(e){return unavailable(e);}
}
