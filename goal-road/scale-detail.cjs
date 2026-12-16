'use strict';
// Offline, read-only. node goal-road/scale-detail.cjs A.png B.png
// A = reference, B = candidate. No resizing, registration, file writes or network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {createRequire} = require('node:module');
const {homedir} = require('node:os');
const W = 3840, H = 2160;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const round = x => Math.round(x * 1e5) / 1e5;
const anchor = 'play-atlas/logs/2026-12-15T05-38-03-168Z-4k60-atlas-flags/frames/frame-16384.png';
const anchorHash = '93f2f51253b56bfdf87407bef608ef9d373603a7dd64c709a1b0f528bd09e375';
const visibilityHash = 'fefdbabfc12d09961a7319748ef8f3a8e03b2db141063617c653bc25adce0b04';

// Chosen on the two Atlas Quality #16384 captures. Exclude the actor, passing
// traffic on the left, and the more mobile palm crowns. Vehicle = guard only.
const boxes = {
  hotelFacade: ['edge', 424, 710, 700, 350],
  // Exclude the lower landing at y~1002. A local light/occlusion change
  // of 37 codes between the two Quality baselines failed the patch gate.
  stairs: ['edge', 1268, 746, 260, 174],
  balcony: ['edge', 2368, 334, 510, 298],
  door03: ['edge', 3460, 432, 352, 404],
  curb: ['edge', 24, 1384, 402, 94],
  asphalt: ['texture', 128, 1520, 584, 400],
  sky: ['control', 256, 44, 800, 304],
  rearWheel: ['guard', 1296, 1332, 436, 442],
  frontWheel: ['guard', 3264, 1380, 552, 720]
};
const policies = {
  stride: 5, searchRadiusPx: 4, minFeatures: 45, minSimilarity: 0.80,
  minGuardSimilarity: 0.72, maxGainForShift: 0.016, guardTolerancePx: 1,
  maxMeanChange: 7, maxPatchDifference: 19, cellPx: 32,
  minMidRms: 1.0, minFineRms: 0.18, alternatingDelta: 4
};
function validate(a, b, w, h, [x,y,n,m]) {
  assert(a.length === w*h && b.length === w*h);
  assert([x,y,n,m].every(Number.isSafeInteger) && n > 0 && m > 0 &&
    x >= 8 && y >= 8 && x+n+8 <= w && y+m+8 <= h, 'bad ROI');
}
// Signed gradients across six pixels, smoothed along each edge. Coordinate
// search is diagnostic only. Scored pixels stay at their original coordinates.
function alignment(a,b,w,h,rect,guard=false) {
  validate(a,b,w,h,rect);
  const [x,y,n,m] = rect, p = policies, points = [];
  const grad = (z,i,d,t) => {
    const j=i+3*d,k=i-3*d;
    return Math.max(-32,Math.min(32, (z[j-t]+2*z[j]+z[j+t]-z[k-t]-2*z[k]-z[k+t])/4));
  };
  let aa=0, active=0;
  for(let v=y;v<y+m;v+=p.stride) for(let u=x;u<x+n;u+=p.stride) {
    const i=v*w+u, g=grad(a,i,1,w), f=grad(a,i,w,1);
    points.push([i,g,f]); aa+=g*g+f*f;
    active+=Number(Math.max(Math.abs(g),Math.abs(f))>=8);
  }
  function probe(dx,dy) {
    let bb=0, ab=0, count=0;
    const d=dy*w+dx;
    for (const [i,g,f] of points) {
      const r=grad(b,i+d,1,w),s=grad(b,i+d,w,1);
      bb+=r*r+s*s; ab+=r*g+s*f;
      count+=Number(Math.max(Math.abs(r),Math.abs(s))>=8);
    }
    return {dx,dy,activeB:count,similarity:Math.min(active,count)<p.minFeatures ? null : round(ab/Math.sqrt(aa*bb))};
  }
  const zero=probe(0,0), radius=p.searchRadiusPx;
  let best=zero;
  if(zero.similarity!==null) for(let j=-radius;j<=radius;j++)for(let i=-radius;i<=radius;i++){
    if(i===0&&j===0)continue;
    const t=probe(i,j);
    if(t.similarity!==null&&t.similarity>best.similarity)best=t;
  }
  const delta=Math.max(Math.abs(best.dx),Math.abs(best.dy));
  const shifted=delta>(guard?p.guardTolerancePx:0)&&best.similarity-zero.similarity>p.maxGainForShift;
  const min=guard?p.minGuardSimilarity:p.minSimilarity;
  return {activeA:active,zero,best,reason:zero.similarity===null?'insufficient_features':
    shifted&&best.similarity>=min?'displaced_geometry':
    zero.similarity<min?'unmatched_geometry':null};
}
// Local illumination or occlusion check. Use complete tiles plus partial
// margins merged into the preceding tile to avoid a one-pixel edge vote.
function light(a,b,w,h,rect) {
  validate(a,b,w,h,rect);
  const [x,y,n,m]=rect, s=policies.cellPx;
  const nx=Math.max(1,Math.floor(n/s)),ny=Math.max(1,Math.floor(m/s));
  let total=0, worst=0, location=null;
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const l=x+i*s,t=y+j*s,r=i===nx-1?x+n:l+s,bt=j===ny-1?y+m:t+s;
    let sum=0;
    for(let v=t;v<bt;v++)for(let u=l;u<r;u++)sum+=b[v*w+u]-a[v*w+u];
    total+=sum;
    const d=Math.abs(sum/((r-l)*(bt-t)));
    if(d>worst){worst=d;location=[l,t,r-l,bt-t]}
  }
  const mean=total/(n*m);
  return {meanChange:round(mean),worstPatchChange:round(worst),location,
    reason:Math.abs(mean)>policies.maxMeanChange?'exposure_change':
      worst>policies.maxPatchDifference?'local_lighting_or_motion':null};
}
function gate(a,b,w,h,regions=boxes) {
  const checks={}, failures=[], warnings=[];
  for(const [key,[role,...rect]] of Object.entries(regions)) {
    const geometry=role==='edge'||role==='guard'?alignment(a,b,w,h,rect,role==='guard'):null;
    const exposure=light(a,b,w,h,rect);
    if(geometry?.reason)failures.push(key+'/'+geometry.reason);
    if(geometry&&(geometry.best.dx||geometry.best.dy))warnings.push(key+'/offset_sensitive');
    if(exposure.reason)failures.push(key+'/'+exposure.reason);
    checks[key]={geometry,exposure};
  }
  return {ok:failures.length===0,failures,warnings,checks};
}

// High band is a one-pixel discrete Laplacian. Medium-scale contrast is
// measured independently over six-pixel spans. Normalize both images by
// their own contrast, and project B onto A without searching for a shift.
function detail(a,b,w,h,rect) {
  validate(a,b,w,h,rect);
  const [x,y,n,m]=rect,N=n*m;
  let aa=0, bb=0, ab=0, ma=0, mb=0, ax=0, ay=0, bx=0, by=0;
  const fine=(z,i)=>z[i]-(z[i-1]+z[i+1]+z[i-w]+z[i+w])/4;
  const mid=(z,i)=>((z[i+3]-z[i-3])**2+(z[i+3*w]-z[i-3*w])**2)/2;
  function alt(z,i,d) {
    const t=policies.alternatingDelta;
    const q=z[i]-z[i-d],r=z[i+d]-z[i],s=z[i+2*d]-z[i+d];
    return Number((q>=t&&r<=-t&&s>=t)||(q<=-t&&r>=t&&s<=-t));
  }
  for(let v=y;v<y+m;v++)for(let u=x;u<x+n;u++){
    const i=v*w+u,p=fine(a,i),q=fine(b,i);
    aa+=p*p; bb+=q*q; ab+=p*q;
    ma+=mid(a,i); mb+=mid(b,i);
    ax+=alt(a,i,1);ay+=alt(a,i,w);bx+=alt(b,i,1);by+=alt(b,i,w);
  }
  const describe=(f,g,j,k)=>({fineRms:round(Math.sqrt(f/N)),midRms:round(Math.sqrt(g/N)),
    alternatingPer1000:{x:round(1000*j/N),y:round(1000*k/N)}});
  const A=describe(aa,ma,ax,ay),B=describe(bb,mb,bx,by);
  const useful=Math.min(ma,mb)>=N*policies.minMidRms**2&&aa>=N*policies.minFineRms**2;
  const delta={x:round(1000*(bx-ax)/N),y:round(1000*(by-ay)/N)};
  const ratio=useful?Math.sqrt(ma/mb):null;
  return {A,B,deltaAlternatingPer1000:delta,relative:useful?{
    midContrastBtoA:round(1/ratio),
    normalizedFineBtoA:round(Math.sqrt(bb/aa)*ratio),
    coherentBtoA:round(ab/aa*ratio),
    orthogonalBtoA:round(Math.sqrt(Math.max(0,bb/aa-(ab/aa)**2))*ratio),
    fineCorrelation:bb?round(ab/Math.sqrt(aa*bb)):null
  }:null};
}
function compare(a,b,w,h,regions=boxes,externalFailures=[]) {
  const pair=gate(a,b,w,h,regions);
  if(!pair.ok||externalFailures.length)return {status:'rejected',pair,externalFailures,areas:null,summary:null};
  const areas={},values=[];
  for(const [key,[role,...rect]] of Object.entries(regions)){
    if(role==='guard')continue;
    const data=detail(a,b,w,h,rect);
    if(role==='control')data.relative=null;
    if(data.relative)values.push(data.relative);
    areas[key]=data;
  }
  function median(key) {
    const d=values.map(v=>v[key]).sort((a,b)=>a-b), n=d.length;
    return n?round((d[n>>1]+d[(n-1)>>1])/2):null;
  }
  return {status:'comparable_static_rois',pair,areas,summary:{validROIs:values.length,
    medianNormalizedFine:median('normalizedFineBtoA'),medianCoherent:median('coherentBtoA'),
    medianOrthogonal:median('orthogonalBtoA')}};
}
function decoder(){
  let id;
  try{id=require.resolve('sharp')}catch(e){
    if(e.code!=='MODULE_NOT_FOUND')throw e;
    id=createRequire(path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')).resolve('sharp');
  }
  const sharp=require(id);sharp.cache(false);sharp.concurrency(1);return sharp;
}
function checkPNG(data){
  assert(data.length>=45&&data.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&
    data.toString('ascii',12,16)==='IHDR'&&data.subarray(-8).toString('hex')==='49454e44ae426082',
    'Incomplete PNG');
  assert(data.readUInt32BE(16)===W&&data.readUInt32BE(20)===H,'Expected 3840x2160');
  assert(data[24]===8&&[2,6].includes(data[25]),'Expected RGB8 or opaque RGBA8');
  for(let i=8;i<data.length;){
    assert(i+12<=data.length&&data.toString('ascii',i+4,i+8)!=='acTL','No APNG or damaged chunks');
    i+=data.readUInt32BE(i)+12;
    assert(i<=data.length,'Incomplete chunk');
  }
}
async function read(file,sharp){
  assert(!/^[\\/]{2}|^[a-z]+:\/\//i.test(file)&&path.extname(file).toLowerCase()==='.png','Use local PNGs');
  const st=fs.statSync(file);
  assert(st.isFile()&&st.size<=96*1024*1024,'Expected regular local PNG under 96 MiB');
  const bytes=fs.readFileSync(file),after=fs.statSync(file);
  assert(bytes.length===st.size&&st.size===after.size&&st.mtimeMs===after.mtimeMs,'File changed');
  checkPNG(bytes);
  const sha256=sha(bytes),input=sharp(bytes,{limitInputPixels:W*H,failOn:'warning'});
  const meta=await input.metadata();
  assert((meta.pages??1)===1&&(meta.orientation??1)===1,'Expected one upright image');
  const {data,info}=await input.raw().toBuffer({resolveWithObject:true});
  const c=info.channels;
  assert(info.width===W&&info.height===H&&info.depth==='uchar'&&[3,4].includes(c));
  const pixels=new Float32Array(W*H);
  for(let i=0,j=0;i<pixels.length;i++,j+=c){
    if(c===4&&data[j+3]!==255)throw Error('Transparent input');
    pixels[i]=(data[j]+2*data[j+1]+data[j+2])/4;
  }
  const known=sha256===anchorHash?'flags_16384':sha256===visibilityHash?'visibility_16384':null;
  return {pixels,source:{name:path.basename(file),bytes:bytes.length,sha256,known}};
}
async function compareFiles(first,second){
  const sharp=decoder(),a=await read(first,sharp),b=await read(second,sharp);
  const ref=[a,b].find(z=>z.source.sha256===anchorHash)??await read(path.join(__dirname,'..',anchor),sharp);
  assert(ref.source.sha256===anchorHash,'Parking anchor hash mismatch');
  const failures=[],anchorChecks={};
  if(a.source.sha256===b.source.sha256)failures.push('same_source');
  for(const [name,z] of [['A',a],['B',b]]){
    if(z===ref||a===ref||b===ref)continue; // The direct pair gate already checks the anchor.
    const g=gate(ref.pixels,z.pixels,W,H);
    anchorChecks[name]=g;
    if(!g.ok)failures.push('anchor_'+name);
  }
  return {A:a.source,B:b.source,anchor,anchorHash,anchorChecks,decoder:sharp.versions.sharp,
    codeSHA256:sha(fs.readFileSync(__filename)),boxes,policies,
    ...compare(a.pixels,b.pixels,W,H,boxes,failures),
    interpretation:{
      scope:'Fixed Atlas hotel Quality #16384 reference. Boxes are [role,x,y,width,height] in 4K pixels. Static regions only. No warping or exposure repair. Lower stair landing excluded after local change on the two baseline frames.',
      gate:'Require matching static gradients, vehicle position and similar global/local light. Vehicle guards allow one pixel of jitter. Two stills cannot verify motion, exposure history, identical pose or matching timing. Rejection withholds all detail metrics.',
      units:'Luma = (R+2G+B)/4 in 8-bit codes. Fine RMS uses center minus four-neighbor mean. Mid RMS uses six-pixel differences across X/Y. Weak contrast and sky controls have no ratios.',
      relative:'B versus A after normalizing mid contrast. normalizedFineBtoA = RMS ratio, coherentBtoA = projection onto A, orthogonalBtoA = residual divided by reference detail. Identical texture gives 1,1,0. Medians weight each qualifying ROI once.',
      alias:'Alternating counts per 1000 positions use three consecutive alternating steps of at least four codes on each axis. Residual or alternation can reflect edge ringing, phase, noise, temporal jitter or genuine texture. More energy need not mean better detail.',
      limits:'No native ground truth, temporal aliasing, perceived quality, causal FSR effect or console equivalence can be inferred. Low-light, off-angle or moving scenes require independent checks.'
    }};
}
module.exports={boxes,policies,alignment,light,gate,detail,compare,checkPNG,compareFiles};
if(require.main===module){
  const usage='node goal-road/scale-detail.cjs <reference.png> <candidate.png>';
  (async()=>{
    const args=process.argv.slice(2);
    if(args.length===1&&args[0]==='--help'){console.log(JSON.stringify({usage}));return}
    if(args.length!==2)throw Error('Two local PNG paths required');
    const result=await compareFiles(...args);
    console.log(JSON.stringify(result,null,2));
    if(result.status==='rejected')process.exitCode=2;
  })().catch(e=>{console.log(JSON.stringify({error:e.code??'analysis_failed',message:e.message,usage}));process.exitCode=1});
}
