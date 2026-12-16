// Observations at the last pre-minute snapshots only, with the existing Native 2
// geometry/exposure test. No crop selection, resampling, registration or frame search.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {createRequire} from 'node:module';
import {location} from './pilot-review.mjs';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import scene from './remat-scene.cjs';
import quality from './scale-detail.cjs';
const dir=join(base,'reports/vram/lmb-profile'),w=3840,h=2160;
const sharp=createRequire(join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json'))('sharp');
export async function load(n){
 const id='lmb-pad-'+n;
 const {frames,folder,arm}=location(id);
 const shot=JSON.parse(read(join(folder,'minute-'+arm+'.json')));
 const folderName=n===32?join(base,'reports/vram/lmb-native-profile'):dir;
 const trial=JSON.parse(read(join(folderName,'review-'+n+'.json')));
 assert.equal(shot.id,id);assert.equal(trial.id,id);
 assert(Number.isSafeInteger(shot.frame)&&shot.frame>0&&shot.frame<trial.window.first);
 const raw=read(join(frames,'frame-'+shot.frame+'.png'));
 return decodeScene(id,shot,raw);
}
export async function decodeScene(id,shot,raw){
 assert.equal(sha(raw),shot.digest);quality.checkPNG(raw);
 const image=sharp(raw,{failOn:'warning',limitInputPixels:w*h});
 const meta=await image.metadata();
 assert(meta.format==='png'&&(meta.pages??1)===1&&(meta.orientation??1)===1);
 const {data,info}=await image.raw().toBuffer({resolveWithObject:true});
 const c=info.channels;
 assert(info.depth==='uchar'&&[3,4].includes(c)&&info.width===w&&info.height===h&&data.length===w*h*c);
 const plane=new Float32Array(w*h);
 for(let i=0,k=0;i<plane.length;i++,k+=c){
   if(c===4)assert.equal(data[k+3],255);
   plane[i]=(data[k]+2*data[k+1]+data[k+2])*.25;
 }
 return {id,plane,shot};
}
export function comparison(a,b){
 assert.notEqual(a.shot.digest,b.shot.digest);
 const q=scene.compare(a.plane,b.plane,w,h);
 const good=q.status==='candidate_only'&&q.geometryCandidate&&q.lightCandidate&&!q.failures.length;
 const detail=good?q.checks.filter(r=>r.matched&&r.twoAxes).map(r=>({
   rect:r.rect,...quality.detail(a.plane,b.plane,w,h,r.rect)
 })):null;
 return {from:a.id,to:b.id,...q,detail};
}
export async function scenes(){
 const a=await load(21),b=await load(28),c=await load(29);
 return {scope:'Same pre-measurement frame rule, 4K native output pixels, no registration. Luminosity and edge tests across fixed zones. Reject all detail readings on any failed global gate. Does not test motion, PS5 Pro equivalence or other scenes.',
   decoder:sharp.versions.sharp,inputs:[a.shot,b.shot,c.shot],
   comparisons:[comparison(c,b),comparison(a,b),comparison(a,c)]};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['write','verify'].includes(op));
 const report=await scenes(),path=join(dir,'scatter-scene.json');
 if(op==='write')fresh(path,JSON.stringify(report,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(path)),report);
 for(const f of report.comparisons)console.log(f.from,f.to,f.status,f.failures,f.summary,f.detail?.length);
}
