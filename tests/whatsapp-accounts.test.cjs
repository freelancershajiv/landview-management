const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const src=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const loadModule=code=>import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
const actor="admin",employeeId="EMP-0004",base={actor,employeeId};
function session(connection="open"){
 const calls=[],state={sock:{}};
 const status=()=>({connection,ownershipActive:true,qrAvailable:true,qrDataUrl:"data:image/png;base64,AAAA",qrExpiresAt:new Date(Date.now()+15000).toISOString()});
 return {employeeId,state,status,calls,connect:async restore=>calls.push(["connect",restore]),reset:ticket=>calls.push(["reset",ticket])};
}
test("Inspect never connects, reveals a QR, or aliases an employee to Admin",async()=>{
 const {manageDevice}=await import("../whatsapp-service/session-lifecycle.mjs");
 const s=session("pairing"),inspect={...base,command:"inspect"};
 assert.equal(manageDevice(s,inspect).qrDataUrl,null);
 assert.equal(manageDevice(s,{...base,command:"watch"}).qrDataUrl,null);
 assert.ok(manageDevice(s,{...base,command:"poll"}).qrDataUrl);
 assert.throws(()=>manageDevice(s,{...inspect,employeeId:"EMP-0002"}));
 assert.throws(()=>manageDevice(s,inspect,true));
 assert.throws(()=>manageDevice(s,{...inspect,employeeId:"EMP-0005"}));
 assert.deepEqual(s.calls,[]);
});
test("Reconnection never resets or displaces an open sender and QR generation is explicit",async()=>{
 const {manageDevice}=await import("../whatsapp-service/session-lifecycle.mjs");
 for(const state of ["open","logged_out","resetting","lease_waiting","idle"]){
  const s=session(state);
  manageDevice(s,{...base,command:"reconnect"});
  manageDevice(s,{...base,command:"connect"});
  assert.deepEqual(s.calls,state==="idle"?[["connect",true],["connect",false]]:[]);
 }
});
test("Destructive actions require current socket, same actor, exact confirmation and single-use ticket",async()=>{
 const {manageDevice}=await import("../whatsapp-service/session-lifecycle.mjs");
 for(const command of ["change","reset"]){
  const s=session(),inspect={...base,command:"inspect"};
  let request={...base,command,confirmation:employeeId,ticket:manageDevice(s,inspect,false,100).ticket};
  for(const change of [{actor:"other"},{confirmation:"EMP-0002"},{ticket:"wrong"}])
   assert.throws(()=>manageDevice(s,{...request,...change},false,102));
  assert.throws(()=>manageDevice(s,request,false,120100));
  s.state.sock={};
  assert.throws(()=>manageDevice(s,request,false,103));
  request.ticket=manageDevice(s,inspect).ticket;
  manageDevice(s,request);
  assert.throws(()=>manageDevice(s,request));
  assert.deepEqual(s.calls,[["reset",request.ticket]]);
 }
});
test("Active employee roster masks phones and rejects duplicates and in-flight reset requests",async()=>{
 const {DatabaseSync}=require("node:sqlite");
 const sql=new DatabaseSync(":memory:");
 sql.exec(`CREATE TABLE employees(employee_code,name,phone_number,status);
 INSERT INTO employees VALUES('EMP-0004','Test','01700000000','Active'),('EMP-0002','Admin','01800000000','Active'),('EMP-0005','Inactive','01700000000','Inactive');
 CREATE TABLE wa_outbox(status,kind);
 CREATE TABLE wa_erp_audit(actor,action,reference);`);
 const db={prepare:q=>({bind:(...a)=>({first:()=>sql.prepare(q).get(...a),all:()=>({results:sql.prepare(q).all(...a)}),run:()=>sql.prepare(q).run(...a)})})};
 const {submit}=await loadModule(src("cloudflare/production/notify.mjs").replace(/^import .*$/gm,""));
 const roster=await submit(db,{actor,action:"erpDeviceRoster"});
 assert.equal(roster.items.length,2);assert.equal(roster.items[0].number,undefined);
 const input={...base,action:"erpDeviceCheck",command:"reset",confirmation:employeeId};
 assert.ok((await submit(db,{...input,actor:""})).error);
 assert.ok((await submit(db,{...input,employeeId:"EMP-0005",command:"inspect"})).error);
 sql.exec("INSERT INTO wa_outbox VALUES('sending','visit')");
 assert.ok((await submit(db,input)).error);
 sql.exec("DELETE FROM wa_outbox");
 assert.ok((await submit(db,input)).number);
 assert.equal(sql.prepare("SELECT count(*) n FROM wa_erp_audit").get().n,1);
 sql.exec("UPDATE employees SET status='Active'");
 assert.ok((await submit(db,input)).error);
});
test("Server response strips raw phone, rejects cross-account or expired QR, flags mismatch",async()=>{
 const code=require("node:module").stripTypeScriptTypes(src("lib/d1-notifications.ts").replace('import "server-only";','')).replaceAll("process.env.","env.").replace('import {whatsappHostFetch} from "./whatsapp-host-backoff";','const whatsappHostFetch=(...args)=>mock(...args);').replaceAll("await fetch(","await mock(");
 const mod=await loadModule("const env={WHATSAPP_BOT_API_TOKEN:'fake',LANDVIEW_NOTIFY_ADMIN_KEY:'fake'};let mock;export function setup(fn){mock=fn}\n"+code);
 const value={ok:true,shared:false,employeeId,connection:"pairing",ownershipActive:true,qrDataUrl:"data:image/png;base64,AAAA",qrExpiresAt:new Date(Date.now()+10000).toISOString(),phoneNumber:"wrong"};
 mod.setup(async url=>Response.json(url.endsWith("/admin")?{success:true,data:{number:"expected"}}:value));
 const run=command=>mod.notifyAdmin({action:"deviceControl",command,employeeId},actor);
 assert.equal((await run("inspect")).qr,null);
 assert.ok((await run("connect")).qr);
 value.qrExpiresAt=new Date(0).toISOString();
 assert.equal((await run("poll")).qr,null);
 value.connection="open";
 const result=await run("watch");assert.equal(result.mismatch,true);assert.equal(result.phoneNumber,undefined);
 value.shared=true;assert.ok((await run("inspect")).error);
 assert.ok((await run("reset")).error);
});
