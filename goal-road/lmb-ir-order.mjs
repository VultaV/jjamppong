// Compare all control and effects in program order, retaining the exact dependency
// of each operand (including edge-specific phi inputs and loop back edges).
// Pure SSA arithmetic may be duplicated, shared or scheduled elsewhere.
// No claim about GPU machine code, floating point precision or output pixels.
import {flow} from './remat-ir.mjs';
import {sha} from './shadow-local.mjs';
import assert from 'node:assert/strict';
const pure=new Set(['unary','unaryBits','binary','tertiary','isSpecialFloat','legacyF16ToF32','legacyF32ToF16',
 'threadId','threadIdInGroup','groupId','flattenedThreadIdInGroup','createHandleFromBinding','annotateHandle']);
function kind(op,name,result){
 if(/^(br|ret)$/.test(op))return 'control';
 if(/^(load|store|atomicrmw)$/.test(op))return op;
 if(op==='call'){
   if(/^(wave|quad)/i.test(name))return 'lane';
   if(/barrier/i.test(name))return 'barrier';
   if(/store|atomic|write/i.test(name))return 'write';
   if(/load|sample|gather|dimensions|createHandleFromHeap/i.test(name))return 'read';
   // Unclassified calls count as ordered effects even if they return a value.
   if(!pure.has(name))return 'other';
 }
 return result===undefined?'other':null;
}
export function graph(text){
 const f=flow(text);assert(!f.ops.switch,'switch outside comparison subset');
 const {instructions,blocks,afterNonPhi}=f;
 const begin=text.indexOf('define void '),end=text.indexOf('\n}',begin);
 assert(begin>=0&&end>begin);
 const open=text.indexOf('\n',begin);
 const globals=sha(text.slice(0,open)+text.slice(end));
 const lines=text.slice(open+1,end).split('\n');
 const labels=new Map([[0,0]]);
 for(const l of lines){
   const m=/^\s*; <label>:(\d+)\b/.exec(l);if(m)labels.set(+m[1],labels.size);
 }
 assert.equal(labels.size,blocks);
 const roots=[],defs=new Map(),events={};let block=0,seq=0;
 for(const l of lines){
   const label=/^\s*; <label>:(\d+)\b/.exec(l);
   if(label){block=labels.get(+label[1]);seq=0;continue}
   const s=l.split(';')[0].trim();if(!s)continue;
   const [,result,rhs]=/^(?:%(\d+) = )?(.+)$/.exec(s);
   const op=rhs.split(' ')[0],name=op==='call'?rhs.match(/@dx\.op\.(\w+)/)[1]:op;
   const event=kind(op,name,result);
   const args=[];
   const expr=rhs.replace(/%(\d+)\b/g,(_,id)=>{
     if(labels.has(+id)){assert(['br','phi'].includes(op));return 'block#'+labels.get(+id)}
     args.push(+id);return '%_';
   });
   const at=event?block+'.'+seq++:op==='phi'?String(block):null;
   const node={expr,name,args,at,block};
   if(event){roots.push(node);events[event]=(events[event]??0)+1}
   if(result!==undefined)defs.set(+result,node);
 }
 for(const n of [...defs.values(),...roots])for(const k of n.args)assert(defs.has(k));
 const summary={instructions,blocks,afterNonPhi,events,globals,control:f.graph,roots:roots.length,
    order:sha(JSON.stringify(roots.map(n=>[n.at,n.expr])))};
 return {roots,defs,summary};
}
export function compare(a,b){
 const sameGlobals=a.summary.globals===b.summary.globals;
 const sameControl=a.summary.control===b.summary.control;
 const sameOrder=a.summary.order===b.summary.order;
 const diff={sameGlobals,sameControl,sameOrder,checked:0,arithmeticMoved:0,failures:{},match:false};
 if(!sameControl||a.roots.length!==b.roots.length)return diff;
 const seen=new Map(),todo=a.roots.map((node,i)=>[node,b.roots[i]]);
 while(todo.length){
   const [x,y]=todo.pop();
   if(!seen.has(x))seen.set(x,new Set());
   if(seen.get(x).has(y))continue;
   seen.get(x).add(y);
   assert(++diff.checked<=300000,'graph comparison bound');
   if(x.at!==y.at||x.expr!==y.expr||x.args.length!==y.args.length){
     const key=x.name+' -> '+y.name;diff.failures[key]=(diff.failures[key]??0)+1;continue;
   }
   if(x.block!==y.block)diff.arithmeticMoved++;
   for(let i=0;i<x.args.length;i++)todo.push([a.defs.get(x.args[i]),b.defs.get(y.args[i])]);
 }
 diff.match=sameGlobals&&sameControl&&sameOrder&&Object.keys(diff.failures).length===0;
 return diff;
}
