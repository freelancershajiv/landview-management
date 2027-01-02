import {duplicateKey,prepare,display,unpack,type Fields,type EntryEvent} from "@/lib/office-register";
import {deleteR2Object,storeRegisterEvidence,readSiteVisitMediaFromR2} from "@/lib/cloudflare-r2";
import {d1,sessionToken} from "@/lib/d1-server";
import {loadReceivableAuthority} from "@/lib/billing-receivable-authority";
import {snapshotReader} from "@/lib/cloudflare-invoice-preview";
import {documentPage,documentTable} from "@/lib/document-a4";
import {verification,printable} from "@/lib/d1-documents";

function slip(project:Fields,row:Fields,book:boolean,event?:EntryEvent){
  const hand=event?.action==="handover",v=event?.values||row;
  const title=hand?(book?"Design Book Delivery Challan":"Document Return Receipt"):(book?"Design Book Printing Order":"Document Receiving Receipt");
  const code=row.book_code||row.register_code;
  const ref=code+(event?" / "+event.id.slice(0,8).toUpperCase():"");
  const path="/api/admin/office-registers?"+new URLSearchParams({kind:book?"books":"documents",id:row.id,print:event?.id||"original"});
  const details=book?[v.revision,v.paper,v.sheets&&v.sheets+" sheets",v.binding].filter(Boolean).join(" · "):[v.document_form,v.document_type,v.number,v.issued].filter(Boolean).join(" · ");
  const body=documentTable(hand?"Handed over":book?"Printing instructions":"Received from client",[
    {label:"Description",width:42},{label:"Details",width:43},{label:book?"Sets":"Quantity",width:15,align:"center"}
  ],[[v.book_type||v.document_name,details||"—",String(event?.amount||v.copies||v.quantity)]]);
  return printable(title,documentPage({title,ref,page:"Office register",subtitle:project.project_code,qrSrc:verification(path),
    fields:[["File ID",project.project_code],["Date",event?.date||v.sent_to_print_date||v.received_date||"—"],
      ["Client",project.client_name_snapshot||"—"],["Project",project.project_name||"—"],
      [hand?"Recipient":book?"Printer":"Submitted by",(hand?event?.recipient:book?v.printer_name:v.submitted)||"—"],
      [hand?"Released by":book?"Engineer":"Received by",(hand?event?.staff:book?v.engineer:v.received_by)||"—"],
      ...(!hand&&book?[["Expected delivery",v.expected||"—"] as const]:[])],
    bodyHtml:body+'<p style="margin-top:12mm">'+(hand?'I acknowledge receipt of the items listed above.':book?'Please print the specified revision and quantity.':'LAND VIEW acknowledges receipt of the items listed above.')+'</p><div style="display:flex;justify-content:space-between;margin-top:32mm"><span style="border-top:1px solid">LAND VIEW signature</span><span style="border-top:1px solid">'+(hand?'Recipient':book?'Printer':'Depositor')+' signature</span></div>'}));
}
async function bookStatuses(actor:string):Promise<Map<string,string>|null>{
  try{
    const token=process.env.LANDVIEW_NOTIFY_ADMIN_KEY;
    if(!token)return null;
    const res=await fetch("https://landview-notifications.landview-management.workers.dev/admin",{
      method:"POST",headers:{"Content-Type":"application/json",authorization:"Bearer "+token},
      body:JSON.stringify({action:"bookStatuses",actor}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)});
    const j=await res.json();
    if(!j.success||!Array.isArray(j.data.items))return null;
    return new Map(j.data.items.map((r:Fields)=>[r.reference,r.status] as [string,string]));
  }catch{return null;}
}
async function queueBook(code:string,book:string,actor:string,retry=false){
  try{
    const secret=process.env.LANDVIEW_NOTIFY_ADMIN_KEY;
    if(!secret)throw Error();
    const response=await fetch("https://landview-notifications.landview-management.workers.dev/admin",{
      method:"POST",headers:{"Content-Type":"application/json",authorization:"Bearer "+secret},
      body:JSON.stringify({action:"bookReady",projectCode:code,book,actor,retry,confirmed:true}),
      signal:AbortSignal.timeout(16000),cache:"no-store",redirect:"error"});
    const result=await response.json();
    return result.success?(result.data.queued?"WhatsApp queued.":"Already queued or sent."):result.error||"Check WhatsApp settings.";
  }catch{return "WhatsApp queue unconfirmed. Use Retry notification.";}
}
import {NextRequest,NextResponse} from "next/server";
import {requireLocalSession,roleOf} from "@/lib/local-session";
import {selectRows,insertRows,updateRows} from "@/lib/supabase-data";
import {mergeRolePermissions} from "@/lib/role-permissions";

function reply(data:unknown,status=200){
  return NextResponse.json(status===200?{success:true,data}:{success:false,error:data},
    {status,headers:{"Cache-Control":"private, no-store"}});
}
async function handle(req:NextRequest){
  const kind=req.nextUrl.searchParams.get("kind");
  if(kind!=="books"&&kind!=="documents")return reply("Unknown register.",400);
  const book=kind==="books",table=book?"design_book_register":"client_document_register";
  const user=await requireLocalSession(req);
  if(!user)return reply("Sign in again.",401);
  const role=roleOf(user);
  const key=String(user.userId||user.User_ID||user.username||user.Username||"");
  if(role!=="admin"){
    if(role!=="manager"||!key||req.method!=="GET")return reply("Access denied.",403);
    const overrides:Record<string,boolean>={};
    for(const r of await selectRows("app_permissions",{filters:{user_key:key},select:"permission,status",order:"created_at:asc",limit:5000}))
      overrides[r.permission]=String(r.status).toLowerCase()==="active";
    const rights=mergeRolePermissions("manager",overrides);
    if(!rights["projects.view"]||!rights["documents.view"])return reply("Access denied.",403);
  }
  const params=req.nextUrl.searchParams;
  if(req.method==="GET"){
    const id=params.get("id");
    if(id){
      const row=(await selectRows(table,{filters:{id},limit:1}))[0] as Fields;
      if(!row)return reply("Record not found.",404);
      const meta=unpack(row,book);
      const file=params.get("file");
      if(file){
        const path=meta.history.find(e=>e.id===file)?.file;
        if(!path?.startsWith("office-registers/"+id+"/"))return reply("Evidence unavailable.",404);
        const media=await readSiteVisitMediaFromR2("r2:"+path);
        return new NextResponse(new Uint8Array(media.bytes),{headers:{"Content-Type":"application/octet-stream","Content-Disposition":'attachment; filename="evidence.'+path.split(".").pop()+'"',"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
      }
      const ref=params.get("print");
      let event=ref==="original"?meta.history[0]:meta.history.find(e=>e.id===ref);
      const original=meta.history[0]?.values||row;
      if(ref==="legacy"&&(!meta.history.length||meta.history[0].action==="Previous record")&&
        (book?original.delivery_status==="Delivered":original.return_status==="Returned")){
        event={id:"legacy",actor:"",at:"",action:"handover",values:original,reason:"",
          date:original.delivered_date||original.returned_date||"—",recipient:original.delivered_to||original.returned_to||"—",
          amount:Number(original.copies||original.quantity),staff:original.delivered_by||"—"};
      }
      if(ref!=="original"&&(!event||!["add","reprint","Previous record","handover","correct"].includes(event.action)))return reply("Slip unavailable.",404);
      const project=(await selectRows("projects",{filters:{id:row.project_id},select:"project_code,client_name_snapshot,project_name",limit:1}))[0];
      if(!project)return reply("Project unavailable.",404);
      if(event?.action==="correct"&&book&&event.values.status==="Delivered"){
        const v=event.values;
        const last=meta.history.slice(0,meta.history.indexOf(event)).filter(e=>e.action==="handover").at(-1);
        event={...event,action:"handover",amount:last?.amount||Number(v.copies),recipient:v.delivered_to,staff:v.delivered_by,date:v.delivered_date};
      }
      return slip(project,row,book,event);
    }
    const [projects,rows]=await Promise.all([
      selectRows("projects",{select:"id,project_code,client_name_snapshot,project_name",order:"project_code:desc",limit:5001}),
      selectRows(table,{select:"*",order:"updated_at:desc",limit:5001})
    ]);
    if(projects.length>5000||rows.length>5000)return reply("Register exceeds the display limit.",503);
    const records=rows.map(r=>display(r,book));
    const statuses=book&&records.some(r=>r.meta.noticeVersion===1&&r.meta.language)?await bookStatuses(key):null;
    const mapped=records.map((r,i)=>({...r,wa:!book?"":r.meta.noticeVersion!==1?"Excluded":!r.meta.language?"Not ready":
      statuses?statuses.get(rows[i].book_code)||"Not queued":"Unavailable"}));
    return reply({projects,rows:mapped,edit:role==="admin",actor:String(user.name||user.Name||key)});
  }
  if(req.headers.get("origin")!=="https://app.landview.com.bd"||!key)return reply("Invalid origin or account.",403);
  const type=req.headers.get("content-type")||"";
  const form=type.startsWith("multipart/form-data")?await req.formData():null;
  const data=form?Object.fromEntries(form):type.startsWith("application/json")?await req.json().catch(()=>null):null;
  if(!data||typeof data.code!=="string"||!/^LV-\d{3,10}$/.test(data.code))return reply("Select a valid File ID.",400);
  const project=(await selectRows("projects",{select:"id",filters:{project_code:data.code},limit:1}))[0];
  if(!project)return reply("File ID not found.",404);
  const conflict=()=>reply("Record changed. Refresh before editing.",409);
  const filters={project_id:project.id,id:data.id,updated_at:data.updated_at};
  if(data.id&&(typeof data.id!=="string"||typeof data.updated_at!=="string"||!data.updated_at))return conflict();
  const prior=data.id?(await selectRows(table,{filters,limit:1}))[0]:undefined;
  if(data.id&&!prior)return conflict();
  if(prior&&book&&data.action==="notify"&&prior.delivery_status==="Ready for Delivery"){
    const meta=unpack(prior,true);
    if(meta.noticeVersion!==1||meta.out!==0||!meta.language)return reply("Notifications are disabled for this entry.",409);
    return reply({message:await queueBook(data.code,prior.book_code,key,true)});
  }
  if(book&&prior&&data.action==="handover"){
    const token=sessionToken(req);
    if(!token)return reply("Session expired.",401);
    const source=await d1("snapshot",{accessToken:token});
    const authority=await loadReceivableAuthority({},snapshotReader(source));
    const balance=authority.projects.get(project.id);
    const review=authority.bills.some(b=>b.projectId===project.id&&b.settled&&b.allocated+0.01<b.effectiveAmount);
    const empty=!balance&&[source.bills,source.invoices,source.payments,source.billing_adjustments,source.billing_writeoff_log,source.payment_invoice_allocations]
      .every(rows=>Array.isArray(rows)&&!rows.some(r=>r.project_id===project.id));
    if(!authority.complete||!source.projects.some((p:Fields)=>p.id===project.id)||review||(!empty&&(!balance||!Number.isFinite(balance.totalDue))))
      return reply("Billing clearance unavailable. Review the project in Invoice Center before handover.",409);
    if(balance&&balance.totalDue>0.009)return reply("Delivery blocked. Outstanding balance BDT "+balance.totalDue.toFixed(2)+".",409);
  }
  if(prior){
    let file:string|undefined;
    if(data.action==="attach"){
      if(!(data.file instanceof File)||data.file.size>3500000)return reply("Choose a PDF, JPG or PNG up to 3.5 MB.",400);
      try{file=await storeRegisterEvidence(prior.id,Buffer.from(await data.file.arrayBuffer()));}
      catch{return reply("Upload failed. Check file format and R2 availability.",400);}
    }
    let values;
    try{values=prepare(data,book,key,prior,file);}
    catch(e){if(file)await deleteR2Object(file);return reply(e instanceof Error?e.message:"Invalid entry.",400);}
    const updated=await updateRows(table,filters,values);
    if(!updated.length){if(file)await deleteR2Object(file);return conflict();}
    const message=data.action==="ready"?(unpack(prior,true).noticeVersion===1?await queueBook(data.code,prior.book_code,key):"Existing entry. WhatsApp disabled."):"";
    return reply({message:"Record saved. "+message});
  }
  if(typeof data.token!=="string"||!/^\w{8}(-\w{4}){3}-\w{12}$/.test(data.token))return reply("Invalid entry reference.",400);
  if(data.action==="reprint"&&(!book||typeof data.source!=="string"||!(await selectRows(table,{filters:{project_id:project.id,book_code:data.source},limit:1})).length))
    return reply("Original book not found.",400);
  const items=book?[{}]:data.items;
  if(!Array.isArray(items)||items.length<1||items.length>20)return reply("Add 1–20 documents.",400);
  const reference=(book?"BK-":"DOC-")+data.code+"-"+data.token.replaceAll("-","").slice(0,12).toUpperCase();
  let batch;
  try{
    batch=items.map((item,i)=>({...prepare({...data,...item,action:data.action},book,key),project_id:project.id,created_by_text:key,
      [book?"book_code":"register_code"]:reference+(book?"":"-"+(i+1))}));
  }catch(e){return reply(e instanceof Error?e.message:"Invalid entry.",400);}
  if(data.action==="add"&&data.confirmDuplicate!=="yes"){
    const existing=await selectRows(table,{filters:{project_id:project.id},limit:5001});
    if(existing.length>5000)return reply("Too many records for duplicate check.",409);
    const seen=new Set(existing.map(r=>duplicateKey({...r,...unpack(r,book).details},book)));
    for(const item of items){
      const k=duplicateKey({...data,...item},book);
      if(seen.has(k))return reply("Possible duplicate. Check existing entries, then confirm only if this is a separate item.",409);
      seen.add(k);
    }
  }
  await insertRows(table,batch);
  return reply({message:"Saved "+batch.length+" record(s) · "+reference});
}
async function controller(req:NextRequest){
  try{return await handle(req);}
  catch{return reply("Could not confirm the request. Refresh and check the register before retrying.",503);}
}
export {controller as GET,controller as POST};
