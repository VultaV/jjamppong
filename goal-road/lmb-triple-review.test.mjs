import test from 'node:test';
import assert from 'node:assert/strict';
import {buffers,packetReview} from './lmb-triple-review.mjs';
import {parseLmb} from './lmb-report.mjs';
import {location,replay} from './pilot-review.mjs';
import {read} from './vram-package.mjs';
import {join} from 'node:path';

test('full controller replay accepts the measured descriptors and valid boot paging data',async()=>{
 const id='lmb-pad-41',log=read(join(location(id).run,'play.log.err')).toString();
 const clean=log.split('\n').filter(l=>!l.includes('Jjamppong LMB buffer ')&&!l.includes('Jjamppong LMB paging ')).join('\n');
 assert.deepEqual(parseLmb(log),parseLmb(clean));
 assert.throws(()=>parseLmb(log.replace('requested=3 actual=3','requested=3 actual=2')));
 assert.throws(()=>parseLmb(log.replace('paging v1 target=3545','paging v1 target=3544')));
 assert.throws(()=>parseLmb(log.replace('paging v1','paging v2')));
 const proof=await replay(id);
 assert.deepEqual(proof.proof.map(p=>p.op),['player','wake','pan-right','pan-left','tilt-up','tilt-down']);
});

test('buffer count is proven at swap creation, not inferred from the request',()=>{
 const line='Jjamppong LMB buffer v1 requested=3 actual=3 width=3840 height=2160 fg=0 xe=false streamline=false';
 assert.equal(buffers('INFO '+line+'\r\n')[0].actual,3);
 assert.throws(()=>buffers(''));
 for(const field of ['actual=3','requested=3','fg=0','xe=false','streamline=false','width=3840']){
   const bad=line.replace(field,field.split('=')[0]+'='+(field.endsWith('false')?'true':field==='fg=0'?'1':'0'));
   assert.throws(()=>buffers(line+'\n'+bad));
 }
});
test('tagged copies and ordinary tails with the same run and list counts remain distinct',()=>{
 const s=['Jjamppong flight v1 why=slow q=0 target=1 id=1 frame=5 started=8 finished=5 kind=7 lists=1 runs=1 ordinal=0 copy=7 other=0 enqueued=0 waits=0 pending=0',
 'Jjamppong flight end v1 why=slow q=0 target=1 last=1 missing=0',
 'Jjamppong LMB paging v1 target=1 state=sampled enqueued=0 waits=0 published=0 seen=0 matched=0 reached=0 behind=0 invalid=0 truncated=0 ordinal=0 wanted=0 done=0'].join('\n');
 assert.equal(packetReview(s)[0].role,'present-copy');
 assert.equal(packetReview(s.replace('kind=7','kind=1'))[0].role,'ordinary-tail');
 assert.throws(()=>packetReview(s.replace('kind=7','kind=8')));
});
