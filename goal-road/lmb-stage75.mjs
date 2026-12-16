// Rank recurring costs across closed native trials, using only complete GPU reports.
// A draw is identified by the last program, not a measurement of pixel work alone.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {blocks} from './lmb-gpu-blocks67.mjs';
import {tlasGpu} from './lmb-tlas67-gpu.mjs';

const round=n=>+n.toFixed(6);
const uint=n=>assert(Number.isSafeInteger(n)&&n>=0,'expected nonnegative safe integer');
const hex=s=>{assert(typeof s==='string'&&/^[a-f0-9]{64}$/i.test(s),'invalid digest');return s.toLowerCase()};
const order=(a,b)=>a.key<b.key?-1:a.key>b.key?1:0;

function summarizeRun({id,rows},keys){
  assert(Array.isArray(rows)&&rows.length>=2,'need complete intervals');
  let frames=0;
  const groups=new Map();
  for(const {frames:n,graphics:g} of rows){
    uint(n);uint(g.hz);assert(n>0&&g.hz>0,'empty interval or missing frequency');
    frames+=n;uint(frames);
    const seen=new Set();
    assert(Array.isArray(g.entries));
    const used={draw:g.draw_tail,compute:g.compute_tail};
    for(const k of Object.keys(used)){uint(g[k]);uint(used[k])}
    for(const {key,ticks} of g.entries){
      assert(typeof key==='string'&&/^(pixel|vertex|mesh|geometry|hull|domain|amplification|compute)\.[a-f0-9]{16}$/.test(key),'invalid stage key');
      assert(!seen.has(key),'duplicate stage');seen.add(key);
      uint(ticks);
      assert(BigInt(ticks)*1000000n>=25n*BigInt(g.hz)*BigInt(n),'below reporting threshold');
      const bucket=key.startsWith('compute.')?'compute':'draw';
      used[bucket]+=ticks;uint(used[bucket]);
      const ms=ticks*1000/g.hz;
      const s=groups.get(key)??{frames:0,ms:0,min:Infinity,max:0};
      s.frames+=n;
      s.ms+=ms;
      s.min=Math.min(s.min,ms/n);
      s.max=Math.max(s.max,ms/n);
      groups.set(key,s);keys.add(key);
    }
    for(const k of Object.keys(used))assert.equal(used[k],g[k],k+' partition');
  }
  return key=>{
    const s=groups.get(key),complete=s?.frames===frames;
    return {id,frames,listedFrames:s?.frames??0,meanMs:complete?round(s.ms/frames):null,
      minMs:complete?round(s.min):null,maxMs:complete?round(s.max):null};
  };
}

export function summarizeStages(runs){
  assert(Array.isArray(runs)&&runs.length>=2,'need at least two runs');
  const ids=new Set(),logs=new Set(),keys=new Set();
  const engine=hex(runs[0].exe);
  const lookup=runs.map(run=>{
    assert(typeof run.id==='string'&&run.id.trim()&&!ids.has(run.id),'missing or duplicate id');
    ids.add(run.id);
    assert.equal(hex(run.exe),engine,'different executable');
    const log=hex(run.logHash);
    assert(!logs.has(log),'duplicate log');logs.add(log);
    return summarizeRun(run,keys);
  });
  assert(keys.size,'no listed stages');
  const ranked=[],partial=[];
  for(const key of keys){
    const samples=lookup.map(get=>get(key));
    const complete=samples.every(r=>r.meanMs!==null);
    const minRunMs=complete?Math.min(...samples.map(r=>r.meanMs)):null;
    (complete?ranked:partial).push({key,minRunMs,samples});
  }
  ranked.sort((a,b)=>b.minRunMs-a.minRunMs||order(a,b));
  partial.sort(order);
  return {ranked,partial,performanceVerdict:null};
}

// tlasGpu checks the log binding, native route, camera, timing continuity and
// single queue. Keep the policy out of summarizeStages so fixtures stay small.
export function compareLogs(pairs){
  const runs=pairs.map(({review,log})=>{
    const {id,exe,logHash,frames,reports}=tlasGpu(log,review);
    const {rows}=blocks(log.toString(),review.window,{native:true});
    assert.equal(reports,rows.length);
    assert.equal(frames,rows.reduce((sum,r)=>sum+r.frames,0));
    return {id,exe,logHash,rows,frames,reports};
  });
  return {schema:1,scope:'Same executable, whole intervals, graphics queue. Sorted by the smallest frame-weighted run mean. Partial coverage is unknown. No scene equivalence or causal claim.',
    runs:runs.map(({rows,...info})=>info),...summarizeStages(runs)};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const args=process.argv.slice(2);
  assert(args.length>=4&&args.length%2===0,'expected at least two review.json play.log.err pairs');
  const pairs=[];
  for(let i=0;i<args.length;i+=2)pairs.push({review:JSON.parse(readFileSync(args[i])),log:readFileSync(args[i+1])});
  console.log(JSON.stringify(compareLogs(pairs),null,2));
}
