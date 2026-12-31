import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {strict as assert} from 'node:assert'
const source=readFileSync('archive.mjs','utf8')
 .replace(/import \{readFileSync,writeFileSync,existsSync,?\} from 'node:fs';/,'const {readFileSync,writeFileSync,existsSync}=globalThis.mockFS;')
 .replace("import {setTimeout as sleep} from 'node:timers/promises';","const sleep=async()=>{};")
const host='https://www.portlandledger.org',repo='https://github.com/PortlandLedgerPPS/PPS_Data',api='https://api.github.com/repos/PortlandLedgerPPS/PPS_Data',up='https://uploads.github.com/repos/PortlandLedgerPPS/PPS_Data'
const sha=b=>createHash('sha256').update(b).digest('hex')
const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002']
const files=ids.map((id,i)=>({id,sha256:sha('test'),size:4,record:String(i+1)}))
const disk=new Map()
globalThis.mockFS={readFileSync:k=>disk.get(k),writeFileSync:(k,v)=>disk.set(k,v),existsSync:k=>disk.has(k)}
process.env.GITHUB_REPOSITORY='PortlandLedgerPPS/PPS_Data';process.env.GITHUB_REF='refs/heads/main';process.env.GH_TOKEN='fixture';process.env.FULL_CHECK='1'
let giveError=1,attempts=0,deleted=0,restored=0,run=0,changed=false,removed=false
let releases=[],assets=[]
globalThis.fetch=async(url,opts={})=>{
 const json=o=>Response.json(o)
 if(url.split('?')[0]===host+'/records-manifest.json')return json({items:files.map(a=>({kind:'attachment',owner:'record:'+a.record,url:host+'/api/record-files/'+a.id,title:'test',name:'test.pdf',size:4}))})
 if(url===host+'/api/record-archive')return json({version:1,files:removed?files.slice(1):files})
 if(url.startsWith(host+'/api/record-files/'))return new Response(changed?'bad!':'test',{status:removed&&url.endsWith(ids[0])?404:200,headers:{'x-ledger-storage':'r2'}})
 if(url.startsWith(api+'/releases?'))return json(releases)
 if(url.startsWith(api+'/releases/')&&url.includes('/assets?'))return json(assets.filter(a=>a.release===Number(url.split('/').at(-2))))
 if(url===api+'/releases'&&opts.method==='POST'){
   const newRelease={...JSON.parse(opts.body),id:releases.length+1};releases.push(newRelease);return json(newRelease)
 }
 if(url.startsWith(up+'/releases/')){
   attempts++
   if(giveError-->0)return new Response('temporary error',{status:502})
   const name=new URL(url).searchParams.get('name'),tag=releases.at(-1).tag_name
   const asset={release:releases.at(-1).id,id:attempts,name,size:opts.body.length,state:'uploaded',digest:'sha256:'+sha(opts.body),browser_download_url:repo+'/releases/download/'+tag+'/'+name}
   assets.push(asset);return json(asset)
 }
 if(url.startsWith(repo+'/releases/download/')){
   const r=new Response(files.find(a=>url.includes(a.sha256))?.sha256===sha('test')?'test':'new!');Object.defineProperty(r,'url',{value:url});restored++;return r
 }
 if(url.startsWith(api+'/releases/assets/')){
   if(opts.method==='DELETE'){deleted++;assets=assets.filter(a=>a.id!==Number(url.split('/').at(-1)));return new Response(null,{status:204})}
   return new Response(null,{status:404})
 }
 throw Error('Unrecognized mock path '+url)
}
const execute=()=>import('data:text/javascript;base64,'+Buffer.from(source).toString('base64')+'#'+(++run))
try{
 await execute();assert.equal(attempts,2);assert.equal(assets.length,1);assert.equal(restored,1)
 await execute();assert.equal(attempts,2);assert.equal(restored,2)
 files[1].sha256=sha('new!');changed=true;await assert.rejects(execute,/integrity mismatch/);assert.equal(attempts,2)
 files[1].sha256=sha('test');changed=false;removed=true;await execute();assert.equal(deleted,0);assert.equal(JSON.parse(disk.get('catalog.json')).length,1)
 files[0].sha256=sha('new!');removed=false;let fetchMock=globalThis.fetch
 globalThis.fetch=async(url,opts)=>url.endsWith('/'+ids[0])&&!removed?new Response('new!',{headers:{'x-ledger-storage':'r2'}}):fetchMock(url,opts)
 await execute();assert.equal(assets.length,2);assert.equal(attempts,3)
 removed=true;await execute();assert.equal(deleted,1);assert.equal(assets.length,1)
 console.log('Passed transient failure, retry, idempotence, mismatched hash, replacement, shared references and withdrawal')
}catch(e){console.error(e.message.slice(0,120));process.exitCode=1}

