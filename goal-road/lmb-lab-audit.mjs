// Offline audit of three closed local trials. No Lab submission or account access.
// node lmb-lab-audit.mjs [verify]    (without arguments, print to stdout)
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {report} from './lmb-report.mjs';
import {ratePair} from './lmb-lab-rates.mjs';
import {minuteEnd} from './pilot-lows.mjs';
import {gpuUsage} from './lmb-anchor-metrics.mjs';
import {nativeMinuteProof} from './pilot-minute-review.mjs';
import {qualityProof} from './pilot-quality.mjs';

const dir=join(base,'reports/vram');
const lab=join(base,'reports/portwatch/scoring-20261215');
const fixed=(n,p=6)=>Number(n.toFixed(p));
const pins={
 29:['a67addf5fd7ea3027f158f0f7b8759750eaca404b207559d21c60a5566cad061','84c3f55bb6148b2c8ef354a4aba572b0a0d8503491b7134078662b7dd2d0ae89','b67c330c909858cf3223ff2114afa08c435a1d78683df89b04a7b8395e2e13f5'],
 32:['b0ba07031d788ddf1d5d4c746f3962f4983b474abaa2c39930f5113009d9291c','8625613a7b3a7d4710d2f4c5e528cbb290d230218f041ddd6c2e5f7cbce2a35d','3499c74d7998d96a401f7c432b884d78974e96ea7b7613f6412b8163ce44ebf5'],
 37:['f7ff7d129c05f25f1e33db2644a8ce41bd1936d4ecd61f6ee6af3a0021fd200b','657eca51bfc4c5de7c8176c76ce865bbd1e74f5460a660be13665bed37f1a84a','a9925924d14947ffdbcefa79044764471ed2e6e36ccc4503b59db2efadbaa20a']
};
const snapshots={
 'lab-engine.js.txt':'2c3c2f571de0214f5c75aee9d0e30e913630cbb8488f993386f8c47e29a1bdbe',
 'lab-hardware.js.txt':'0673362d8ed8e03c3bf0c7df80af26ddd6e34047c3f100ef8242f2a7f1f6b73e',
 'lab-app.js.txt':'d7d8e3e2de4e3d5cb2b9d01993037b19ccb1f240b9a4ee48cb91b8bcaf232ae9',
 'scoring.js.txt':'581b718dd3bdfe1df1ff4ad85e746747acfae0e79e32c26ab885e948e04d63f2',
 'lab.html.txt':'650d1dbe1d85c0011a74fa9439c146b6e80a1a1f8847bb89bea2d12edb755970',
 'community.json':'12a4dd5de6218d40deeb0df431152d98eb571733b7d005dce913a6bc005ce4ca',
 'builds.json':'82a631c0e5c82ea2feb4a979c904f571295fd1576d04d18e76e2a36fa9ef06da'
};
function rules(){
 const texts={};
 for(const [file,pin] of Object.entries(snapshots)){
   const bytes=read(join(lab,file));
   assert.equal(sha(bytes),pin,file);
   texts[file]=bytes.toString().replace(/^\uFEFF/,'');
 }
 // Read known static fragments. No executing scripts from the site.
 const source=texts['lab-engine.js.txt'];
 for(const s of ['LADDER_SHARE = 30','FIDELITY_FULL_FPS = 20','0.4 * tracks.perf + 0.4 * tracks.renderCounted + 0.2 * tracks.memory',
   '0.6 * v + 0.4 * r','fps / 30','LAB_MIN_TESTERS = 25','minutes < 5 ? 0.5 : 1','perfNeff: 6, perfCards: 3, renderNeff: 5, memoryNeff: 5',
   'RTX 4070','Ryzen 7 7700X','3840×2160','2560×1440','FSR, on Quality','Matches the Series X'])assert(source.includes(s),s);
 const hw=texts['lab-hardware.js.txt'];
 assert(hw.includes('minFrames: 300, minSeconds: 60, maxFrames: 200000')&&hw.includes('Math.floor(n / 100)'));
 const anchors=Object.fromEntries(['vram','ram'].map(k=>{
   const line=source.split(/\r?\n/).find(l=>l.trimStart().startsWith(k+': [['));
   return [k,JSON.parse(line.trim().slice(k.length+1).replace(/,$/,''))];
 }));
 assert.deepEqual([anchors.vram[0],anchors.ram[0]],[[8,1],[16,1]]);
 const registry=JSON.parse(texts['builds.json']).builds,community=JSON.parse(texts['community.json']);
 const listed=/jjamppong|짬뽕/i.test(texts['builds.json']+texts['community.json']);
 return {snapshotSha256:snapshots,archive:{updated:community.updated,registry:registry.length,community:Object.keys(community.builds).length,listed},
   reference:'RTX 4070 / Ryzen 7 7700X',graphicReference:'Xbox Series X',referenceFpsForMax:30,fullPictureFromFps:20,
   points:{playable:30,fps:28,picture:28,vram:8.4,ram:5.6},anchors,
   minimum:{performanceEffective:6,distinctCards:3,pictureEffective:5,memoryEffective:5,mainBarTestersInMode:25,allPartsRequired:true},
   scope:'Frozen 2026-12-15 local snapshot. Separate live registry observation in RESULT.md.'};
}
function tick(utc){
 const m=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\.(\d{3,7})Z$/.exec(utc);
 assert(m&&Number.isFinite(Date.parse(utc)),'invalid UTC timestamp');
 return BigInt(Date.parse(m[1]+'Z'))*10000n+BigInt(m[2].padEnd(7,'0'));
}
function summary(values){
 const a=values.toSorted((x,y)=>x-y),n=a.length;
 return {min:a[0],median:(a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2,max:a.at(-1)};
}
// begin/end bound a memory reading. gpu3dBegin/End span a different measurement.
export function memoryWindow(samples,w){
 const lo=tick(w.startUtc),hi=tick(w.endUtc);
 assert(hi>lo&&samples.length>1);
 const first=samples[0],keys=['dedicatedBytes','residentBytes','sharedBytes'];
 let prev=null;
 const rows=[];
 assert(first.package&&first.gpuInstance&&first.birthUtc&&tick(first.birthUtc)<lo);
 for(const [i,r] of samples.entries()){
   assert(r.schema===2&&r.sample===i&&r.package===first.package&&r.gpuInstance===first.gpuInstance&&r.birthUtc===first.birthUtc,'process or sequence drift');
   const a=tick(r.beginUtc),b=tick(r.endUtc);
   assert(a<=b&&(prev===null||a>prev),'invalid sample ordering');
   assert(keys.every(k=>Number.isSafeInteger(r[k])&&r[k]>=(k==='sharedBytes'?0:1)),'missing byte count');
   prev=b;
   if(a>=lo&&b<=hi)rows.push(r);
 }
 assert(tick(first.beginUtc)<lo&&prev>hi&&rows.length>1,'incomplete coverage');
 assert(rows.every((r,i)=>r.sample===rows[0].sample+i),'non-consecutive samples');
 const edges=[lo,...rows.map(r=>tick(r.beginUtc)),hi];
 const maxGapMs=Math.max(...edges.slice(1).map((v,i)=>Number(v-edges[i])/10000));
 assert(maxGapMs<2000,'sparse samples');
 return {count:rows.length,first:rows[0].sample,last:rows.at(-1).sample,maxGapMs,
   ...Object.fromEntries(keys.map(k=>[k,summary(rows.map(r=>r[k]))]))};
}
function value(anchors,x){
 if(x<=anchors[0][0])return 1;
 for(let i=1;i<anchors.length;i++){
   const [a,b]=anchors[i-1],[c,d]=anchors[i];
   if(x<=c)return b+(x-a)*(d-b)/(c-a);
 }
 return 0;
}
export function sensitivity(memory,rules,divisor){
 const v=memory.dedicatedBytes.median/divisor,r=memory.residentBytes.median/divisor;
 assert(v>0&&r>0&&[1e9,2**30].includes(divisor));
 const vr=Math.round(v*10)/10,ram=Math.round(r);
 const lost=rules.points.vram*(1-value(rules.anchors.vram,vr))+rules.points.ram*(1-value(rules.anchors.ram,ram));
 return {bytesPerUnit:divisor,dedicated:fixed(v),resident:fixed(r),shared:fixed(memory.sharedBytes.median/divisor),
   gapToFullVram:fixed(Math.max(0,v-8)),gapToFullRam:fixed(Math.max(0,r-16)),
   roundedInputs:{vram:vr,ram},conditionalMemoryLoss:fixed(lost),conditionalCeiling:Math.round((100-lost)*10)/10};
}

function checkTrial(n,rules){
 const id='lmb-pad-'+n,native=n===32,mode=native?'native-profile':'profile';
 const {req,run}=location(id);
 const folder=join(dir,'lmb-'+mode);
 const metrics=read(join(folder,'metrics-'+n+'.json')),input=read(join(run,'request.json')),closed=read(join(run,'exit.json'));
 assert.deepEqual([sha(metrics),sha(input),sha(closed)],pins[n]);
 const m=JSON.parse(metrics),exit=JSON.parse(closed);
 assert(m.id===id&&exit.code===0&&exit.signal===null);
 const receipt=read(join(folder,'review-'+n+'.json')),memory=read(join(folder,'memory-'+n+'.ndjson'));
 const raw=read(join(run,'play.log.err')),trace=read(join(run,'frametimes.us'));
 for(const [k,b] of Object.entries({review:receipt,memory,frames:trace,log:raw}))assert.equal(sha(b),m[k+'SHA256'],k);
 const review=JSON.parse(receipt),w=review.window,log=raw.toString();
 assert(review.logHash===m.logSHA256&&review.save===req.fullDigest&&review.id===id&&req.balance===id);
 assert(req.sha256===review.exe&&req.verified.source===review.source);
 assert(req.fg===false&&req.rt==='hardware'&&req.cap===(native?30:60)&&req.mode===(native?'off':'quality'));
 assert.deepEqual(req.output,[3840,2160]);
 for(const [k,v] of Object.entries(m.window))assert.equal(w[k],v,k);
 const seen=report(raw),f=seen.water.flags;
 assert(seen.renderReady&&f.hostRtOn&&!f.hostRtOff&&!f.samplesWithFg&&!f.samplesRequestingFg&&!f.deviceFaultMarker&&!f.panicMarker);
 assert(seen.isolated&&/^released seq=7 frame=\d+ interrupted=false$/.test(seen.qa[14]));
 const range=x=>+x[1]>=w.first&&+x[1]<=w.last;
 const routes=[...log.matchAll(/Jjamppong presentation route frame=(\d+) .*swap_w=(\d+) swap_h=(\d+) /g)].filter(range);
 assert(routes.length===review.presentSamples&&routes.length&&routes.every(x=>x[2]==='3840'&&x[3]==='2160'));
 if(native){
   assert.deepEqual(nativeMinuteProof(req,log,w),review.native);
   assert.equal(review.dispatches,0);
 }else{
   assert(req.requiredExtent==='2560x1440'&&req.memory.LARP_UPSCALER==='fsr');
   const times=qualityProof(log).filter(t=>tick(t)>=tick(w.startUtc)&&tick(t)<=tick(w.endUtc));
   assert(times.length>=2&&times.length===review.dispatches);
   const matched=[...log.matchAll(/MRT candidate present_counter=(\d+).*? color_w=2560 color_h=1440 depth_w=2560 depth_h=1440\b/g)].filter(range);
   assert(matched.length&&matched.length===review.matchedMrt);
 }
 const rows=trace.toString().split(/\r?\n/);
 assert.equal(rows.pop(),'');
 const all=rows.map(s=>{assert(/^[1-9]\d*$/.test(s));return Number(s)});
 assert.equal(review.events.find(e=>e.name==='begin').frame+1,w.first);
 assert.equal(minuteEnd(all,w.first),w.last);
 const us=all.slice(w.first-2,w.last-1);
 assert.equal(sha(us.join('\n')+'\n'),w.traceHash);
 const rates=ratePair(us,req.cap);
 assert.equal(rates.frames,w.frames);
 for(const [k,v] of Object.entries(rates.local))assert.equal(v,w[k==='slowestMs'?'maxMs':k],k);
 const samples=memory.toString().trimEnd().split(/\r?\n/).map(s=>JSON.parse(s));
 assert.deepEqual(gpuUsage(samples,w,log.split(' ',1)[0],exit.at,mode),m.gpu);
 const sync=memoryWindow(samples,w);
 assert.equal(sync.count,60);
 return {id,metricsSha256:sha(metrics),requestSha256:sha(input),exitSha256:sha(closed),
   memorySha256:m.memorySHA256,traceSha256:m.framesSHA256,logSha256:m.logSHA256,window:m.window,
   render:{input:req.requiredExtent,output:'3840x2160',rt:'hardware',upscaler:native?'off':'FSR Quality',
     dispatchSamples:review.dispatches,presentSamples:review.presentSamples,matchingMrt:review.matchedMrt,
     sampledGameFg:false,driverAndExternalFgChecked:false},
   labRenderPresetMatches:!native,recognizedLabLogFormat:false,generatedShare:null,
   ...rates,memory:sync,
   memorySensitivity:native?null:{GiB:sensitivity(sync,rules,2**30),decimalGB:sensitivity(sync,rules,1e9)},
   referenceFps:null,seriesXFidelity:null,officialScore:null};
}
export function audit(){
 const criteria=rules(),trials=[29,32,37].map(n=>checkTrial(n,criteria));
 return {schema:1,criteria,trials,
   scope:'Offline only. Memory sensitivity assumes synchronized process medians equal aggregated Lab requirements and every other component is maximal. Numbers cannot establish an official score.',
   absent:['independent evidence for external and driver FG','accepted third-party frame log or in-world FPS screenshot for the Lab','reference hardware normalization','Series X fidelity votes','community reports for this build','PS5 Pro comparison'],
   local:'The timed parked camera minute is neither a five-minute driving test nor a third-party capture. The native trial is outside the Lab preset.'};
}
if(import.meta.main){
 const args=process.argv.slice(2);
 assert(args.length===0||(args.length===1&&args[0]==='verify'),'usage: node lmb-lab-audit.mjs [verify]');
 const r=audit();
 if(args.length){
   assert.deepEqual(JSON.parse(read(join(dir,'lmb-lab/result.json'))),r);
   console.log('Verified 3 closed runs and '+r.trials.reduce((s,t)=>s+t.memory.count,0)+' synchronized memory samples.');
 }else process.stdout.write(JSON.stringify(r,null,2)+'\n');
}
