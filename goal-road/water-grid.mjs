// Read-only probe: node goal-road/water-grid.mjs [--mode native|quality] <original.png> [...]
// An 8 px half-resolution tile spans 16 render pixels, or 24 output pixels
// only with fixed 2560x1440 -> 3840x2160 scaling. Never estimate scale or phase.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {basename,resolve,join,parse,sep} from 'node:path';
import {checkPNG} from './parking-grid.mjs';

function waterStep(mode){
  assert(mode==='native'||mode==='quality','Expected native or quality mode');
  return mode==='native'?16:24;
}
const round=x=>Math.round(x*100)/100||0;
const luma=(d,i)=>(d[i]+2*d[i+1]+d[i+2])*.25;
const mean=a=>a.reduce((sum,x)=>sum+x,0)/a.length;
const rgb=(a,k)=>[0,1,2].map(i=>Math.round(mean(a.map(x=>x[k][i]))));
const similar=(a,b)=>a.dark.every((v,i)=>Math.abs(v-b.dark[i])<=20&&Math.abs(a.light[i]-b.light[i])<=32);
function summary(values){
  return {dark:rgb(values,'dark'),light:rgb(values,'light'),offset:round(mean(values.map(x=>x.offset)))};
}

// Sample the middle half of each side. Require support from at least 75%
// of those samples. Keep gradient width and tolerance in output pixels.
// The center of squared signed gradient energy gives subpixel edge position.
// Do not snap the image or shift the grid to maximize votes.
function side(d,p,along,across,step){
  const samples=[];
  const margin=step/4,minSamples=step*3/8;
  for(let j=margin;j<step-margin;j++){
    const q=p+j*along,a=q-6*across,b=q+5*across;
    const u=luma(d,a),v=luma(d,b),delta=Math.abs(v-u);
    if(delta<20||Math.min(u,v)>56)continue;
    const sign=Math.sign(v-u);
    let prev=u,mass=0,center=0,peak=0;
    for(let k=-5;k<=5;k++){
      const next=luma(d,q+k*across),rise=(next-prev)*sign;
      prev=next;
      if(rise<3)continue;
      peak=Math.max(peak,rise);
      mass+=rise*rise;center+=k*rise*rise;
    }
    // A broad ramp may cross a grid line without containing a sharp edge.
    if(peak<delta*.27||Math.abs(center)>2.4*mass)continue;
    const color=i=>[d[i],d[i+1],d[i+2]];
    samples.push({sign,dark:color(sign>0?a:b),light:color(sign>0?b:a),offset:center/mass});
  }
  if(samples.length<minSamples)return null;
  const sign=Math.sign(samples.reduce((n,x)=>n+x.sign,0));
  const signed=samples.filter(x=>x.sign===sign);
  if(signed.length<minSamples)return null;
  const ref=summary(signed),valid=signed.filter(x=>similar(ref,x));
  return valid.length>=minSamples?{sign,...summary(valid)}:null;
}

function lattice(d,width,height,along,across,step){
  const rows=[[]];
  let sides=0;
  for(let y=step;y+5<height;y+=step){
    const row=[];
    for(let x=0;x+step<=width;x+=step){
      const s=side(d,x*along+y*across,along,across,step);
      if(s)sides++;
      row.push(s);
    }
    rows.push(row);
  }
  return {rows,sides};
}
function runs(rows){
  const result=[];
  for(const [y,row] of rows.entries()){
    for(let x=0;x<row.length;){
      const s=row[x];
      if(!s){x++;continue}
      const start=x++;
      while(row[x]?.sign===s.sign&&similar(s,row[x]))x++;
      result.push({start,end:x,y,sign:s.sign,...summary(row.slice(start,x))});
    }
  }
  return result.sort((a,b)=>a.start-b.start||a.y-b.y);
}

// On a rising/falling corner the signed contrast along the return side is
// constrained by which side of both long runs is dark. Require that actual
// connector, with consistent colors, rather than extrapolating across gaps.
function link(a,b,across,step){
  if(a.sign!==b.sign||a.end!==b.start||!similar(a,b))return null;
  const n=Math.abs(b.y-a.y);
  if(!n||n>8)return null;
  const sign=-Math.sign(b.y-a.y)*a.sign;
  const valid=across[a.end].slice(Math.min(a.y,b.y),Math.max(a.y,b.y))
    .filter(x=>x?.sign===sign&&similar(x,a)&&similar(x,b));
  if(valid.length<n*.75)return null;
  return {at:a.end*step,length:n*step,supported:valid.length*step,...summary(valid)};
}

function find(along,across,transpose,step){
  const segments=runs(along),byEnd=new Map(),hits=[];
  for(const seg of segments){
    if(!byEnd.has(seg.end))byEnd.set(seg.end,[]);
    byEnd.get(seg.end).push(seg);
  }
  // Preserve monotone contours. A regularly repeated window or tooth pattern
  // with alternating positive and negative steps cannot extend the same path.
  for(const dir of [1,-1]){
    const best=new Map(),extended=new Set();
    for(const seg of segments){
      let previous=null,connector=null;
      for(const other of byEnd.get(seg.start)??[]){
        if(Math.sign(seg.y-other.y)!==dir)continue;
        const path=best.get(other);
        if(previous&&path.start>=previous.start)continue;
        const edge=link(other,seg,across,step);
        if(edge){previous=path;connector=edge}
      }
      if(previous)extended.add(previous);
      best.set(seg,{previous,connector,seg,start:previous?.start??seg.start});
    }
    for(const end of best.values()){
      const span=(end.seg.end-end.start)*step;
      if(extended.has(end)||span<16*step)continue;
      const chain=[],turns=[];
      for(let p=end;p;p=p.previous){
        chain.push(p.seg);
        if(p.connector)turns.push(p.connector);
      }
      if(chain.length<3||chain.filter(s=>s.end-s.start>=5).length<2)continue;
      chain.reverse();turns.reverse();
      const rise=Math.abs(chain[0].y-end.seg.y)*step;
      const turnLines=turns.filter(x=>x.at%(2*step)===0).length;
      const runLines=chain.filter(s=>s.y%2===0).length;
      const l=end.start*step,t=Math.min(chain[0].y,end.seg.y)*step;
      hits.push({axis:transpose?'y':'x',rect:transpose?[t,l,rise,span]:[l,t,span,rise],
        darkSide:transpose?(end.seg.sign>0?'left':'right'):(end.seg.sign>0?'above':'below'),
        span,rise,['grid'+2*step]:{runLines,turnLines,totalLines:turns.length+chain.length},
        runs:chain.map(s=>({from:s.start*step,to:s.end*step,line:s.y*step,dark:s.dark,light:s.light,offset:s.offset})),
        turns});
    }
  }
  return hits;
}

export function waterGrid(data,width,height,channels=3,mode='native'){
  const step=waterStep(mode);
  assert(Number.isInteger(width)&&width>=48&&width<=3840&&Number.isInteger(height)&&height>=48&&height<=2160);
  assert(data instanceof Uint8Array&&[3,4].includes(channels)&&data.length===width*height*channels);
  if(channels===4)for(let i=3;i<data.length;i+=4)assert.equal(data[i],255,'Nonopaque capture');
  const h=lattice(data,width,height,channels,channels*width,step);
  const v=lattice(data,height,width,channels*width,channels,step);
  const hits=[...find(h.rows,v.rows,false,step),...find(v.rows,h.rows,true,step)].sort((a,b)=>b.span-a.span);
  return {width,height,...(mode==='quality'?{mode,step}:{}),supportedSides:{horizontal:h.sides,vertical:v.sides},count:hits.length,
    status:hits.length?'review_candidates':'no_matching_stair',candidates:hits.slice(0,12)};
}

function read(name){
  const full=resolve(name);
  assert(/\.png$/i.test(name)&&!/^[\\/]{2}|^[a-z]+:\/\//i.test(name)&&!/^[\\/]{2}/.test(full),'Local PNGs only');
  let dir=parse(full).root;
  for(const part of full.slice(dir.length).split(sep)){
    assert(part&&!part.includes(':'));
    dir=join(dir,part);assert(!lstatSync(dir).isSymbolicLink());
  }
  const before=lstatSync(full);
  assert(before.isFile()&&before.size<=96*1024*1024);
  const bytes=readFileSync(full),after=lstatSync(full);
  assert(bytes.length===before.size&&after.ino===before.ino&&after.size===before.size&&after.mtimeMs===before.mtimeMs,'Changing capture');
  checkPNG(bytes);
  return bytes;
}
export function sharpModule(){
  const require=createRequire(import.meta.url);
  try{return require('sharp')}catch(e){
    if(e.code!=='MODULE_NOT_FOUND')throw e;
    return createRequire(join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json'))('sharp');
  }
}
export async function inspectWater(file,mode='native'){
  waterStep(mode);
  const bytes=read(file),sha256=createHash('sha256').update(bytes).digest('hex');
  const sharp=sharpModule(),input=sharp(bytes,{limitInputPixels:3840*2160,ignoreIcc:true,failOn:'warning'});
  const meta=await input.metadata();
  assert((meta.pages??1)===1&&(meta.orientation??1)===1);
  const {data,info}=await input.raw().toBuffer({resolveWithObject:true});
  assert(info.width===3840&&info.height===2160&&info.depth==='uchar');
  return {file:basename(file),sha256,...waterGrid(data,info.width,info.height,info.channels,mode)};
}
export function waterOptions(args){
  const explicit=args[0]==='--mode';
  const mode=explicit?args[1]:'native';
  waterStep(mode);
  const files=args.slice(explicit?2:0);
  assert(files.every(f=>!f.startsWith('--')),'Only one leading --mode native|quality is supported');
  assert(files.length&&files.length<=12,'Provide 1 to 12 original 3840x2160 PNGs');
  return {mode,files};
}
if(import.meta.main){
  const {mode,files}=waterOptions(process.argv.slice(2));
  const step=waterStep(mode);
  sharpModule().concurrency(1);
  const results=[];
  for(const f of files)results.push(await inspectWater(f,mode));
  console.log(JSON.stringify({results,method:[
    `Original RGB codes. At least ${3*step/8}/${step/2} sharp same-sign transitions per ${step} px side with center error <=2.4 px, contrast >=20 and dark code <=56 (R+2G+B)/4.`,
    `At least three monotone connected runs, two >=${5*step} px, total span >=${16*step} px. Steps ${step} to ${8*step} px. Matching dark and light sides across each corner within 20 and 32 RGB codes per channel respectively.`,
    `axis gives the run direction. rect is [x,y,width,height] of the boundary, not a filled area. Lines and turns are snapped grid coordinates. Offsets are signed pixel estimates. grid${2*step} counts the subset on ${2*step} px lines. At most 12 longest candidates shown.`
  ],limits:[
    ...(mode==='quality'?['Quality assumes a fixed 2560x1440 scene scaled 1.5x to an uncropped 3840x2160 frame at zero phase. Verify internal dimensions separately. Reconstruction, jitter or dynamic resolution may hide an edge. No phase or scale search.']:[]),
    'Tuned from a reported water silhouette. The exact user JPEG is unavailable as an original PNG and has not been measured.',
    'This is a geometry and color screen. Aligned scene geometry, UI and other effects may match. No inference of water, lighting, shader, hardware or resolution cause.',
    'An offset, occlusion, short step, weak contrast, color variation or different view may hide the symptom. A negative frame does not establish a fix.'
  ]},null,2));
}
