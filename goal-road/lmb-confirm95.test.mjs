import test from 'node:test';
import assert from 'node:assert/strict';
import {priorWrites} from './lmb-confirm95.mjs';
import {change95} from './lmb-defer95-source.mjs';

const event={kind:'submitted',at:'a',allocation:'b',build:'c',seq:5,writer:'1',list:'1'};
const read={...event,kind:'selected',seq:6,list:'2'};
const a={queue:0,list:'1',status:0,submit:7,fence:'000000000000000e'};
const b={...a,list:'2',submit:8,fence:'000000000000000f'};
test('require an earlier matching generation and successful fence on one queue',()=>{
 const pair=[event,read];
 assert.equal(priorWrites(pair,[a,b]),1);
 for(const rows of [[a],[a,b,b],[{...a,status:5},b],[a,{...b,queue:1}],[a,{...b,submit:7}],[a,{...b,fence:a.fence}]]){
  assert.throws(()=>priorWrites(pair,rows));
 }
 for(const change of [{seq:6},{at:'d'},{writer:'2'},{build:'0'},{allocation:'0'}])
  assert.throws(()=>priorWrites([{...event,...change},read],[a,b]));
 assert.throws(()=>priorWrites([event,event,read],[a,b]));
 assert.throws(()=>priorWrites([event],[a,b]));
});
test('delta rejects a different renderer snapshot and unlisted files',()=>{
 for(const name of ['rt.rs','pipeline.rs','list/thin.rs','__proto__','host.rs'])assert.throws(()=>change95(name,Buffer.from('unknown input')));
});
