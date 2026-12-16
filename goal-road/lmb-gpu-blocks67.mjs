// Pure GPU log decoder shared by local reviews and the portable RT report.
import assert from 'node:assert/strict';
export const names=Object.freeze(['graphics','compute']);
const keys='frames hz kinds stretches total draw compute fsr layer other min_us draw_tail compute_tail fsr_errors'.split(' ');
export const tags=Object.freeze(['draw','compute','fsr','layer','other']);
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const number=s=>{assert(/^\d+$/.test(s)&&Number.isSafeInteger(+s),'invalid GPU integer');return +s};
const primary=/^(\S+Z)\s+INFO\s+larp_gpu::cardzones: the card's time by what ran \(LARP_CARD_TIMES\), per frame over (\d+) frames: graphics queue (\d+\.\d\d) ms in (\d+) kinds, compute queue (\d+\.\d\d) ms in (\d+) kinds,/;
export function decode(line){
 const m=/^(\S+Z)\s+INFO\s+larp_gpu::jjam_sums: Jjamppong GPU sums v1 queue=(graphics|compute) (.*) entries=(\S+)$/.exec(line);
 assert(m&&Number.isFinite(Date.parse(m[1])),'invalid sums row');
 const pieces=m[3].split(' ');
 assert.equal(pieces.length,keys.length);
 const data={at:m[1],queue:m[2],entries:[]};
 for(const [i,k] of keys.entries()){
   assert(pieces[i].startsWith(k+'=')&&pieces[i].indexOf('=')===k.length,'unexpected key');
   data[k]=number(pieces[i].slice(k.length+1));
 }
 assert(data.frames>0&&data.min_us===25&&(!data.kinds||data.hz>0),'missing GPU clock or unexpected threshold');
 assert(!data.kinds?!data.stretches&&!data.total:data.stretches>=data.kinds);
 assert.equal(sum(tags.map(k=>data[k])),data.total,'category total');
 const seen=new Set(),used={draw:data.draw_tail,compute:data.compute_tail};
 for(const item of m[4]==='-'?[]:m[4].split(',')){
   const e=/^(pixel|vertex|mesh|geometry|hull|domain|amplification|compute)\.([a-f0-9]{16})\.(\d+)$/.exec(item);
   assert(e,'unknown stage or hash');
   const [,stage,hash,count]=e,key=stage+'.'+hash,ticks=number(count);
   assert(!seen.has(key),'duplicate GPU group');
   seen.add(key);
   assert(BigInt(ticks)*1000000n>=25n*BigInt(data.hz)*BigInt(data.frames),'entry below threshold');
   used[stage==='compute'?'compute':'draw']+=ticks;
   data.entries.push({key,stage,hash,ticks});
 }
 for(const k of Object.keys(used))assert.equal(used[k],data[k],k+' partition');
 return data;
}
export function blocks(text,window,{native=false}={}){
 const pending=[],rows=[],lo=Date.parse(window.startUtc),hi=Date.parse(window.endUtc);
 assert(Number.isFinite(lo)&&lo<hi,'invalid window');
 for(const line of text.split(/\r?\n/)){
   if(native)assert(!/layer: FSR upscale|Jjamppong FSR dispatch|FSR timing:|FSR: the title's upscaler context made/.test(line),
     'FSR activity on native route');
   if(/larp_gpu::jjam_sums:/.test(line)){
     const d=decode(line);
     // Inspect both queues, even in the partial reports excluded from averages.
     if(native)assert(d.fsr===0&&d.fsr_errors===0,'unexpected native FSR ticks or errors');
     assert.equal(d.queue,names[pending.length],'missing or reordered queue');
     pending.push(d);
   }else if(line.includes("larp_gpu::cardzones: the card's time by what ran (LARP_CARD_TIMES)")){
     const m=primary.exec(line);
     assert(m&&pending.length===2,'unpaired card report');
     const t=Date.parse(m[1]);
     assert(Number.isFinite(t)&&Date.parse(pending[0].at)<=Date.parse(pending[1].at)&&Date.parse(pending[1].at)<=t);
     const frames=number(m[2]);
     const inRange=t>lo&&t<hi;
     for(const [i,d] of pending.entries()){
       assert.equal(d.frames,frames,'frame count');
       assert.equal(d.kinds,number(m[4+2*i]),'kind count');
       const ms=d.hz?d.total*1000/d.hz/frames:0;
       assert(Math.abs(ms-Number(m[3+2*i]))<=0.005001,'card total mismatch');
       if(inRange&&rows.length)assert.equal(d.fsr_errors,0,'FSR error');
     }
     if(inRange){
       assert(!rows.length||Date.parse(rows.at(-1).end)<t,'reordered reports');
       rows.push({end:m[1],frames,graphics:pending[0],compute:pending[1]});
     }
     pending.length=0;
   }
   if(/FSR timing: timestamp pair unavailable|Jjamppong LMB relay v1/.test(line)){
     const t=Date.parse(line.split(' ',1)[0]);
     assert(t<lo||t>=hi,'missing FSR marks or long wait');
   }
 }
 assert(!pending.length,'orphan GPU report');
 assert(rows.length>=3,'insufficient complete samples');
 const preceding=rows.shift();
 if(native)for(const {graphics:g} of rows)
   assert(g.draw>0&&g.compute>0,'native timer missing graphics or compute work');
 return {precedingEnd:preceding.end,rows};
}
