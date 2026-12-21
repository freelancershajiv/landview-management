const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const file=p=>fs.readFileSync(require('node:path').join(__dirname,'..',p),'utf8');

test('Monitoring restores saved credentials only and respects leases, resets and logout',async()=>{
 const {restoreForMonitor}=await import('../whatsapp-service/session-lifecycle.mjs');
 const calls=[];
 const session={state:{connection:'idle'},status(){return this.state},async connect(flag){calls.push(flag)}};
 await restoreForMonitor(session);
 for(const change of [{connection:'open'},{sock:{}},{connection:'pairing'},{connection:'logged_out'},
   {connection:'reset_failed'},{connection:'lease_waiting'},{resetPromise:{}},{connectingPromise:{}},
   {backoffUntil:Date.now()+60000},{reconnectTimer:{}}]){
    session.state={connection:'disconnected',...change};
    await restoreForMonitor(session);
 }
 assert.deepEqual(calls,[true]);
});

test('Five-minute checks never reserve messages, expose QR data or promote an employee to a queue sender',async()=>{
 const {accountScan}=await import('../whatsapp-service/d1-delivery.mjs');
 const {bot}=await import('data:text/javascript;base64,'+Buffer.from(file('cloudflare/production/notify.mjs').replace(/^import .*$/gm,'')).toString('base64'));
 const sql=new DatabaseSync(':memory:');
 sql.exec(file('cloudflare/production/whatsapp-account-health.sql'));
 sql.exec(`CREATE TABLE employees(employee_code,phone_number,status);
 INSERT INTO employees VALUES('EMP-0001','01700000001','Active'),('EMP-0002','01700000002','Active'),
 ('EMP-0003','01700000003','Inactive'),('EMP-0004','01700000004','Active'),('EMP-0005','01700000005','Active'),
 ('EMP-0006','01700000006','Active'),('EMP-0007','01700000006','Active');`);
 const db={prepare:s=>({bind:(...a)=>({all:()=>({results:sql.prepare(s).all(...a)}),run:()=>sql.prepare(s).run(...a)})})};
 const api=input=>{assert.doesNotMatch(JSON.stringify(input),/PRIVATE/);return bot(db,input)};
 const ids=[];
 await accountScan(async id=>{
    ids.push(id);
    if(id==='EMP-0004')return {connection:'disconnected',retryAfterMs:500};
    if(id==='EMP-0005')return {connection:'pairing',qrDataUrl:'PRIVATE'};
    return {connection:'open',phoneNumber:'8801700000001',ownershipActive:true};
 },api);
 assert.deepEqual(ids,['EMP-0001','EMP-0002','EMP-0004','EMP-0005']);
 const rows=()=>sql.prepare('SELECT * FROM wa_account_health ORDER BY sender').all();
 assert.deepEqual(rows().map(r=>r.state),['connected','mismatch','reconnecting','never_connected']);
 assert.doesNotMatch(JSON.stringify(rows()),/88017|PRIVATE/);
 await accountScan(async id=>{if(id==='EMP-0002')throw Error('unavailable');return {connection:'idle'}},api);
 assert.equal(rows()[0].state,'disconnected');
 assert.equal(rows()[1].state,'unknown');
 assert.ok((await api({action:'poll',code:'EMP-0001'})).error);
 sql.close();
});

test('A stale account check cannot display Connected',()=>{
 const source=file('components/whatsapp-dashboard.tsx').split('function accountStates')[1].split('function AccountBadge')[0];
 const states=Function(require('node:module').stripTypeScriptTypes('function accountStates'+source)+';return accountStates')();
 const employees=[{employee_code:'EMP-0001'}],accounts=[{sender:'EMP-0001',seen:Date.now()/1000,state:'connected'}];
 const read=()=>states({employees,accounts,health:[]})[0].state;
 assert.equal(read(),'connected');accounts[0].seen-=400;assert.equal(read(),'unknown');
});
