// Runs only from trusted main on GitHub events. Never executes PR code with a write token.
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {verifyProduction} from "./erp-production-smoke.mjs";

export const OWNER = 49995006;
export const REPO = "freelancershajiv/landview-management";
export const PHASE = /^erp-7-phase-0[1-9](?:-[a-z0-9-]+)?$/;
const HASH = /^[a-f0-9]{40}$/;
const GATES = new Set([
 "LAND VIEW Quality Check","Cloudflare migration staging checks","Invoice Integrity Regression",
 "LAND VIEW Workflow Upgrade Verification","Check WhatsApp Service","Certificate QR verification",
 "Phase 17 WhatsApp authentication gate"
]);
export function authorization(comment,head,base) {
 if(comment?.user?.id!==OWNER || comment.user.login!=="freelancershajiv" || comment.author_association!=="OWNER")return null;
 const m=/^LANDVIEW-ERP-RELEASE ([a-f0-9]{40}) ([a-f0-9]{40})\nBACKEND-VERIFIED\nGATES: (.+)$/.exec(comment.body??"");
 if(!m||m[1]!==head||m[2]!==base)return null;
 const names=m[3].split(" | ");
 if(!names.length||names.some(n=>!GATES.has(n)))return null;
 return new Set(["LAND VIEW Quality Check",...names]);
}
export function eligibility(pr,base) {
 return pr.state==="open"&&!pr.draft&&pr.mergeable===true&&pr.base?.ref==="main"&&
 pr.base?.repo?.full_name===REPO&&pr.head?.repo?.full_name===REPO&&PHASE.test(pr.head.ref)&&
 HASH.test(pr.head.sha)&&HASH.test(base)&&pr.base.sha===base;
}
export function requiredGates(files,authorized) {
 const required=new Set(authorized);
 if(files.some(f=>/^(cloudflare\/|app\/api\/d1\/|lib\/d1-|lib\/supabase-data\.ts|tests\/cloudflare-)/.test(f)))required.add("Cloudflare migration staging checks");
 if(files.some(f=>/^whatsapp-service\//.test(f)))required.add("Check WhatsApp Service");
 if(files.some(f=>/^(lib\/certificate-verification\.ts|lib\/billing-qr\.ts|app\/api\/certificates\/route\.ts|app\/certificate\/verify\/|tests\/certificate-compact-qr)/.test(f)))required.add("Certificate QR verification");
 return required;
}
export function checksPass(runs,required,sha) {
 const latest=new Map();
 for(const run of runs){
   if(run.head_sha!==sha||run.event!=="pull_request"||!GATES.has(run.name))continue;
   const old=latest.get(run.name);
   if(!old||run.id>old.id||run.id===old.id&&run.run_attempt>old.run_attempt)latest.set(run.name,run);
 }
 for(const name of required)if(latest.get(name)?.status!=="completed"||latest.get(name)?.conclusion!=="success")return false;
 // All other known checks that actually ran must also succeed.
 return [...latest.values()].every(r=>r.status==="completed"&&r.conclusion==="success");
}

async function main(){
 if(process.env.GITHUB_REPOSITORY!==REPO)throw Error("Wrong repository");
 const token=process.env.GITHUB_TOKEN;
 if(!token)throw Error("Release token unavailable");
 const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,"utf8"));
 if(process.env.GITHUB_EVENT_NAME==="issue_comment"&&
    (!event.issue?.pull_request||event.comment?.user?.id!==OWNER||event.comment?.author_association!=="OWNER"||
     !String(event.comment.body).startsWith("LANDVIEW-ERP-RELEASE ")))return;
 if(process.env.GITHUB_EVENT_NAME==="workflow_run"&&
    (event.workflow_run?.event!=="pull_request"||event.workflow_run?.head_repository?.full_name!==REPO||
     !PHASE.test(event.workflow_run?.head_branch??"")))return;
 const api=async(path,method="GET",body)=>{
   const res=await fetch("https://api.github.com/repos/"+REPO+path,{method,redirect:"error",headers:{
    Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",
    "Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});
   if(!res.ok)throw Error(method+" GitHub API returned "+res.status);
   return res.json();
 };
 const all=async(path)=>{
   const out=[];
   for(let i=1;i<=10;i++){
     const x=await api(path+(path.includes("?")?"&":"?")+"per_page=100&page="+i);
     if(!Array.isArray(x))throw Error("Expected list");
     out.push(...x);
     if(x.length<100)return out;
   }
   throw Error("Pagination limit exceeded");
 };
 const base=(await api("/git/ref/heads/main")).object.sha;
 const candidates=event.issue?.number?[{number:event.issue.number}]:
   (await all("/pulls?state=open&base=main")).filter(p=>p.head?.sha===event.workflow_run.head_sha&&PHASE.test(p.head.ref));
 for(const candidate of candidates){
   const n=candidate.number;
   if(!Number.isSafeInteger(n))throw Error("Invalid pull request");
   const pr=await api("/pulls/"+n);
   if(!eligibility(pr,base))continue;
   const comments=await all("/issues/"+n+"/comments");
   // The latest owner release directive is authoritative; stale or malformed directives never authorize a merge.
   const directive=comments.filter(c=>c.user?.id===OWNER&&String(c.body).startsWith("LANDVIEW-ERP-RELEASE ")).at(-1);
   const approved=authorization(directive,pr.head.sha,base);
   if(!approved){console.log("PR #"+n+": no exact release authorization");continue;}
   const comparison=await api("/compare/"+base+"..."+pr.head.sha);
   if(comparison.behind_by!==0||comparison.ahead_by<1||comparison.merge_base_commit?.sha!==base)continue;
   const files=await all("/pulls/"+n+"/files");
   const paths=files.flatMap(f=>[f.filename,...(f.previous_filename?[f.previous_filename]:[])]);
   // A reviewed release gate may not approve a modification to its own privileged code.
   if(paths.some(p=>p===".github/workflows/erp-phase-release.yml"||p===".github/workflows/erp-production-smoke.yml"||p.startsWith(".github/scripts/erp-phase-release")||p.startsWith(".github/scripts/erp-production-smoke")))throw Error("Release gate changes require a separate trusted release");
   const required=requiredGates(paths,approved);
   const runs=await api("/actions/runs?event=pull_request&head_sha="+pr.head.sha+"&per_page=100");
   if(runs.total_count>100||!checksPass(runs.workflow_runs,required,pr.head.sha)){console.log("PR #"+n+": checks not ready");continue;}
   const latest=await api("/pulls/"+n);
   const current=(await api("/git/ref/heads/main")).object.sha;
   if(current!==base||!eligibility(latest,base)||latest.head.sha!==pr.head.sha)continue;
   // A non-force fast-forward is atomic with respect to a divergent main update.
   // Existing Vercel Git integration deploys main; do not issue a second deployment.
   await api("/git/refs/heads/main","PATCH",{sha:pr.head.sha,force:false});
   console.log("Released PR #"+n+" commit "+pr.head.sha+" to main; checking Vercel production.");
   await verifyProduction(pr.head.sha);
   console.log("Production health, commit and unauthenticated access gate verified for PR #"+n);
   return;
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1;});
