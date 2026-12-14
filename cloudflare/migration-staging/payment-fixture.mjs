// Fixture-only payment executor; never connect to real billing tables.
import {paisa,decimal} from "./financial-planner.mjs";
const MAX=1000000000000n;
const categories=new Set(["Engineering Bill","Supervision Bill","Other Services Bill"]);
const validId=x=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
const cents=x=>{const n=paisa(x);if(n<=0n||n>MAX)throw Error("Invalid amount.");return Number(n);};
export async function recordFixturePayment(db,{submissionKey,projectId,category,amount,targets},actor){
 if(!validId(submissionKey)||submissionKey.length<8||!validId(projectId)||!validId(actor)||!categories.has(category)||!Array.isArray(targets)||targets.length<1||targets.length>100)throw Error("Invalid payment request.");
 const payment=cents(amount);
 const normalized=targets.map(t=>{if(!t||!validId(t.invoiceId))throw Error("Invalid invoice.");return {invoiceId:t.invoiceId,amountPaisa:cents(t.amount)};}).sort((a,b)=>a.invoiceId.localeCompare(b.invoiceId,"en"));
 if(new Set(normalized.map(t=>t.invoiceId)).size!==normalized.length||normalized.reduce((sum,t)=>sum+t.amountPaisa,0)!==payment)throw Error("Invalid allocations.");
 const json=JSON.stringify(normalized),id=crypto.randomUUID(),now=new Date().toISOString();
 // WHERE NOT EXISTS skips the validation trigger for an idempotent retry.
 // D1 batch runs as one transaction; the trigger applies all side effects.
 const batch=await db.batch([
   db.prepare("INSERT INTO fixture_payments(id,submission_key,project_id,category,amount_paisa,targets_json,actor,created_at) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM fixture_payments WHERE submission_key=?)").bind(id,submissionKey,projectId,category,payment,json,actor,now,submissionKey),
   db.prepare("SELECT p.id,p.project_id,p.category,p.amount_paisa,p.targets_json,p.actor,r.receipt_no FROM fixture_payments p JOIN fixture_receipts r ON r.payment_id=p.id WHERE p.submission_key=?").bind(submissionKey)
 ]);
 if(!batch.every(x=>x.success)||batch[1].results.length!==1)throw Error("Payment transaction failed.");
 const row=batch[1].results[0];
 if(row.project_id!==projectId||row.category!==category||row.amount_paisa!==payment||row.targets_json!==json||row.actor!==actor)throw Error("Submission key already used for a different payment.");
 return {fixtureOnly:true,paymentId:row.id,receiptNo:row.receipt_no,amount:decimal(BigInt(row.amount_paisa)),idempotent:row.id!==id};
}
