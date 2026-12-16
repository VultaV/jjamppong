import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {rank80} from './lmb-rank80.mjs';

const hash = x=>createHash('sha256').update(x).digest('hex');
const json = x=>Buffer.from(JSON.stringify(x));
const modes = ['base',...[...'bpq'].flatMap(k=>[4,8,12,16,24,32,64].map(n=>k+n))];
const fakeStats = {stage:'stats',mask:1,threads:[8,8,1],vgpr:96,sgpr:80,ldsGroup:4096,
  ldsBytes:4096,scratchBytes:100,isaReportedBytes:0};
const graph = {instructions:600,blocks:3,afterNonPhi:{samples:570,median:50,p95:73,p99:90,max:113,mean:55},
  events:{control:3,read:2,write:1},globals:hash('globals'),control:hash('control').toUpperCase(),
  roots:6,order:hash('order')};
function sample() {
  const sweep = {schema:1,scope:'Synthetic',binary:hash('first'),modes:[...modes],rows:[],
    summary:{tested:31,sourceMs:7.75,variants:10,matched:9,eligible:4,eligibleMs:1}};
  const driver = {schema:1,scope:'Synthetic',binary:hash('second'),luid:'F'.repeat(16),rows:[],
    summary:{total:40,improved:6,groups:3,sourceMs:0.75}};
  const layout=[];
  for (let i=0;i<31;i++) {
    const h = label=>hash(label+':'+i);
    const container=h('container'), id=container.slice(0,16);
    const common={container,id,stage:'compute',dxil:h('base b3'),bytes:2048,bindings:h('bindings'),
      history:hash('history'),records:500};
    const meta={...common,mode:'base',rules:h('rules'),containerBytes:128,stripped:false,vsh5:[]};
    const base={meta,dxil:h('base sha'),cache:h('cache'),summary:structuredClone(graph)};
    const row={id,ms:0.25,peak:113,key:h('key'),changes:[],aliases:{},base};
    sweep.rows.push(row);
    const l={...common,root:hash('shared b3'),sha256:hash('shared sha'),pso:h('base pso').slice(0,32),
      vsh5:base.cache,stores:true,blob:{size:300,sha256:h('blob')}};
    layout.push(l);
    const programs=[];
    driver.rows.push({id,ms:row.ms,root:l.sha256,programs});
    function add(mode,delta,reduced=false,other={}) {
      const dxil=h(mode+' sha');
      if (mode!=='base') {
        const diff={sameControl:true,sameOrder:true,sameGlobals:true,checked:500,arithmeticMoved:8,
          failures:{},match:true};
        row.changes.push({mode,dxil,b3:h(mode+' b3'),bytes:2064,summary:structuredClone(graph),diff});
      }
      const stats=structuredClone({...fakeStats,...other});
      const change={vgpr:0,sgpr:0,scratchBytes:0,ldsBytes:0,...delta};
      for (const [key,d] of Object.entries(change)) stats[key]+=d;
      programs.push({mode,dxil,pso:h(mode+' pso').slice(0,32),stats,change,reduced});
    }
    add('base',{});
    if (i===0) {
      add('b4',{vgpr:-20,sgpr:1});
      add('b8',{vgpr:-8},true);
      add('b12',{vgpr:-8,scratchBytes:-8},true);
      add('b16',{vgpr:-16,ldsBytes:-512},false,{ldsGroup:3584});
      add('b24',{vgpr:-4},true);
      add('b32',{vgpr:-8,scratchBytes:-8},true);
      add('b64',{vgpr:-24},true);
      programs.pop(); // A real graph mismatch stays in the sweep only.
      Object.assign(row.changes.at(-1).diff,{match:false,failures:{'phi -> select':1}});
    }
    if (i===1) add('p4',{sgpr:-16},true);
    if (i===2) add('q4',{scratchBytes:-8},true);
    if (i===3) add('b4',{});
    for (const mode of modes.slice(1)) {
      if (!row.changes.some(c=>c.mode===mode)) row.aliases[mode]=i===3?'b4':'base';
    }
  }
  return {sweep,layout,driver};
}
function buffers(edit=()=>{}) {
  const {sweep,layout,driver}=sample();
  const row=sweep.rows[0], d=driver.rows[0];
  edit({sweep,layout,driver,row,l:layout[0],d,c:row.changes[1],p:d.programs[2]});
  const a=json(sweep),b=json(layout);
  return [a,b,json({...driver,sweep:hash(a),layout:hash(b)})];
}
test('one non-regressing mode per group, deterministic ties and no performance inference',()=>{
  const inputs=buffers(),copy=inputs.map(b=>Buffer.from(b));
  const result=rank80(...inputs);
  assert.deepEqual(inputs,copy);
  assert.deepEqual(result.choices.map(p=>p.mode),['b12','q4','p4']);
  assert.deepEqual(result.choices.map(p=>p.ms),[0.25,0.25,0.25]);
  assert.equal(result.summary.sourceMs,0.75);
  assert.equal(result.excludedLdsGroup.length,1);
  assert.equal(result.excludedLdsGroup[0].mode,'b16');
  assert.equal(result.performanceVerdict,null);
  assert.equal(result.autoAdopt,false);
  assert.equal(result.digests.driver,hash(inputs[2]));
});
test('a recorded control mismatch is excluded without discarding the other modes',()=>{
  const result=rank80(...buffers(({row})=>{
    const change=row.changes.at(-1);
    change.summary.control=hash('alternate').toUpperCase();
    Object.assign(change.diff,{sameControl:false,checked:0,arithmeticMoved:0,failures:{}});
  }));
  assert.equal(result.choices.length,3);
});
test('all modes can alias base, with no inferred winner',()=>{
  const result=rank80(...buffers(({sweep,driver})=>{
    for (const r of sweep.rows) {
      r.changes=[];
      r.aliases=Object.fromEntries(modes.slice(1).map(mode=>[mode,'base']));
    }
    for (const d of driver.rows) d.programs.length=1;
    Object.assign(sweep.summary,{variants:0,matched:0,eligible:0,eligibleMs:0});
    driver.summary={total:31,improved:0,groups:0,sourceMs:0};
  }));
  assert.deepEqual(result.choices,[]);
  assert.deepEqual(result.excludedLdsGroup,[]);
  assert.equal(result.summary.sourceMs,0);
});
test('group cost orders comparable candidates without entering resource arithmetic',()=>{
  const result=rank80(...buffers(({sweep,driver})=>{
    for (const [i,v] of [0.25,4,1].entries()) sweep.rows[i].ms=driver.rows[i].ms=v;
    Object.assign(sweep.summary,{sourceMs:12.25,eligibleMs:5.5});
    driver.summary.sourceMs=5.25;
  }));
  assert.deepEqual(result.choices.map(p=>[p.mode,p.ms]),[['q4',1],['b12',0.25],['p4',4]]);
});
test('report links cover exact bytes and parser rejects ambiguous inputs',()=>{
  const [a,b,d]=buffers();
  const pad=x=>Buffer.concat([x,Buffer.from('\n')]);
  assert.throws(()=>rank80(pad(a),b,d),/sweep SHA/);
  assert.throws(()=>rank80(a,pad(b),d),/layout SHA/);
  assert.throws(()=>rank80(a,b,Buffer.from(d.toString().replace('"schema":1','"schema":0,"schema":1'))));
  assert.throws(()=>rank80(a.toString(),b,d));
});
// Refresh both links after mutation so that nested consistency is exercised.
for (const [name,edit] of Object.entries({
  'missing group with only aliases':({sweep,layout,driver})=>{sweep.rows.pop();layout.pop();driver.rows.pop()},
  'duplicate group with only aliases':({sweep,layout,driver})=>{
    for (const list of [sweep.rows,layout,driver.rows]) list[30]=list[29];
  },
  'base program omitted':({driver})=>driver.rows.at(-1).programs.pop(),
  'strict variant omitted':({d})=>d.programs.pop(),
  'extra driver program':({d})=>d.programs.push(structuredClone(d.programs[1])),
  'different compile modes':({sweep})=>sweep.modes.reverse(),
  'missing alias':({row})=>delete row.aliases.p4,
  'forward alias':({row})=>row.aliases.p4='p8',
  'alias chain':({row})=>row.aliases.p8='p4',
  'duplicate variant mode':({c})=>c.mode='b4',
  'duplicate variant bytes':({row,c,p})=>p.dxil=c.dxil=row.base.dxil,
  'duplicate variant BLAKE3':({row,c})=>c.b3=row.base.meta.dxil,
  'forged id in container':({row,l})=>l.container=row.base.meta.container=hash('changed'),
  'bad cache':({l})=>l.vsh5=hash('unrelated'),
  'cache metadata mismatch':({row})=>row.base.meta.vsh5.push('unrelated'),
  'missing PSO hit':({l})=>l.blob=null,
  'base PSO mismatch':({l})=>l.pso=hash('other').slice(0,32),
  'root mismatch':({d})=>d.root=hash('other'),
  'same root with conflicting digest':({d,l})=>l.sha256=d.root=hash('other'),
  'bindings mismatch':({l})=>l.bindings=hash('other'),
  'inconsistent cache history':({row,l})=>l.history=row.base.meta.history=hash('other'),
  'different shader stage':({row,l})=>l.stage=row.base.meta.stage='pixel',
  'untrimmed cache expected':({row})=>row.base.meta.stripped=true,
  'invalid blob size':({l})=>l.blob.size=32,
  'bad blob SHA':({l})=>l.blob.sha256='invalid',
  'container byte count mismatch':({l})=>l.bytes++,
  'PSO collision':({driver,p})=>p.pso=driver.rows[1].programs[0].pso,
  'swapped programs':({d})=>d.programs.reverse(),
  'unmatched byte hash':({p})=>p.dxil=hash('different'),
  'fake order':({c})=>c.summary.order=hash('new order'),
  'fake control':({c})=>c.summary.control=hash('new control').toUpperCase(),
  'fake globals':({c})=>c.summary.globals=hash('new globals'),
  'failed traversal':({c})=>c.diff.failures={'add -> sub':2},
  'missing traversal':({c})=>c.diff.checked=0,
  'mismatched effects':({c})=>c.summary.events.read++,
  'fake match':({row})=>row.changes.at(-1).diff.match=true,
  'different threads':({p})=>p.stats.threads=[4,16,1],
  'excessive threads':({d})=>d.programs.forEach(p=>p.stats.threads=[64,64,1]),
  'different mask':({p})=>p.stats.mask=2,
  'zero mask':({d})=>d.programs.forEach(p=>p.stats.mask=0),
  'invalid LDS':({p})=>p.stats.ldsGroup=-1,
  'different LDS group selected':({d})=>d.programs[4].reduced=true,
  'counter overflow':({p})=>p.stats.isaReportedBytes=2**32,
  'non-integer counter':({p})=>p.stats.vgpr+=0.5,
  'forged delta':({p})=>p.change.vgpr--,
  'regression presented as improvement':({d})=>d.programs[1].reduced=true,
  'reduction hidden':({p})=>p.reduced=false,
  'source cost mismatch':({d})=>d.ms=1,
  'source summary mismatch':({sweep})=>sweep.summary.matched++,
  'driver summary mismatch':({driver})=>driver.summary.improved++
})) test('reject '+name,()=>assert.throws(()=>rank80(...buffers(edit))));
