import {spawnSync} from 'node:child_process';
// Same-machine warm start. Data-only selection from the prior verified cone run.
// The renderer still checks each internal digest and performs driver validation.
import fs from 'node:fs';
import {diagnostics,nativeModes} from './native-modes.mjs';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {stopped} from './seed.mjs';
import {checkDrawnOption,drawnPlan} from './lmb-drawn.mjs';
import {verifyTrial} from '../goal-amd11/launch.mjs';
import {checkRecording,pilotRuntime,separateArm,storageVolume} from './lmb-storage.mjs';
const project=resolve(import.meta.dirname,'..');
const prior='play-amd11/logs/2026-12-15T02-35-15-885Z-4k30-cone';
const receipt=join(project,'reports/road/warm.json');
const inventory=[['shaders',/^[a-f0-9]{62}$/,'VSH5'],['pipelines/blobs',/^[a-f0-9]{30}$/,'VICBLOB1']];
function checked(path,directory){
  const s=fs.lstatSync(path);
  assert.ok(!s.isSymbolicLink()&&(directory?s.isDirectory():s.isFile()&&s.nlink===1));
  return s;
}
// This machine's separate local NVMe. Each cache is isolated from trial logs.
// Old reports, saves and replay witnesses still resolve to their original paths.
const offloaded=new Set(['lmb-pad-28','lmb-pad-29','lmb-pad-30','lmb-pad-31','lmb-pad-32','lmb-pad-33','lmb-pad-34','lmb-pad-35','lmb-pad-36','lmb-pad-37','lmb-pad-38','lmb-pad-39','lmb-pad-40','lmb-pad-41','lmb-pad-42','lmb-pad-43','lmb-pad-44','lmb-pad-45','lmb-pad-46','lmb-pad-47','lmb-pad-48','lmb-pad-49']);
export function offloadRoot(mode){
  assert(offloaded.has(mode));
  return join('D:\\','Jjamppong-QA',mode);
}
function isolatedWork(mode,create){
  const volume=storageVolume();
  const path=offloadRoot(mode);
  const check=p=>{
    const st=fs.lstatSync(p,{bigint:true});
    assert(st.dev===volume&&st.isDirectory()&&!st.isSymbolicLink()&&fs.realpathSync.native(p)===p,
           'cache must be on the designated local volume');
  };
  check('D:\\');
  const disk=fs.statfsSync('D:\\',{bigint:true});
  assert(disk.bavail*disk.bsize>=4n*1024n**3n);
  const parent=join(path,'..');
  if(create&&!fs.existsSync(parent))fs.mkdirSync(parent);
  check(parent);
  if(create)fs.mkdirSync(path);
  check(path);
  exact(path,create?[]:['cache']);
  return path;
}
function folder(rel){
  let d=project;checked(d,true);
  for(const n of rel.split('/')){assert.ok(/^[a-zA-Z0-9_.-]+$/.test(n)&&!n.startsWith('.'));d=join(d,n);checked(d,true)}
  return d;
}
export function header(buf,magic){
  return buf.length>48&&buf.toString('latin1',0,magic.length)===magic&&
    (magic==='VICBLOB1'?buf.readBigUInt64LE(8)===BigInt(buf.length-32):
     magic==='VSH5'&&buf.readUInt32LE(4)<8&&buf.readUInt32LE(8)<=buf.length-12&&buf.toString('latin1',12,16)==='DXBC');
}
function exact(dir,names){assert.deepEqual(fs.readdirSync(dir).sort(),[...names].sort())}
function walk(from,to=null,source=false){
  const h=createHash('sha256'),stats={};
  for(const [name,rx,magic] of inventory){
    const dir=join(from,name);
    if(name.includes('/'))checked(join(from,'pipelines'),true);
    checked(dir,true);
    const shards=fs.readdirSync(dir).filter(n=>/^[a-f0-9]{2}$/.test(n)).sort();
    assert.equal(shards.length,256);
    if(!to&&!source)exact(dir,shards);
    let bytes=0,entries=0;
    if(to)fs.mkdirSync(join(to,name),{recursive:true});
    for(const shard of shards){
      const sub=join(dir,shard);
      checked(sub,true);
      if(to)fs.mkdirSync(join(to,name,shard));
      for(const f of fs.readdirSync(sub).sort()){
        assert.match(f,rx);
        const path=join(sub,f),s=checked(path,false);
        assert.ok(s.size>48&&s.size<=32*1024*1024);
        const buf=fs.readFileSync(path);
        assert.equal(buf.length,s.size);
        assert.ok(header(buf,magic),'unexpected '+magic+' entry');
        const tail=checked(path,false);
        assert.ok(s.ino===tail.ino&&s.size===tail.size&&s.mtimeMs===tail.mtimeMs);
        h.update(name+'/'+shard+'/'+f+' '+buf.length+'\n').update(buf);
        if(to)fs.writeFileSync(join(to,name,shard,f),buf,{flag:'wx'});
        bytes+=buf.length;entries++;
      }
    }
    assert.ok(entries>0);stats[name]={bytes,entries};
  }
  return {stats,sha256:h.digest('hex')};
}
export function fill(cache,run,recheck=false){
  stopped();
  const request=JSON.parse(fs.readFileSync(join(folder(prior),'request.json')));
  assert.equal(verifyTrial(join(project,prior),request),'cone');
  const from=folder('play-amd11/tests/43040b13dcdcfc813921/cone/cache');
  assert.equal(cache,folder('play-road/tests/'+run.snapshotSha256.slice(0,20)+'/road/cache'));
  if(!recheck)exact(cache,[]);
  folder('reports/road');assert.ok(!fs.existsSync(receipt));
  const summary=recheck?walk(from,null,true):walk(from,cache);
  stopped();exact(cache,['pipelines','shaders']);exact(join(cache,'pipelines'),['blobs']);
  assert.deepEqual(walk(cache),summary);
  audit(cache,summary);
  stopped();
  fs.writeFileSync(receipt,JSON.stringify({prior,...summary,snapshotSha256:run.snapshotSha256,
    recheck,gpuPayloads:true,cpuImages:false,blake3Checked:true,warmManifest:false,createdLists:false,verifiedAt:new Date().toISOString()},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify(summary));
}
function audit(cache,summary){
  const validator=join(folder('reports/road'),'check_cache.exe');
  checked(validator,false);
  assert.equal(createHash('sha256').update(fs.readFileSync(validator)).digest('hex'),'23253f5645b97551e4665149d25666facccae8ed0475b1c5324dbe550a2c9c74');
  const result=spawnSync(validator,[cache],{shell:false,windowsHide:true,timeout:900000,encoding:'utf8'});
  if(result.error)throw result.error;
  assert.equal(result.status,0,'BLAKE3 cache audit');
  assert.equal(result.stdout.replaceAll('\r',''),inventory.map(([key])=>key+' '+summary.stats[key].entries+' checked\n').join(''));
}

// Prior cone has already stopped. Only its exact recorded GPU cache is
// allowed. No data is read from the running Road session.
export function pairedCache60(digest,create=false){
  const cacheSeed='9dc1907b88c9f0cfffb4719ba5a4195920652970264c8f5ffdc44f21804fe12c';
  assert.equal(digest,create?cacheSeed:'c8e5b03b2452caf7c343af0f434c64b2b25dbd19fc176833af815bd0d25c09b9');
  const work=folder('play-road/tests/'+digest.slice(0,20)+'/road60');
  return certifiedCopy(work,create,cacheSeed,'road60',join(folder('reports/road'),'warm60.json'));
}

export function diagnosticCache(mode,create=false){
  assert.ok(diagnostics.includes(mode));
  const digest='c8e5b03b2452caf7c343af0f434c64b2b25dbd19fc176833af815bd0d25c09b9';
  const work=folder('play-off/tests/'+digest.slice(0,20)+'/'+mode);
  return certifiedCopy(work,create,digest,mode,join(folder(mode.startsWith('atlas-')?'reports/atlas':nativeModes.includes(mode)?'reports/'+mode:'reports/off'),'warm-'+mode+'.json'));
}
export function waterCache(create=false,arm='control',lab=false,drawn=false){
  checkDrawnOption(arm,lab,drawn);
  assert(typeof lab==='boolean'&&(!lab||arm!=='control'));
  assert(arm==='control'||/^pad-[1-9][0-9]?$/.test(arm));
  if(drawn)stopped();
  const work=lab&&separateArm(arm)?checkRecording(join(pilotRuntime(arm),'tests',arm)):
    folder((lab?'play-lmb':'play-water')+'/tests/'+arm);
  return certifiedCopy(work,create,'c8e5b03b2452caf7c343af0f434c64b2b25dbd19fc176833af815bd0d25c09b9',
    (lab?'lmb-':'water-')+arm,join(folder(lab?'reports/vram/lmb-pilot':'reports/vram/water'),'warm-'+arm+'.json'),
    drawn?drawnPlan(project,create):null);
}
export function vramTrialCache(arm,create=false){
  assert(['control','rt','texture','card','copies'].includes(arm));
  const digest='c8e5b03b2452caf7c343af0f434c64b2b25dbd19fc176833af815bd0d25c09b9';
  const work=folder('play-vram2/tests/'+arm);
  return certifiedCopy(work,create,digest,'vram2-'+arm,join(folder('reports/vram/checked'),'warm-'+arm+'.json'));
}
export function vramQualityCache(arm,create=false){
  assert(['control','rt','texture','card','copies'].includes(arm));
  const digest='c8e5b03b2452caf7c343af0f434c64b2b25dbd19fc176833af815bd0d25c09b9';
  const work=folder('play-vram-fsr/tests/'+arm);
  return certifiedCopy(work,create,digest,'vram-fsr-'+arm,join(folder('reports/vram/quality'),'warm-'+arm+'.json'));
}
// Reuse a previous per-file BLAKE3 audit only when the full path + size +
// content SHA-256 of *both* the source and new copy equals that exact inventory.
// Keep this auditable and distinguish it from running check_cache.exe again.
export function priorAudit(bytes,expected){
  const hash=createHash('sha256').update(bytes).digest('hex');
  assert.equal(hash,'73ab4cbf15ef91b21e8cdbe5ffba87c86dd774e1e9b519cef9338aefb5c1ef44');
  assert.deepEqual(JSON.parse(bytes),{...expected,mode:'lmb-pad-3',blake3Checked:true});
  return {source:'warm-pad-3.json',receiptSha256:hash,verifiedInventory:expected.sha256};
}
function certifiedCopy(work,create,cacheSeed,mode,report,plan=null){
  const isolated=offloaded.has(mode);
  if(isolated){
    assert(!plan&&work===join(pilotRuntime(mode.slice(4)),'tests',mode.slice(4)));
    exact(work,['data']);
    if(create)assert(!fs.existsSync(report));
  }
  const selected=isolated?isolatedWork(mode,create):work;
  const cache=join(selected,'cache');
  const expected={stats:{shaders:{bytes:632586570,entries:19177},
    'pipelines/blobs':{bytes:73440238,entries:74483}},sha256:'f5b2ce6303c0a7bf50b385f69669e4cbf2699e94bdbc6cf96bf6ddbb8a2d9bd0'};
  if(create){
    exact(work,['data']);assert.ok(!fs.existsSync(report));
    const req=JSON.parse(fs.readFileSync(join(folder(prior),'request.json')));
    assert.equal(verifyTrial(join(project,prior),req),'cone');
    const from=folder('play-amd11/tests/43040b13dcdcfc813921/cone/cache');
    fs.mkdirSync(cache);checked(cache,true);
    assert.deepEqual(walk(from,cache),expected);
  }
  exact(work,isolated?['data']:['cache','data']);checked(cache,true);exact(cache,['pipelines','shaders']);
  if(isolated)assert.equal(isolatedWork(mode,false),selected);
  checked(join(cache,'pipelines'),true);
  exact(join(cache,'pipelines'),plan&&!create?['blobs',plan.name]:['blobs']);
  assert.deepEqual(walk(cache),expected);
  const record={prior,...expected,snapshotSha256:cacheSeed,blake3Checked:true,mode};
  const reference=join(project,'reports/vram/lmb-pilot/warm-pad-3.json');
  if(/^lmb-pad-(?:[4-9]|[1-9][0-9])$/.test(mode)&&fs.existsSync(reference)
        &&(create||JSON.parse(fs.readFileSync(checkedReceipt(report),'utf8')).blake3Proof)){
    const proof=priorAudit(fs.readFileSync(checkedReceipt(reference)),record);
    Object.assign(record,{blake3Checked:false,blake3Proof:proof});
  }
  if(create){
    if(!record.blake3Proof)audit(cache,expected);
    fs.writeFileSync(report,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
  }
  checked(report,false);
  assert.deepEqual(JSON.parse(fs.readFileSync(report,'utf8')),record);
  if(plan){
    stopped();
    plan.finish(cache,record);
    stopped();
  }
  return cache;
}
function checkedReceipt(file){checked(file,false);return file}
