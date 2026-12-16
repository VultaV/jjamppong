// Offline only. One invocation per committed diagnostic copy. No shutdown or hot patch.
import fs from 'node:fs';
import {join,relative,resolve,sep} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {verifyRuntime,hash,playerFrame,playerHash} from './launch.mjs';
import {SeedStore,stopped} from './seed.mjs';
import {verifyCone} from '../goal-cone/variant.mjs';
import {flags,visibility,verifyFlags} from './compile-flags.mjs';
import {input as validateInput,modes} from './prepare-atlas.mjs';
import {environment,configure} from './diagnostic.mjs';
import {digest,root} from './prepare60.mjs';

const flagDigest='774ee91f067c440b435bac4adb196efbd55087d872058e124773dd70edef0827';
const dir=join(root,'play-atlas'),report=join(root,'reports/atlas'),logs=join(dir,'logs');
const exe='9A6E1E9287FD20ED5F09F5983510F23116596FAA1EE9584CE82332D9C0286BA4',pin='B684F94B34E96FB074F9342696EDC22085C7139082ECFD5EE0DD6BF640FD3B00';
function check(path,file=false) {
  assert(path.startsWith(root+sep)&&fs.realpathSync.native(path)===path);
  const s=fs.lstatSync(path);
  assert(!s.isSymbolicLink()&&(file?s.isFile()&&s.nlink===1:s.isDirectory()));
  return path;
}
const read=path=>fs.readFileSync(check(path,true));
function integrity() {
  const title=verifyRuntime();
  verifyCone();check(dir);check(report);
  const bytes=read(join(dir,'files.json'));
  assert.equal(hash(bytes),pin.toLowerCase());
  const files=JSON.parse(bytes);
  assert.equal(files['Jjamppong.exe'],exe);
  assert.equal(Object.keys(files).length,205);
  for(const [name,value] of Object.entries(files)){
    const p=resolve(dir,name);
    assert.equal(relative(dir,p),name);
    assert.equal(hash(read(p)),value.toLowerCase());
  }
  for(const n of fs.readdirSync(dir)){
    const p=join(dir,n);
    if(files[n]||n==='files.json')continue;
    check(p);
    if(['logs','tests'].includes(n))continue;
    assert(['fsr','D3D12','licenses','shader-replace'].includes(n));
    for(const entry of fs.readdirSync(p))assert(files[join(n,entry)]);
  }
  const scan=read(join(report,'deployed-scan.log')).toString();
  assert(scan.includes('SHA256 '+exe)&&scan.includes('Jjamppong.exe found no threats.')&&scan.trimEnd().endsWith('ExitCode 0'));
  return title;
}

const reviews=Object.freeze({
  flags:{digest:flagDigest,review:'b64da858b13263b8c411269393034a5185f2bb7c82876381bf4d96b52a5ee61f',path:flags},
  visibility:{digest:'56003fad5f81a7c5eb2f07dd632505aa8c27b23966a38f9ba0c4e8173770f9af',review:'363e51703e8c5b76629c8189902087a3426cb949bf1f2397ec5f5bc95bfbb58c',path:visibility}
});
function validatedVariant(kind){
 const v=reviews[kind],actual=verifyFlags(false,kind);
 assert.equal(actual.digest,v.digest);
 assert.equal(actual.review,v.review);
 const scan=read(join(report,kind+'-scan.log')).toString();
 assert(scan.includes('Scanning '+v.path+' found no threats.')&&scan.includes('ExitCode 0'));
 return v;
}
function configuration(mode,input){
  assert(modes.includes(mode));
  const changed=mode!=='atlas-control',visual=['atlas-visibility','atlas-performance','atlas-calibration'].includes(mode);
  const v=changed?validatedVariant(visual?'visibility':'flags'):null;
  const req={...configure('timing',exe),balance:mode,flagsUInt:changed,flagManifest:v?.digest??null,
    atlasUav:true,fsrTimes:true,inputSha256:input.derived,iniSha256:input.iniSha256};
  if(visual)Object.assign(req,{visibilityUInt:true,qaPad:true,qaDrive:false});
  if(mode==='atlas-performance')Object.assign(req,{mode:'performance',scale:.5});
  if(mode==='atlas-calibration')Object.assign(req,{cardTimes:false,fsrTimes:false});
  return req;
}
// Apply the one changed runtime variable after creating the stock diagnostic environment.
export function calibrationEnvironment(req,env){
  assert.equal(env.LARP_CARD_TIMES,'1');
  assert.equal(env.LARP_GPU_TIMING,undefined);
  assert.equal(req.fsrTimes,req.cardTimes);
  if(req.balance==='atlas-calibration'){
    assert.equal(req.cardTimes,false);
    assert.equal(req.visibilityUInt,true);
    assert.equal(req.mode,'quality');
    assert.equal(req.scale,2/3);
    assert.equal(env.LARP_UPSCALER_SCALE,String(req.scale));
    assert.equal(req.fg,false);assert.equal(req.rt,'hardware');
    env.LARP_CARD_TIMES='0';
  }else{
    assert.equal(req.cardTimes,true);
  }
  return env;
}
export function verifyVisibilityTrial(run,req) {
  const mode='atlas-visibility';
  const rel=relative(logs,run);
  assert(/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-4k60-atlas-visibility$/.test(rel));
  assert.equal(run,join(logs,rel));
  integrity();
  for(const p of [logs,run,join(run,'frames'),join(run,'frames','bench')])check(p);
  assert.equal(hash(read(join(run,'frames','bench','player.png'))),playerHash);
  const original=configuration(mode,{derived:digest,iniSha256:'6e2dc5c9f8963f434ad60c9fbef823543efc8b2d1e013f3563f7d1526baa0b02'});
  assert.deepEqual(req,original);
  assert.deepEqual(JSON.parse(read(join(run,'request.json'))),original);
  const work=join(root,'play-off','tests',digest.slice(0,20),mode);
  for(const p of [work,join(work,'data'),join(work,'cache')])check(p);
  assert.deepEqual(JSON.parse(read(join(work,'started.json'))),
      {package:'play-atlas',run:relative(dir,run),snapshotSha256:digest,mode});
  return mode;
}

export function verify(mode) {
  assert(modes.includes(mode));
  const title=integrity();
  const input=validateInput(mode);
  const {work,data}=input,cache=join(work,'cache');
  const req=configuration(mode,input);
  return {mode,req,work,data,cache,title};
}
function run(args){
  const [action,mode]=args;
  assert(args.length===2&&['verify','play'].includes(action)&&modes.includes(mode));
  if(action==='play')stopped();
  const params=verify(mode),{req,work,data,cache,title}=params;
  if(action==='verify'){console.log(JSON.stringify({req,launch:false}));return}
  stopped();
  if(!fs.existsSync(logs))fs.mkdirSync(logs);
  const run=join(check(logs),new Date().toISOString().replace(/[:.]/g,'-')+'-'+req.profile+'-'+mode);
  const frames=join(run,'frames');
  const env=environment(process.env,'timing',exe,{data,cache,frames,trace:join(run,'frametimes.us')});
  assert.equal(env.LARP_UPSCALER_SCALE,String(2/3));
  env.LARP_UPSCALER_SCALE=String(req.scale);
  assert.equal(env.LARP_UPSCALER_SCALE,mode==='atlas-performance'?'0.5':String(2/3));
  env.JJAM_SHADOW_UAV='1';
  if(req.flagsUInt)env.LARP_SHADER_REPLACE=req.visibilityUInt?visibility:flags;
  if(req.qaPad)env.JJAM_QA_PAD='1';
  assert.equal(env.JJAM_QA_DRIVE,undefined);
  assert.equal(env.JJAM_QA_PAD,req.visibilityUInt?'1':undefined);
  assert.equal(env.LARP_SHADER_REPLACE,join(root,'variants',req.visibilityUInt?'visibility':req.flagsUInt?'flags':'cone'));
  env.LARP_FSR_PATH=join(dir,'fsr');
  assert.equal(env.LARP_UPSCALER,'fsr');calibrationEnvironment(req,env);
  assert.equal(env.LARP_DATA_DIR,join(root,'play-off','tests',digest.slice(0,20),mode,'data'));
  assert.equal(env.LARP_CACHE_DIR,join(work,'cache'));
  for(const d of [run,frames]){fs.mkdirSync(d);check(d)}
  if(req.qaPad){
    const b=join(frames,'bench');fs.mkdirSync(b);check(b);
    const reference=join(b,'player.png');
    fs.copyFileSync(playerFrame,reference,fs.constants.COPYFILE_EXCL);
    assert.equal(hash(read(reference)),playerHash);
  }
  assert.equal(integrity(),title);
  assert.equal(new SeedStore(root).diagnostic(mode).derived,req.inputSha256);
  stopped();
  fs.writeFileSync(join(run,'request.json'),JSON.stringify(req,null,2),{flag:'wx'});
  fs.writeFileSync(join(work,'started.json'),JSON.stringify({package:'play-atlas',run:relative(dir,run),snapshotSha256:digest,mode}),{flag:'wx'});
  const out=fs.openSync(join(run,'play.log'),'wx'),err=fs.openSync(join(run,'play.log.err'),'wx');
  try{
    console.log('Diagnostic',run);
    const r=spawnSync(join(dir,'Jjamppong.exe'),['run',title,'--execute','--console','series-x','--','-skipToIIS'],
      {cwd:dir,env,stdio:['ignore',out,err],shell:false});
    if(r.error)throw r.error;
    process.exitCode=r.status??1;
  }finally{fs.closeSync(out);fs.closeSync(err)}
}
if(import.meta.main){
  try{run(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=1}
}
