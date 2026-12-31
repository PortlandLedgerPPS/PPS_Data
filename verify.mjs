import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {strict as assert} from 'node:assert';
const root='https://www.portlandledger.org';
const hash=data=>createHash('sha256').update(data).digest('hex');
const manifest=await (await fetch(root+'/records-manifest.json?sync='+encodeURIComponent((process.env.GITHUB_RUN_ID||'local')+'-'+(process.env.GITHUB_RUN_ATTEMPT||'1')),{redirect:'error'})).json();
const files=manifest.items.filter(x=>x.kind==='attachment');
assert(files.length>0 && files.every(x=>/^https:\/\/www\.portlandledger\.org\/api\/record-files\/[a-f0-9-]{36}$/.test(x.url)&&Number.isSafeInteger(x.size)&&x.size>0&&x.size<=500000000));
assert.equal(files.length,new Set(files.map(f=>f.url)).size);
const pilot=files.find(f=>f.url.endsWith('/7f5bba32-e343-4843-b695-da6d356ceef5'));
if(pilot) {
 const r=await fetch(pilot.url,{redirect:'error'});
 assert.equal(r.status,200);
 assert.equal(hash(Buffer.from(await r.arrayBuffer())),hash(readFileSync('pilot/fio_readiness_profiles_2026-11-09-search.pdf')));
}
console.log(files.length+' public URLs verified in the manifest');
