// Read-only. From Jjamppong: node goal-road/parking-grid.mjs <A.png> <B.png>
// A = reference, B = candidate. STDOUT is a single JSON value including errors.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join,basename} from 'node:path';
import {homedir} from 'node:os';
import {region} from './night-grid.mjs';

const W=3840,H=2160;
const sha=data=>createHash('sha256').update(data).digest('hex');
const round=x=>Math.round(x*10000)/10000||0;
const refs={
  16384:'47cf4c3a91c9ba0a2b65fbb3c93d549c40c0374f9b277e5512124a405a89e26f',
  22694:'452668db7dfb55505a720d4ae1a1edd205bbfdcfa42c52b72ca0a6badf39c659'
};
// Chosen on the two Shadow parking frames, before looking at any Atlas image.
// Fixed disjoint boxes in 4K output coordinates. Never translate for scoring.
export const boxes={
  leftCurb:[24,1020,348,492],planter:[396,900,564,432],lampEdges:[840,528,504,360],
  wallShadow:[2376,216,480,528],frontPost:[3264,372,504,672],rearContact:[1104,1344,672,528],
  chassis:[2172,1692,1056,372],frontWheel:[3264,1380,552,720],
  asphaltControl:[60,1536,660,492],doorControl:[2376,1104,468,480],
  skyControl:[240,36,768,312],palmControl:[1344,252,480,600]
};
const landmarks=['planter','rearContact','frontWheel','palmControl','frontPost'];
const usage='node goal-road/parking-grid.mjs <reference.png> <candidate.png>';
const clip=x=>Math.min(32,Math.max(-32,x));

// Screen-space check only. Signed two-axis gradients retain the sign of
// contrast but suppress a constant brightness shift. Test offsets +/-4 px.
export function alignment(a,b,w,h,rect){
  const [l,t,width,height]=rect;
  assert(a.length===w*h&&b.length===a.length&&l>=6&&t>=6&&l+width+6<=w&&t+height+6<=h);
  const points=[];
  for(let y=t;y<t+height;y+=8)for(let x=l;x<l+width;x+=8){
    const j=y*w+x;
    points.push([j,clip(a[j+2]-a[j-2]),clip(a[j+2*w]-a[j-2*w])]);
  }
  const strong=(x,y)=>Math.max(Math.abs(x),Math.abs(y))>=8;
  const activeA=points.filter(([,x,y])=>strong(x,y)).length;
  const measure=(dx,dy)=>{
    let aa=0,ab=0,bb=0,activeB=0;
    const shift=dx+dy*w;
    for(const [j,x,y] of points){
      const k=j+shift;
      const u=clip(b[k+2]-b[k-2]),v=clip(b[k+2*w]-b[k-2*w]);
      aa+=x*x+y*y;bb+=u*u+v*v;ab+=x*u+y*v;
      activeB+=Number(strong(u,v));
    }
    return {dx,dy,activeB,similarity:Math.min(activeA,activeB)>=80?round(ab/Math.sqrt(aa*bb)):null};
  };
  const zero=measure(0,0);
  let best=zero;
  if(zero.similarity!==null){
    for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
      if(!dx&&!dy)continue;
      const probe=measure(dx,dy);
      if(probe.similarity!==null&&probe.similarity>best.similarity)best=probe;
    }
  }
  return {stride:8,points:points.length,activeA,zero,best,
    warning:zero.similarity===null?'few_landmarks':best.similarity-zero.similarity>.08?'offset_sensitive':
      zero.similarity<.6?'low_similarity':null};
}

function axis(q){
  return {samples:q.samples,share12:q.share12??null,phase12:q.phase12,strength12:q.strength12??null,
    strength6:q.strength6??null,strength24:q.strength24??null,linesWith3:q.linesWith3??0,
    maxLineShare:q.maxLineShare??null,repeated:q.samples<80?null:q.repeated};
}
function measure(luma,w,h,rect){
  const raw=region(luma,w,h,rect);
  const [l,t,width,height]=rect;
  let total=0;
  for(let j=t;j<t+height;j++)for(let i=l;i<l+width;i++)total+=luma[j*w+i];
  const bands={};
  for(const k of ['max12','max20','max28','all']){
    const x=axis(raw.x[k]),y=axis(raw.y[k]);
    bands[k]={x,y,both:[x,y].some(a=>a.repeated===null)?null:x.repeated&&y.repeated};
  }
  const {x,y,both}=bands.max20;
  const sensitivity=Object.fromEntries(Object.entries(bands).map(([k,v])=>[k,v.both]));
  return {meanCode:round(total/(width*height)),both,x,y,sensitivity,
    allEdges:{x:axis(raw.x.all),y:axis(raw.y.all)}};
}
export function compareBox(a,b,w,h,rect){
  const A=measure(a,w,h,rect),B=measure(b,w,h,rect);
  const status=A.both===null||B.both===null?'insufficient_samples':
    A.both?(B.both?'both':'A_only'):(B.both?'B_only':'neither');
  function change(k){
    if(A[k].repeated===null||B[k].repeated===null)return null;
    return {share12pp:round(100*(B[k].share12-A[k].share12)),
      strength12:round(B[k].strength12-A[k].strength12)};
  }
  return {rect,A,B,status,deltaBminusA:{meanCode:round(B.meanCode-A.meanCode),x:change('x'),y:change('y')}};
}

function decoder(){
  const installed=createRequire(import.meta.url);
  let module;
  try{module=installed.resolve('sharp')}catch(e){
    if(e.code!=='MODULE_NOT_FOUND')throw e;
    module=createRequire(join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')).resolve('sharp');
  }
  const sharp=installed(module);sharp.concurrency(1);sharp.cache(false);return sharp;
}
export function checkPNG(bytes){
  assert(bytes.length>=45&&bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&
    bytes.toString('ascii',12,16)==='IHDR'&&bytes.subarray(-8).toString('hex')==='49454e44ae426082',
    'Expected a complete PNG');
  assert(bytes.readUInt32BE(16)===W&&bytes.readUInt32BE(20)===H,'Expected 3840x2160');
  assert(bytes[24]===8&&[2,6].includes(bytes[25]),'Expected an RGB8 or opaque RGBA8 capture');
}
async function read(name,sharp){
  assert(!/^[\\/]{2}|^[a-z]+:\/\//i.test(name),'Local PNG files only');
  const st=statSync(name);
  assert(st.isFile()&&st.size<=96*1024*1024,'Expected a regular local capture under 96 MiB');
  const bytes=readFileSync(name);
  const after=statSync(name);
  assert(st.size===bytes.length&&st.size===after.size&&st.mtimeMs===after.mtimeMs,'Capture still changing');
  checkPNG(bytes);
  const sha256=sha(bytes);
  const input=sharp(bytes,{limitInputPixels:W*H,failOn:'warning'});
  const meta=await input.metadata();
  assert((meta.pages??1)===1&&(meta.orientation??1)===1,'Expected a single unrotated capture');
  const {data,info}=await input.raw().toBuffer({resolveWithObject:true});
  const c=info.channels;
  assert(info.width===W&&info.height===H&&info.depth==='uchar'&&[3,4].includes(c));
  const luma=new Float32Array(W*H);
  for(let i=0,j=0;i<luma.length;i++,j+=c){
    if(c===4&&data[j+3]!==255)throw Error('Non-opaque alpha is unsupported');
    luma[i]=(data[j]+2*data[j+1]+data[j+2])/4;
  }
  const matching=Object.keys(refs).find(key=>refs[key]===sha256);
  return {luma,source:{file:basename(name),bytes:bytes.length,sha256,shadowFrame:matching?+matching:null}};
}

export async function compareFiles(first,second){
  const sharp=decoder(),a=await read(first,sharp),b=await read(second,sharp);
  const areas={},checks={};
  for(const [name,rect] of Object.entries(boxes)){
    areas[name]={role:name.endsWith('Control')?'control':'candidate',...compareBox(a.luma,b.luma,W,H,rect)};
    if(landmarks.includes(name))checks[name]=alignment(a.luma,b.luma,W,H,rect);
  }
  const flags=Object.values(checks).filter(x=>x.warning).length;
  const changes=Object.entries(areas).filter(([,v])=>Math.abs(v.deltaBminusA.meanCode)>=10).map(([k])=>k);
  const summary={};
  for(const key of ['A','B'])summary[key]={
    repeated:Object.keys(areas).filter(k=>areas[k][key].both===true),
    insufficientSamples:Object.keys(areas).filter(k=>areas[k][key].both===null)
  };
  return {A:a.source,B:b.source,sameBytes:a.source.sha256===b.source.sha256,
    roiSelection:{shadowFrames:refs,size:[W,H],coordinates:'Zero-based [left,top,width,height] in output pixels. Fixed before any Atlas input. No image alignment is applied.'},
    codeSHA256:{parkingGrid:sha(readFileSync(new URL(import.meta.url))),nightGrid:sha(readFileSync(new URL('./night-grid.mjs',import.meta.url)))},
    decoder:sharp.versions.sharp,summary,
    scene:{landmarkWarnings:flags,checks,meanCodeChangedByAtLeast10:changes,matched:null},
    areas,interpretation:{
      axes:'X uses vertical edges and Y uses horizontal edges. Samples are correlated edge locations. The main dark-side limit is 20 in (R+2G+B)/4. See sensitivity at 12, 28 and unrestricted.',
      units:'share12 is the fraction within one pixel of 12*k. Uniform phases give 0.25. share12pp is B minus A in percentage points. phase12 is signed output pixels. Strength is circular concentration [0,1].',
      gate:'night-grid.mjs repeated criterion per axis. Fewer than 80 samples on either axis makes both null. A_only and B_only describe detections, not causal changes.',
      landmarks:'Signed contrast similarity sampled every 8 px. Below 0.6 at zero, improvement above 0.08 at offsets up to 4 px or fewer than 80 active points flags a check. No correction. Light, exposure and pose affect it.',
      limits:'Neither and insufficient_samples cannot demonstrate a fix. These frames cannot prove a matched scene, an Atlas effect, a specific shader cause or absence of other artifacts.'}};
}
if(import.meta.main){
  try{
    const args=process.argv.slice(2);
    if(args.length===1&&args[0]==='--help')console.log(JSON.stringify({usage}));
    else{
      if(args.length!==2)throw Error('Expected exactly two local capture paths');
      console.log(JSON.stringify(await compareFiles(...args),null,2));
    }
  }catch(error){
    console.log(JSON.stringify({error:error.code??'analysis_failed',message:error.message,usage}));
    process.exitCode=1;
  }
}
