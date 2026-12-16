'use strict';
// Offline only. Two run/frames/frame-N.png IDs relative to play-native2/logs.
// No relighting, registration, recropping, frame selection or writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {createRequire} = require('node:module');
const {homedir} = require('node:os');
const {alignment, light, checkPNG, policies} = require('./scale-detail.cjs');

const W = 3840, H = 2160, root = path.resolve(__dirname, '..');
const id = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-4k30-native2(?:-(?:ahead|card|remat|repeat))?\/frames\/frame-[1-9]\d{0,9}\.png$/;
const policy = Object.freeze({
  minSimilarity: 0.84, minMedianSimilarity: 0.91, minMatches: 6,
  minMatchesPerSide: 2, minMatchesPerBand: 2, minEdgeSamplesPerAxis: 30,
  minTwoAxisRegions: 3, minFraction: 0.85, maxMeanAbsExposure: 6,
  maxRegionExposure: 12, maxLocalChange: 30
});
const round = v => Math.round(v * 1e5) / 1e5;
function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b);
  return round((sorted[(values.length-1)>>1]+sorted[values.length>>1])/2);
}

// Separate left/right background and road bands. Exclude the HUD, center
// actor and lower screen. These rectangles cannot identify objects. A moving
// vehicle or foliage in one is a reason to withhold a match, never to realign.
function regions(w,h) {
  const columns = [[3,19],[20,35],[57,76],[78,97]];
  const bands = [[13,30],[32,52],[56,80]];
  return bands.flatMap(([top,bottom],row) => columns.map(([left,right],column) => {
    const x = Math.floor(w*left/100), y = Math.floor(h*top/100);
    return {row,column,rect:[x,y,Math.floor(w*right/100)-x,Math.floor(h*bottom/100)-y]};
  }));
}
// A single direction, such as repeated horizontal lines, cannot constrain
// both camera axes. Require other regions to provide orthogonal structure.
function axes(z,w,[x,y,n,m]) {
  let horizontal = 0, vertical = 0;
  for(let v=y; v<y+m; v+=policies.stride) for(let u=x; u<x+n; u+=policies.stride) {
    const i=v*w+u;
    horizontal += Number(Math.abs(z[i+3]-z[i-3])>=8);
    vertical += Number(Math.abs(z[i+3*w]-z[i-3*w])>=8);
  }
  return [horizontal,vertical];
}
function compare(a,b,w,h) {
  assert(Number.isSafeInteger(w) && Number.isSafeInteger(h) && w>=640 && h>=360 &&
    w<=W && h<=H && a.length===w*h && b.length===w*h, 'Invalid luma planes');
  const p = policy;
  const checks = regions(w,h).map(({row,column,rect}) => {
    const geometry = alignment(a,b,w,h,rect);
    const exposure = light(a,b,w,h,rect);
    const {zero} = geometry;
    const observable = Math.max(geometry.activeA,zero.activeB)>=policies.minFeatures;
    const matched = !geometry.reason && zero.similarity>=p.minSimilarity;
    const twoAxes = matched && Math.min(...axes(a,w,rect),...axes(b,w,rect))>=p.minEdgeSamplesPerAxis;
    return {row,column,rect,observable,matched,twoAxes,geometry,exposure};
  });
  const valid = checks.filter(c=>c.observable);
  const hits = valid.filter(c=>c.matched);
  const left = hits.filter(c=>c.column<2).length;
  const rows = [0,1,2].map(i=>hits.filter(c=>c.row===i).length);
  const twoAxis = hits.filter(c=>c.twoAxes).length;
  const displaced = checks.filter(c=>c.geometry.reason==='displaced_geometry').length;
  // Missing geometry on just one image counts against the similarity.
  const similarity = median(valid.map(c=>c.geometry.zero.similarity??0));
  const geometryFailures = [], lightFailures = [];
  if(hits.length<p.minMatches || Math.min(left,hits.length-left)<p.minMatchesPerSide ||
     rows[0]<p.minMatchesPerBand || rows[1]+rows[2]<p.minMatchesPerBand ||
     twoAxis<p.minTwoAxisRegions) geometryFailures.push('insufficient_spatial_coverage');
  if(displaced) geometryFailures.push('displaced_geometry');
  if(valid.length && (hits.length/valid.length<p.minFraction ||
     similarity<p.minMedianSimilarity)) geometryFailures.push('unmatched_geometry');
  const changes = checks.map(c=>Math.abs(c.exposure.meanChange));
  const meanAbsExposure = round(changes.reduce((a,b)=>a+b,0)/changes.length);
  if(meanAbsExposure>p.maxMeanAbsExposure || Math.max(...changes)>p.maxRegionExposure)
    lightFailures.push('illumination_change');
  if(checks.some(c=>c.exposure.worstPatchChange>p.maxLocalChange))
    lightFailures.push('local_light_or_motion');
  const failures = [...geometryFailures,...lightFailures];
  return {status:failures.length?'rejected':'candidate_only',failures,
    geometryCandidate:geometryFailures.length===0,lightCandidate:lightFailures.length===0,
    summary:{observable:valid.length,matched:hits.length,perSide:[left,hits.length-left],
      perBand:rows,twoAxis,displaced,medianZeroSimilarity:similarity,meanAbsExposure},checks};
}

function parseId(value) {
  assert(typeof value==='string' && value.length<128 && !/[\r\n]/.test(value), 'Invalid frame ID');
  const name = value.replaceAll('\\','/');
  assert(id.test(name),'Expected a native2 run/frames/frame-N.png ID');
  return name;
}
function checked(name) {
  let file = root;
  for (const part of ['play-native2','logs',...name.split('/')]) {
    file = path.join(file,part);
    const st = fs.lstatSync(file,{bigint:true});
    assert(!st.isSymbolicLink() && fs.realpathSync.native(file)===file,'Linked or redirected path');
    if (part.endsWith('.png')) {
      assert(st.isFile() && st.nlink===1n && st.size>=45n && st.size<=96n*1024n*1024n,
        'Expected a single local 4K PNG under 96 MiB');
      return {file,st};
    }
    assert(st.isDirectory(),'Invalid run directory');
  }
  throw Error('Missing frame');
}
function sameFile(a,b) {
  assert(['dev','ino','size','mtimeNs','ctimeNs','nlink'].every(k=>a[k]===b[k]),'Frame changed');
}
function readBytes(name) {
  const {file,st} = checked(name);
  const fd = fs.openSync(file,fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW??0));
  try {
    sameFile(st,fs.fstatSync(fd,{bigint:true}));
    const bytes=Buffer.alloc(Number(st.size));
    let n=0;
    while(n<bytes.length) {
      const size=fs.readSync(fd,bytes,n,bytes.length-n,null);
      assert(size>0,'Short PNG');
      n+=size;
    }
    sameFile(st,fs.fstatSync(fd,{bigint:true}));
    sameFile(st,checked(name).st);
    checkPNG(bytes);
    return {bytes,st};
  } finally { fs.closeSync(fd); }
}
async function decode(name,sharp) {
  const {bytes,st}=readBytes(name);
  const input=sharp(bytes,{failOn:'warning',limitInputPixels:W*H});
  const meta=await input.metadata();
  assert(meta.format==='png' && (meta.pages??1)===1 && (meta.orientation??1)===1,'Expected upright PNG');
  const {data,info}=await input.raw().toBuffer({resolveWithObject:true});
  const c=info.channels;
  assert(info.width===W && info.height===H && info.depth==='uchar' && [3,4].includes(c));
  const pixels=new Float32Array(W*H);
  for(let i=0,j=0;i<pixels.length;i++,j+=c) {
    if(c===4 && data[j+3]!==255) throw Error('Transparent frame');
    pixels[i]=(data[j]+2*data[j+1]+data[j+2])/4;
  }
  return {pixels,st,source:{name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}};
}
async function compareFiles(first,second) {
  const a=parseId(first), b=parseId(second);
  assert(a!==b,'Two distinct frames required');
  const sharp=createRequire(path.join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json'))('sharp');
  const A=await decode(a,sharp), B=await decode(b,sharp);
  sameFile(A.st,checked(a).st);
  sameFile(B.st,checked(b).st);
  const result=compare(A.pixels,B.pixels,W,H);
  if(A.source.sha256===B.source.sha256) {
    result.status='rejected';
    result.failures.push('identical_source_bytes');
  }
  return {A:A.source,B:B.source,dimensions:[W,H],decoder:sharp.versions.sharp,
    policy,alignmentPolicy:policies,...result,
    interpretation:'Signed luma gradients at zero offset. Search only vetoes shifts. Rectangles are [x,y,width,height]. Feature-poor regions cannot support a match. Still frames cannot establish camera identity, capture time, weather, motion, route or comparable FPS. Check those independently.'};
}
module.exports={compare,compareFiles,parseId};
if(require.main===module) {
  const usage='node Jjamppong/goal-road/remat-scene.cjs <run>/frames/frame-N.png <run>/frames/frame-M.png';
  (async()=>{
    const args=process.argv.slice(2);
    if(args.length===1 && args[0]==='--help') return console.log(JSON.stringify({usage,relativeTo:'Jjamppong/play-native2/logs'}));
    assert.equal(args.length,2,'Two frame IDs required');
    const result=await compareFiles(...args);
    console.log(JSON.stringify(result,null,2));
    if(result.status==='rejected') process.exitCode=2;
  })().catch(error=>{
    console.log(JSON.stringify({status:'error',message:error.message,usage}));
    process.exitCode=1;
  });
}
