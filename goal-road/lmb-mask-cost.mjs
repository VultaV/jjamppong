// Read-only static audit of the b1eb binary actually selected for trials 29 and 32.
// Use DXC solely as a disassembler. No writes, dispatches or shader compilation.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {base,read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {variant,fingerprint} from '../goal-cone/variant.mjs';
import {blake3} from './remat-cache.mjs';
import {blocks as timing,aggregate} from './lmb-gpu-review.mjs';

const hash='b1eb5db361c10621',bin=join(variant,hash+'.compute.dxil');
const sdk='C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64';
const tools={
 'dxc.exe':'854d5f29dbbe25b584942855e65d673db3164f7f68e20fb784be9cd747d14814',
 'dxcompiler.dll':'97abd3b3083607dc29cc3f8eae56c39c349b76ee3c20deeb2f66258708e55bd8',
 'dxil.dll':'fda4dde92222ddb8564c3173ce48faa56f7e1c7b46b0b67dada1182ee07a4123'
};
const digests={
 hlsl:'5a01538c82737f7e4ec4cb949a389fdcbd86572478bc0db06a046d434cdb40f9',
 dxil:'6ef6a2abfaaa9de4b3ab5044cc8d1fdc6829ebaee6ecfd4d8349aedd02a19bce',
 29:'05855a554112cd36d1d8ac28d17de59fc7341e2fc7499e34d71141c360d74ff1',
 32:'933a8845ba915fba7630e89c1113cc8ba77074a845c5ed8938806a6604d9be2d',
 cost:'cb9d80d488cb2dc8fdeed4c64fb79e7f1f1ee85da753ed20d70a0c2038655a14'
};
function pinned(path,expected){
 const b=read(path);assert.equal(sha(b),expected,path);return b;
}
export function disassemble(){
 for(const [f,h] of Object.entries(tools))assert.equal(sha(readFileSync(join(sdk,f))),h,f);
 pinned(bin,digests.dxil);
 return execFileSync(join(sdk,'dxc.exe'),['-dumpbin',bin],
   {cwd:sdk,encoding:'utf8',shell:false,windowsHide:true,timeout:25000,maxBuffer:4<<20}).replaceAll('\r\n','\n').trim();
}
// Only the pinned straight-line DAG between the merge after the early store
// and the final return. Branches without a proved truth value take both paths.
function graph(ir) {
 const start=ir.indexOf('; <label>:797 '),end=ir.indexOf('  ret void',start);
 assert(start>0&&end>start);
 const blocks=new Map();
 let b;
 for(const l of ir.slice(start,end+10).split('\n').map(line=>line.trim()).filter(Boolean)){
   const h=/^; <label>:(\d+)\s/.exec(l);
   if(h){
     const id=+h[1];
     assert(!blocks.has(id));
     b={id,ops:[],next:[]};
     blocks.set(id,b);
     continue;
   }
   assert(b&&!b.next.length);
   b.ops.push(l);
   const jump=/^br label %(\d+)$/.exec(l);
   const branch=/^br i1 (%\d+), label %(\d+), label %(\d+)$/.exec(l);
   if(jump)b.next=[+jump[1]];
   else if(branch){b.cond=branch[1];b.next=[+branch[2],+branch[3]];}
   else assert(!/^(br |switch |unreachable|invoke )/.test(l));
 }
 const order=[...blocks.keys()];
 for(const [k,v] of blocks){
   assert(v.next.length||k===3697&&v.ops.at(-1)==='ret void');
   assert(v.next.every(id=>order.indexOf(id)>order.indexOf(k)));
 }
 return blocks;
}
function count(blocks,early) {
 const seen=new Map([[797,new Set([early?772:743])]]),facts=new Map([['%669',early],['true',true],['false',false]]);
 const costs=new Map(),live=new Map();
 for(const [id,b] of blocks){
   if(!seen.has(id))continue;
   for(const l of b.ops){
     let m;
     if((m=/^(%\d+) = (and|or|xor) i1 (\S+), (\S+)$/.exec(l))){
       const [,key,op,x,y]=m,a=facts.get(x),d=facts.get(y);
       if(op==='and'&&(a===false||d===false))facts.set(key,false);
       else if(op==='or'&&(a===true||d===true))facts.set(key,true);
       else if(a!==undefined&&d!==undefined)facts.set(key,op==='and'?a&&d:op==='or'?a||d:a!==d);
     }else if((m=/^(%\d+) = phi i1 /.exec(l))){
       const args=[...l.matchAll(/\[ (\S+), %(\d+) \]/g)].filter(x=>seen.get(id).has(+x[2]));
       assert.equal(args.length,seen.get(id).size);
       const s=args.map(x=>facts.get(x[1]));
       if(s[0]!==undefined&&s.every(t=>t===s[0]))facts.set(m[1],s[0]);
     }
   }
   const branch=facts.get(b.cond);
   const successors=branch===undefined?b.next:[b.next[branch?0:1]];
   live.set(id,successors);
   for(const dest of successors){
     if(!seen.has(dest))seen.set(dest,new Set());
     seen.get(dest).add(id);
   }
 }
 for(const [id,next] of [...live].reverse()){
   const ops=blocks.get(id).ops;
   const row={};
   for(const [key,re] of Object.entries({instructions:/./,textureLoads:/@dx\.op\.textureLoad\./,textureStores:/@dx\.op\.textureStore\./,sync:/@dx\.op\.barrier\(/,ldsWrites:/^store i32.*addrspace\(3\)/,ldsReads:/load i32, i32 addrspace\(3\)/})){
     const own=ops.filter(l=>re.test(l)).length;
     row[key]=[0,1].map(i=>own+(next.length?(i?Math.max:Math.min)(...next.map(k=>costs.get(k)[key][i])):0));
   }
   costs.set(id,row);
 }
 return {blocks:live.size,...costs.get(797)};
}
export function analyze(ir){
 // Block and SSA names belong only to this exact DXC and binary pair.
 for(const token of ['%133 = and i32 %91, 16383','%134 = lshr i32 %91, 14',
   '%135 = and i32 %134, 1023','%356 = call %dx.types.ResRet.f32 @dx.op.textureLoad.f32(i32 66, %dx.types.Handle %355, i32 0, i32 %133, i32 %135,',
   '%357 = extractvalue %dx.types.ResRet.f32 %356, 0','%358 = bitcast float %357 to i32',
   '%359 = sitofp i32 %358 to float','%641 = fptoui float %359 to i32','%669 = icmp eq i32 %641, 0',
   'br i1 %669, label %748, label %797','%805 = xor i1 %669, true',
   '%803 = phi i32 [ %778, %772 ], [ %684, %743 ]',
   '%3477 = phi i32 [ %3475, %3471 ], [ %803, %3464 ]',
   'store i32 %3477, i32 addrspace(3)* %3560','br i1 %669, label %3697, label %3667'])assert(ir.includes(token),token);
 assert.match(ir,/; <label>:772\s+; preds = [^\n]*\n[^;]*?[\s\S]*?call void @dx\.op\.textureStore\.f32\([^\n]+\n  br label %797\n\n; <label>:797\s+; preds = %772, %743/);
 assert.equal((ir.match(/call void @dx\.op\.textureStore\./g)??[]).length,2);
 const cfg=graph(ir);
 const early=count(cfg,true),other=count(cfg,false);
 const all=[...cfg.values()].flatMap(b=>b.ops);
 const staticLoadSites=all.filter(l=>l.includes('@dx.op.textureLoad.')).length;
 assert.equal(staticLoadSites,56);
 for(const branch of [early,other]){
   assert.deepEqual(branch.sync,[1,1]);
   assert.deepEqual(branch.ldsWrites,[1,1]);
 }
 assert.deepEqual(early.textureLoads,[0,0]);
 assert.deepEqual(early.textureStores,[0,0]);
 assert.deepEqual(early.ldsReads,[0,0]);
 assert.deepEqual(other.textureStores,[1,1]);
 return {from:'DXIL merge %797, after first store or bypass',through:'%3697 return, inclusive',
   staticLoadSites,early,other,irSha256:sha(ir)};
}
function source(){
 const s=pinned(join(base,'bench-lmb-profile/shaders/replace',hash+'.compute.hlsl'),digests.hlsl).toString();
 for(const fact of ['_73 = _76 % 8u','gl_WorkGroupID.x + _55.w) + (_73 >> 3u)',
   '_177 = _132 & 16383u','_181 = (_132 >> 14u) & 1023u','_913 = uint(_544)',
   'bool _925 = 0u == _913','if (_925)','bool _1102 = !_925','xch[_335] = _4852;',
   'GroupMemoryBarrierWithGroupSync();','if (_1102)','[WaveSize(32)]','[numthreads(64, 1, 1)]'])assert(s.includes(fact),fact);
 const taps=s.slice(s.indexOf('bool _1102 = !_925'),s.indexOf('xch[_335] = _4852;'));
 assert.equal((taps.match(/\.Load\(/g)??[]).length,56);
 return {group:64,wave:32,recordIndicesPerGroup:new Set(Array.from({length:64},(_,lane)=>(lane%8)>>>3)).size,
   uniformity:'All 64 lanes address the same record and cell. Uniformity requires valid stable input values throughout the group, not proved by the logs.',
   liveValues:'When _925 is true, the first UAV store is final for this lane. Its _4852 = _1052 is still published to xch[_335] for other lanes.'};
}
function trial(n,info,bytes){
 const dir=n===29?'lmb-profile':'lmb-native-profile';
 const g=JSON.parse(pinned(join(base,'reports/vram',dir,'gpu-'+n+'.json'),digests[n]));
 assert.equal(g.id,'lmb-pad-'+n);assert.equal(g.id,info.id);
 const log=pinned(join(info.run,'play.log.err'),g.logSHA256).toString();
 const tag='shader replaced hash="'+hash+'"';
 const hits=log.split(/\r?\n/).filter(l=>l.includes(tag));
 assert(hits.length);
 const prefix=blake3(bytes).toString('hex').slice(0,16),sig=fingerprint(bytes);
 for(const l of hits){
   assert(l.includes(tag+' stage="compute" file='+bin+' size='+bytes.length+' blake3='+prefix+' vkd3d_hash='+sig+' digest="kept" '));
   assert(Date.parse(l.split(' ')[0])<Date.parse(g.window.startUtc));
 }
 const {rows}=timing(log,g.window,{native:n===32});
 assert.equal(rows.length,11);
 const q=aggregate(rows,'graphics');
 assert.deepEqual(q.entries,g.queues.graphics.entries);
 const group=['002e93a6cc2aa355','96ccb14ef981fd85','0e64f14fae060d04','dbdbf36298727135',hash].map(key=>{
   const e=q.entries.find(e=>e.hash===key&&e.stage==='compute');
   assert(e&&e.reports===11&&e.framesListed===g.card.frames);
   return {key,ms:e.listedMsPerFrame};
 });
 return {id:g.id,logSHA256:g.logSHA256,loaded:hits.length,frames:g.card.frames,reports:rows.length,
   group,fivePassMs:+group.reduce((a,e)=>a+e.ms,0).toFixed(6),b1ebMs:group.at(-1).ms};
}
export function report(){
 const info=JSON.parse(pinned(join(base,'reports/vram/lmb-native-profile/cost-29-32.json'),digests.cost));
 const bytes=pinned(bin,digests.dxil);
 return {digests,tools,source:source(),dxil:analyze(disassemble()),
   trials:[trial(29,info.quality,bytes),trial(32,info.native,bytes)],
   decision:'The early-store path already skips all 56 remaining texture load sites. No additional texture read saving there. No shader change.',
   constraints:'Never bypass the group barrier per lane or per 32-lane wave. Only a proven all-64 early group could retire after the first store. Mixed groups must retain publication and synchronization.',
   limits:'Static SSA path bounds include branches and phi nodes. No executed ISA counts, predicate frequencies, frame-time savings or rendered-pixel equivalence are established.'};
}
if(import.meta.main){
 assert.equal(process.argv.length,2,'usage: node lmb-mask-cost.mjs');
 console.log(JSON.stringify(report(),null,2));
}
