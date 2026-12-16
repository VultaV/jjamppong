// Closed RX 9070 XT compute-queue reports only. No device or game access.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const median=a=>{
 const x=a.slice().sort((a,b)=>a-b),i=x.length/2;
 assert(x.length&&Number.isInteger(i));
 return (x[i-1]+x[i])/2;
};
const round=x=>Number(x.toFixed(6));
export function auditTimes(log){
 assert(typeof log==='string'&&log.length<256*1024);
 const lines=log.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').replace(/\n$/,'').split('\n');
 let pos=0,frequency=0n,prev=-1n;
 assert.equal(lines[pos++],'gpu=RX9070XT vendor=1002 device=7550 physical=1');
 const passes=[];
 for(const scene of [39,36,42])for(const pass of [0,1]){
   const h=/^pass=([01]) scene=(\d{2}) hz=([1-9]\d{0,10}) batch=4 warm=8 rounds=48 pixels=1048576 varied=([1-9]\d{0,6})$/.exec(lines[pos++]);
   assert(h&&+h[1]===pass&&+h[2]===scene&&+h[4]>1024&&+h[4]<1048576,'bad fixture');
   if(!frequency)frequency=BigInt(h[3]);
   assert(frequency>=1000000n&&BigInt(h[3])===frequency,'queue clock');
   const a=[],b=[],diff=[],rates=[];
   for(let r=0;r<56;r++){
     const accum=[0n,0n];
     for(let j=0;j<4;j++){
       const m=/^(0|[1-9]\d{0,2}) (0|[1-9]\d{0,19}) ([1-9]\d{0,19})$/.exec(lines[pos++]);
       assert(m&&+m[1]===4*r+j,'missing or reordered sample');
       const start=BigInt(m[2]),end=BigInt(m[3]);
       assert(start>=prev&&end>start&&end<=0xffffffffffffffffn&&end-start<frequency,'invalid timestamp');
       prev=end;
       // Even blocks run ABBA and odd blocks BAAB, four dispatches per sample.
       accum[Number(j===1||j===2)^(r%2)]+=end-start;
     }
     if(r<8)continue;
     const [ref,test]=accum.map(n=>1e6*Number(n)/(8*Number(frequency)));
     a.push(ref);b.push(test);diff.push(test-ref);rates.push((test/ref-1)*100);
   }
   const split=idx=>median(diff.filter((_,i)=>i%2===idx));
   passes.push({pass,scene,changedFromFirstPixel:+h[4],pairs:a.length,
     refUs:round(median(a)),testUs:round(median(b)),pairedDeltaUs:round(median(diff)),
     pairedPct:round(median(rates)),abbaDeltaUs:round(split(0)),baabDeltaUs:round(split(1)),
     faster:diff.filter(x=>x<0).length,ties:diff.filter(x=>x===0).length});
 }
 assert.deepEqual(lines.slice(pos),['completed=6 success=1','ExitCode 0']);
 return {schema:1,sha256:createHash('sha256').update(log).digest('hex'),clockHz:Number(frequency),
   passes,totalPairs:passes.reduce((s,p)=>s+p.pairs,0),performanceVerdict:null,
   scope:'Synthetic 1024x1024, single compute queue, includes UAV barriers. No estimate of a frame-time or visual change in a game.'};
}
if(import.meta.main){
 const [file,...rest]=process.argv.slice(2);
 assert(file&&!rest.length,'expected one timestamp log');
 console.log(JSON.stringify(auditTimes(readFileSync(file,'utf8')),null,2));
}
