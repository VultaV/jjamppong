import test from 'node:test';
import assert from 'node:assert/strict';
import {releases95} from './lmb-defer95.mjs';
const prefix='2026-12-16T10:41:30.000001Z  INFO larp_gpu::list::thin: JJAM95 release=';
const row=prefix+'submit words=384 frame=987';
test('keep early flushes separate from submit',()=>{
 const r=releases95([row,prefix+'external words=40 frame=988',prefix+'limit words=16384 frame=987'].join('\n'),1500);
 assert.deepEqual(r,{counts:{submit:1,limit:1,external:1,abandon:0},maxWords:16384,lastFrame:988});
});
test('reject late, malformed or missing submissions',()=>{
 for(const v of ['',row.replace('987','1500'),row.replace('384','16384'),row.replace('submit','external'),
 row.replace('INFO','WARN'),row.replace('384','-1'),row.replace('submit','other')])assert.throws(()=>releases95(v,1500));
});
