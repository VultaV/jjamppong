import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {correlate} from './lmb-flight40-review.mjs';

test('correlate each relay to its own complete interval and reject false matches',()=>{
 const {run}=location('lmb-pad-40');
 const log=read(join(run,'play.log.err')).toString(),exit=JSON.parse(read(join(run,'exit.json')));
 const v=correlate(log,exit);
 assert.equal(v.firstIncomplete.id,3478);
 assert.equal(v.lastDone.id,3477);
 assert.equal(v.firstIncomplete.kind,1);
 assert.equal(v.firstIncomplete.frame,862);
 for(const [from,to] of [['id=3478 ','id=3479 '],['why=slow','why=boot'],['last=3482','last=3483'],['enqueued=25 waits=0 pending=0','enqueued=25 waits=0 pending=1']]){
    const changed=log.replace(from,to);
    assert.notEqual(changed,log);
    assert.throws(()=>correlate(changed,exit));
 }
 assert.throws(()=>correlate(log,{...exit,code:0}));
});
