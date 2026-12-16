import assert from 'node:assert/strict';
import test from 'node:test';
import {parse,investigate} from './lmb-order85.mjs';
const h='18446744073709551615';
const e=(kind,owner=0,hash='0',list=1,at=22)=>[101,121,2,kind,at,list,owner,owner?4:0,owner?5:0,hash];
const start=[e(10,0,h),e(16,0,h),e(1),e(2),e(3,2,0,2),e(4,0,0,2),e(13,2,h),e(5,2,0,2),e(20,2,h)];
function fake(events=start){
 const prefix='2026-01-01T00:00:00.111Z  INFO larp_gpu::rt::first85: JJAM85 ';
 const n=events.length;
 const lines=['start first=121 span=10 count='+n+' active=0'];
 for(let i=0;i<n;i+=16){
   lines.push('part='+(i/16)+' rows=['+events.slice(i,i+16).map(x=>'['+x.join(', ')+']').join(', ')+']');
 }
 lines.push('end count='+n+' overflow=0');
 return lines.map(l=>prefix+l).join('\n');
}
test('does not round uint64, links the matched pending and submitted generation',()=>{
 const out=investigate(parse(fake()));
 assert.equal(out.selectedAfterMiss,1);
 assert.equal(out.missing[0].hash,'ffffffffffffffff');
 assert.equal(out.missing[0].selectedSubmit.seq,7);
});
test('a single start event or another shader cannot witness recovery',()=>{
 const a=investigate(parse(fake(start.slice(0,2))));
 assert.equal(a.missing[0].request,null);assert.equal(a.selectedAfterMiss,0);
 assert.equal(investigate(parse(fake([...start.slice(0,-1),e(20,2,10)]))).selectedAfterMiss,0);
});
test('reject unpaired and foreign selections with missing submission',()=>{
 for(const i of [0,4,7])assert.throws(()=>investigate(parse(fake(start.filter((_,j)=>j!==i)))));
});
test('a local writer may select its own pending generation',()=>{
 const a=investigate(parse(fake([...start.slice(0,7),e(20,2,h,2)])));
 assert.equal(a.selectedAfterMiss,1);assert.equal(a.missing[0].selectedSubmit,null);
});
test('reject unknown schema, loss and active writers',()=>{
 const original=fake([...start,...start]);
 assert.equal(parse(original).rows.length,18);
 for(const [a,b] of [['active=0','active=1'],['overflow=0','overflow=1'],['part=1','part=0'],['121, 2','135, 2'],
   [h,'18446744073709551616'],['count=18','count=17'],['INFO','WARN']])assert.throws(()=>parse(original.replace(a,b)));
});
