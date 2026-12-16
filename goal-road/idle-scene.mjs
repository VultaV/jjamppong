// A second check after the live in-engine gates. No game or input access.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {resolve,dirname,basename} from 'node:path';
import {checkPNG} from './parking-grid.mjs';
import {sharpModule} from './water-grid.mjs';

const reference={
  id:2048,
  file:resolve(import.meta.dirname,'../play-lmb/logs/2026-12-15T15-10-29-642Z-4k30-lmb-pad-1/frames/frame-2048.png'),
  digest:'9ef77ab40380930585c6fbb71a5c0b8b330cb573a36d6a5243fb14c54a7a11a4'
};
// Fixed 240x135 crop coordinates. Keep the night sky and passing traffic out.
// No translation search. The player, car and hotel must all agree independently.
const zones={
  torso:[116,33,146,71],legs:[106,73,148,124],head:[120,18,145,39],
  door:[147,54,207,104],rearWheel:[62,71,115,110],roof:[145,44,196,74],
  hotel:[144,15,182,43],lamp:[90,43,111,67]
};
function captureBytes({file,id,digest}){
  assert(Number.isSafeInteger(id)&&id>0&&typeof file==='string'&&basename(file)==='frame-'+id+'.png','invalid frame');
  assert(typeof digest==='string'&&/^[0-9a-f]{64}$/.test(digest),'missing or invalid digest');
  const path=resolve(file);
  assert(!/^[\\/]{2}/.test(path)&&realpathSync.native(path)===path,'local capture required');
  const st=lstatSync(path,{bigint:true});
  assert(st.isFile()&&st.nlink===1n&&st.size<=96n*1024n*1024n,'invalid capture file');
  const bytes=readFileSync(path);
  const end=lstatSync(path,{bigint:true});
  assert(st.size===BigInt(bytes.length)&&end.isFile()&&
    ['dev','ino','size','mtimeNs','ctimeNs','nlink'].every(k=>st[k]===end[k]),'capture changing');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),digest,'capture digest mismatch');
  checkPNG(bytes);
  return bytes;
}
async function plane(frame,prior=[]){
  const bytes=captureBytes(frame);
  const source=sharpModule()(bytes,{limitInputPixels:3840*2160,failOn:'warning',ignoreIcc:true});
  const m=await source.metadata();
  assert(m.width===3840&&m.height===2160&&!m.hasAlpha&&m.channels===3&&(m.pages??1)===1&&(m.orientation??1)===1,
    'expected a single native RGB camera frame');
  // Revalidate the exact bytes behind each prepared plane while libvips
  // decodes the last shot. Failures here are terminal, never Unsettled.
  const [data]=await Promise.all([
    source.resize(240,135).greyscale().raw().toBuffer(),
    ...prior.map(async item=>{captureBytes(item)})
  ]);
  assert.equal(data.length,240*135);
  return data;
}
// Zero-mean normalized cross-correlation cancels local brightness and gain.
// Keep an independent absolute motion limit so fades cannot pass by correlation.
function score(a,b,[left,top,right,bottom]){
  let n=0,x=0,y=0,xy=0,xx=0,yy=0,abs=0;
  for(let j=top;j<bottom;j++)for(let i=left;i<right;i++){
    const u=a[j*240+i],v=b[j*240+i];
    n++; x+=u;y+=v;xy+=u*v;xx+=u*u;yy+=v*v;abs+=Math.abs(u-v);
  }
  const vx=xx-x*x/n,vy=yy-y*y/n;
  assert(Math.min(vx,vy)>16*n,'insufficient contrast');
  return {corr:(xy-x*y/n)/Math.sqrt(vx*vy),delta:abs/n};
}
// Only this exception permits another observation. Integrity checks and
// failures after writing an input command are never retried.
export class Unsettled extends Error{
  constructor(message,a,b){super(message);this.frames=[a.id,b.id]}
}
function ordered(a,b){
  assert(a&&b&&a.id<b.id&&dirname(a.file)===dirname(b.file),'two ordered captures in one session required');
}
function compare(a,b,ref,first,last){
  let refA=1,refB=1,still=1,maxChange=0;
  for(const [name,rect] of Object.entries(zones)){
    const u=score(ref,first,rect),v=score(ref,last,rect),motion=score(first,last,rect);
    if(!(Math.min(u.corr,v.corr)>=0.95&&Math.max(u.delta,v.delta)<=21))
      throw new Unsettled('idle scene mismatch in '+name,a,b);
    if(!(motion.corr>=0.98&&motion.delta<=12))
      throw new Unsettled('excessive idle motion in '+name,a,b);
    refA=Math.min(refA,u.corr);refB=Math.min(refB,v.corr);
    still=Math.min(still,motion.corr);maxChange=Math.max(maxChange,motion.delta);
  }
  const round=n=>+n.toFixed(4);
  return {scene:'car-idle-v1',frames:[a.id,b.id],minCorrelation:[round(refA),round(refB)],
    minStill:round(still),maxMeanChange:round(maxChange)};
}
export async function verifyIdle(a,b){
  ordered(a,b);
  return compare(a,b,...await Promise.all([reference,a,b].map(frame=>plane(frame))));
}

// The game limits the number of presents since the last capture. Do two
// full 4K decodes before requesting that capture. No cross-session cache.
const snapshot=({file,id,digest})=>Object.freeze({file,id,digest});
export async function prepareIdle(input){
  const a=snapshot(input);
  const [ref,first]=await Promise.all([plane(reference),plane(a)]);
  let consumed=false;
  return async candidate=>{
    assert(!consumed,'idle observation already consumed');
    consumed=true;
    const b=snapshot(candidate);
    ordered(a,b);
    const last=await plane(b,[reference,a]);
    return compare(a,b,ref,first,last);
  };
}
