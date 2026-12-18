const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const mod=()=>import('../scripts/erp9-recovery.mjs');
const sql=Buffer.from("CREATE TABLE bills(id TEXT PRIMARY KEY, amount TEXT, description TEXT); INSERT INTO bills VALUES('B1','12.34','=2+2'),('B2','0.01','normal');");
async function fixture(m){
  return {async *entries(){for(const name of m.DATABASES)yield {kind:'sql',name,bookmark:'fixture',data:sql};for(const name of m.BUCKETS){yield {kind:'r2',name,key:'media/a',etag:'test',data:Buffer.from('fixture media')};yield {kind:'inventory',name,data:Buffer.from('{"objects":1}')};}}};
}
test('authenticated encryption rejects wrong keys, corruption and entry substitution',async()=>{
 const m=await mod(), key=crypto.randomBytes(32),plain=Buffer.from('private');
 const encrypted=m.seal(plain,key,'entry');assert.deepEqual(m.unseal(encrypted,key,'entry'),plain);
 assert.throws(()=>m.unseal(encrypted,key,'other'));assert.throws(()=>m.unseal(encrypted,crypto.randomBytes(32),'entry'));
 encrypted[20]^=1;assert.throws(()=>m.unseal(encrypted,key,'entry'));
});
test('independent encrypted backup, isolated database rehearsal and safe CSV',async()=>{
 const m=await mod(), key=crypto.randomBytes(32),tmp=await fs.mkdtemp(path.join(os.tmpdir(),'lv-backup-'));
 try{
  const dir=path.join(tmp,'backup'), csv=path.join(tmp,'csv');
  assert.deepEqual(await m.createBackup(await fixture(m),dir,key),{databases:3,objects:2,foreignKeyViolations:0});
  const files=await fs.readdir(dir); for(const file of files)assert.ok(!(await fs.readFile(path.join(dir,file))).includes(Buffer.from('B1')));
  assert.deepEqual(await m.verifyBackup(dir,key,csv),{databases:3,objects:2,foreignKeyViolations:0});
  assert.match(await fs.readFile(path.join(csv,'bills.csv'),'utf8'), /'=2\+2/);
  assert.equal(m.checkSql(sql).financial.bills.sum.amount,'12.35');
  await assert.rejects(m.createBackup(await fixture(m),dir,key));
  await fs.unlink(path.join(dir,'000001.lvb'));await assert.rejects(m.verifyBackup(dir,key));
 }finally{await fs.rm(tmp,{recursive:true,force:true});}
});
test('offline rehearsal denies attaching files and reports historical foreign-key violations',async()=>{
 const m=await mod();assert.throws(()=>m.checkSql(Buffer.from("ATTACH DATABASE '/tmp/landview-unwanted.sqlite' AS test;")));
 const rows=Buffer.from("CREATE TABLE p(id INTEGER PRIMARY KEY); CREATE TABLE c(parent INTEGER REFERENCES p(id)); INSERT INTO c VALUES(12);");
 assert.equal(m.checkSql(rows).foreignKeyViolations,1);
});
test('incomplete inventories cannot publish manifest',async()=>{
 const m=await mod(),key=crypto.randomBytes(32),tmp=await fs.mkdtemp(path.join(os.tmpdir(),'lv-incomplete-'));
 try{
  const dir=path.join(tmp,'backup');await assert.rejects(m.createBackup({async *entries(){yield {kind:'sql',name:m.DATABASES[0],bookmark:'fixture',data:sql}}},dir,key));
  await assert.rejects(fs.access(path.join(dir,'manifest.lvb')));
 }finally{await fs.rm(tmp,{recursive:true,force:true});}
});
test('Cloudflare source polls D1 export without sending API token to signed URL and reads R2',async()=>{
 const m=await mod();let calls=[];
 const f=async(url,opt)=>{url=String(url);calls.push({url,opt});if(url.includes('/d1/database?'))return Response.json({success:true,result:m.DATABASES.map((name,i)=>({name,uuid:'00000000-0000-0000-0000-00000000000'+i}))});
 if(url.endsWith('/query'))return Response.json({success:true,result:[{results:[{name:'bills'}]}]});
 if(url.endsWith('/export'))return Response.json({success:true,result:{status:'complete',at_bookmark:'fixture',result:{signed_url:'https://example.r2.cloudflarestorage.com/dump'}}});
 if(new URL(url).hostname==='example.r2.cloudflarestorage.com')return new Response(sql);
 if(url.includes('/objects?'))return Response.json({success:true,result:[{key:'media/a',size:5,etag:'xyz'}],result_info:{is_truncated:false}});
 if(url.includes('/objects/'))return new Response('hello',{headers:{etag:'"xyz"'}});
 throw Error('unexpected request');};
 let entries=[];for await(const e of m.makeSource('a'.repeat(32),'test-token',f).entries())entries.push(e);
 assert.equal(entries.length,7);
 const signed=calls.filter(c=>new URL(c.url).hostname==='example.r2.cloudflarestorage.com');assert.equal(signed.length,3);
 assert.ok(signed.every(c=>!c.opt.headers&&c.opt.redirect==='error'));
 assert.ok(calls.filter(c=>c.opt.method==='POST').every(c=>c.url.endsWith('/export')||c.url.endsWith('/query')&&JSON.parse(c.opt.body).sql.startsWith('SELECT name FROM sqlite_schema')));
 assert.ok(calls.every(c=>!c.url.includes('restore')));
});
