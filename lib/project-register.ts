export type Project = {
  project_code:string;project_name:string;client_name_snapshot:string;phone_number_snapshot:string;
  location:string;project_type:string;project_category:string;project_area_text:string;number_of_stories_text:string;
  lifecycle_phase:string;drive_folder_url:string;drive_folder_id:string;updated_at:string;
  [field:string]:string|number|boolean|null;
};
export type Rights={admin:boolean;billing:boolean;handover:boolean;visits:boolean;documents:boolean;create:boolean};
export const pageSize=25;
export const stages=["Design Stage","Approval Stage","Supervision / Construction Stage","Handover","Completed"];
export const stageName=(s:string)=>s==="Supervision / Construction Stage"?"Construction":s?.replace(/ Stage$/,"")||"Unspecified";
export const projectType=(p:Project)=>p.project_type||p.project_category||"";
export function safeUrl(raw:unknown){
  try{const u=new URL(String(raw));return u.protocol==="https:"&&!u.username&&!u.password?u.href:"";}catch{return "";}
}
export function drive(p:Project){
  return safeUrl(p.drive_folder_url)||(/^[\w-]{10,}$/.test(p.drive_folder_id||"")?"https://drive.google.com/drive/folders/"+p.drive_folder_id:"");
}
export function projectList(rows:Project[],scope:string,query:string,phase:string,type:string){
  const q=query.trim().toLowerCase(),digits=q.replace(/[^0-9]/g,"");
  return rows.filter(p=>{
    const done=p.lifecycle_phase==="Completed";
    if(scope==="Ongoing"&&done||scope==="Completed"&&!done)return false;
    if(phase&&p.lifecycle_phase!==phase||type&&projectType(p)!==type)return false;
    if(!q)return true;
    if(digits.length>=4&&/^[+\d\s()-]+$/.test(q)&&String(p.phone_number_snapshot||"").replace(/\D/g,"").includes(digits))return true;
    return [p.project_code,p.project_name,p.client_name_snapshot,p.phone_number_snapshot,p.location,p.project_type,p.project_category,p.project_area_text,p.number_of_stories_text,p.lifecycle_phase].join(" ").toLowerCase().includes(q.replace(/^lv[ _]*(?=\d)/,"lv-"));
  }).sort((a,b)=>b.project_code.localeCompare(a.project_code,"en",{numeric:true}));
}
export const settingsFields=[
  ["project_name","Project name"],["client_name_snapshot","Client name"],["phone_number_snapshot","Phone"],
  ["project_type","Project type"],["location","Location"],["location_tag","Map link"],["project_area_text","Land area"],
  ["plot_area","Plot area (numeric)"],["number_of_stories_text","Floor / storey"],["floors","Floors (numeric)"],
  ["start_date","Start date"],["completion_year","Completion year"],["referred_by","Referred by"],["ref_contact","Referral contact"],
  ["site_latitude","Latitude"],["site_longitude","Longitude"],["site_geofence_radius_m","Visit radius (metres)"],
  ["drive_folder_id","Drive folder ID"],["drive_folder_url","Drive folder URL"],["documents_folder_url","Documents folder URL"],
  ["invoices_folder_url","Invoices folder URL"],["notes","Notes"]
];
export function projectChanges(input:Record<string,unknown>){
  const patch:Record<string,string|number|null|boolean>={};
  for(const [key,raw] of Object.entries(input)){
    const field=settingsFields.find(([k])=>k===key);
    if(!field||typeof raw!=="string"||raw.length>(key==="notes"?5000:1000))throw Error("Invalid project field.");
    const v=raw.trim();
    if(!v&&["project_name","client_name_snapshot","site_geofence_radius_m"].includes(key))throw Error(field[1]+" is required.");
    if(v&&key.endsWith("_url")&&!safeUrl(v))throw Error("Use an HTTPS folder link.");
    const limits:Record<string,number[]>={site_latitude:[-90,90],site_longitude:[-180,180],site_geofence_radius_m:[25,1000],plot_area:[0,1e10],floors:[0,999],completion_year:[1900,2200]};
    if(v&&Object.hasOwn(limits,key)){
      const [lo,hi]=limits[key],n=Number(v);
      if(!Number.isFinite(n)||n<lo||n>hi||(["floors","completion_year","site_geofence_radius_m"].includes(key)&&!Number.isInteger(n)))throw Error("Check "+field[1]+".");
      patch[key]=n;
    }else patch[key]=v||null;
  }
  if("phone_number_snapshot" in patch){
    patch.whatsapp_updates_enabled=false;patch.whatsapp_checked_phone=null;
    patch.whatsapp_number_status="unknown";patch.whatsapp_number_checked_at=null;
  }
  if(!Object.keys(patch).length)throw Error("No changes to save.");
  return patch;
}
