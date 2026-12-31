// Tag a versioned source archive containing both catalogs and their generator.
// Changes to the status timestamp alone must not create another release.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {strict as assert} from 'node:assert';
const repo='PortlandLedgerPPS/PPS_Data';
const host='https://api.github.com/repos/'+repo;
const directory='https://github.com/'+repo;
const info=JSON.parse(readFileSync('status.json'));
const raw=readFileSync('catalog.json');
const rows=JSON.parse(raw);
const csv=readFileSync('catalog.csv');
assert.equal(rows.length,info.links);
assert.equal(new Set(rows.map(x=>x.sha256)).size,info.files);
assert(info.links>0&&csv.length>0&&Number.isFinite(Date.parse(info.verifiedAt)));
const id=createHash('sha256').update(raw).update(csv).digest('hex').slice(0,20);
const tag='catalog-'+id;
const date=new Date(info.verifiedAt).toISOString().slice(0,10);
if(process.argv.includes('--test')){
 console.log('Catalog snapshot checks passed');
 process.exit(0);
}
assert(process.env.GITHUB_REPOSITORY===repo&&process.env.GITHUB_REF==='refs/heads/main'&&process.env.GH_TOKEN);
const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
assert(/^[0-9a-f]{40,64}$/.test(head));
execFileSync('git',['diff','--exit-code','HEAD','--','catalog.csv','catalog.json','status.json','archive.mjs'],{stdio:'ignore'});
const headers={accept:'application/vnd.github+json',authorization:'Bearer '+process.env.GH_TOKEN,'content-type':'application/json'};
async function api(path,body){
 const res=await fetch(host+path,{method:body?'POST':'GET',redirect:'error',headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)});
 if(res.status===404&&!body)return null;
 if(!res.ok)throw Error('GitHub catalog release HTTP '+res.status);
 return res.json();
}
let r=await api('/releases/tags/'+tag);
if(!r){
 const ref=await api('/git/ref/heads/main');
 assert.equal(ref?.object?.sha,head,'Main changed. Recheck the catalog before tagging.');
 const link=directory+'/blob/'+tag+'/';
 r=await api('/releases',{
   tag_name:tag,target_commitish:head,name:'Portland Ledger catalog | '+date,
   body:info.links+' Ledger attachment links and '+info.files+' distinct downloadable files.\n\n[Browse the CSV]('+link+'catalog.csv) · [Open the JSON]('+link+'catalog.json) · [Current catalog]('+directory+'/blob/main/catalog.csv)\n\nThe source packages include the catalog, verification scripts and pilot. Use the download column for the individual records in the file releases. A record that has since been withdrawn may no longer be available.'
 });
}
assert.equal(r.tag_name,tag);
assert(!r.draft);
console.log('Catalog release',r.html_url);
