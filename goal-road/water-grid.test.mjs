import test from 'node:test';
import assert from 'node:assert/strict';
import {waterGrid,inspectWater,waterOptions} from './water-grid.mjs';

const w=640,h=320;
const teal=[52,90,75],dark=[20,24,27];
function scene(color,transpose=false){
  const d=new Uint8Array(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=3*(transpose?x*h+y:y*w+x);
    d.set(color(x,y),i);
  }
  return waterGrid(d,transpose?h:w,transpose?w:h);
}
const stair=(x,dx=0)=>x<160+dx?64:x<352+dx?96:x<480+dx?128:160;
test('teal and dark boundary with three connected 32 px steps',()=>{
  const result=scene((x,y)=>y<stair(x)?teal:dark);
  assert.equal(result.count,1);
  const [a]=result.candidates;
  assert.deepEqual(a.rect,[0,64,640,96]);
  assert.equal(a.darkSide,'below');
  assert.deepEqual(a.turns.map(t=>t.at),[160,352,480]);
  assert.deepEqual(a.grid32,{runLines:4,turnLines:3,totalLines:7});
  assert.deepEqual(a.runs[0].light,teal);
  assert.deepEqual(a.runs[0].dark,dark);
});
test('16 px mixed phase tolerates two pixels of jitter, edge softening and noise',()=>{
  const result=scene((x,y)=>{
    const line=x<178?82:x<334?110:x<466?128:191;
    const t=Math.max(0,Math.min(1,(y-line+2)/3));
    return dark.map((v,i)=>Math.round(v*t+teal[i]*(1-t))+((x*19+y*5+i)%7)-3);
  });
  assert.equal(result.count,1);
  const [a]=result.candidates;
  assert.deepEqual(a.runs.map(r=>r.line),[80,112,128,192]);
  assert.deepEqual(a.turns.map(t=>t.at),[176,336,464]);
  assert(a.grid32.runLines<a.runs.length);
});
test('reported step spacings with short links amid long runs, simulated RGB only',()=>{
  // Preserve absolute grid phase while keeping the synthetic buffer small.
  const x0=2400,y0=448,width=1440,height=384;
  const xs=[2496,2528,2880,2912,3136,3168,3392,3616,3808,3840];
  const ys=[480,512,544,576,608,656,720,784,784,784];
  const buf=new Uint8Array(width*height*3);
  for(let y=0;y<height;y++){
    let index=0;
    for(let x=0;x<width;x++){
      if(x+x0===xs[index])index++;
      buf.set(y+y0<ys[index]?teal:dark,(y*width+x)*3);
    }
  }
  const {candidates:[first]}=waterGrid(buf,width,height);
  assert.equal(first.span,width);
  assert.equal(first.rise,304);
  assert.deepEqual(first.turns.map(t=>t.at+x0),xs.slice(0,7));
  assert.deepEqual(first.runs.map(r=>r.line+y0),ys.slice(0,8));
});
test('opposite direction and vertical runs preserve absolute coordinates',()=>{
  const result=scene((x,y)=>y<224-stair(x)?dark:teal,true);
  assert.equal(result.count,1);
  const [a]=result.candidates;
  assert.equal(a.axis,'y');assert.equal(a.darkSide,'left');
  assert.deepEqual(a.rect,[64,0,96,640]);
});
test('reject offset connectors, offset long runs and misaligned steps',()=>{
  for(const [dx,dy] of [[6,0],[0,-5],[8,8],[-4,0],[0,3]]){
    assert.equal(scene((x,y)=>y<stair(x,dx)+dy?teal:dark).count,0);
  }
});
test('reject ordinary slope, horizon, windows, isolated dark rectangle and shallow ramp',()=>{
  for(const shape of [
    (x,y)=>y<60+x/16,
    (x,y)=>y<96,
    (x,y)=>x%160<128&&y%96<64,
    (x,y)=>x>=128&&x<512&&y>=64&&y<224,
    (x,y)=>y<(x<320?64:128)
  ])assert.equal(scene((x,y)=>shape(x,y)?teal:dark).count,0);
  const smooth=scene((x,y)=>{
    const t=Math.max(0,Math.min(1,(y-stair(x)+10)/20));
    return dark.map((v,i)=>Math.round(v*t+teal[i]*(1-t)));
  });
  assert.equal(smooth.count,0);
});
test('different colors, missing connectors, low contrast and bright edges fail',()=>{
  assert.equal(scene((x,y)=>y>=stair(x)?dark:x<160||x>=352&&x<480?teal:[143,70,20]).count,0);
  const split=scene((x,y)=>[160,352,480].some(n=>Math.abs(x-n)<14)?dark:y<stair(x)?teal:dark);
  assert.equal(split.count,0);
  assert.equal(scene((x,y)=>y<stair(x)?[22,30,31]:dark).count,0);
  assert.equal(scene((x,y)=>y<stair(x)?[202,180,150]:teal).count,0);
});
test('invalid image formats and alpha do not count as clean frames',async()=>{
  const blank=new Uint8Array(64*64*4);
  assert.throws(()=>waterGrid(blank,64,64,4),/Nonopaque/);
  assert.throws(()=>waterGrid(blank,64,64));
  await assert.rejects(inspectWater('example.jpg'),/Local PNGs only/);
  await assert.rejects(inspectWater('https://invalid.example/scene.png'),/Local PNGs only/);
});

// Synthetic output pixels only. Include odd 24 px lines so the examples
// cannot also fit the 16 px lattice by sharing only multiples of 48 px.
function qualityScene({dx=0,dy=0,vertical=false,mode='quality',width=960,channels=3,edge}={}){
  const height=480;
  const data=new Uint8Array(width*height*channels);
  const boundary=edge??((x,y)=>y<(x<216?72:x<480?96:x<696?168:216));
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=channels*(vertical?x*height+y:y*width+x);
    data.set(boundary(x-dx,y-dy)?teal:dark,i);
    if(channels===4)data[i+3]=255;
  }
  return waterGrid(data,vertical?height:width,vertical?width:height,channels,mode);
}
test('Quality mode uses 24 px sides, 48 px coarse counts and absolute output coordinates',()=>{
  const out=qualityScene();
  assert.equal(out.mode,'quality');
  assert.equal(out.step,24);
  assert.equal(out.count,1);
  const [hit]=out.candidates;
  assert.deepEqual(hit.rect,[0,72,960,144]);
  assert.deepEqual(hit.turns.map(t=>t.at),[216,480,696]);
  assert.deepEqual(hit.turns.map(t=>t.length),[24,72,48]);
  assert.deepEqual(hit.grid48,{runLines:1,turnLines:1,totalLines:7});
  assert(!('grid32' in hit));
  const vertical=qualityScene({vertical:true,channels:4,dx:2,dy:-2});
  assert.equal(vertical.count,1);
  assert.equal(vertical.candidates[0].axis,'y');
  assert.deepEqual(vertical.candidates[0].rect,[72,0,144,960]);
  assert.equal(vertical.candidates[0].runs[0].offset,-2);
  assert.equal(vertical.candidates[0].turns[0].offset,2);
});
test('Quality rejects phase shifts, native-only contours and unrelated edges',()=>{
  for(const [dx,dy] of [[3,0],[0,-3],[0,8],[-12,0],[6,6]])
    assert.equal(qualityScene({dx,dy}).count,0);
  for(const edge of [
    (x,y)=>y<stair(x),
    (x,y)=>y<96+x/12,
    (x,y)=>x%240<192&&y%144<96,
    (x,y)=>y<(x<480?72:144),
    (x,y)=>x>=192&&x<720&&y>=96&&y<336
  ])assert.equal(qualityScene({edge}).count,0);
  assert.equal(qualityScene({mode:'native'}).count,0);
});
test('Quality requires 16 tiles in span including two runs of at least five tiles',()=>{
  const edge=(x,y)=>y<(x<120?72:x<240?96:144);
  assert.equal(qualityScene({width:384,edge}).count,1);
  assert.equal(qualityScene({width:360,edge}).count,0);
  assert.equal(qualityScene({width:384,edge:(x,y)=>y<(x<96?72:x<192?96:144)}).count,0);
});
test('the explicit native mode keeps the original schema and options never search scale or phase',async()=>{
  const edge=(x,y)=>y<stair(x);
  const expected=scene((x,y)=>edge(x,y)?teal:dark);
  const data=new Uint8Array(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)data.set(edge(x,y)?teal:dark,3*(y*w+x));
  assert.deepEqual(waterGrid(data,w,h,3,'native'),expected);
  assert(!('mode' in expected)&&!('step' in expected));
  assert.throws(()=>waterGrid(data,w,h,3,24));
  await assert.rejects(inspectWater('unused.png','auto'),/native or quality/);
  assert.deepEqual(waterOptions(['a.png']),{mode:'native',files:['a.png']});
  assert.deepEqual(waterOptions(['--mode','quality','a.png']),{mode:'quality',files:['a.png']});
  for(const args of [[],['--mode'],['--mode','auto','x.png'],['--mode','quality'],
    ['--mode','quality','--mode','native','a.png'],['a.png','--mode','native'],
    ['--phase','1','a.png'],Array(13).fill('x.png')])
    assert.throws(()=>waterOptions(args));
});
