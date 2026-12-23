// Versioned, internal field observations, not an engineering sign-off.
export const inspectionAreas=Object.freeze([
 {id:"structure",label:"Structural work"},
 {id:"workmanship",label:"Workmanship and materials"},
 {id:"services",label:"Building services"},
 {id:"progress",label:"Construction progress"},
 {id:"safety",label:"Site safety"},
]);
export const inspectionStates=Object.freeze([
 {id:"not_observed",label:"Not observed"},
 {id:"no_issue_observed",label:"No issue observed"},
 {id:"issue_observed",label:"Issue observed"}
]);
const plain=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
export function normalizeInspection(input){
 if(input===null||input===undefined||input==="")return null;
 if(typeof input==="string"){
  if(input.length>10000)throw Error("Inspection data exceeds the size limit.");
  try{input=JSON.parse(input);}catch{throw Error("Invalid inspection data.");}
 }
 if(!plain(input)||input.version!==1||!plain(input.checks)||!Object.keys(input).every(k=>["version","checks","findings","followUp"].includes(k)))throw Error("Invalid inspection data.");
 const areas=inspectionAreas.map(a=>a.id),states=inspectionStates.map(s=>s.id);
 if(Object.entries(input.checks).some(([key,state])=>!areas.includes(key)||!states.includes(state)))throw Error("Invalid inspection checklist entry.");
 const checks=Object.fromEntries(areas.map(key=>[key,input.checks[key]??"not_observed"]));
 const field=(key)=>{const v=input[key]??"";if(typeof v!=="string"||v.length>2000)throw Error("Inspection notes must be 2,000 characters or fewer.");return v.trim();};
 const findings=field("findings"),followUp=field("followUp");
 if(Object.values(checks).includes("issue_observed")&&(!findings||!followUp))throw Error("Describe the issue and the required follow-up.");
 if(Object.values(checks).every(s=>s==="not_observed")&&!findings&&!followUp)return null;
 return {version:1,checks,findings,followUp};
}
export function readInspection(input){try{return normalizeInspection(input);}catch{return null;}}
