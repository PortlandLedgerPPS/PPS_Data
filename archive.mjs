// The catalog publisher has read access only to Ledger's public HTTP endpoints.
// This repository's Actions token is used only for this repository's releases.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {strict as assert} from 'node:assert';
const root='https://www.portlandledger.org',name='PortlandLedgerPPS/PPS_Data';
const repo='https://github.com/'+name;
const api='https://api.github.com/repos/'+name;
const upload='https://uploads.github.com/repos/'+name;
const hash=b=>createHash('sha256').update(b).digest('hex');
const testing=process.argv.includes('--test');
const rehearsal=process.argv.includes('--rehearse');
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const filesURL=root+'/api/record-files/';
const digestPattern=/^[0-9a-f]{64}$/;
const retry=async(fn,n=5)=>{
 for(let i=0;;i++){
  try{return await fn()}catch(e){
   if(i>=n-1||e.fatal)throw e;
   await sleep(Math.max(1250*2**i,e.retry||0));
  }
 }
};
async function response(url,opts={}){
 const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(600000),...opts});
 if(!r.ok){
   const error=Error('HTTP '+r.status+' from '+new URL(url).hostname);
   error.fatal=[401,410,422].includes(r.status);
   const rateLimited=[403,429].includes(r.status);
   const reset=Number(r.headers.get('x-ratelimit-reset'))*1000-Date.now();
   error.retry=Math.max(rateLimited?65000:0,Math.min(600,Number(r.headers.get('retry-after'))||0)*1000);
   if(rateLimited&&r.headers.get('x-ratelimit-remaining')==='0'&&reset>0)error.retry=Math.min(3700000,reset+5000);
   await r.body?.cancel();throw error;
 }
 return r;
}
const publicJSON=async url=>retry(async()=>await(await response(url)).json());
async function github(path,method='GET',data){
 const bytes=Buffer.isBuffer(data);
 if(!path.startsWith('/')||path.includes('..'))throw Error('Invalid repository path');
 const headers={accept:'application/vnd.github+json',authorization:'Bearer '+process.env.GH_TOKEN,
 'content-type':bytes?'application/octet-stream':'application/json'};
 const call=async()=>{
  const r=await response((bytes?upload:api)+path,{headers,method,body:bytes?data:JSON.stringify(data)});
  if(r.status!==204)return r.json();
 };
 return method==='GET'?retry(call):call();
}
async function feed(){
 const [list,publication]=await Promise.all([publicJSON(root+'/records-manifest.json?sync='+encodeURIComponent((process.env.GITHUB_RUN_ID||'local')+'-'+(process.env.GITHUB_RUN_ATTEMPT||'1'))),publicJSON(root+'/api/record-archive')]);
 assert.equal(publication.version,1);
 const visible=new Map(list.items.filter(x=>x.kind==='attachment').map(x=>[x.url,x]));
 const records=new Map();
 for(const item of publication.files){
   assert(idPattern.test(item.id)&&digestPattern.test(item.sha256));
   assert(Number.isInteger(item.size)&&item.size>0&&item.size<=500000000);
   assert(/^(?:[0-9]{1,32}|[a-f0-9-]{36})$/.test(item.record));
   const url=filesURL+item.id,f=visible.get(url);
   if(!f)continue; // newly published file still waiting on the static edition
   assert(f.owner==='record:'+item.record&&f.size===item.size&&!records.has(item.id));
   records.set(item.id,{id:item.id,record:root+'/public-records/'+item.record,documentDate:item.date||'',
     title:f.title,filename:f.name,ledger:url,bytes:item.size,sha256:item.sha256});
 }
 if(!records.size)throw Error('Archive disabled or awaiting verified records');
 return records;
}
async function download(url,a,ledger=false){
 if(ledger){assert(idPattern.test(a.id)&&url===filesURL+a.id)}
 else assert(url.startsWith(repo+'/releases/download/ledger-')&&!url.includes('..'));
 return retry(async()=>{
  const r=await response(url,{redirect:ledger?'error':'follow'});
  if(ledger&&r.headers.get('x-ledger-storage')!=='r2')throw Error('Ledger copy not served from R2');
  if(!ledger&&!['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(new URL(r.url).hostname))throw Error('Invalid distribution host');
  const b=Buffer.from(await r.arrayBuffer());
  if(b.length!==a.bytes||hash(b)!==a.sha256)throw Object.assign(Error('File integrity mismatch: '+a.id),{fatal:true});
  return b;
 });
}
function ext(a) {
 return a.filename.toLowerCase().match(/\.(pdf|docx?|xlsx?|csv|png|jpe?g|pptx?|txt|rtf|zip)$/)?.[0]||'.bin';
}
function csv(v) {
 const s=String(v??'');
 return '"'+(/^[\s]*[=+@\-]/.test(s)?"'":"")+s.replaceAll('"','""')+'"';
}
const compact=(v)=>JSON.stringify(v,null,2)+'\n';
if(testing){
 assert.equal(csv('=ADD(2,1)'),'"\'=ADD(2,1)"');
 assert.equal(csv('One "file"'),'"One ""file"""');
 assert.equal(ext({filename:'../test.PDF'}),'.pdf');
 assert.equal(ext({filename:'x.bad'}),'.bin');
 assert(!idPattern.test('../private'));
 console.log('Archive path and CSV checks passed');
 process.exit(0);
}
if(process.argv.includes('--probe')){
 assert(process.env.GITHUB_REPOSITORY===name&&process.env.GITHUB_REF==='refs/heads/main'&&process.env.GH_TOKEN);
 const r=await github('/releases','POST',{draft:true,tag_name:'probe-'+process.env.GITHUB_RUN_ID+'-'+process.env.GITHUB_RUN_ATTEMPT,target_commitish:process.env.GITHUB_SHA});
 assert(r.draft);
 try{
   const bytes=Buffer.from('Portland Ledger release capability check\n');
   const asset=await github('/releases/'+r.id+'/assets?name=probe.txt','POST',bytes);
   assert.equal(asset.state,'uploaded');
   assert.equal(asset.size,bytes.length);
   if(asset.digest)assert.equal(asset.digest,'sha256:'+hash(bytes));
   await github('/releases/assets/'+asset.id,'DELETE');
   assert(!(await github('/releases/'+r.id+'/assets')).some(x=>x.id===asset.id));
 }finally{
   await github('/releases/'+r.id,'DELETE');
 }
 console.log('Draft upload and removal check passed');
 process.exit(0);
}
const records=await feed();
if(rehearsal){console.log('Eligible public links',records.size);process.exit(0)}
assert(process.env.GITHUB_REPOSITORY===name&&process.env.GITHUB_REF==='refs/heads/main'&&process.env.GH_TOKEN);
const prior=existsSync('catalog.json')?JSON.parse(readFileSync('catalog.json','utf8')):[];
const history=new Map(prior.map(x=>[x.id,x]));
const releases=[],known=new Map();
async function enumerate(path){
 const all=[];
 for(let n=1;;n++){
  const page=await github(path+'?per_page=100&page='+n);
  all.push(...page);
  if(page.length<100)return all;
 }
}
for(const r of (await enumerate('/releases')).filter(r=>/^ledger-\d{4,}$/.test(r.tag_name)).sort((a,b)=>a.tag_name.localeCompare(b.tag_name))){
 assert(!r.immutable&&!r.draft);
 const assets=await enumerate('/releases/'+r.id+'/assets');
 for(const asset of assets){
   const h=asset.name.split('.')[0];
   if(!digestPattern.test(h))continue;
   assert(asset.state==='uploaded'&&(!asset.digest||asset.digest==='sha256:'+h)&&!known.has(h));
   known.set(h,asset);
 }
 releases.push({id:r.id,count:assets.length,tag:r.tag_name});
}
async function newRelease(){
 const n=Number(releases.at(-1)?.tag.slice(7)||0)+1;
 const tag='ledger-'+String(n).padStart(4,'0');
 const r=await github('/releases','POST',{tag_name:tag,target_commitish:process.env.GITHUB_SHA,name:'Portland Ledger records '+n+' | '+new Date().toISOString().slice(0,10),
   body:'Public record files for the [Ledger archive catalog]('+repo+'/blob/main/catalog.csv). Use the SHA-256 column to verify downloads. The source archive contains the catalog generator.'});
 assert(!r.immutable&&!r.draft);
 const created={id:r.id,count:0,tag};
 releases.push(created);return created;
}
const current=new Map(),checked=new Set();
const entries=Array.from(records.values());
const full=process.env.FULL_CHECK==='1'||new Date().getUTCDay()===0||prior.length===0;
let uploaded=0;
for(let offset=0;offset<entries.length;offset+=25){
 const currentFeed=await feed();
 for(const a of entries.slice(offset,offset+25)){
  assert.equal(currentFeed.get(a.id)?.sha256,a.sha256,'Publication changed during upload');
  let asset=known.get(a.sha256);
  if(!asset){
   let r=releases.at(-1);
   if(!r||r.count>=500)r=await newRelease();
   const filename=a.sha256+ext(a);
   const bytes=await download(a.ledger,a,true);
   asset=await retry(async()=>{
    try {
      return await github('/releases/'+r.id+'/assets?name='+filename,'POST',bytes);
    }catch(e){
      // A timed-out upload may already have committed.
      const found=(await enumerate('/releases/'+r.id+'/assets')).find(x=>x.name===filename);
      if(found?.state==='uploaded')return found;
      if(found?.state==='starter'&&found.size===0)await github('/releases/assets/'+found.id,'DELETE');
      if(/HTTP 403|HTTP 429/.test(e.message)){e.fatal=false;e.retry=Math.max(65000,e.retry||0)}
      throw e;
    }
   },8);
   assert.equal(asset.state,'uploaded');
   known.set(a.sha256,asset);
   r.count++;uploaded++;
  }
  assert.equal(asset.size,a.bytes);
  if(asset.digest)assert.equal(asset.digest,'sha256:'+a.sha256);
  const link=asset.browser_download_url;
  const last=history.get(a.id);
  if(!checked.has(a.sha256)&&(full||last?.sha256!==a.sha256||last?.download!==link||!asset.digest)){
    await download(link,a);
    checked.add(a.sha256);
  }
  current.set(a.id,{...a,download:link});
 }
 console.log('Verified '+current.size+' of '+records.size+' links, '+uploaded+' new assets');
}
const final=await feed();
const result=[...current.values()].filter(a=>final.get(a.id)?.sha256===a.sha256);
if(result.length!==current.size||final.size!==result.length)throw Error('Edition changed. Reconcile again.');
const used=new Set(result.map(x=>x.sha256));
const withdrawn=prior.filter(x=>!current.has(x.id));
if(withdrawn.length>Math.max(10,prior.length/10))throw Error('Unusual withdrawal count. Inspect the edition.');
// Never act on a missing or truncated feed alone. Require an explicit 404
// from every former Ledger URL before removing an unreferenced release asset.
for(const h of new Set(withdrawn.map(x=>x.sha256))){
 if(used.has(h)||!known.has(h))continue;
 for(const x of prior.filter(x=>x.sha256===h)){
  assert(idPattern.test(x.id));
  const r=await fetch(filesURL+x.id,{redirect:'error',signal:AbortSignal.timeout(20000)});
  await r.body?.cancel();
  assert.equal(r.status,404,'Old link still published or unavailable temporarily. Review the change.');
 }
 const removed=known.get(h);
 await github('/releases/assets/'+removed.id,'DELETE');
 const probe=await fetch(api+'/releases/assets/'+removed.id,{redirect:'manual',signal:AbortSignal.timeout(20000),headers:{authorization:'Bearer '+process.env.GH_TOKEN}});
 await probe.body?.cancel();
 assert.equal(probe.status,404,'Removal could not be verified');
}
const columns=Object.keys(result[0]);
writeFileSync('catalog.csv',[columns.join(','),...result.map(x=>columns.map(k=>csv(x[k])).join(','))].join('\r\n')+'\r\n');
writeFileSync('catalog.json',compact(result));
writeFileSync('status.json',compact({verifiedAt:new Date().toISOString(),links:result.length,files:used.size,downloadChecks:checked.size,uploaded}));
console.log('Catalog verified',result.length,used.size,checked.size,uploaded);
