const test=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync:read}=require("node:fs");
const route=read("app/api/proposal-conversion/route.ts","utf8");
const worker=read("cloudflare/production/proposal-transaction.mjs","utf8");
const legacy=read("app/api/landview/route.ts","utf8");
test("Proposal conversion routes only through the signed D1 transaction and origin/session checks",()=>{
 assert.match(route,/requireLocalSession/);
 assert.match(route,/request\.headers\.get\("origin"\)!==request\.nextUrl\.origin/);
 assert.match(route,/managementData\("proposalConvert"/);
 assert.match(route,/managementData\("proposalPreview"/);
 assert.doesNotMatch(route,/insertRows|updateRows|deleteRows/);
 assert.match(legacy,/op === "convert"\) throw new Error/);
});
test("Positive proposal lines issue real invoices; fully discounted lines cannot become collectible",async()=>{
 const {planAcceptedProposal}=await import("../cloudflare/production/proposal-transaction.mjs");
 const p={proposal_code:"PROP-TEST",status:"Accepted",gross_amount:"100.00",discount:"0.00",net_amount:"100.00"};
 const items=[{item_code:"PI-1",proposal_code:p.proposal_code,service:"Architectural Design",category:"Engineering",rate:"100",quantity:"1",amount:"100.00",discount:"0.00",net_amount:"100.00",status:"Active"}];
 assert.equal(planAcceptedProposal(p,items).lines[0].invoiceStatus,"ISSUED");
 assert.equal(planAcceptedProposal({...p,discount:"100.00",net_amount:"0.00"},items).lines[0].invoiceStatus,"ADJUSTED");
 assert.throws(()=>planAcceptedProposal({...p,net_amount:"99"},items),/accepted net/);
 assert.throws(()=>planAcceptedProposal(p,[items[0],items[0]]),/duplicate/);
 assert.throws(()=>planAcceptedProposal(p,[{...items[0],discount:"101",net_amount:"0"}]),/requires review/);
});
test("Conversion performs a single guarded batch covering contract, invoice, workflow and audit records",()=>{
 const code=worker.slice(worker.indexOf("export async function convertProposal("),worker.indexOf("const statuses="));
 for(const t of ["clients","projects","project_contracts","project_contract_services","billing_milestones","bills","invoices","invoice_items","project_service_workflows","tasks","billing_events","project_lifecycle_transitions"])assert.ok(code.includes('insert(db,"'+t+'"'),t);
 assert.match(code,/snapshot\(db,p,items\)/);
 assert.match(code,/NOT EXISTS\(SELECT 1 FROM projects WHERE project_code=\? OR reclassified_proposal_code=\?\)/);
 assert.equal([...code.matchAll(/await db\.batch\(batch\)/g)].length,1);
 assert.doesNotMatch(code,/UPDATE bills|DELETE FROM bills|UPDATE invoices|DELETE FROM invoices/);
 assert.match(code,/alreadyConverted:true/);
 assert.match(code,/release_gate:"Fully Paid"/);
 assert.match(code,/status:"invoiced"/);
});
test("Discounts are saved with proposal edits, never by an independent follow-up write",()=>{
 const api=read("lib/proposal-api.ts","utf8");
 assert.doesNotMatch(api,/saveItemDiscounts/);
 assert.match(api,/submissionKey/);
 assert.match(legacy,/managementData\("proposalSave"/);
 assert.match(read("app/api/proposal-item-discounts/route.ts","utf8"),/atomically with the proposal editor|saved atomically with the proposal/);
});
