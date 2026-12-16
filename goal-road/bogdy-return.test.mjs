import test from 'node:test';
import assert from 'node:assert/strict';
import {endpoints,assess} from './bogdy-return.mjs';
import {decodeScene} from './lmb-scatter-scene.mjs';

function fixture(){
 const id='lmb-pad-43';
 const proof=['player','wake','pan-right','pan-left','tilt-up','tilt-down'].map((op,i)=>({
   seq:i+1,op,frames:[1,2,3].map(k=>i*3+k),digests:[1,2,3].map(k=>String(i*3+k).padStart(64,'0'))
 }));
 return [{id,exe:'aa',save:'bb',logHash:'cc',window:{first:21}},
   {id,engine:'aa',fullDigest:'bb',logPrefixSHA256:'cc',proof},
   {id,frame:19,digest:'a'.repeat(64)}];
}
test('use second pre-input frames and the exact recorded endpoints, including idle settling',()=>{
 const pairs=endpoints(...fixture());
 assert.deepEqual(pairs.map(({name,a,b})=>[name,a.frame,b.frame]),[
   ['pan',8,12],['tilt',14,18],['settle',18,19],['whole',8,19]]);
});
test('reject changes to identity, order, digest, prefix or measured-window isolation',()=>{
 for(const change of [
   ([,x])=>x.id='x',([,x])=>x.fullDigest='x',([,x])=>x.logPrefixSHA256='x',
   ([,x])=>x.engine='x',([,x])=>x.proof[2].op='pan-left',
   ([,x])=>x.proof[2].seq=2,([,x])=>x.proof[3].frames[0]=9,
   ([,x])=>x.proof[2].digests[1]='-',([,,r])=>r.id='x',
   ([,,r])=>r.frame=21,([,,r])=>r.frame=18]){
   const f=fixture();change(f);assert.throws(()=>endpoints(...f),assert.AssertionError);
 }
});
test('reject re-bound shots and hash failures before decoding',async()=>{
 const pairs=endpoints(...fixture());
 await assert.rejects(assess(pairs,async shot=>({shot:{...shot,frame:shot.frame+1}})),assert.AssertionError);
 await assert.rejects(decodeScene('id',pairs[0].a,Buffer.from('wrong frame')),assert.AssertionError);
});
test('balanced commands cannot establish scene equality',async()=>{
 const f=fixture();f[1].proof[2].action={medianX4kPx:-176};f[1].proof[3].action={medianX4kPx:176};
 const result=await assess(endpoints(...f).slice(0,1),async shot=>({id:String(shot.frame),shot,plane:new Uint8Array(3840*2160)}));
 assert.equal(result.observations[0].status,'rejected');
 assert.equal(result.matchedScene,false);assert.equal(result.cameraPath,'unobserved');
});
