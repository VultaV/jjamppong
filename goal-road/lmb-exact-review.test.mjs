import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {cacheCheck} from './lmb-exact-review.mjs';
import {route} from './lmb-zero-compare.mjs';
import {base,read} from './vram-package.mjs';
const json=p=>JSON.parse(read(join(base,'reports/vram',p+'.json')));
const pre=json('lmb-exact/cache-before');
const post=pre.map(x=>({...x,hit:true}));
const plain=json('lmb-zero/proof-0'),guarded=json('lmb-zero/proof-1');
const name='c89f7bd38af4f529',folder=join(base,'variants/cone');
const scene='2026-12-15T20:00:01.001Z INFO Jjamppong camera minute v1 event="begin"';
const load='2026-12-15T20:00:01.000Z INFO shader replacements: folder read folder='+folder+' usable=95 with_structure_views=64 with_interface=6 refused=0';
const log=load+'\n'+scene;
const groups={queues:{graphics:{entries:[{stage:'compute',hash:name,reports:11,listedMsPerFrame:.121}]}},card:{reports:11}};
const run=(after=post,text=log,g=groups)=>cacheCheck(pre,after,plain,guarded,g,text);
test('treatment is a pipeline decision and observed complete GPU work',()=>{
 const entries=run();
 assert.equal(entries[5].route,'guarded cache');
 assert.equal(entries[8].route,'control');
 const replacement='2026-12-15T20:00:01.000Z INFO shader replaced hash="'+name+'" stage="compute" file='+join(folder,name+'.compute.dxil');
 for(const x of ['shader replacement refused','shader replacement not used: screen effects are left out: '+name,replacement,'retrying with the translation'])
   assert.throws(()=>run(post,log+'\n'+x));
 for(const k of ['hit','dxil','stripped','rules','bytes','container','key','build']){
    const list=structuredClone(post);
    list[5][k]=k==='hit'?false:0;
    assert.throws(()=>run(list));
 }
 const short=structuredClone(groups);
 short.card.reports++;
 assert.throws(()=>run(post,log,short));
});
test('refused and skipped treatments cannot become controls by changing the folder alone',()=>{
 assert.equal(route(log,21,folder).status,'control');
 assert.throws(()=>route(log,22,folder));
 assert.throws(()=>route(log.replace('usable=95','usable=96'),23,folder));
 const ordinary=log.replace('usable=95','usable=96')+'\nshader replacement not used: screen effects are left out, hash="'+name+'"';
 assert.equal(route(ordinary,23,folder).status,'postfx-kept-translation');
 assert.throws(()=>route(ordinary+'\nshader replaced hash="'+name+'"',23,folder));
});
