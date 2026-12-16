import test from 'node:test';
import assert from 'node:assert/strict';
import {auditTimes} from './lmb-timing87.mjs';

function sample(delta=-40){
 const lines=['gpu=RX9070XT vendor=1002 device=7550 physical=1'];
 let t=2n**60n;
 for(const scene of [39,36,42])for(const pass of [0,1]){
   lines.push('pass='+pass+' scene='+scene+' hz=1000000 batch=4 warm=8 rounds=48 pixels=1048576 varied=1041000');
   for(let r=0;r<56;r++)for(let i=0;i<4;i++){
     const b=(r%2===0)===(i===1||i===2);
     const start=t;
     t+=BigInt(400+(b?(r<8?999:delta):0));
     lines.push([r*4+i,start,t].join(' '));
   }
 }
 return lines.concat(['completed=6 success=1','ExitCode 0','']).join('\n');
}

test('matches ABBA/BAAB even past 53 bits and discards warmup',()=>{
 const a=auditTimes(sample());
 assert.equal(a.performanceVerdict,null);
 assert.equal(a.totalPairs,288);
 assert.equal(a.passes.length,6);
 for(const p of a.passes){
   assert.equal(p.refUs,100);
   assert.equal(p.testUs,90);
   assert.equal(p.pairedPct,-10);
   assert.equal(p.faster,48);
   assert.equal(p.baabDeltaUs,-10);assert.equal(p.abbaDeltaUs,-10);
 }
});
test('ties and regressions are counted without filtering',()=>{
 for(const p of auditTimes(sample(0)).passes)assert.equal(p.ties,48);
 for(const p of auditTimes(sample(20)).passes){assert.equal(p.faster,0);assert.equal(p.pairedPct,5)}
});
test('CRLF preserves measurements, digests identify the exact input',()=>{
 const a=sample(),b=a.replaceAll('\n','\r\n');
 assert.deepEqual(auditTimes(a).passes,auditTimes(b).passes);
 assert.notEqual(auditTimes(a).sha256,auditTimes(b).sha256);
});
for(const [from,to] of [['physical=1','physical=0'],['scene=42','scene=39'],['pass=0','pass=1'],
 ['varied=1041000','varied=1048576'],['warm=8','warm=0'],['batch=4','batch=1'],['hz=1000000','hz=2000000'],
 ['\n223 ','\n222 '],['0 1152921504606846976','0 1152921504606847376'],
 ['1 1152921504606847376','1 1152921504606847375'],['completed=6','completed=5'],['ExitCode 0','ExitCode 1']]){
 test('rejects changed '+from.trim(),()=>{
   const original=sample(),changed=original.replace(from,to);
   assert.notEqual(changed,original);
   assert.throws(()=>auditTimes(changed));
 });
}
test('rejects partial and concatenated reports',()=>{
 const s=sample();
 for(const d of [s.slice(0,-30),s+s,s+'after'])assert.throws(()=>auditTimes(d));
});
