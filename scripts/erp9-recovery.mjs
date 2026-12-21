import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile, readdir, realpath } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const magic = Buffer.from('LVBACKUP1');
export const DATABASES = ['landview-billing-production','landview-identity-production','landview-visitor-analytics'];
export const BUCKETS = ['landview-site-visit-media','landview-whatsapp-state'];
const CAP = 128 * 1024 * 1024;
const sha = v => createHash('sha256').update(v).digest('hex');
function fail() { throw Error('Recovery validation failed'); }
export function seal(data,key,label) {
  if (!Buffer.isBuffer(key) || key.length !== 32) fail();
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm',key,iv);
  c.setAAD(Buffer.from(label));
  return Buffer.concat([magic,iv,c.update(data),c.final(),c.getAuthTag()]);
}
export function unseal(data,key,label) {
  if (!data.subarray(0,magic.length).equals(magic) || data.length < magic.length+28) fail();
  const d = createDecipheriv('aes-256-gcm',key,data.subarray(magic.length,magic.length+12));
  d.setAAD(Buffer.from(label)); d.setAuthTag(data.subarray(-16));
  return Buffer.concat([d.update(data.subarray(magic.length+12,-16)),d.final()]);
}
export function checkSql(data, csv=false) {
  if (data.length>CAP) fail();
  const p=spawnSync('python3',['-I',join(here,'erp9-recovery-check.py'),...(csv?['--csv']:[])],{input:data,maxBuffer:CAP,timeout:120000,env:{PATH:process.env.PATH??'/usr/bin:/bin'}});
  if(p.status!==0) fail();
  return JSON.parse(p.stdout.toString());
}
const json = o => Buffer.from(JSON.stringify(o));
function summary(data) { const {csv:_,...s}=checkSql(data); return s; }
async function limited(res) {
  if (!res.ok || !res.body) fail();
  const chunks=[];let n=0;
  for await(const chunk of res.body) {n+=chunk.length;if(n>CAP)fail();chunks.push(chunk);}
  return Buffer.concat(chunks);
}
export function makeSource(account,token,fetcher=fetch) {
  if(!/^[a-f0-9]{32}$/.test(account)||!token)fail();
  const base='https://api.cloudflare.com/client/v4/accounts/'+account;
  async function req(path, method='GET', body) {
    return fetcher(base+path,{method,redirect:'error',signal:AbortSignal.timeout(120000),headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  }
  async function api(path,method,body) {
    const res=await req(path,method,body);const data=JSON.parse((await limited(res)).toString());
    if(!data.success)fail();return data;
  }
  return {
    async *entries() {
      const dbs=(await api('/d1/database?per_page=100')).result;
      for(const name of DATABASES) {
        const matches=dbs.filter(x=>x.name===name);
        if(matches.length!==1||!/^[a-f0-9-]{36}$/.test(matches[0].uuid))fail();
        const id=matches[0].uuid;
        const schema=(await api('/d1/database/'+id+'/query','POST',{sql:"SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"})).result[0].results.map(x=>x.name).filter(x=>!x.startsWith('_cf_'));
        if(!schema.length)fail();
        let bookmark, result;
        for(let i=0;i<120;i++) {
          result=(await api('/d1/database/'+id+'/export','POST',{output_format:'polling',dump_options:{compatibility:'d1'},...(bookmark?{current_bookmark:bookmark}:{})})).result;
          bookmark=result.at_bookmark;
          if(result.status==='complete')break;
          if(result.status!=='active'||!bookmark)fail();
          await new Promise(r=>setTimeout(r,5000));
        }
        if(result?.status!=='complete'||!bookmark)fail();
        const url=new URL(result.result.signed_url);
        if(url.protocol!=='https:'||url.username||url.password||url.port||!url.hostname.endsWith('.r2.cloudflarestorage.com'))fail();
        const data=await limited(await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(120000)})); // no API token on signed URL
        yield {kind:'sql',name,bookmark,schema,data};
      }
      for(const bucket of BUCKETS) {
        let cursor='', seen=new Set();
        do {
          const q=new URLSearchParams({per_page:'1000',...(cursor?{cursor}:{})});
          const page=await api('/r2/buckets/'+bucket+'/objects?'+q);
          for(const meta of page.result) {
            if(typeof meta.key!=='string'||seen.has(meta.key)||!meta.etag||!Number.isSafeInteger(meta.size))fail();
            seen.add(meta.key);
            const res=await req('/r2/buckets/'+bucket+'/objects/'+encodeURIComponent(meta.key));
            const data=await limited(res);
            if(data.length!==meta.size||res.headers.get('etag')?.replace(/^"|"$/g,'')!==meta.etag)fail();
            yield {kind:'r2',name:bucket,key:meta.key,etag:meta.etag,httpMetadata:meta.http_metadata??{},customMetadata:meta.custom_metadata??{},data};
          }
          const next=page.result_info?.is_truncated?page.result_info.cursor:'';
          if(page.result_info?.is_truncated&&(!next||next===cursor))fail();
          cursor=next;
        }while(cursor);
        yield {kind:'inventory',name:bucket,data:json({objects:seen.size})};
      }
    }
  };
}
export async function createBackup(source,dir,key) {
  await mkdir(dir,{mode:0o700}); // require a new directory; never overwrite
  const manifest={version:1,startedAt:new Date().toISOString(),entries:[]};
  for await(const item of source.entries()) {
    const id=String(manifest.entries.length).padStart(6,'0');
    if(!Buffer.isBuffer(item.data)||item.data.length>CAP)fail();
    const {data,...meta}=item;
    const entry={...meta,id,size:data.length,digest:sha(data),...(item.kind==='sql'?{check:summary(data)}:{})};
    if(item.kind==='sql'&&item.schema?.some(table=>!(table in entry.check.tables)))fail();
    await writeFile(join(dir,id+'.lvb'),seal(data,key,id),{mode:0o600,flag:'wx'});
    manifest.entries.push(entry);
  }
  manifest.finishedAt=new Date().toISOString();
  validateManifest(manifest);
  await writeFile(join(dir,'manifest.lvb'),seal(json(manifest),key,'manifest'),{mode:0o600,flag:'wx'});
  return verifyBackup(dir,key);
}
function validateManifest(m) {
  if(m.version!==1||!Array.isArray(m.entries))fail();
  const ids=new Set(), kinds=new Set();
  for(const e of m.entries) {
    if(!/^\d{6}$/.test(e.id)||ids.has(e.id)||!['sql','r2','inventory'].includes(e.kind)||!Number.isSafeInteger(e.size)||! /^[0-9a-f]{64}$/.test(e.digest))fail();
    ids.add(e.id);const unique=JSON.stringify([e.kind,e.name,e.key??null]);if(kinds.has(unique))fail();kinds.add(unique);
    if(e.kind==='sql'&&(!DATABASES.includes(e.name)||!e.bookmark||!e.check))fail();
    if(e.kind!=='sql'&&!BUCKETS.includes(e.name))fail();
  }
  for(const name of DATABASES)if(!kinds.has(JSON.stringify(['sql',name,null])))fail();
  for(const name of BUCKETS)if(!kinds.has(JSON.stringify(['inventory',name,null])))fail();
}
export async function verifyBackup(dir,key,csvDir) {
  const m=JSON.parse(unseal(await readFile(join(dir,'manifest.lvb')),key,'manifest'));
  validateManifest(m);
  const files=await readdir(dir);if(files.length!==m.entries.length+1)fail();
  const result={databases:0,objects:0,foreignKeyViolations:0};
  let exports={};
  for(const e of m.entries) {
    const data=unseal(await readFile(join(dir,e.id+'.lvb')),key,e.id);
    if(data.length!==e.size||sha(data)!==e.digest)fail();
    if(e.kind==='sql'){
      const {csv,...check}=checkSql(data,Boolean(csvDir&&e.name===DATABASES[0]));
      if(JSON.stringify(check)!==JSON.stringify(e.check))fail();
      result.databases++;result.foreignKeyViolations+=check.foreignKeyViolations;
      if(csvDir&&e.name===DATABASES[0])exports=csv;
    }else if(e.kind==='inventory'){
      if(JSON.parse(data).objects!==m.entries.filter(x=>x.kind==='r2'&&x.name===e.name).length)fail();
    }else result.objects++;
  }
  if(csvDir){
    await mkdir(csvDir,{mode:0o700});
    for(const [table,csv] of Object.entries(exports))await writeFile(join(csvDir,table+'.csv'),csv,{mode:0o600,flag:'wx'});
  }
  return result;
}
async function outsideRepository(path) {
  const root=resolve(here,'..'), parent=await realpath(dirname(resolve(path)));
  const target=join(parent,resolve(path).split('/').at(-1));
  if(target===root||target.startsWith(root+'/'))fail();
  return target;
}
async function main(){
  const [mode,path,extra]=process.argv.slice(2);
  const hex=process.env.LANDVIEW_BACKUP_KEY_HEX??'';
  if(!/^[a-f0-9]{64}$/i.test(hex)||!path||!['backup','verify','csv'].includes(mode))fail();
  const key=Buffer.from(hex,'hex'),dir=await outsideRepository(path);
  const result=mode==='backup'?await createBackup(makeSource(process.env.CLOUDFLARE_ACCOUNT_ID,process.env.CLOUDFLARE_API_TOKEN),dir,key):await verifyBackup(dir,key,mode==='csv'?await outsideRepository(extra):undefined);
  console.log(JSON.stringify(result)); // only counts, not payload or credentials
  if(result.foreignKeyViolations)process.exitCode=2;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{console.error('Recovery operation failed; no verified completion. Keep partial data private.');process.exitCode=1;});
