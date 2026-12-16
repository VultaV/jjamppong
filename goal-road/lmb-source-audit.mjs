// Compare only the selected upstream text sources. No build scripts or binaries run.
import {readFileSync as read,readdirSync} from 'node:fs';
import {join,relative} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=join(import.meta.dirname,'..');
const dir=join(root,'reports/vram/lmb-compare');
const sha=b=>createHash('sha256').update(b).digest('hex');
const artifacts=[
 ['09feacd','v0.5.1','81b6fcc5f94ee8087fe0e34c314f3aa2c67ca264b1486194f63b7834ac14563f'],
 ['42e1644','v0.5.2-hotfix-experimental','747b560abb3377b9ae70ffa96384dd291bc13441d41f7fe4ed6abf0d632c2640']
];
function manifest(path){
 const hashes=new Map();
 for(const entry of readdirSync(path,{recursive:true,withFileTypes:true})){
   if(!entry.isFile()||!/\.(rs|hlsl|hlsli|toml)$/.test(entry.name))continue;
   const file=join(entry.parentPath,entry.name);
   const key=relative(path,file).replaceAll('\\','/');
   hashes.set(key,sha(read(file,'utf8').replaceAll('\r\n','\n')));
 }
 return hashes;
}
export function audit(){
 const versions=artifacts.map(([tag,version,digest])=>{
  const release=JSON.parse(read(join(dir,tag,'release.json'),'utf8').replace(/^\uFEFF/,''));
  const name='larp-more-better-'+version+'-source-'+tag+'.zip';
  assert.equal(release.tag_name,version);
  assert.equal(release.source.name,name);
  assert.equal(release.source.digest,'sha256:'+digest);
  assert.equal(sha(read(join(dir,name))),digest);
  return {version,tag,digest,archive:release.source.browser_download_url,notes:release.html_url};
 });
 const [a,b,c,d]=[join(dir,'09feacd'),join(dir,'42e1644'),join(root,'bench-lmb-minute'),join(root,'bench-lmb-focus')].map(p=>manifest(join(p,'crates')));
 const keys=[...new Set([...a.keys(),...b.keys()])].sort();
 const delta=keys.filter(k=>a.get(k)!==b.get(k));
 const patched=[...new Set([...c.keys(),...d.keys()])].filter(k=>c.get(k)!==d.get(k)).sort();
 assert.deepEqual(patched,['larp-gpu/src/barriers.rs','larp-gpu/src/renderopt.rs']);
 return {versions,extensions:['rs','hlsl','hlsli','toml'],under:'crates/',lineEndings:'LF',
     counts:[a.size,b.size,c.size,d.size],modified:delta.filter(k=>a.has(k)&&b.has(k)).length,
     added:delta.filter(k=>!a.has(k)),removed:delta.filter(k=>!b.has(k)),
     hotfixFilesAlsoInMinute:[...b.keys()].filter(k=>c.has(k)).length,
     hotfixFilesIdenticalToMinute:[...b.keys()].filter(k=>b.get(k)===c.get(k)).length,
     patched,delta:delta.map(k=>({file:k,stable:a.get(k)??null,experimental:b.get(k)??null,minute:c.get(k)??null,focus:d.get(k)??null}))};
}
if(import.meta.main)console.log(JSON.stringify(audit(),null,2));
