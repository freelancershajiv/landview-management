const test=require("node:test");
const assert=require("node:assert/strict");
const ts=require("typescript");
const src=require("node:fs").readFileSync(require.resolve("../lib/office-register.ts"),"utf8");
const rules={};
new Function("exports",ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(rules);
const {changes,stage}=rules;
const print={status:"In Printing",copies:"2",book_type:"Structural",sent_to_print_date:"2025-04-01"};
const ready={...print,status:"Ready for Delivery",ready_date:"2025-04-02"};
const delivered={...ready,status:"Delivered",delivered_date:"2025-04-03",delivered_by:"Staff",delivered_to:"Owner"};
test("Book printing, readiness and delivery",()=>{
  const start=changes(print,true);
  assert.equal(stage(start,true),print.status);
  const next=changes(ready,true,start);
  assert.equal(stage(next,true),ready.status);
  const end=changes(delivered,true,next);
  assert.equal(stage(end,true),delivered.status);
  assert.throws(()=>changes(ready,true,end));
  assert.throws(()=>changes({...delivered,delivered_to:" "},true));
  assert.throws(()=>changes({...ready,ready_date:"2025-03-31"},true));
  assert.throws(()=>changes({...print,copies:"1.2"},true));
});
test("Keep unknown historical print dates without allowing new omissions",()=>{
  const old={...changes(ready,true),sent_to_print_date:null,printing_status:"Collected from Printer"};
  const data={...delivered,sent_to_print_date:""};
  assert.throws(()=>changes(data,true));
  assert.equal(changes(data,true,old).sent_to_print_date,null);
  assert.equal(changes(data,true,old).printing_status,old.printing_status);
});
test("Receipt and return of originals",()=>{
  const doc={document_name:"Deed",document_form:"Original",received_by:"Staff",quantity:"1",received_date:"2025-01-01",status:"Held by LAND VIEW"};
  const held=changes(doc,false);
  assert.equal(held.returned_to,null);
  const returned={...doc,status:"Returned",returned_date:"2025-01-02",returned_to:"Client"};
  assert.equal(changes(returned,false,held).returned_to,"Client");
  assert.throws(()=>changes({...returned,returned_date:"2025-02-30"},false));
  assert.throws(()=>changes({...returned,returned_to:""},false));
  assert.throws(()=>changes({...doc,quantity:"0"},false));
});
test("Register routes limited to management host and GET/POST",async()=>{
  const {managementRoute}=await import("../lib/management-routing.mjs");
  const url="/api/admin/office-registers";
  for(const method of ["GET","POST"]){
    assert.equal(managementRoute(url,method,true),"controller");
    assert.equal(managementRoute(url,method,false),"");
  }
  assert.equal(managementRoute(url,"DELETE",true),"");
});

const {prepare,display,filtersFor}=rules;
const save=(body,book=true,row)=>({...row,...prepare(body,book,"EMP-0002",row)});
const movement={action:"handover",date:"2025-05-01",staff:"Staff",recipient:"Owner",amount:"1"};
test("A book order supports checked partial handovers and reprints",()=>{
 const order=save({...print,action:"add",expected:"2025-04-20",cost:"800.00"});
 assert.throws(()=>save(movement,true,order));
 const ready=save({action:"ready",date:"2025-04-05",staff:"Staff"},true,order);
 const partial=save(movement,true,ready);
 assert.deepEqual(filtersFor(display(partial,true),true),["Partially delivered","Overdue","Incomplete"]);
 assert.throws(()=>save({...movement,amount:"2"},true,partial));
 assert.throws(()=>save({...movement,date:"2025-04-30"},true,partial));
 const final=save(movement,true,partial);
 assert.equal(final.delivery_status,"Delivered");
 assert.equal(display(final,true).meta.history.length,4);
 assert.throws(()=>save(movement,true,final));
 const reprint=save({...print,action:"reprint",source:"DB-0001",reason:"Replacement"});
 assert.equal(display(reprint,true).source,"DB-0001");
 assert.equal(display(reprint,true).meta.out,0);
});
test("Document custody, immutable snapshots, corrections and evidence",()=>{
 const data={action:"add",document_name:"Deed",received_by:"Staff",document_form:"Original",received_date:"2025-01-01",quantity:"2",return_due:"2025-01-20",cabinet:"A"};
 const first=save(data,false);
 const second=save(movement,false,first);
 assert.deepEqual(filtersFor(display(second,false),false),["Partially returned","Originals held","Pending return","Overdue"]);
 assert.throws(()=>save({...data,action:"correct",reason:"count",quantity:"1"},false,second));
 const third=save({...data,action:"correct",reason:"Location",cabinet:"B"},false,second);
 assert.equal(display(third,false).meta.history[0].values.cabinet,"A");
 assert.equal(display(third,false).cabinet,"B");
 const last=save(movement,false,third);
 assert.equal(last.return_status,"Returned");
 assert.throws(()=>save(movement,false,last));
 const file=prepare({action:"attach"},false,"Admin",last,"office-registers/test/test.pdf");
 assert.equal(display(file,false).meta.history.at(-1).file,"office-registers/test/test.pdf");
});
test("Legacy book handover preserves the previous record",()=>{
 const old={...changes(ready,true),sent_to_print_date:null,remarks:"Archive",copies:2};
 const updated=save(movement,true,old);
 const record=display(updated,true);
 assert.equal(record.meta.history[0].values.remarks,"Archive");
 assert.equal(record.meta.out,1);
 assert.equal(record.sent_to_print_date,null);
});
test("Book-ready WhatsApp checks recipient, group switch and current status",async()=>{
 const code=require("node:fs").readFileSync("cloudflare/production/notify.mjs","utf8").replace(/^import .*$/gm,"").replaceAll("export default","const worker =").replaceAll("export ","");
 let balance=0;
 const {submit,build}=new Function("balance",code+"\ndue=balance;return {submit,build}")(()=>Promise.resolve(balance));
 const p={id:"p",project_code:"LV-001",whatsapp_updates_enabled:1,whatsapp_number_status:"active",whatsapp_number_checked_at:"2025-01-10",phone_number_snapshot:"01700000000",whatsapp_checked_phone:"01700000000"};
 const meta={noticeVersion:1,language:"bn",out:0,history:[{action:"add"},{action:"ready"}]};
 let active=false;
 let group=null,status="Ready for Delivery",stored;
 const db={prepare:sql=>({bind:(...args)=>({first:async()=>{
   if(sql.includes("INSERT INTO wa_outbox")){stored=args;return {id:"job"};}
   if(sql.includes("SELECT g.*"))return group;
   if(sql.includes("FROM projects"))return p;
   if(sql.includes("FROM employees"))return {phone_number:"01800000000"};
   if(sql.includes("design_book_register"))return {delivery_status:status,book_type:"Structural Design",copies:2,ready_date:"2026-12-31",remarks:active?"LV-REGISTER-V2\n"+JSON.stringify(meta):null};
   return {enabled:1};
 }})})};
 const input={action:"bookReady",confirmed:true,actor:"admin",book:"BK-LV-001-0123456789AB",projectCode:p.project_code};
 assert.ok((await submit(db,{...input,retry:true})).error);
 assert.equal(stored,undefined);
 active=true;
 assert.equal((await submit(db,input)).queued,true);
 const job=()=>({kind:stored[1],project:stored[2],reference:stored[3],recipient:stored[4],payload:stored[7],created:Date.now()/1000});
 const direct=await build(db,job());
 assert.equal(direct.to,"8801700000000");assert.equal(direct.sender,"EMP-0002");assert.match(direct.message,/স্ট্রাকচারাল ডিজাইন/);
 assert.match(direct.message,/০২ সেট/);assert.match(direct.message,/৩১ ডিসেম্বর ২০২৬/);
 assert.doesNotMatch(direct.message,/বকেয়া/);
 balance=550;assert.match((await build(db,job())).message,/বকেয়া/);
 meta.language="en";
 const en=await build(db,job());assert.match(en.message,/Structural Design/);
 assert.match(en.message,/02 Sets/);assert.match(en.message,/31 December 2026/);
 assert.match(en.message,/outstanding dues/);
 balance=0;assert.doesNotMatch((await build(db,job())).message,/outstanding dues/);
 active=false;assert.equal(await build(db,job()),null);active=true;
 meta.out=1;assert.equal(await build(db,job()),null);meta.out=0;
 p.whatsapp_updates_enabled=0;
 assert.equal(await build(db,job()),null);
 assert.ok((await submit(db,input)).error);
 group={project:"p",jid:"123@g.us",target:"jid:123@g.us",billing:0};
 assert.ok((await submit(db,input)).error);
 group.billing=1;
 assert.equal((await submit(db,input)).queued,true);
 assert.equal((await build(db,job())).groupTarget,group.target);
 status="Delivered";
 assert.equal(await build(db,job()),null);
});
test("Legacy books cannot gain notification eligibility from ready, correction or attachment",()=>{
 const old={...changes(print,true),book_code:"DB-0022",remarks:"file"};
 const ready=save({action:"ready",staff:"Employee",date:"2025-04-01",noticeVersion:1},true,old);
 const corrected=save({...print,action:"correct",reason:"Check",noticeVersion:1},true,ready);
 const evidence=prepare({action:"attach",noticeVersion:1},true,"Admin",corrected,"test.pdf");
 for(const r of [old,ready,corrected,evidence])assert.equal(display(r,true).meta.noticeVersion,undefined);
 const newOrder=save({...print,action:"add"});
 const fresh=save({action:"ready",staff:"Employee",date:"2025-04-01"},true,newOrder);
 assert.equal(display(fresh,true).meta.noticeVersion,1);
 assert.equal(display(fresh,true).meta.language,"bn");
});
test("Repair incomplete delivered records without changing prior evidence",()=>{
 const old={...changes(delivered,true),delivered_to:null,delivered_by:null,sent_to_print_date:null};
 const fixed=save({...delivered,action:"correct",reason:"Verified slip"},true,old);
 assert.equal(fixed.delivered_to,"Owner");assert.equal(fixed.delivered_by,"Staff");
 assert.equal(display(fixed,true).meta.history[0].values.delivered_by,null);
 assert.equal(display(fixed,true).meta.noticeVersion,undefined);
});
test("Aging defaults, explicit deadlines and duplicate normalization",()=>{
 const old=display(changes(ready,true),true);
 assert.ok(filtersFor(old,true).includes("Overdue"));
 assert.ok(!filtersFor({...old,expected:"2099-01-01"},true).includes("Overdue"));
 assert.equal(rules.duplicateKey(print,true),rules.duplicateKey({...print,book_type:" STRUCTURAL "},true));
 assert.notEqual(rules.duplicateKey(print,true),rules.duplicateKey({...print,revision:"R2"},true));
});

test("Bulk delivery updates all eligible versions or none",()=>{
 const {DatabaseSync}=require("node:sqlite");
 const db=new DatabaseSync(":memory:");
 const worker=require("node:fs").readFileSync("cloudflare/production/management.mjs","utf8");
 const sql=worker.split("case \"registerHandover\":")[1].split("env.DB.prepare(`")[1].split("`")[0];
 db.exec("CREATE TABLE design_book_register(id TEXT PRIMARY KEY,project_id,delivery_status,delivered_to,delivered_by,delivered_date,remarks,updated_at); INSERT INTO design_book_register(id,project_id,delivery_status,updated_at) VALUES('a','p','Ready for Delivery','1'),('b','p','Partially delivered','2')");
 const run=(v,project="p")=>db.prepare(sql).all(JSON.stringify(["a","b"].map((id,i)=>({id,version:i?v:"1",delivery_status:"Delivered",delivered_to:"Test",delivered_by:"Staff",delivered_date:"2026-10-01",remarks:"sample"}))),project,"3",2);
 assert.equal(run("old").length,0);
 assert.equal(run("2","wrong").length,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM design_book_register WHERE delivery_status='Delivered'").get().n,0);
 assert.equal(run("2").length,2);
 assert.equal(run("2").length,0);
 db.close();
});
test("Collection alerts, signature validation and monthly filters",()=>{
 const {todayBD,collectionAge,monthRecords,signaturePath}=rules;
 const at=days=>new Date(Date.parse(todayBD())-days*86400000).toISOString().slice(0,10);
 for(const [days,threshold] of [[6,0],[7,7],[14,7],[15,15],[29,15],[30,30]]){
  assert.equal(collectionAge({ready_date:at(days),delivery_status:"Ready for Delivery"}),threshold);
 }
 assert.equal(collectionAge({ready_date:at(60),delivery_status:"Delivered"}),0);
 assert.throws(()=>signaturePath('M0 0L1 1" onload="test'));
 const record=save({...print,action:"add"});
 const ready=save({action:"ready",date:"2025-04-05",staff:"A"},true,record);
 const hand=display(save({...movement,signature:"M0 0L4 6"},true,ready),true);
 assert.equal(hand.meta.history.at(-1).signature,"M0 0L4 6");
 assert.equal(monthRecords([hand],"2025-05",true).length,1);
 assert.equal(monthRecords([hand],"2025-06",true).length,0);
});
