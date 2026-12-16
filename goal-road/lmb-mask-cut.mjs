// Offline feasibility test for the b1eb shadow atlas update. Never deploys a shader.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync,readFileSync,readdirSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {base,read,fresh,pathCheck} from './vram-package.mjs';
import {variant} from '../goal-cone/variant.mjs';
import {sha} from './shadow-local.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';
import {analyze} from './lmb-mask-cost.mjs';

const sdk='C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64';
const tools={
 'dxc.exe':'854d5f29dbbe25b584942855e65d673db3164f7f68e20fb784be9cd747d14814',
 'dxcompiler.dll':'97abd3b3083607dc29cc3f8eae56c39c349b76ee3c20deeb2f66258708e55bd8',
 'dxil.dll':'fda4dde92222ddb8564c3173ce48faa56f7e1c7b46b0b67dada1182ee07a4123'
};
const args=['-nologo','-T','cs_6_6','-E','main','-HV','2021','-O3','-Qstrip_reflect'];
const key='b1eb5db361c10621.compute';
const srcPin='5a01538c82737f7e4ec4cb949a389fdcbd86572478bc0db06a046d434cdb40f9';
const oldPin='6ef6a2abfaaa9de4b3ab5044cc8d1fdc6829ebaee6ecfd4d8349aedd02a19bce';
export const source=join(base,'bench-lmb-profile/shaders/replace',key+'.hlsl');
export const lab=join(base,'reports/vram/lmb-mask-cut');
const start='    bool _1102 = !_925;\n';
const note='    // 0x2240-0x241c:';
const sync='    xch[_335] = _4852;\n    GroupMemoryBarrierWithGroupSync();\n';
const endGuard='    [branch] if (!_1102) return;\n';
const expected=['_4803','_4805','_4824','_4837','_4843','_4844','_4850','_4852','_4909','_4913','_4933','_4935','_4937'];
const once=(s,q)=>{const at=s.indexOf(q);assert(at>=0&&at===s.lastIndexOf(q),q);return at;};
function hoisted(mid,post){
 const names=new Map();
 for(const [,type,id] of mid.matchAll(/^\s+(uint|float|bool|int) (_\d+)\b/gm)){
   assert(!names.has(id)); names.set(id,type);
 }
 for(const [,id] of mid.matchAll(/^\s+(_\d+)\s*=[^=]/gm))assert(names.has(id),'nonlocal write '+id);
 const used=new Set(post.match(/\b_\d+\b/g));
 const ids=[...names.keys()].filter(k=>used.has(k));
 assert.deepEqual(ids,expected);
 return ids.map(id=>({id,type:names.get(id)}));
}
export function transform(bytes){
 assert.equal(sha(bytes),srcPin,'unexpected source');
 const s=bytes.toString();
 const i=once(s,start)+start.length,j=once(s,note),k=once(s,sync)+sync.length;
 assert(i<j&&j<k);
 const prefix=s.slice(0,i),body=s.slice(i,j),tail=s.slice(j,k),post=s.slice(k);
 assert(prefix.includes('if (_925)')&&prefix.includes('heap_RWTexture2D_float4(min(tl_1_288, 999999u))['));
 assert(!/Wave|Interlocked|RWTexture|RWByteAddress|xch\[|discard|return|groupshared|barrier/i.test(body));
 assert(body.includes('uint _4852 = _1102 ?')&&body.includes(' : _4782)) : _1052;'));
 assert(!/Barrier|Interlocked|Wave(?!Size)|discard/.test(post));
 const variables=hoisted(body,tail+post);
 let inner=body,decl='';
 for(const {type,id} of variables){
   const init=id==='_4852'?'_1052':type==='bool'?'false':type==='float'?'0.0f':'0u';
   decl+='    '+type+' '+id+' = '+init+';\n';
   const line='    '+type+' '+id+' = ';
   once(inner,line);
   inner=inner.replace(line,'    '+id+' = ');
 }
 const begin='    [branch] if (_1102)\n    {\n';
 const out=prefix+decl+begin+inner.replace(/^(?=.)/gm,'    ')+'    }\n'+tail+endGuard+post;
 // Reverse the exact transformation. Both source stores, all conditions
 // and the expressions of the active path must survive byte-for-byte.
 const a=once(out,begin)+begin.length,b=once(out,'    }\n'+tail);
 let back=out.slice(a,b).replace(/^    /gm,'');
 for(const {type,id} of variables)back=back.replace('    '+id+' = ','    '+type+' '+id+' = ');
 assert.equal(back,body);
 assert.equal(out.slice(0,i),prefix);
 assert.equal(out.slice(once(out,endGuard)+endGuard.length),post);
 assert.equal(once(out,sync)+sync.length,once(out,endGuard));
 return {bytes:Buffer.from(out),variables,firstStoreAndSetupSHA256:sha(prefix),activeBodySHA256:sha(body),postSHA256:sha(post)};
}
function dxc(...a){
 return execFileSync(join(sdk,'dxc.exe'),a,{cwd:sdk,windowsHide:true,shell:false,timeout:90000,maxBuffer:32<<20,encoding:'utf8'});
}
function keep(path,bytes,build){
 if(build&&!existsSync(path))fresh(path,bytes);
 assert(read(path).equals(bytes),path);
}
const allowed=['after.hlsl','before.dxil','after.dxil','result.json'];
function inputs(build){
 assert.equal(typeof build,'boolean');
 for(const [file,pin] of Object.entries(tools))assert.equal(sha(readFileSync(join(sdk,file))),pin,file);
 pathCheck(join(base,'reports/vram'));
 if(build&&!existsSync(lab))mkdirSync(lab);
 assert(readdirSync(pathCheck(lab)).every(f=>allowed.includes(f)),'unexpected files in lab');
 const old=read(join(variant,key+'.dxil'));
 assert.equal(sha(old),oldPin);
 const {bytes,...proof}=transform(read(source));
 const next=join(lab,'after.hlsl');
 keep(next,bytes,build);
 const before=join(lab,'before.dxil'),after=join(lab,'after.dxil');
 if(build&&!existsSync(before))dxc(...args,source,'-Fo',before);
 assert(read(before).equals(old),'baseline recompile must reproduce the installed cone shader');
 if(build&&!existsSync(after))dxc(...args,next,'-Fo',after);
 assert.notEqual(sha(read(after)),oldPin);
 assert.deepEqual(interfaceParts(old),interfaceParts(read(after)));
 return {before,after,proof:{...proof,source:srcPin,candidate:sha(bytes)}};
}
const nextPin='7c19b30faf2567c8eb221e66b22fd62b08feb422e88cb57eaa4856a7ba610168';
function summary(bytes,ir){
 assert(ir.includes('; WaveSize=32')&&ir.includes('; NumThreads=(64,1,1)'));
 const calls=[...ir.matchAll(/  .*?\bcall [^@\n]*(@dx\.op\.[^\n;]+)/g)].map(x=>x[1].replace(/%\d+/g,'%').trim());
 assert.equal(calls.length,387);
 const count=op=>calls.filter(l=>l.startsWith('@dx.op.'+op+'(')).length;
 return {sha:sha(bytes),bytes:bytes.length,abi:interfaceParts(bytes),irSHA256:sha(ir),
   instructions:ir.match(/^  [^ ;]/gm).length,branches:ir.match(/^  br /gm).length,
   intrinsicSequence:sha(calls.join('\n')),textureLoads:count('textureLoad.f32'),
   textureStores:count('textureStore.f32'),barriers:count('barrier')};
}
// Specific to the exact pinned DXIL pair. Check all paths in each of the
// three acyclic regions, including edges that a constant branch may remove.
function checkEdges(ir){
 const body=ir.slice(once(ir,'; <label>:748 '),once(ir,'  ret void')+10);
 const graph=new Map();
 let block;
 for(const line of body.split('\n').map(x=>x.trim()).filter(Boolean)){
   const head=/^; <label>:(\d+)\s/.exec(line);
   if(head){
     const n=+head[1];assert(!graph.has(n));block={n,ops:[],next:[]};graph.set(n,block);
     continue;
   }
   assert(block&&!block.next.length);
   block.ops.push(line);
   if(line.startsWith('br ')){
     block.next=[...line.matchAll(/label %(\d+)/g)].map(x=>+x[1]);
     assert.equal(block.next.length,line.startsWith('br i1 ')?2:1);
   }
 }
 const regions=[[748,772,3531],[794,3526,3531],[3550,3674,3690]];
 for(const [n,{ops,next}] of graph){
   if(n===3690){assert.deepEqual(ops,['ret void']);continue;}
   assert(next.length&&next.every(k=>graph.has(k)&&k>n));
   if(n===3531){
     assert.deepEqual(next,[3550,3690]);continue;
   }
   const [lo,hi,exit]=regions.find(([a,b])=>a<=n&&n<=b)??[];
   assert(next.every(k=>(lo<=k&&k<=hi)||k===exit),'unexpected edge from '+n);
   if(hi===772&&n!==hi)assert(!next.includes(exit));
   if(hi===3674&&n!==hi)assert(!next.includes(exit));
 }
 return graph;
}
export function auditIR(old,ir){
 const original=analyze(old);
 const bypass='br i1 %669, label %748, label %794';
 // Up to and including the early value %787, the only change to code is
 // the target of the non-early edge. This includes the original %778 word.
 const prefix=s=>s.slice(once(s,'define void @main()'),once(s,'  %788 ='));
 assert.equal(prefix(ir).replace(bypass,'br i1 %669, label %748, label %797'),prefix(old));
 once(ir,bypass);
 const graph=checkEdges(ir);
 const effects=ir.split('\n').filter(l=>/^  (?:call void |store |ret )/.test(l));
 assert.equal(effects.length,5);
 assert(!/atomicrmw|@dx\.op\.atomic|cmpxchg/.test(ir));
 const first=graph.get(772).ops;
 assert.deepEqual(first.slice(-2),[effects[0].trim(),'br label %3531']);
 assert.equal(first.slice(first.indexOf('%787 = or i32 %784, %786')+1,-1).join('\n'),
   old.split('  %787 = or i32 %784, %786\n')[1].split('  br label %797')[0]
    .trimEnd().split('\n').slice(3).map(l=>l.trim().replace(/%79[1-6]\b/g,v=>'%'+(+v.slice(1)-3))).join('\n'));
 const shared=graph.get(3531).ops;
 assert(shared.includes('%3532 = phi i1 [ false, %772 ], [ %795, %3511 ], [ true, %3526 ]'));
 assert(graph.get(794).ops.includes('%795 = xor i1 %669, true'));
 assert(shared.includes('%3543 = phi i32 [ %778, %772 ], [ %3459, %3511 ], [ %3459, %3526 ]'));
 assert(shared.slice(0,-4).every(l=>l.includes(' = phi ')));
 assert.match(shared.at(-4),/^%3549 = getelementptr \[64 x i32\].*xch.*i32 0, i32 %202$/);
 assert(ir.includes('%202 = and i32 %6, 63'));
 assert.match(shared.at(-3),/^store i32 %3543, i32 addrspace\(3\)\* %3549,/);
 assert.match(shared.at(-2),/^call void @dx\.op\.barrier\(i32 80, i32 9\)/);
 assert.match(shared.at(-1),/^br i1 %3532, label %3550, label %3690,/);
 assert(graph.get(3674).ops.includes(effects[3].trim()));
 assert.match(effects[3],/@dx\.op\.textureStore\./);
 // End of first store -> outgoing branch, shared block, return block.
 // Original counts begin at its merge and likewise exclude the direct jump.
 return {before:original.early,after:{instructions:shared.length+1,phis:shared.length-4,
    textureLoads:0,textureStores:0,ldsReads:0,ldsWrites:1,sync:1},
   sharedWord:'%778 from the original early path, %3459 for the other path',
   postBarrier:'%3532 is false on the early edge, true for either active predecessor'};
}
export function study(build=false){
 const {before,after,proof}=inputs(build);
 const a=read(before),b=read(after);
 assert.equal(sha(b),nextPin);
 const dump=file=>dxc('-dumpbin',file).replaceAll('\r','').trim();
 const old=dump(before),ir=dump(after),early=auditIR(old,ir);
 const prior=summary(a,old),next=summary(b,ir);
 for(const key of ['abi','intrinsicSequence','textureLoads','textureStores','barriers'])
   assert.deepEqual(prior[key],next[key],key);
 const result={shader:key,tools,args,proof,before:prior,after:next,early,
    scope:'Offline only. Early-path instruction counts include branches and phi nodes, starting after the jump out of the first store. The original branch already suppresses texture taps. No timing, active-mask distribution, runtime equality or graphics-quality claim.'};
 keep(join(lab,'result.json'),Buffer.from(JSON.stringify(result,null,2)+'\n'),build);
 return result;
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['build','verify'].includes(op),'usage: node lmb-mask-cut.mjs build|verify');
 const result=study(op==='build');
 console.log(result.before.sha,result.after.sha,result.early);
}
