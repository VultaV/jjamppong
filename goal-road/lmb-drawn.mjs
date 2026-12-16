// One repeat of the FSR trial. Only the exact live-draw history is portable.
// Leave the normal GPU inventory and the source cache untouched.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';

const run='2026-12-15T16-16-06-519Z-4k60-lmb-pad-8';
const source='play-lmb/tests/pad-8', logs='play-lmb/logs/'+run;
const reports='reports/vram/lmb-pilot', work='play-lmb/tests/pad-10';
const name='drawn-pipelines.txt', history='cache/pipelines/'+name;
const receipt=reports+'/drawn-pad-10.json';
const pins=Object.freeze({
  start:'01a83b413e0d9789c06b06275e3086f6d8f04b17de124cab11cf210b7bd1b6d2',
  request:'b4ab0d3f81b2edfaed3092259c06a0f9ebeed77a567910760b74e5a18aa92e30',
  exit:'88c23c35f3a43a98faf69459c90e013e1d54ee1ab990a205143a13824aaa469a',
  seed:'1a711089d610d1371ccaadea017485bbe5f1df8e783cbbdff69b41dea4a0d76e',
  warm:'9bd53330e9740d4f6aff3564e51988dc63398a045015fd57d8e31231f8db6458',
  drawn:'e1fdb79c8e38faa3dd4df83d656e65ef697225ed54d6d4d536f396953d3bea52',
});
const sha=b=>createHash('sha256').update(b).digest('hex');

function inspect(root,file,dir=false){
  assert.equal(resolve(root),root);
  const rel=relative(root,file);
  assert(!rel.startsWith('..')&&join(root,rel)===file);
  const stat=fs.lstatSync(file,{bigint:true});
  assert(!stat.isSymbolicLink()&&fs.realpathSync.native(file)===file);
  assert(dir?stat.isDirectory():stat.isFile()&&stat.nlink===1n);
  if(file!==root)inspect(root,dirname(file),true);
  return stat;
}
function read(root,rel,hash){
  const path=join(root,rel),before=inspect(root,path);
  assert(before.size>0n&&before.size<=65536n);
  const data=fs.readFileSync(path),after=inspect(root,path);
  for(const field of ['dev','ino','size','mtimeNs','ctimeNs'])assert.equal(after[field],before[field]);
  assert.equal(BigInt(data.length),before.size);
  assert.equal(sha(data),hash,rel+' changed');
  return data;
}
function absent(root,rel){
  const path=join(root,rel);
  inspect(root,dirname(path),true);
  assert(!fs.lstatSync(path,{throwIfNoEntry:false}),rel+' already exists');
}
function input(root){
  const start=JSON.parse(read(root,source+'/started.json',pins.start));
  const request=JSON.parse(read(root,logs+'/request.json',pins.request));
  const end=JSON.parse(read(root,logs+'/exit.json',pins.exit));
  const seed=JSON.parse(read(root,reports+'/seed-pad-8.json',pins.seed));
  const warm=JSON.parse(read(root,reports+'/warm-pad-8.json',pins.warm));
  assert.equal(start.run,'logs\\'+run);
  assert(start.mode==='lmb-pad-8'&&start.mode===warm.mode&&start.mode===request.balance);
  assert(end.code===0&&end.signal===null&&start.sha256===request.sha256);
  assert(request.mode==='quality'&&request.profile==='4k60'&&request.rt==='hardware'&&request.fg===false);
  assert.deepEqual(seed,{slots:request.slots,digest:request.inputSha256,fullDigest:request.fullDigest});
  const data=read(root,source+'/'+history,pins.drawn);
  assert.equal(data.length,40755);
  const keys=data.toString('latin1').split('\n');
  assert.equal(keys.pop(),'');
  assert(keys.length===1235&&new Set(keys).size===keys.length&&keys.every(k=>/^[a-f0-9]{32}$/.test(k)));
  const proof={mode:'lmb-pad-10',prior:logs,source:source+'/'+history,target:work+'/'+history,
    profile:request.profile,engine:request.sha256,inventory:warm.sha256,fullDigest:seed.fullDigest,
    keys:keys.length,bytes:data.length,sha256:pins.drawn,sourceHashes:pins};
  return {data,seed,proof};
}

export function checkDrawnOption(arm,lab,drawn){
  assert.equal(typeof drawn,'boolean');
  assert.equal(drawn,lab===true&&arm==='pad-10','drawn history is reserved for FSR pilot pad-10');
}

// Preflight happens before copying any save data. Re-read the pinned inputs
// after the much longer base inventory check and never replace a prior file.
export function drawnPlan(root,create){
  assert.equal(typeof create,'boolean');
  const {seed}=input(root);
  if(create)for(const key of ['warm','drawn','seed','input'])absent(root,reports+'/'+key+'-pad-10.json');
  return {seed,name,finish(cache,record){
    assert.equal(cache,join(root,work,'cache'));
    assert.equal(record.mode,'lmb-pad-10');
    const {data,proof}=input(root);
    assert.equal(record.sha256,proof.inventory);
    const file=work+'/'+history,bytes=Buffer.from(JSON.stringify(proof,null,2)+'\n');
    const pipelines=join(cache,'pipelines');
    inspect(root,pipelines,true);
    inspect(root,join(pipelines,'blobs'),true);
    absent(root,work+'/started.json');
    if(create){
      assert.deepEqual(fs.readdirSync(pipelines),['blobs']);
      absent(root,file);
      absent(root,receipt);
      fs.writeFileSync(join(root,file),data,{flag:'wx'});
    }
    assert.deepEqual(fs.readdirSync(pipelines).sort(),['blobs',name]);
    read(root,file,pins.drawn);
    if(create)fs.writeFileSync(join(root,receipt),bytes,{flag:'wx'});
    read(root,receipt,sha(bytes));
  }};
}
