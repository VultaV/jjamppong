import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {stage} from './water-stage.mjs';
import {base} from './vram-package.mjs';
import {checkAnchors} from './lmb-anchor-check.mjs';
import {audit,sizes} from './lmb-pace-audit.mjs';

const msg=(sec,sub,body)=>'2026-12-15T17:44:'+String(sec).padStart(2,'0')+'.000000Z  INFO larp_gpu::'+sub+': Jjamppong '+body;
const owner=(s,n,m='Guard',drops=0)=>msg(s,'rt','RT owner v1 mode='+m+' reads='+n+' changed=0 foreign=0 conflict='+drops+' wrong=0 rejected='+(m==='Guard'?drops:0));
const interval=(s,f)=>msg(s,'water_interval','water interval v1 through='+f+' elapsed_us=10000000 frames=123');
const trace=[owner(0,0),owner(10,2),interval(10,123),owner(20,7),interval(20,246)].join('\n');

test('GPU retirement stages reproduce against immutable trees',()=>{
  const p=stage(false,'pace-quality'),a=stage(false,'anchor-quality');
  assert.equal(a.origin,p.output);
  assert.equal(a.output,'51755f129d6b3bea60ba9ef05398f24b5b29a7fba761d48e569308681ef8dfa4');
  assert.deepEqual(p.changed.map(v=>v.path.split('/').pop()),['cardmem.rs','sparse.rs','vram_idle.rs']);
  assert.deepEqual(a.changed.map(v=>v.path.split('/').pop()),['rt.rs','host.rs']);
  const src=name=>readFileSync(join(base,'bench-lmb-anchor/crates/larp-gpu/src/'+name+'.rs'),'utf8');
  const h=src('host');
  const start=h.indexOf('if !jjam_sync_reached(expected, observed)');
  const device=h.indexOf('self.device.GetDeviceRemovedReason()',start);
  assert(start>0&&device>start&&device<h.indexOf('FINISHED.store(this_submission'));
  assert.match(src('rt'),/if mode == AnchorMode::Guard && result.issue.is_some\(\) \{\s+count\(hash, P_DROPPED\);\s+return None;/);
});

test('offline pressure and pacing trials conserve per-token sizes in order',()=>{
  const folder=join(base,'reports/vram/lmb-pace');
  const read=f=>readFileSync(join(folder,f),'utf8');
  assert.deepEqual(JSON.parse(read('trace15.json')),audit());
  const v=sizes().trim().split('\n').map(Number);
  const rows=read('replay.ndjson').trim().split(/\r?\n/).map(line=>JSON.parse(line));
  assert.equal(rows.length,8);
  for(const hz of [30,60]){
    for(const name of ['spread','pressure','unknown','lowHeadroom']){
      const r=rows.find(x=>x.hz===hz&&x.policy===name);
      assert.equal(r.frames,name==='spread'?21:1);
      assert.equal(r.lastUs,Math.floor((r.frames-1)*1e6/hz));
      let n=0;
      for(const [count,bytes] of r.batches) {
        const original=v.slice(n,n+count);
        assert.equal(original.length,count);
        assert.equal(original.reduce((a,b)=>a+b,0),bytes);
        if(name==='spread')assert(count<=128&&bytes<=(16<<20));
        n+=count;
      }
      assert.equal(n,v.length);
    }
  }
});

test('old runs remain readable and explicit owner logs must cover measured intervals',()=>{
  assert.equal(checkAnchors(interval(10,123),[123]),null);
  assert.throws(()=>checkAnchors(interval(10,123),[123],'Guard'));
  assert.deepEqual(checkAnchors(trace,[123,246],'Guard').samples.map(x=>x.reads),[2,5]);
  assert.throws(()=>checkAnchors(trace,[123,246,367]));
  assert.throws(()=>checkAnchors(trace,[123],'Observe'));
  assert.throws(()=>checkAnchors(trace.replace(owner(20,7),owner(20,1)),[246]));
  assert.throws(()=>checkAnchors(trace.replace(owner(20,7),owner(18,7)),[246]));
  assert.throws(()=>checkAnchors(trace.replace(owner(20,7),owner(20,2)),[246]));
});

test('unsafe choices and omitted work cannot count toward a performance win',()=>{
  for(const mode of ['Guard','Observe']){
    const log=trace.replace(owner(20,7),owner(20,7,'Guard',1)).replaceAll('Guard',mode)
      .replace('rejected=1','rejected='+(mode==='Guard'?1:0));
    assert.throws(()=>checkAnchors(log,[246]));
    assert.equal(checkAnchors(log,[123]).mode,mode);
    assert.throws(()=>checkAnchors(log.replace('conflict=1','conflict=10'),[246]));
  }
});
