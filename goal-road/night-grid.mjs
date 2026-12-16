// Offline spatial diagnostics on unchanged RGB8 PNGs. No capture or input path.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {lstatSync,readFileSync,writeFileSync,openSync,closeSync,readSync} from 'node:fs';

const root=join(import.meta.dirname,'..');
const run='play-road/logs/2026-12-15T04-34-14-989Z-4k60-road';
const ids={
  38598:'c531152c96d2e4690a90a49d59219080ab2b371fe5b1df50a4cada83bd4d01ee',
  39099:'6e4b7fb4f49cca9b0105e9d7c5742140af5812e06b2a8ad90c2e114b3a2dcb6e',
  41066:'eeae81c470699189303768100587d10ddfd5aa1b69a53125f31ebc61da866b47'
};
const sha=b=>createHash('sha256').update(b).digest('hex');
const r=v=>{assert(Number.isFinite(v));return Number(v.toFixed(4))||0};
const central=[1680,960,480,480],right=[2880,1440,240,708];
// Deliberately fixed output coordinates. Boxes were selected while exploring
// these frames, not held-out samples. Keep negative and weak results too.
const boxes={
  38598:{central,upper:[1680,240,240,240],curbSide:[720,720,420,1200],
    darkerLower:[1152,1440,576,624],asphaltControl:[48,720,624,1200],rightControl:[2496,432,1200,1368]},
  39099:{right,step:[2640,480,480,432],boundary:[2400,1200,240,240],
    postSurface:[1800,240,360,960],texturedControl:[384,384,960,792],leftControl:[72,864,576,744]},
  41066:{central,right,wide:[12,240,3816,1812]}
};

function local(path,dir=false){
  let p=root;
  for(const name of path.split('/')){
    assert(/^[\w.-]+$/.test(name)&&!['.','..'].includes(name));
    p=join(p,name);assert(!lstatSync(p).isSymbolicLink());
  }
  const st=lstatSync(p);assert(dir?st.isDirectory():st.isFile()&&st.nlink===1);return p;
}
function snapshot(){
  const pins={
    'play.log.err':[901174,'2e5376f2d08a977d6336d8ee7d4c5bb5ed9049b6650597f31226bcc601a3c261'],
    'frametimes.us':[249497,'eced53acc63ae0ef2d56398f878b2e8da0c2c1e1283a235c41a6dc32e36b9910']
  };
  function read(name){
    const [bytes,digest]=pins[name],data=Buffer.alloc(bytes);
    const fd=openSync(local(run+'/'+name),'r');
    try{assert.equal(readSync(fd,data,0,bytes,0),bytes)}finally{closeSync(fd)}
    assert.equal(sha(data),digest);
    return data.toString('utf8').trimEnd().split('\n');
  }
  const rows=read('frametimes.us').map(Number),anchors=[],dispatches=[];
  let row=0;
  for(const line of read('play.log.err')){
    const utc=line.split(' ')[0];
    const m=line.match(/times between presents over (\d+) frames:.*?total interval (\d+) us/);
    if(m){
      const end=row+Number(m[1]);
      assert.equal(rows.slice(row,end).reduce((a,b)=>a+b,0),+m[2]);
      row=end;anchors.push({row,utc});
    }
    if(line.includes('Jjamppong FSR dispatch')){
      assert(line.includes('render_w=2560 render_h=1440 output_w=3840 output_h=2160'));
      dispatches.push({utc,precedingRow:row});
    }
  }
  assert.equal(row,41589);
  assert.equal(row,rows.length);
  return {pins,dispatches,anchors};
}

// x statistics use the x coordinate of vertical boundaries. y statistics
// use horizontal boundaries. An edge at j separates pixels j-1 and j.
export function profile(hist){
  const samples=hist.reduce((s,v)=>s+v,0);
  if(!samples)return {samples:0,phase12:null};
  const fold=new Array(24).fill(0);
  for(let j=0;j<hist.length;j++)fold[j%24]+=hist[j];
  const harmonics=[];
  for(let p=3;p<=32;p++){
    let x=0,y=0;
    for(let j=0;j<hist.length;j++)if(hist[j]){
      const a=2*Math.PI*j/p;
      x+=Math.cos(a)*hist[j];y+=Math.sin(a)*hist[j];
    }
    const strength=Math.hypot(x,y)/samples;
    harmonics.push({p,strength:r(strength),phase:strength>1e-6?r(Math.atan2(y,x)*p/(2*Math.PI)):null});
  }
  const band=i=>fold[(i+23)%24]+fold[i]+fold[(i+1)%24];
  const near=band(0)+band(12);
  const lines=[];
  for(let j=0;j<hist.length;j+=12)lines.push((hist[j-1]??0)+hist[j]+(hist[j+1]??0));
  const support=lines.filter(v=>v>=3).length;
  const peakFraction=Math.max(...lines)/Math.max(1,near);
  const a=harmonics[9],d=harmonics[21];
  // Descriptive thresholds only. Test both 24-pixel parities and resist
  // a single long silhouette with many samples at the same coordinate.
  const repeated=samples>=80&&support>=5&&peakFraction<.5&&near/samples>=.42&&
    a.strength>=.25&&Math.abs(a.phase)<=1&&
    Math.min(band(0),band(12))>=.15*near&&a.strength>d.strength;
  return {samples,share12:r(near/samples),phase12:a.phase,strength12:a.strength,
    strength6:harmonics[3].strength,strength24:d.strength,near0mod24:band(0),near12mod24:band(12),
    halfway6mod12:band(6)+band(18),linesWith3:support,maxLineShare:r(peakFraction),repeated,
    top:harmonics.filter(v=>v.p>=4).sort((a,b)=>b.strength-a.strength).slice(0,3)};
}

// Brightness proxy (R+2G+B)/4 in stored code values. Read raw channels only.
// Compute all darkness limits in the same sweep. The unrestricted pass still
// applies the identical contrast, peak, and tangent checks.
export function region(luma,width,height,rect){
  const [left,top,w,h]=rect;
  assert(luma.length===width*height&&rect.length===4&&rect.every(Number.isSafeInteger));
  assert(left>=3&&top>=3&&w>0&&h>0&&left+w<=width-3&&top+h<=height-3);
  const limits=[12,20,28,255],result={rect};
  for(const [axis,a,b,len] of [['x',1,width,width],['y',width,1,height]]){
    const bins=limits.map(()=>new Uint32Array(len));
    for(let y=top;y<top+h;y++)for(let x=left;x<left+w;x++){
      const u=y*width+x-2*a,v=u+3*a;
      const delta=luma[v]-luma[u],mag=Math.abs(delta);
      if(mag<10||mag<Math.abs(luma[v+a]-luma[u+a])||mag<=Math.abs(luma[v-a]-luma[u-a]))continue;
      const sign=Math.sign(delta);
      if((luma[v-2*b]-luma[u-2*b])*sign<7||(luma[v+2*b]-luma[u+2*b])*sign<7)continue;
      const value=Math.min(luma[u],luma[v]),pos=axis==='x'?x:y;
      for(let k=0;k<limits.length;k++)if(value<=limits[k])bins[k][pos]++;
    }
    result[axis]=Object.fromEntries(limits.map((lim,i)=>[lim===255?'all':'max'+lim,profile(bins[i])]));
  }
  result.bothAt20=Boolean(result.x.max20.repeated&&result.y.max20.repeated);
  result.bothAtLimits=limits.slice(0,3).filter(n=>result.x['max'+n].repeated&&result.y['max'+n].repeated);
  return result;
}

function decoder(){
  const system=createRequire(import.meta.url);
  const fallback=createRequire(join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json'));
  let path;
  try{path=system.resolve('sharp')}catch(e){if(e.code!=='MODULE_NOT_FOUND')throw e;path=fallback.resolve('sharp')}
  const sharp=system(path);sharp.concurrency(1);sharp.cache(false);return sharp;
}
export async function report(){
  const sharp=decoder(),{pins,anchors,dispatches}=snapshot();
  const shots=[];
  for(const [key,digest] of Object.entries(ids)){
    const id=+key,path='frames/frame-'+id+'.png';
    const bytes=readFileSync(local(run+'/'+path));
    assert.equal(sha(bytes),digest);
    const {data,info}=await sharp(bytes).raw().toBuffer({resolveWithObject:true});
    const {width,height,channels,depth}=info;
    assert.deepEqual([width,height,channels,depth],[3840,2160,3,'uchar']);
    const lum=new Float32Array(width*height);
    for(let i=0,j=0;i<lum.length;i++,j+=3)lum[i]=(data[j]+2*data[j+1]+data[j+2])/4;
    const before=anchors.findLast(a=>a.row<id-1),after=anchors.find(a=>a.row>=id-1);
    const previous=dispatches.findLast(d=>d.utc<before.utc),next=dispatches.find(d=>d.utc>after.utc);
    assert(previous&&next);
    const areas=Object.fromEntries(Object.entries(boxes[id]).map(([name,rect])=>[name,region(lum,width,height,rect)]));
    shots.push({id,path,sha256:digest,before,after,fsrBrackets:[previous.utc,next.utc],areas});
  }
  return {run,pinnedLogPrefixes:pins,frames:shots,render:[2560,1440],output:[3840,2160],
    method:{
      coordinates:'Zero-based [left,top,width,height] in original RGB8 PNG. x marks vertical edges, y horizontal. A boundary at j is between j-1 and j.',
      selection:'Exploratory boxes on frames 38598 and 39099. Later 41066 uses identical central and right boxes and a wide scene reference. Surface labels are approximate.',
      edges:'Y=(R+2G+B)/4. Across j-2 to j+1 require |difference| >=10, strict local maximum over the prior location and >= the next. Same sign with magnitude >=7 at tangent offsets +/-2. max20 requires darker side <=20. Sensitivity at 12, 28 and unrestricted.',
      phase:'For integer period p, strength=|mean(exp(i*2*pi*j/p))|. Phase is the signed peak offset in output pixels. Top three periods from 4 to 32. share12 counts j within 1 px of 12*k. Uniform residues give 25%.',
      repeated:'Descriptive only. At least 80 samples, 5 lines with 3 hits, peak line <50% of hits, share >=42%, strength >=0.25, |phase| <=1, both parities >=15%, stronger 12 than 24. Both axes must qualify for bothAt20.',
      caveat:'Adjacent samples are correlated. A 12-output-pixel grid matches 8 internal pixels under nearby 1.5x FSR. This cannot identify a shader, prove missing lighting, diagnose the post material, or verify the exact dispatch of a captured frame.'}};
}

if(import.meta.main){
  const save=process.argv.length===3&&process.argv[2]==='--save';
  assert(save||process.argv.length===2);
  const out='reports/road/night-grid.json';
  const r=await report();
  if(save)writeFileSync(join(local('reports/road',true),'night-grid.json'),JSON.stringify(r,null,2)+'\n',{flag:'wx'});
  assert.deepEqual(JSON.parse(readFileSync(local(out),'utf8')),r);
  console.log(JSON.stringify(r.frames.map(f=>({id:f.id,repeat:Object.keys(f.areas).filter(k=>f.areas[k].bothAt20)}))));
}
