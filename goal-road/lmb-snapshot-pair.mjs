// Closed trials only. Fail on mismatched cache receipts, game data or protocols.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {byEngine} from './pilot-quality.mjs';
import {location} from './pilot-review.mjs';
import {metrics} from './lmb-anchor-metrics.mjs';
import {compareFrames} from './camera-shift.mjs';
const json=p=>JSON.parse(read(p));
async function entry(n,mode){
 const id='lmb-pad-'+n;
 const {req,folder,frames,arm}=location(id);
 const {balance,sha256,cardSnapshot,retainUploads,verified,...settings}=req;
 const profile=byEngine(sha256);
 assert(profile?.mode===mode&&balance===id&&verified.engine===sha256&&verified.source===profile.source);
 assert.equal(cardSnapshot,mode==='copy'?true:undefined);
 assert.equal(retainUploads,mode==='retain'?true:undefined);
 const dir=join(base,'reports/vram/lmb-'+mode);
 const {mode:key,...cache}=json(join(folder,'warm-'+arm+'.json'));
 assert.equal(key,id);
 const data=await metrics(n);
 assert.deepEqual(data,json(join(dir,'metrics-'+n+'.json')));
 const {window}=json(join(dir,'review-'+n+'.json'));
 const {frame}=json(join(folder,'minute-'+arm+'.json'));
 return {id,settings,titleHash:verified.titleHash,cache,window,data,picture:join(frames,'frame-'+frame+'.png')};
}
export async function compare(a,b){
 const candidate=byEngine(location('lmb-pad-'+b).req.sha256)?.mode;
 assert(['copy','retain'].includes(candidate),'requires an isolated FSR Quality candidate');
 const first=await entry(a,'anchor'),second=await entry(b,candidate);
 for(const k of ['settings','titleHash','cache'])assert.deepEqual(first[k],second[k],k);
 const alignment={};
 for(const axis of ['x','y']){
   const {action}=await compareFrames([first.picture,first.picture,second.picture],axis);
   const {direction,medianX4kPx,medianY4kPx,agree,matches}=action;
   alignment[axis]={direction,medianX4kPx,medianY4kPx,agree,matches};
 }
 const afterMinusBefore={};
 for(const k of ['fps','low1Fps','meanMs','p95ms','p99ms','maxMs','over50','over100']){
   const val=second.window[k]-first.window[k];
   assert(Number.isFinite(val));
   afterMinusBefore[k]=Number(val.toFixed(6));
 }
 return {before:first.id,after:second.id,afterMinusBefore,alignment,
  saveHash:first.settings.fullDigest,cacheHash:first.cache.snapshotSha256,
  beforeFrame:first.picture,afterFrame:second.picture,
  beforeMeasurement:[first,second].map(x=>({id:x.id,...x.data.rt.beforeCoverage})),
  constraints:'One ordered pair. No driving, native 4K, PS5 Pro or score comparison. Neither scene dynamics nor driver cache is deterministic.'};
}
if(import.meta.main){
 const [a,b,...tail]=process.argv.slice(2);
 assert(!tail.length&&[a,b].every(s=>/^[1-9]\d?$/.test(s)));
 console.log(JSON.stringify(await compare(a,b),null,2));
}
