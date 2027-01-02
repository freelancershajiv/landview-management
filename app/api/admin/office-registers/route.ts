import {NextRequest,NextResponse} from "next/server";
import {requireLocalSession,roleOf} from "@/lib/local-session";
import {selectRows,insertRows,updateRows} from "@/lib/supabase-data";
import {mergeRolePermissions} from "@/lib/role-permissions";
import {changes} from "@/lib/office-register";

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
  if(req.method==="GET"){
    const [projects,rows]=await Promise.all([
      selectRows("projects",{select:"id,project_code,client_name_snapshot,project_name",order:"project_code:desc",limit:5001}),
      selectRows(table,{select:"*",order:"updated_at:desc",limit:5001})
    ]);
    if(projects.length>5000||rows.length>5000)return reply("Register exceeds the display limit.",503);
    return reply({projects,rows,edit:role==="admin"});
  }
  if(req.headers.get("origin")!=="https://app.landview.com.bd"||!req.headers.get("content-type")?.startsWith("application/json"))
    return reply("Invalid request origin.",403);
  const data=await req.json().catch(()=>null);
  if(!data||typeof data.code!=="string"||!/^LV-\d{3,10}$/.test(data.code))return reply("Select a valid File ID.",400);
  const project=(await selectRows("projects",{select:"id",filters:{project_code:data.code},limit:1}))[0];
  if(!project)return reply("File ID not found.",404);
  const conflict=()=>reply("Record changed. Close the form and refresh before editing.",409);
  const filters={project_id:project.id,id:data.id,updated_at:data.updated_at};
  if(data.id&&(typeof data.id!=="string"||typeof data.updated_at!=="string"||!data.updated_at))return conflict();
  const prior=data.id?(await selectRows(table,{filters,limit:1}))[0]:undefined;
  if(data.id&&!prior)return conflict();
  let values;
  try{values=changes(data,book,prior);}
  catch(e){return reply(e instanceof Error?e.message:"Invalid entry.",400);}
  if(prior){
    const rows=await updateRows(table,filters,values);
    return rows.length?reply({saved:true}):conflict();
  }
  if(typeof data.token!=="string"||!/^\w{8}(-\w{4}){3}-\w{12}$/.test(data.token))return reply("Invalid entry reference.",400);
  const reference=(book?"BK-":"DOC-")+data.token.replaceAll("-","").slice(0,16).toUpperCase();
  await insertRows(table,{...values,project_id:project.id,created_by_text:key,
    [book?"book_code":"register_code"]:reference});
  return reply({saved:true});
}
async function controller(req:NextRequest){
  try{return await handle(req);}
  catch{return reply("Could not confirm the register request. Refresh and check the list before retrying.",503);}
}
export {controller as GET,controller as POST};
