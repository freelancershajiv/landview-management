// Approved LAND VIEW service master. Display and ordering only; never rewrites historical rows.
export const SERVICE_MASTER = [
  {
    "category": "Engineering Bill",
    "group": "Architectural & structural design",
    "name": "Architectural Design",
    "unit": "sq.ft"
  },
  {
    "category": "Engineering Bill",
    "group": "Architectural & structural design",
    "name": "Structural Design",
    "unit": "sq.ft"
  },
  {
    "category": "Engineering Bill",
    "group": "3D visualization",
    "name": "3D Design - Exterior",
    "unit": "fixed"
  },
  {
    "category": "Engineering Bill",
    "group": "3D visualization",
    "name": "3D Design - Interior",
    "unit": "fixed"
  },
  {
    "category": "Engineering Bill",
    "group": "Engineering & utility design",
    "name": "Electrical Design",
    "unit": "sq.ft / fixed"
  },
  {
    "category": "Engineering Bill",
    "group": "Engineering & utility design",
    "name": "Fire Safety Design",
    "unit": "sq.ft / fixed"
  },
  {
    "category": "Engineering Bill",
    "group": "Engineering & utility design",
    "name": "Plumbing Design",
    "unit": "sq.ft / fixed"
  },
  {
    "category": "Engineering Bill",
    "group": "Documentation & estimation",
    "name": "Plan Approval Design",
    "unit": "fixed"
  },
  {
    "category": "Engineering Bill",
    "group": "Documentation & estimation",
    "name": "Estimate & Costing",
    "unit": "fixed / sq.ft"
  },
  {
    "category": "Engineering Bill",
    "group": "Documentation & estimation",
    "name": "Design Books",
    "unit": "set"
  },
  {
    "category": "Engineering Bill",
    "group": "Documentation & estimation",
    "name": "Re-Design Fees",
    "unit": "fixed"
  },
  {
    "category": "Other Services Bill",
    "group": "Investigation & surveying",
    "name": "Digital Land Survey",
    "unit": "decimal / fixed"
  },
  {
    "category": "Other Services Bill",
    "group": "Investigation & surveying",
    "name": "Soil Test",
    "unit": "borehole / fixed"
  },
  {
    "category": "Other Services Bill",
    "group": "Investigation & surveying",
    "name": "Engineer Visit Soil Test Day",
    "unit": "visit"
  },
  {
    "category": "Other Services Bill",
    "group": "Government & regulatory approvals",
    "name": "Municipality Land NOC",
    "unit": "fixed"
  },
  {
    "category": "Other Services Bill",
    "group": "Government & regulatory approvals",
    "name": "Fire Service Approval",
    "unit": "fixed"
  },
  {
    "category": "Other Services Bill",
    "group": "Government & regulatory approvals",
    "name": "Municipality Approval",
    "unit": "fixed"
  },
  {
    "category": "Other Services Bill",
    "group": "Government & regulatory approvals",
    "name": "District Vetting Committee Approval",
    "unit": "fixed"
  },
  {
    "category": "Other Services Bill",
    "group": "Professional & administrative fees",
    "name": "Consultancy Fees",
    "unit": "fixed / visit"
  },
  {
    "category": "Other Services Bill",
    "group": "Professional & administrative fees",
    "name": "Submission Fees",
    "unit": "fixed"
  },
  {
    "category": "Other Services Bill",
    "group": "Professional & administrative fees",
    "name": "Government Fees",
    "unit": "fixed"
  },
  {
    "category": "Supervision Bill",
    "group": "Regular supervision",
    "name": "Regular Site Visits",
    "unit": "visit"
  },
  {
    "category": "Supervision Bill",
    "group": "Regular supervision",
    "name": "Monthly Supervision",
    "unit": "month"
  },
  {
    "category": "Supervision Bill",
    "group": "Construction stage supervision",
    "name": "Foundation Supervision",
    "unit": "fixed / visit"
  },
  {
    "category": "Supervision Bill",
    "group": "Construction stage supervision",
    "name": "Structural Supervision",
    "unit": "floor / visit"
  },
  {
    "category": "Supervision Bill",
    "group": "Construction stage supervision",
    "name": "Finishing Supervision",
    "unit": "fixed / visit"
  },
  {
    "category": "Supervision Bill",
    "group": "Professional management",
    "name": "Quality Inspection",
    "unit": "visit"
  },
  {
    "category": "Supervision Bill",
    "group": "Professional management",
    "name": "Project Management",
    "unit": "month / fixed"
  },
  {
    "category": "Supervision Bill",
    "group": "Professional management",
    "name": "Special Consultation",
    "unit": "visit / fixed"
  }
];
export const SERVICE_CATEGORIES = [...new Set(SERVICE_MASTER.map(x=>x.category))];
export const CUSTOM_SERVICE_GROUP = "Saved custom services";
const key = value => {const n=String(value??"").replace(/^\[[^\]]+\]\s*/,"").trim().toLowerCase().replace(/[–—_()/-]+/g," ").replace(/\s+/g," ").trim();return n==="digital survey"||n==="digital land survey"?"digital land survey":n==="engineer visit on soil test day"||n==="engineer visit soil test day"?"engineer visit soil test day":n;};
const categoryKey=value=>{const n=key(value);return n==="other"||n==="other bill"||n==="others bill"||n==="other services"?"other services bill":n==="engineering"?"engineering bill":n==="supervision"?"supervision bill":n;};
export function masterIdentityRank(category,name){const i=SERVICE_MASTER.findIndex(x=>key(x.category)===categoryKey(category)&&key(x.name)===key(name));return i<0?SERVICE_MASTER.length:i;}
// Ranking aliases are for presentation only. Do not use them to deduplicate
// custom library entries: different depths can have different rates and IDs.
export function masterRank(category,name){
 const exact=masterIdentityRank(category,name);
 if(exact<SERVICE_MASTER.length||categoryKey(category)!=="other services bill")return exact;
 const n=key(name);
 const ancillary=/\b(?:vehicle|transport(?:ation)?|fare|fair|conveyance|mobilization|demobilization|report|sample delivery|travel)\b/.test(n);
 let canonical="";
 if(/\bengineer(?:ing)?\s+visit\b/.test(n)&&/\bsoil\s+test\b/.test(n)&&!ancillary)canonical="Engineer Visit Soil Test Day";
 else if(!ancillary&&/^soil\s+test(?:ing)?\s+\d+(?:\.\d+)?\s*(?:feet|foot|ft\b|['′])(?:\s|$)/.test(n))canonical="Soil Test";
 else if(!ancillary&&/^digital(?: land)? survey\b/.test(n))canonical="Digital Land Survey";
 else if(n==="municipality approval contract")canonical="Municipality Approval";
 return canonical?masterIdentityRank(category,canonical):exact;
}
export function masterGroup(category,name){return SERVICE_MASTER[masterRank(category,name)]?.group??CUSTOM_SERVICE_GROUP;}
export function masterDefaults(category){return SERVICE_MASTER.filter(x=>x.category===category).map((x,i)=>({category:x.category,name:x.name,unit:x.unit,default_rate:"",active:1,sort_order:(i+1)*10}));}
/** @template {{category:string,name:string,sort_order:number}} T @param {T[]} entries */
export function orderLibrary(entries){return [...entries].sort((a,b)=>masterRank(a.category,a.name)-masterRank(b.category,b.name)||a.sort_order-b.sort_order||a.name.localeCompare(b.name));}
/** @template {{service:string}} T @param {string} category @param {T[]} entries */
export function orderSelected(category,entries){return [...entries].sort((a,b)=>masterRank(category,a.service)-masterRank(category,b.service));}


/** Order only Other Services rows within each project, retaining the existing
 * project order and the positions of all Engineering and Supervision rows.
 * @template {{projectCode:string,category:string,service:string}} T
 * @param {T[]} entries
 * @returns {T[]}
 */
export function orderOtherServiceRows(entries){
 /** @type {Map<string,T[]>} */
 const groups=new Map();
 for(const row of entries){
  if(categoryKey(row.category)!=="other services bill")continue;
  const group=groups.get(row.projectCode)||[];
  group.push(row);groups.set(row.projectCode,group);
 }
 const sorted=new Map([...groups].map(([project,rows])=>[project,{rows:orderSelected("Other Services Bill",rows),index:0}]));
 return entries.map(row=>{
  if(categoryKey(row.category)!=="other services bill")return row;
  const group=sorted.get(row.projectCode);
  return group?group.rows[group.index++]:row;
 });
}
