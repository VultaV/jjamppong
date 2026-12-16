// Offline report join. The producer verifies the underlying bytecode and PSO blobs.
// This reader can verify the report links and internal consistency only.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const modes = ['base', ...[...'bpq'].flatMap(k => [4,8,12,16,24,32,64].map(n => k+n))];
const resources = ['vgpr','scratchBytes','sgpr','ldsBytes'];
const sha = b => createHash('sha256').update(b).digest('hex');
const cost = rows => Number(rows.reduce((s,r) => s+r.ms,0).toFixed(6));
const uint = (n,min=0,max=0xffffffff) => assert(Number.isSafeInteger(n) && n>=min && n<=max, 'integer out of range');
const hash = h => assert.match(h,/^[0-9a-f]{64}$/);
function fields(obj,names) {
  assert(obj && typeof obj==='object' && !Array.isArray(obj), 'expected object');
  if (names) assert.deepEqual(Object.keys(obj).sort(),names.split(' ').sort());
}
function parse(bytes) {
  assert(Buffer.isBuffer(bytes), 'expected report Buffer');
  const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const report = JSON.parse(text);
  // The producer uses JSON.stringify. Whitespace is flexible, repeated keys are not.
  const compact = text.replace(/"(?:[^"\\]|\\.)*"|\s+/g,s => s[0]==='"' ? s : '');
  assert(compact===JSON.stringify(report), 'duplicate keys or noncanonical JSON value');
  return report;
}
function graph(g) {
  fields(g,'instructions blocks afterNonPhi events globals control roots order');
  hash(g.globals); hash(g.order); assert.match(g.control,/^[A-F0-9]{64}$/);
  uint(g.instructions,1); uint(g.blocks,1,g.instructions); uint(g.roots,g.blocks,g.instructions);
  fields(g.events);
  for (const [k,n] of Object.entries(g.events)) {
    assert.match(k,/^(control|read|write|lane|load|store|atomicrmw|barrier|other)$/);
    uint(n,1,g.roots);
  }
  assert.equal(g.events.control,g.blocks);
  assert.equal(Object.values(g.events).reduce((a,b)=>a+b,0),g.roots);
  const a = g.afterNonPhi;
  fields(a,'samples median p95 p99 max mean');
  uint(a.samples,g.roots,g.instructions);
  uint(a.max); uint(a.p99,0,a.max); uint(a.p95,0,a.p99); uint(a.median,0,a.p95);
  assert(Number.isFinite(a.mean) && a.mean>=0 && a.mean<=a.max);
}
function strict(a,b,d) {
  graph(b);
  fields(d,'sameGlobals sameControl sameOrder checked arithmeticMoved failures match');
  assert.equal(d.sameGlobals,a.globals===b.globals);
  assert.equal(d.sameControl,a.control===b.control);
  assert.equal(d.sameOrder,a.order===b.order);
  const traversed = d.sameControl && a.roots===b.roots;
  uint(d.checked,traversed ? a.roots : 0,traversed ? 300000 : 0);
  uint(d.arithmeticMoved,0,d.checked);
  fields(d.failures);
  let failed = 0;
  for (const [key,n] of Object.entries(d.failures)) {
    assert.match(key,/^\w+ -> \w+$/);
    uint(n,1,d.checked); failed+=n;
  }
  assert(failed+d.arithmeticMoved<=d.checked);
  if (d.sameControl) assert.equal(a.blocks,b.blocks);
  if (d.sameOrder) assert.deepEqual(a.events,b.events);
  const valid = traversed && d.sameGlobals && d.sameOrder && failed===0;
  assert.equal(d.match,valid);
  return valid;
}
function validateStats(stats,base) {
  fields(stats,'stage mask threads vgpr sgpr ldsGroup ldsBytes scratchBytes isaReportedBytes');
  assert.equal(stats.stage,'stats');
  for (const k of ['vgpr','sgpr','mask']) uint(stats[k],1);
  for (const k of ['ldsGroup','ldsBytes','scratchBytes','isaReportedBytes']) uint(stats[k]);
  assert(Array.isArray(stats.threads) && stats.threads.length===3);
  stats.threads.forEach((v,i)=>uint(v,1,i===2 ? 64 : 1024));
  assert(stats.threads.reduce((a,b)=>a*b,1)<=1024);
  assert.deepEqual(stats.threads,base.threads);
  assert.equal(stats.mask,base.mask);
}
function compare(a,b) {
  for (const k of resources) {
    const delta = a.change[k]-b.change[k];
    if (delta) return delta;
  }
  return modes.indexOf(a.mode)-modes.indexOf(b.mode);
}

export function rank80(sweepBytes,layoutBytes,driverBytes) {
  const [sweep,layout,driver] = [sweepBytes,layoutBytes,driverBytes].map(parse);
  const digests = {sweep:sha(sweepBytes),layout:sha(layoutBytes),driver:sha(driverBytes)};
  fields(sweep,'schema scope binary modes summary rows');
  fields(driver,'schema scope binary luid sweep layout summary rows');
  assert.equal(driver.sweep,digests.sweep,'sweep SHA-256');
  assert.equal(driver.layout,digests.layout,'layout SHA-256');
  assert.match(driver.luid,/^[0-9A-F]{16}$/);
  assert.deepEqual(sweep.modes,modes);
  for (const item of [sweep,driver]) {
    assert.equal(item.schema,1); hash(item.binary); assert.match(item.scope,/\S/);
  }
  // Trial 80 always submits all 31 base programs, even if every mode aliases base.
  for (const rows of [sweep.rows,layout,driver.rows]) assert(Array.isArray(rows) && rows.length===31);
  const seen = new Map();
  function unique(kind,value) {
    if (!seen.has(kind)) seen.set(kind,new Set());
    const set = seen.get(kind);
    assert(!set.has(value),'duplicate '+kind); set.add(value);
  }
  const roots = new Map(), reverseRoots = new Map();
  const choices = [], eligible = [], excludedLdsGroup = [];
  let variants=0, matched=0, total=0, improved=0;
  const first = sweep.rows[0].base.meta;
  for (const [i,r] of sweep.rows.entries()) {
    fields(r,'id ms peak key base changes aliases');
    const {id,ms,base,changes,aliases} = r, l = layout[i], row = driver.rows[i];
    fields(base,'cache dxil meta summary');
    fields(row,'id ms root programs');
    fields(l,'id stage container dxil bytes bindings history records root pso stores sha256 vsh5 blob');
    assert.match(id,/^[0-9a-f]{16}$/); unique('id',id);
    assert.equal(row.id,id); assert(Number.isFinite(ms) && ms>0); assert.equal(row.ms,ms);
    hash(r.key); unique('cache key',r.key);
    const m = base.meta;
    fields(m,'mode id stage container rules dxil bytes containerBytes stripped records history vsh5 bindings');
    assert.equal(m.mode,'base'); assert.equal(m.id,id); assert.equal(m.stage,'compute');
    assert.equal(m.stripped,false); assert.deepEqual(m.vsh5,[]);
    for (const h of [m.container,m.rules,m.bindings,m.history,m.dxil,base.dxil,base.cache,l.root,l.sha256]) hash(h);
    assert.equal(m.container.slice(0,16),id);
    uint(m.bytes,33,1<<20); uint(m.containerBytes,1); uint(m.records,1);
    assert.equal(m.history,first.history); assert.equal(m.records,first.records);
    for (const k of ['id','stage','container','dxil','bytes','bindings','history','records']) assert.equal(l[k],m[k],k);
    assert.equal(l.vsh5,base.cache); unique('VSH5',base.cache);
    assert.equal(typeof l.stores,'boolean');
    fields(l.blob,'size sha256'); uint(l.blob.size,33,32<<20); hash(l.blob.sha256);
    assert.equal(row.root,l.sha256);
    // Multiple programs may share a root signature. Both digests must agree.
    assert.equal(roots.get(l.root)??l.sha256,l.sha256);
    assert.equal(reverseRoots.get(l.sha256)??l.root,l.root);
    roots.set(l.root,l.sha256); reverseRoots.set(l.sha256,l.root);
    graph(base.summary);
    assert.equal(r.peak,base.summary.afterNonPhi.max);
    unique('DXIL SHA-256',base.dxil); unique('DXIL BLAKE3',m.dxil);
    assert(Array.isArray(changes)); fields(aliases);
    assert.equal(changes.length+Object.keys(aliases).length,modes.length-1);
    const actual = new Set(['base']), expected = [{mode:'base',dxil:base.dxil}];
    let cursor=0;
    for (const mode of modes.slice(1)) {
      if (Object.hasOwn(aliases,mode)) {
        assert(actual.has(aliases[mode]),'alias must point to a preceding distinct program');
        continue;
      }
      const c = changes[cursor++];
      fields(c,'mode dxil b3 bytes summary diff');
      assert.equal(c.mode,mode); actual.add(mode);
      hash(c.dxil); hash(c.b3); uint(c.bytes,33,1<<20);
      unique('DXIL SHA-256',c.dxil); unique('DXIL BLAKE3',c.b3);
      if (strict(base.summary,c.summary,c.diff)) expected.push(c);
    }
    assert.equal(cursor,changes.length);
    variants+=cursor; matched+=expected.length-1;
    if (expected.length>1) eligible.push(r);
    assert(Array.isArray(row.programs)); assert.equal(row.programs.length,expected.length);
    total+=expected.length;
    const candidates = [], before = row.programs[0].stats;
    for (const [j,p] of row.programs.entries()) {
      fields(p,'mode dxil pso stats change reduced');
      assert.equal(p.mode,expected[j].mode); assert.equal(p.dxil,expected[j].dxil);
      assert.match(p.pso,/^[0-9a-f]{32}$/); unique('PSO',p.pso);
      if (!j) assert.equal(p.pso,l.pso);
      validateStats(p.stats,before);
      const change = Object.fromEntries(resources.map(k=>[k,p.stats[k]-before[k]]));
      assert.deepEqual(p.change,change);
      const sameLds = p.stats.ldsGroup===before.ldsGroup;
      if (!sameLds) excludedLdsGroup.push({id,mode:p.mode,before:before.ldsGroup,after:p.stats.ldsGroup});
      const values = Object.values(change);
      const reduced = sameLds && values.every(v=>v<=0) && values.some(v=>v<0);
      assert.equal(p.reduced,reduced);
      if (reduced) candidates.push(p);
    }
    improved+=candidates.length;
    if (candidates.length) {
      const best = candidates.sort(compare)[0];
      choices.push({id,ms,root:row.root,basePso:l.pso,before,...best});
    }
  }
  const sourceMs=cost(choices);
  assert.deepEqual(sweep.summary,{tested:sweep.rows.length,sourceMs:cost(sweep.rows),variants,matched,
    eligible:eligible.length,eligibleMs:cost(eligible)});
  assert.deepEqual(driver.summary,{total,improved,groups:choices.length,sourceMs});
  const priority = p => Number(p.change.vgpr<0 || p.change.scratchBytes<0);
  choices.sort((a,b)=>priority(b)-priority(a) || b.ms-a.ms || (a.id<b.id ? -1 : a.id>b.id ? 1 : 0));
  return {
    scope:'Report consistency only. Grouped source ms may overlap and measure no savings.',
    policy:'No increase across the four resources and unchanged LDS group. Minimize VGPR, scratch, SGPR, LDS bytes, then mode order. Show VGPR or scratch reductions first, then descending source cost.',
    digests,summary:driver.summary,excludedLdsGroup,choices,autoAdopt:false,performanceVerdict:null
  };
}
if (import.meta.main) {
  const args=process.argv.slice(2);
  assert.equal(args.length,3,'Expected sweep, layout, driver paths');
  console.log(JSON.stringify(rank80(...args.map(p=>readFileSync(p))),null,2));
}
