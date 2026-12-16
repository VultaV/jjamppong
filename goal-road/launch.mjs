import {fill} from './warm.mjs';
import {modeOf,treatment,tuningEnvironment,viewFlags} from './trials.mjs';
import {verifyCone} from '../goal-cone/variant.mjs';
// One explicit launch per physically separate, hash-verified benchmark copy.
import fs from 'node:fs';
import {join,resolve,dirname,relative,sep,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import {stopped,validateSeed,modes,SeedStore} from './seed.mjs';
const project=resolve(dirname(fileURLToPath(import.meta.url)),'..'),root=join(project,'play-road');
// Road runtime manifest and executable SHA-256. Unset pins block all launches.
const pin='D47396D4E295700A9252301E22CBAB348E64A1A85B689CDD7C511BE9FD9EE3A3', binary='8B97C3CB18CBD124957ADE1669E9E5DF59A69673AD35B0A31E8366845ABC253F';
const ensure=(v,m)=>{if(!v)throw Error(m)};
export const hash=b=>createHash('sha256').update(b).digest('hex');
export const playerHash='69453ce169d5f642dafb319db4f9ba3c71f6a67cb33f795528faaa9ee5e03f4a';
export const playerFrame=join(project,'play-amd3','logs','2026-12-14T15-57-35-324Z-4k30-one-queue','frames','frame-131072.png');
function local(path){
  const rel=relative(project,path);
  ensure(!isAbsolute(rel)&&!rel.startsWith('..'),'outside project');
  let p=project;
  for(const step of ['',...rel.split(sep)]){
    p=join(p,step);
    const s=fs.lstatSync(p);
    ensure(!s.isSymbolicLink()&&(s.isDirectory()||s.isFile()&&s.nlink===1),'linked or invalid object');
  }
  return p;
}
const read=p=>fs.readFileSync(local(p));
function identity(){
  ensure(!/^0{64}$/.test(pin)&&!/^1{64}$/.test(binary),'Road release pins not installed');
  const raw=read(join(root,'files.json'));
  ensure(hash(raw)===pin.toLowerCase(),'unknown Road package');
  const files=JSON.parse(raw.toString('utf8'));
  ensure(files['Jjamppong.exe']?.toLowerCase()===binary.toLowerCase()&&Object.keys(files).length===205,'different engine');
  ensure(hash(read(join(root,'Jjamppong.exe')))===binary.toLowerCase(),'runtime mismatch');
  return files;
}
export function verifyRuntime(){
  const files=identity();
  for(const [name,sha] of Object.entries(files))
    if(name!=='Jjamppong.exe')ensure(hash(read(join(root,name)))===sha.toLowerCase(),'runtime integrity failure');
  for(const item of fs.readdirSync(root)){
    const p=local(join(root,item));
    if(['logs','tests','seeds','cache'].includes(item)){ensure(fs.statSync(p).isDirectory(),'expected data folder');continue}
    if(fs.statSync(p).isFile()){ensure(item==='files.json'||files[item],'unexpected file');continue}
    ensure(['D3D12','fsr','licenses','shader-replace'].includes(item),'unexpected runtime folder');
    for(const name of fs.readdirSync(p))ensure(files[join(item,name)],'unexpected nested runtime file');
  }
  ensure(hash(read(playerFrame))===playerHash,'PLAYER reference changed');
  const titleDir=fs.readFileSync(resolve(project,'../LARP-1.3.0-Stock-20261210-233454/Larp/game-dir.txt'),'utf8').replace(/^\uFEFF/,'').trim();
  ensure(/^c:\\games\\/i.test(titleDir)&&!relative('C:\\games',titleDir).startsWith('..')&&!/[\r\n\0]/.test(titleDir),'invalid game directory');
  const title=join(titleDir,'game_scarlett_master.exe');
  ensure(fs.statSync(title).isFile(),'local title missing');
  return title;
}
export function profile(mode,digest){
  ensure(modes.includes(mode)&&typeof digest==='string'&&/^[0-9a-f]{64}$/.test(digest),'invalid trial');
  const test={distance:1.15,af:16,dof:0,sharp:0.2};
  return {mode:'quality',profile:'4k30',test,oneQueue:true,capture:true,safe:true,scale:2/3,rt:'hardware',fg:false,
    cap:30,heatHaze:false,rtShadows:{directional:'high',local:'high',distant:true,dynamic:true},output:[3840,2160],
    sha256:binary,qaPad:true,thinTraceMs:25,snapshotSha256:digest,fogUInt:mode==='on',fogHeap:mode!=='off',
    ...viewFlags(mode),gridProbe:mode==='probe',trimCopyIdle:mode==='trim',...treatment(mode)};
}
export function trialMode(name,req){
  const mode=modeOf(name);
  ensure(mode&&same(req,mode==='road60'?profile60():profile(mode,req?.snapshotSha256)),'Road trial profile mismatch');
  return mode;
}
export function profile60(){
  return {...profile('road','c8e5b03b2452caf7c343af0f434c64b2b25dbd19fc176833af815bd0d25c09b9'),profile:'4k60',cap:60};
}
// Bind live actions to the receipt for this exact mode and snapshot. Never
// re-read or compare a save slot while the engine may be updating its copy.
export function verifyTrial(run,req){
  const r=resolve(run),parts=relative(root,r).split(sep);
  ensure(parts.length===2&&parts[0]==='logs','Road QA run required');
  const mode=trialMode(parts[1],req),digest=req.snapshotSha256;
  identity();
  verifyCone();
  const work=join(root,'tests',digest.slice(0,20),mode);
  const receipt=JSON.parse(read(join(work,'started.json')));
  ensure(same(receipt,{run:relative(root,r),snapshotSha256:digest,mode}),'trial receipt mismatch');
  ensure(same(JSON.parse(read(join(r,'request.json'))),req),'trial request changed');
  for(const folder of ['cache','data'])ensure(fs.statSync(local(join(work,folder))).isDirectory(),'missing trial directory');
  return mode;
}
export function options(req,paths){
  const {data,cache,frames,trace}=paths;
  ensure(same(req,req.cap===60?profile60():profile('road',req.snapshotSha256)),'invalid Road environment');
  ensure(typeof req.aliasRefresh==='boolean'&&(!req.aliasRefresh||req.aliasShape===true),'invalid Road refresh trial');
  if(req.lightView||req.aliasShape)ensure(req.fogHeap===true&&req.fogUInt===false&&
    req.gridProbe===false&&req.trimCopyIdle===false&&!Object.hasOwn(req,'balance')&&
    ((req.lightView===true&&req.aliasShape===false&&typeof req.skyMips==='boolean')||
     (req.aliasShape===true&&req.lightView===false&&req.skyMips===false)),'invalid Road view trial');
  return {...tuningEnvironment(req),LARP_DATA_DIR:data,LARP_CACHE_DIR:cache,LARP_FSR_PATH:join(root,'fsr'),
    ...(req.lightView?{JJAM_LIGHT_VIEW:'1'}:{}),...(req.aliasShape?{JJAM_ALIAS_SHAPE:'1'}:{}),
    ...(req.aliasRefresh?{JJAM_ALIAS_REFRESH:'1'}:{}),
    LARP_MNK_BINDINGS:join(dirname(data),'bindings.ini'),
    LARP_RESOLUTION:'3840x2160',LARP_DISPLAY_MODE:'borderless',LARP_FRAME_RATE:String(req.cap),
    LARP_UPSCALER:'fsr',LARP_UPSCALER_SCALE:String(req.scale),LARP_FRAME_GENERATION:'off',
    LARP_RT:'hardware',LARP_NO_MODS:'1',LARP_TRAINER:'0',LARP_LOG:'info',LARP_PROMPTS:'auto',
    LARP_DS_TRIGGERS:'1',LARP_ULTRAWIDE:'0',LARP_AMD_GLASS_PREPASS:'0',LARP_REFUSAL_PARK:'0',
    JJAM_RDNA4_SAFE:'1',LARP_SEND_AS_PREPARED:'0',LARP_D3D12_DRED:'hw',LARP_ONE_QUEUE:'1',
    JJAM_RT_REPORT:'1',JJAM_RESIDENCY_REPORT:'1',JJAM_HEAP_REPORT:'1',LARP_THIN_TRACE_MS:String(req.thinTraceMs),LARP_HEAT_HAZE:'0',JJAM_OBJECTS_ONLY:'1',LARP_DRAW_SCALE:String(req.test.distance),
    LARP_DEPTH_OF_FIELD:'0',LARP_TEXTURE_DETAIL:'full',LARP_SHARPENING:String(req.test.sharp),
    LARP_JJAM_AF_FLOOR:'16',LARP_JJAM_FOG_UINT:req.fogUInt?'1':'0',LARP_JJAM_FOG_HEAP:req.fogHeap?'1':'0',JJAM_QA_PAD:'1',
    JJAM_FOG_GRID:req.gridProbe?'1':'0',JJAM_SKY_MIPS:req.skyMips?'1':'0',JJAM_TRIM_COPY_IDLE:req.trimCopyIdle?'1':'0',
    LARP_CAPTURE:frames,LARP_CAPTURE_FULLRES:'1',LARP_FRAMETIMES:trace};
}
export function childEnvironment(parent,req,paths){
  const clean=Object.fromEntries(Object.entries(parent).filter(([key])=>!/^(LARP_|VODKA_|JJAM_|VKD3D_)/i.test(key)));
  return Object.assign(clean,options(req,paths));
}
function validateStaged(data,work){
  ensure(same(fs.readdirSync(local(work)).sort(),['cache','data']),'trial changed while warming');
  ensure(!fs.existsSync(join(work,'bindings.ini')),'unexpected bindings');
  const store=new SeedStore(project);
  const receipt=JSON.parse(read(join(project,'reports/road/warm.json')));
  ensure(store.check(receipt.snapshotSha256,'road').digest===receipt.snapshotSha256&&
    data===join(root,'tests',receipt.snapshotSha256.slice(0,20),'road','data'),'seed changed while warming');
}
export function main(args){
  const [cmd,digest,mode]=args;
  ensure((cmd==='runtime'&&args.length===1)||(['check','play','resume'].includes(cmd)&&args.length===3),'node launch.mjs runtime | check|play <digest> '+modes.join('|'));
  const title=verifyRuntime();
  if(cmd==='runtime'){ console.log(JSON.stringify({files:205,binary,reference:true,title:true,launch:false}));return }
  const req=profile(mode,digest);
  if(mode==='road')verifyCone();
  const resume=cmd==='resume';
  if(resume){
    stopped();
    ensure(digest==='9dc1907b88c9f0cfffb4719ba5a4195920652970264c8f5ffdc44f21804fe12c'&&mode==='road','no corresponding preflight');
    const seed=new SeedStore(project);
    ensure(seed.check(digest,mode).digest===digest,'seed mismatch');
  }
  const data=resume?local(join(root,'tests',digest.slice(0,20),mode,'data')):validateSeed(project,digest,mode);
  const work=dirname(data);
  ensure(!fs.existsSync(join(work,'bindings.ini')),'unexpected input profile');
  ensure(!fs.existsSync(join(work,'started.json')),'this copy has already started');
  const logs=join(root,'logs'),cache=join(work,'cache');
  if(resume){
    ensure(same(fs.readdirSync(work).sort(),['cache','data']),'not an unused trial');
    ensure(same(fs.readdirSync(local(logs)),['2026-12-15T04-00-01-972Z-4k30-road']),'extra trial');
    const first=local(join(logs,'2026-12-15T04-00-01-972Z-4k30-road'));
    ensure(same(fs.readdirSync(first),['frames'])&&same(fs.readdirSync(local(join(first,'frames'))),['bench'])&&
      same(fs.readdirSync(local(join(first,'frames/bench'))),['player.png'])&&hash(read(join(first,'frames/bench/player.png')))===playerHash,'prior trial has activity');
  }else ensure(!fs.existsSync(cache),'trial cache is not empty');
  if(cmd==='check'){console.log(JSON.stringify({mode,settings:req,launch:false}));return}
  stopped();
  if(!fs.existsSync(logs))fs.mkdirSync(logs);
  const run=join(local(logs),new Date().toISOString().replace(/[:.]/g,'-')+'-4k30-'+mode);
  const frames=join(run,'frames'),bench=join(frames,'bench');
  for(const path of (resume?[run,frames,bench]:[cache,run,frames,bench])){fs.mkdirSync(path);local(path)}
  fs.copyFileSync(playerFrame,join(bench,'player.png'),fs.constants.COPYFILE_EXCL);
  ensure(hash(read(join(bench,'player.png')))===playerHash,'player copy changed');
  const env=childEnvironment(process.env,req,{data,cache,frames,trace:join(run,'frametimes.us')});
  if(mode==='road')verifyCone();
  fill(cache,req,resume);
  verifyCone();verifyRuntime();validateStaged(data,work);
  fs.writeFileSync(join(run,'request.json'),JSON.stringify(req,null,2),{flag:'wx'});
  stopped();
  fs.writeFileSync(join(work,'started.json'),JSON.stringify({run:relative(root,run),snapshotSha256:digest,mode}),{flag:'wx'});
  console.log('Run',run);
  const out=fs.openSync(join(run,'play.log'),'wx'),err=fs.openSync(join(run,'play.log.err'),'wx');
  try{
    const r=spawnSync(join(root,'Jjamppong.exe'),['run',title,'--execute','--console','series-x','--','-skipToIIS'],
      {cwd:root,env,stdio:['ignore',out,err],shell:false});
    if(r.error)throw r.error;
    process.exitCode=r.status??1;
  }finally{fs.closeSync(out);fs.closeSync(err)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{main(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=1}
}
