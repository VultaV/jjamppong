// Offline work selection only. No launch, shader files, cache, driver or preset changes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseLmb} from './lmb-log-evidence.mjs';
import {blocks} from './lmb-gpu-blocks67.mjs';
import {tlasGpu} from './lmb-tlas67-gpu.mjs';

const sum=xs=>xs.reduce((a,b)=>a+b,0);
const near=(x,y)=>assert(Math.abs(x-y)<1e-6,'lost time or double counting');
const ms=x=>Number(x.toFixed(6));
export function inventory(text,before){
  const ids=new Set();
  for(const line of text.split(/\r?\n/)){
    if(!line.includes('shader replaced hash='))continue;
    const m=/^(\S+Z)\s+INFO\s+larp_gpu::shader_replace: shader replaced hash="([0-9a-f]{16})" stage="([a-z]+)" /.exec(line);
    assert(m&&Date.parse(m[1])<Date.parse(before),'missing or late shader identity');
    if(m[3]!=='compute')continue;
    assert(!ids.has(m[2]),'duplicate replacement');
    ids.add(m[2]);
  }
  assert(ids.size,'empty replacement inventory');
  assert(!/shader replacement (?:interface )?refused|shader replacement not used:|retrying without shader replacements|retrying with the translation/i.test(text),'ambiguous replacement');
  return [...ids].sort();
}

export function profile(rows,replaced){
  const frames=sum(rows.map(r=>r.frames)),ids=new Set(replaced);
  assert(rows.length&&frames>0&&Number.isSafeInteger(frames));
  const groups={},msBy={listedReplacement:0,listedOutside:0,unlisted:0,compute:0,draw:0,layer:0,other:0};
  for(const {frames:n,graphics:g,compute:c} of rows){
    assert(n===g.frames&&n>0&&Number.isSafeInteger(n)&&Number.isFinite(g.hz)&&g.hz>0);
    assert(c.total===0&&c.kinds===0&&c.stretches===0&&g.fsr===0);
    for(const key of ['compute_tail','compute','draw','layer','other','total'])
      assert(Number.isSafeInteger(g[key])&&g[key]>=0);
    const seen=new Set(),unit=1000/g.hz/frames;
    let accounted=g.compute_tail;
    msBy.unlisted+=g.compute_tail*unit;
    for(const item of g.entries){
      if(item.stage!=='compute')continue;
      const {hash,ticks}=item;
      assert(/^[a-f0-9]{16}$/.test(hash)&&!seen.has(hash)&&Number.isSafeInteger(ticks)&&ticks>0);
      seen.add(hash);
      accounted+=ticks;
      const key=ids.has(hash)?'listedReplacement':'listedOutside';
      msBy[key]+=ticks*unit;
      const r=groups[hash]??={frames:0,value:0,key};
      r.frames+=n;
      r.value+=ticks*unit;
    }
    assert(Number.isSafeInteger(accounted)&&accounted===g.compute,'compute partition');
    assert.equal(g.draw+g.compute+g.layer+g.other,g.total);
    for(const key of ['compute','draw','layer','other'])msBy[key]+=g[key]*unit;
  }
  near(msBy.listedReplacement+msBy.listedOutside+msBy.unlisted,msBy.compute);
  return {frames,reports:rows.length,msBy,groups};
}

export function screen(runs,gaps){
  assert(runs.length>=2&&new Set(runs.map(r=>r.id)).size===runs.length,'duplicate run');
  assert(new Set(runs.map(r=>r.logHash)).size===runs.length,'duplicate log');
  assert(gaps.length&&gaps.every(g=>Number.isFinite(g)&&g>0));
  const keys=Object.keys(runs[0].msBy);
  const stable=Object.keys(runs[0].groups).filter(h=>runs.every(r=>r.groups[h]?.frames===r.frames&&
    r.groups[h].key===runs[0].groups[h].key));
  const ranked=stable.map(hash=>{
    const v=runs.map(r=>r.groups[hash].value);
    return {hash,group:runs[0].groups[hash].key,byRun:v.map(ms),min:ms(Math.min(...v)),max:ms(Math.max(...v))};
  }).sort((a,b)=>b.min-a.min||a.hash.localeCompare(b.hash));
  const series=runs.map(({groups,msBy,...r})=>{
    const values={...msBy,recurringOutside:sum(stable.filter(h=>groups[h].key==='listedOutside').map(h=>groups[h].value))};
    return {...r,msBy:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,ms(v)]))};
  });
  const budgets=[...keys,'recurringOutside'].map(group=>{
    const v=series.map(r=>r.msBy[group]),low=Math.min(...v),high=Math.max(...v);
    return {group,low,high,scenarios:gaps.map(gap=>({gap,
      percentAtLow:low?ms(gap*100/low):null,percentAtHigh:high?ms(gap*100/high):null}))};
  });
  return {runs:series,frames:sum(runs.map(r=>r.frames)),intervals:sum(runs.map(r=>r.reports)),
    budgets,ranked,performanceVerdict:null,autoAdopt:false,
    scope:'Cross-build screen, not A/B or an FPS test. Counts only named compute groups above logging threshold, assigns the residual to unlisted. Replacement inventory is a hash label, not proof of a particular active PSO. Recurring groups are a subset. Percentages assume proportional full-frame benefit, not an estimate of achievable savings.'};
}
// Costs are per-run frame-weighted means, never sums of per-key minima.
// Passing a scenario is not a prediction. Exclude undeclared or censored coverage.
export function scenario(report,ids,percent){
  assert(ids.length&&new Set(ids).size===ids.length,'empty or duplicate candidates');
  assert(Number.isFinite(percent)&&percent>0&&percent<=100);
  const matches=ids.map(id=>{
    const group=report.ranked.find(r=>r.hash===id);
    assert(group,'incomplete cross-run coverage for '+id);
    return group;
  });
  const gaps=report.budgets[0].scenarios.map(s=>s.gap);
  const costs=report.runs.map((r,i)=>{
    const cost=sum(matches.map(m=>m.byRun[i]));
    const saving=cost*percent/100;
    return {id:r.id,ms:ms(cost),scenarioMs:ms(saving),remaining:gaps.map(g=>ms(g-saving))};
  });
  return {ids,percent,costs,automaticApproval:false};
}

// A portfolio is a hypothetical budget, not an eligibility decision. Work
// touched by two changes must be combined into one explicit rate by the caller.
export function portfolio(report,plans){
  assert(Array.isArray(plans)&&plans.length,'empty plan list');
  const names=new Set();
  return plans.map(p=>{
    assert.deepEqual(Object.keys(p).sort(),['changes','name','overheadMs']);
    const {name,changes,overheadMs}=p;
    assert(typeof name==='string'&&/^[a-z][a-z0-9-]{0,63}$/.test(name)&&!names.has(name),'invalid plan name');
    names.add(name);
    assert(Number.isFinite(overheadMs)&&overheadMs>=0&&Array.isArray(changes)&&changes.length);
    const used=new Set();
    const groups=changes.map(change=>{
      assert.deepEqual(Object.keys(change).sort(),['ids','percent']);
      const {ids,percent}=change;
      assert(Array.isArray(ids));
      for(const id of ids){
        assert(!used.has(id),'overlapping shader groups');
        used.add(id);
      }
      return scenario(report,ids,percent);
    });
    const rows=report.runs.map(({id},i)=>{
      const gross=sum(groups.map(g=>g.costs[i].ms*g.percent/100));
      const net=gross-overheadMs;
      return {id,grossMs:ms(gross),netMs:ms(net),
        remainingMs:report.budgets[0].scenarios.map(s=>ms(s.gap-net))};
    });
    const range=rows.map(x=>x.netMs);
    return {name,changes,overheadMs,rows,minNetMs:Math.min(...range),maxNetMs:Math.max(...range),
      automaticApproval:false,performanceVerdict:null};
  });
}

export function inspect(raw,review){
  const gpu=tlasGpu(raw,review),text=raw.toString();
  parseLmb(text);
  const replaced=inventory(text,review.window.startUtc);
  const result=profile(blocks(text,review.window,{native:true}).rows,replaced);
  assert.equal(result.frames,gpu.frames);
  near(result.msBy.compute,gpu.msPerFrame.compute);
  return {id:review.id,exe:review.exe,logHash:review.logHash,replacements:replaced.length,...result};
}
if(import.meta.main){
  const [gap1,gap2,...args]=process.argv.slice(2);
  const plan=args[0]==='--plan'?args.splice(0,2):null;
  const selection=args[0]==='--scenario'?args.splice(0,3):null;
  assert(args.length>=4&&args.length%2===0,'expected shortfall1_ms shortfall2_ms review.json log [review.json log ...]');
  const data=[];
  for(let i=0;i<args.length;i+=2)data.push(inspect(readFileSync(args[i+1]),JSON.parse(readFileSync(args[i]))));
  const report=screen(data,[+gap1,+gap2]);
  if(selection)report.scenario=scenario(report,selection[2].split(','),+selection[1]);
  if(plan)report.plans=portfolio(report,JSON.parse(readFileSync(plan[1],'utf8')));
  console.log(JSON.stringify(report,null,2));
}
