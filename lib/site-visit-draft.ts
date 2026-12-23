"use client";
export type VisitDraft={projectId:string;notes:string;visit:File[];problem:File[];submissionId:string;savedAt:number;inspection?:{version:1;checks:Record<string,string>;findings:string;followUp:string}};
const MAX_AGE=24*60*60*1000;
async function db():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{const r=indexedDB.open("landview-site-visit-drafts",1);r.onupgradeneeded=()=>r.result.createObjectStore("drafts");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
}
async function change(scope:string,action:"get"|"put"|"delete",value?:VisitDraft):Promise<any>{
 if(!/^EMP-\d{1,10}$/i.test(scope))throw Error("Employee draft scope unavailable.");
 const database=await db();
 try{return await new Promise((resolve,reject)=>{
  const tx=database.transaction("drafts",action==="get"?"readonly":"readwrite"),store=tx.objectStore("drafts");
  const request=action==="get"?store.get(scope):action==="delete"?store.delete(scope):store.put(value,scope);
  tx.oncomplete=()=>resolve(request.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });}finally{database.close();}
}
export async function readVisitDraft(scope:string):Promise<VisitDraft|null>{
 const value=await change(scope,"get");
 if(!value)return null;
 if(!Number.isFinite(value.savedAt)||Date.now()-value.savedAt>MAX_AGE){await change(scope,"delete");return null;}
 return value;
}
export const saveVisitDraft=(scope:string,value:VisitDraft)=>change(scope,"put",{...value,savedAt:Date.now()});
export const deleteVisitDraft=(scope:string)=>change(scope,"delete");
export function newSubmissionId(){return new Date().toISOString().slice(0,10).replace(/-/g,"")+"-"+crypto.randomUUID();}
