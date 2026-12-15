import {NextRequest,NextResponse} from "next/server";
import {requireLocalSession,roleOf} from "@/lib/local-session";
import {selectRows,updateRows,insertRows} from "@/lib/supabase-data";
import {mergeRolePermissions} from "@/lib/role-permissions";
import {projectChanges,settingsFields} from "@/lib/project-register";
export const dynamic="force-dynamic";
const reply=(data:unknown,status=200)=>NextResponse.json(status===200?{success:true,data}:{success:false,error:data},{status,headers:{"Cache-Control":"private, no-store"}});
const base="project_code,project_name,client_name_snapshot,phone_number_snapshot,project_type,project_category,location,project_area_text,number_of_stories_text,drive_folder_id,drive_folder_url,lifecycle_phase,updated_at";
const detail=[...new Set([...base.split(","),...settingsFields.map(x=>x[0]),"id","design_stage_status","approval_stage_status","supervision_stage_status","public_display","whatsapp_updates_enabled","whatsapp_number_status"])].join(",");
const codeOk=(v:string)=>/^LV-\d{3,10}$/.test(v);
async function access(req:NextRequest){
  const user=await requireLocalSession(req);
  if(!user)return null;
  const role=roleOf(user);
  if(!["admin","manager"].includes(role))return null;
  const key=String(user.userId||user.User_ID||user.username||user.Username||"");
  const overrides:Record<string,boolean>={};
  if(role==="manager"&&key){
    for(const r of await selectRows("app_permissions",{filters:{user_key:key},select:"permission,status",order:"created_at:asc",limit:5000}))overrides[r.permission]=String(r.status).toLowerCase()==="active";
  }
  const p=mergeRolePermissions(role,overrides);
  if(!p["projects.view"])return null;
  return {admin:role==="admin",create:p["projects.edit"],billing:p["finance.view"],visits:p["site.view"],handover:p["workflow.view"],documents:p["documents.view"]};
}
async function find(code:string){
  return (await selectRows("projects",{select:detail,filters:{project_code:code},limit:1}))[0];
}
export async function GET(req:NextRequest){
 try{
  const rights=await access(req);
  if(!rights)return reply("Project access required.",403);
  const params=req.nextUrl.searchParams,code=params.get("code"),view=params.get("view");
  if(view==="workflow")return reply("Workflow has been retired. Open the project instead.",410);
  if(code===null&&!view){
    const rows=await selectRows("projects",{select:base,order:"project_code:desc",limit:5000});
    if(rows.length>=5000)return reply("Project list exceeds the register limit.",503);
    return reply({rights,rows});
  }
  if(!code||!codeOk(code))return reply("Invalid file ID.",400);
  const project=await find(code);
  if(!project)return reply("Project not found.",404);
  const {id,...record}=project;
  const filters={project_id:id};
  if(!view)return reply({rights,project:record});
  if(view==="handover"&&rights.handover){
    const [tasks,people,team]=await Promise.all([
      selectRows("tasks",{filters,select:"task_code,task_title,assigned_employee_id,status,progress,description,start_date,due_date,task_type,updated_at",order:"task_title:asc",limit:5000}),
      selectRows("employees",{select:"id,employee_code,name,status",order:"employee_code:asc",limit:5000}),
      selectRows("project_employees",{filters,select:"employee_id,active",limit:5000})
    ]);
    const members=new Set(team.filter(r=>r.active).map(r=>r.employee_id));
    return reply({tasks:tasks.filter(t=>t.task_type!=="Site Visit"),people:people.map(p=>({...p,member:members.has(p.id)}))});
  }
  if(view==="visits"&&rights.visits){
    const visits=await selectRows("site_visits",{filters,select:"visit_code,visit_date,purpose,visit_purpose,observations,notes,action_required,status,visited_by,employee_id,visit_photo_path,visit_photo_drive_file_id,problem_photo_path,problem_photo_drive_file_id",order:"visit_date:desc",limit:5000});
    return reply({visits:visits.map(v=>({code:v.visit_code,date:v.visit_date,purpose:v.visit_purpose||v.purpose,by:v.visited_by,notes:v.observations||v.notes,action:v.action_required,status:v.status,photo:!!(v.visit_photo_path||v.visit_photo_drive_file_id),problem:!!(v.problem_photo_path||v.problem_photo_drive_file_id)}))});
  }
  if(view==="documents"&&rights.documents){
    const docs=await selectRows("documents",{filters,select:"document_code,title,document_type,drive_file_url,document_date,workflow_status",order:"created_at:desc",limit:5000});
    return reply({docs});
  }
  return reply("This section is unavailable for your account.",403);
 }catch{return reply("Unable to load project data. Refresh or sign in again.",503);}
}
export async function PATCH(req:NextRequest){
 try{
  if(req.headers.get("origin")!=="https://app.landview.com.bd"||!req.headers.get("content-type")?.startsWith("application/json"))return reply("Invalid request origin.",403);
  if(!(await access(req))?.admin)return reply("Administrator access required.",403);
  const {code,action,version,changes,employee,task,active}=await req.json();
  if(typeof code!=="string"||!codeOk(code))return reply("Invalid file ID.",400);
  const project=await find(code);
  if(!project)return reply("Project not found.",404);
  const stale=()=>reply("Record changed. Refresh and review it before saving.",409);
  if(action==="edit"){
    if(!version||version!==project.updated_at)return stale();
    let patch;
    try{patch=projectChanges(changes);}catch(e){return reply(e instanceof Error?e.message:"Check project fields.",400);}
    const saved=await updateRows("projects",{project_code:code,updated_at:version},patch);
    if(saved.length!==1||saved[0].project_code!==code)return stale();
    return reply({code});
  }
  if(action!=="member"&&action!=="task")return reply("Unsupported action.",400);
  const project_id=project.id;
  if(typeof employee!=="string")return reply("Select an employee.",400);
  if(employee){
    const [person]=await selectRows("employees",{filters:{id:employee},select:"id,status",limit:1});
    if(!person||(person.status!=="Active"&&!(action==="member"&&active===false)))return reply("Choose an active employee.",400);
  }
  if(action==="member"&&employee&&typeof active==="boolean"){
    const filters={project_id,employee_id:employee};
    const [existing]=await selectRows("project_employees",{filters,limit:1});
    if(!existing&&!active||existing&&Boolean(existing.active)===active)return stale();
    const saved=existing?await updateRows("project_employees",{...filters,active:!active},{active}):await insertRows("project_employees",{...filters,active:true});
    return saved.length===1&&Boolean(saved[0].active)===active?reply({code}):stale();
  }
  if(action==="task"&&typeof task==="string"&&task){
    const filters={project_id,task_code:task};
    const [row]=await selectRows("tasks",{filters,limit:1});
    if(!row||row.task_type==="Site Visit"||row.updated_at!==version)return stale();
    const {status,progress,description,start_date,due_date}=changes;
    const date=(d:unknown)=>d===""||typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d));
    if(!["Draft","Pending","In Progress","Blocked","Completed",row.status].includes(status)||!Number.isInteger(progress)||progress<0||progress>100||typeof description!=="string"||description.length>5000||!date(start_date)||!date(due_date)||start_date&&due_date&&start_date>due_date)return reply("Check task status, dates and progress.",400);
    const saved=await updateRows("tasks",{...filters,updated_at:version??null},{assigned_employee_id:employee||null,status,progress:status==="Completed"?100:Math.min(99,progress),description,start_date:start_date||null,due_date:due_date||null,completed_at:status==="Completed"?row.completed_at||new Date().toISOString():null});
    return saved.length===1?reply({code}):stale();
  }
  return reply("Check the selected record.",400);
 }catch{return reply("Save not confirmed. Refresh before retrying.",503);}
}
