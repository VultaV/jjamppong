// Isolated transformations of the *active* Native 2 Half/Eighth shadow passes.
// These return source bytes only. The packager and launch modes do not reference this file.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const sha=b=>createHash('sha256').update(b).digest('hex');
export const pins=Object.freeze({
 '002e93a6cc2aa355':'deeaa1911ed771cedf4bbec7a76e98575ae7387683f3b791b87b83456b272fb4',
 '96ccb14ef981fd85':'93701b1474ccc83bcf36edb51e6eaa15041262b7e8265a1085a61d7f227e29a7',
});
export const common='a252e4c56546cc801889a74ae9b3ff28a84e5d46cf34670668764c5e7de66001';
export const choices=Object.freeze(['control','slot','owner','address']);
function slot(source){
 const line=source.match(/^ +uint _rsH = (asuint\(asfloat\(heap_srv_raw\(.+? & 16777215u);$/m);
 assert(line);
 const read=line[1],condition='if (('+read+') == 0u)';
 assert.equal(source.split(read).length,3);
 assert(source.indexOf(condition)>0&&source.indexOf(condition)<line.index);
 assert.equal(source.match(/\b_rsH\b/g).length,3);
 const result=source.replace(line[0],'').replace(condition,'const uint _rsH = '+read+';\n                    if (_rsH == 0u)');
 assert.equal(result.split(read).length,2);
 assert(result.includes('if (shows_structure(_rsH))'));
 return result;
}
function owner(source){
 // Do not fetch the record for a candidate already rejected by the owner check.
 const start=source.indexOf('    ByteAddressBuffer records = heap_srv_raw(p.records);');
 const end=source.indexOf('    uint _10331 = ',start);
 const to=source.indexOf('    uint _11558 = _10329;',end);
 assert(start>0&&end>start&&to>end);
 assert.equal(source.slice(start,end).trim().split('\n').length,3);
 const test=source.slice(end,to);
 assert(!/\b(?:records|records_shift|_10329)\b/.test(test)&&test.includes('return 0u;'));
 return source.slice(0,start)+test+source.slice(start,end)+source.slice(to);
}
export function address(src,half,typed=false){
 // Both coordinate programs use a read-only row of t252 under a common predicate.
 // Keep the two descriptor reads at each store, the packing, and all stores as written.
 const lines=src.split('\n'), guard=half?'if (!_17901)':'if (!_22694)';
 const starts=lines.flatMap((l,i)=>l.trim()===guard?[i]:[]);
 assert.equal(starts.length,half?2:4);
 const pad=lines[starts[0]].match(/^ */)[0],indent=pad+'    ';
 let canonical;
 for(const [i,start] of starts.entries()){
   const block=lines.slice(start,start+18),locals=new Map();
   assert(block[1].trim()==='{'&&block[17].trim()==='}');
   const equations=block.slice(2,14).map((line,j)=>{
     const [,type,id,rhs]=/^ +(uint4|uint|float|bool) (_\d+) = (.+);$/.exec(line);
     let normalized=rhs.replace(/\b_\d+\b/g,s=>locals.get(s)??s);
     if(j===11&&i){
       if(half){
         // The scaled product is a multiple of four even after unsigned wrap.
         assert(normalized.includes('((4u & (~(_134 << 2u))) + 4u) * ')&&normalized.endsWith(' + (1u | _347)'));
         normalized=normalized.replace('(1u | _347)','_347');
       }else{
         assert(normalized.startsWith('(')&&normalized.endsWith(') + '+i+'u'));
         normalized=normalized.slice(1,-6);
       }
     }
     locals.set(id,'v'+j);
     return type+' '+normalized;
   });
   if(!i)canonical=equations;
   assert.deepEqual(equations,canonical);
   const [y,x]=[...locals.keys()].slice(-2);
   assert(block[14].trim().startsWith(typed?'uint ':'float '));
   for(const l of block.slice(15,17))assert(l.includes(typed?'jjam_visibility_u18_u19(':'heap_rwtex2d(')&&l.includes('[uint2('+x+', '+y+')]'));
   const saved=i===0?['jjamX = '+x+';','jjamY = '+y+';']:
     ['uint '+x+' = jjamX '+(half?'| 1u':'+ '+i+'u')+';','uint '+y+' = jjamY;'];
   starts[i]={start,saved:saved.map(l=>indent+l)};
 }
 for(let i=starts.length-1;i>=0;--i){
   const {start,saved}=starts[i];
   if(i)lines.splice(start+2,12,...saved);
   else {
     lines.splice(start+14,0,...saved);
     lines.splice(start,0,pad+'uint jjamX = 0u, jjamY = 0u;');
   }
 }
 return lines.join('\n');
}
export function change(id,raw,include,mode){
 assert(Object.hasOwn(pins,id)&&choices.includes(mode));
 assert.equal(sha(raw),pins[id]);assert.equal(sha(include),common);
 const s=raw.toString('utf8'),h=include.toString('utf8');
 const next=mode==='address'?address(s,id.startsWith('002e')):mode==='slot'?slot(s):s;
 const helper=mode==='owner'?owner(h):h;
 const preserved=/^.*(?:heap_rwtex2d\(|shows_structure\(|shadow_rays_trace\(|GroupMemoryBarrier|Interlocked).*$/gm;
 assert.deepEqual(next.match(preserved),s.match(preserved));
 return {source:Buffer.from(next),header:Buffer.from(helper)};
}
