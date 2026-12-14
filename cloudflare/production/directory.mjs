function text(v,n=180){
 if(typeof v!=="string"||v.length>n||v.includes("\0"))throw Error("Invalid project information.");
 return v.trim();
}
function statement(db,table,row){
 const cols=Object.keys(row);
 return db.prepare("INSERT INTO "+table+" ("+cols.join(",")+") VALUES ("+cols.map(()=>"?").join(",")+")").bind(...Object.values(row));
}
const uuid=()=>crypto.randomUUID();
const code=prefix=>prefix+uuid().replaceAll("-","").toUpperCase().slice(0,16);
export async function submitEnquiry(db,r){
 const now=new Date().toISOString();
 const row={id:uuid(),lead_code:code("LEAD-"),created_at:now,updated_at:now,status:"New",priority:"Normal",name:text(r.name,120),services:JSON.stringify(r.services??[])};
 for(const k of ["phone","email","project_location","project_type","proposed_floors","message","source_path","source_referrer","utm_source","utm_medium","utm_campaign"])row[k]=r[k]?text(r[k],1800):null;
 if(!row.name||!row.email&&!row.phone)throw Error("Required field missing.");
 await statement(db,"website_leads",row).run();
 return [{lead_code:row.lead_code,status:row.status}];
}
const fields={
 project:["project_name","client_name_snapshot","phone_number_snapshot","location","project_type","public_project_title","public_description","public_display","website_featured","cover_image_url","public_services"],
 employee:["name","designation","public_title","public_bio","photo_url","public_display"],
 lead:["status","admin_notes"],
 testimonial:["client_name","client_role","quote","published","featured"],
 content:["content"]
};
const tables={project:"projects",employee:"employees",lead:"website_leads",testimonial:"website_testimonials",content:"website_content_settings"};
export async function readDirectory(db){
 const r=await db.batch([
  db.prepare("SELECT id,project_code,updated_at,"+fields.project.join(",")+" FROM projects ORDER BY project_code"),
  db.prepare("SELECT id,employee_code,updated_at,"+fields.employee.join(",")+" FROM employees ORDER BY display_order"),
  db.prepare("SELECT id,lead_code,created_at,updated_at,name,email,phone,services,message,project_location,project_type,proposed_floors,status,admin_notes FROM website_leads ORDER BY created_at DESC LIMIT 1000"),
  db.prepare("SELECT id,updated_at,"+fields.testimonial.join(",")+" FROM website_testimonials ORDER BY created_at DESC"),
  db.prepare("SELECT id,content,updated_at FROM website_content_settings ORDER BY updated_at DESC LIMIT 1")
 ]);
 return Object.fromEntries(Object.keys(fields).map((k,i)=>[k,r[i].results]));
}
export async function editDirectory(db,p,actor){
 if(actor?.role!=="admin"||!Object.hasOwn(tables,p.type))throw Error("Administrator required.");
 const table=tables[p.type],allowed=fields[p.type],at=new Date().toISOString();
 const patch={};
 for(const [k,v] of Object.entries(p.fields)){
  if(!allowed.includes(k))throw Error("Invalid project field.");
  if(["public_display","website_featured","published","featured"].includes(k)){if(typeof v!=="boolean")throw Error("Invalid project flag.");patch[k]=v?1:0;continue;}
  const s=text(v,k==="content"?40000:3000);
  if(["photo_url","cover_image_url"].includes(k)&&s&&!/^https:\/\//.test(s))throw Error("Invalid project image URL.");
  if(k==="content"&&(!JSON.parse(s)?.general||!JSON.parse(s)?.homepage))throw Error("Invalid project content.");
  if(["project_name","name","client_name_snapshot","client_name","quote"].includes(k)&&!s)throw Error("Required field missing.");
  if(k==="phone_number_snapshot"&&s&&!/^(?:\+?88)?01[3-9]\d{8}$/.test(s.replace(/[ ()-]/g,"")))throw Error("Invalid mobile number.");
  patch[k]=s;
 }
 if(!Object.keys(patch).length)throw Error("Required field missing.");
 if(!p.id&&p.type==="project"){
  const project_code=text(p.code,22).toUpperCase();
  if(!/^LV-\d{3,10}$/.test(project_code)||!patch.project_name||!patch.client_name_snapshot)throw Error("Project code, project name and client required.");
  if(await db.prepare("SELECT id FROM projects WHERE project_code=?").bind(project_code).first())throw Error("Project code is already in use.");
  const client_id=uuid(),id=uuid();
  await db.batch([
   statement(db,"clients",{id:client_id,client_code:code("CL-"),name:patch.client_name_snapshot,phone_number:patch.phone_number_snapshot||null,status:"Active",created_at:at,updated_at:at,created_by_text:actor.userId}),
   statement(db,"projects",{id,project_code,client_id,design_bill:"0",created_at:at,updated_at:at,public_display:0,public_display_order:0,record_type:"project",design_stage_status:"Pending",approval_stage_status:"Pending",supervision_stage_status:"Pending",site_geofence_radius_m:150,public_map_enabled:0,public_map_precision:"approximate",website_featured:0,website_featured_order:0,whatsapp_updates_enabled:0,whatsapp_number_status:"unknown",whatsapp_group_updates_enabled:0,lifecycle_phase:"Design Stage",project_management_enabled:0,legacy_import:0,...patch})
  ]);
  return {saved:true,id};
 }
 if(!p.id&&p.type==="testimonial"&&patch.quote&&patch.client_name){
  const id=uuid();await statement(db,table,{id,created_at:at,updated_at:at,published:0,featured:0,display_order:0,...patch}).run();return {saved:true,id};
 }
 if(!p.id||!p.updated_at)throw Error("Required field missing.");
 const keys=Object.keys(patch);
 const result=await db.prepare("UPDATE "+table+" SET "+keys.map(k=>k+"=?").join(",")+",updated_at=? WHERE id=? AND updated_at=? RETURNING id").bind(...Object.values(patch),at,p.id,p.updated_at).first();
 if(!result)throw Error("Project has changed. Refresh the list.");
 return {saved:true,id:result.id};
}
