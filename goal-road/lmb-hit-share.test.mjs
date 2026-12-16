import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pins,transform} from './lmb-hit-share.mjs';

const root=resolve(import.meta.dirname,'..');
const source=join(root,'bench-lmb-profile/shaders/replace');
const cone=join(root,'variants/cone');
const runtime=join(root,'play-lmb-profile/shader-replace');
const sha=b=>createHash('sha256').update(b).digest('hex');
const study=JSON.parse(readFileSync(join(root,'reports/native2-remat/shadow-local/study.json')));
const fixtures=[
  ['002e93a6cc2aa355',411,193,'adaa281a99cd0cd06e4668c9ca255be423c0b951d781670b26aa1e109fe46fd3'],
  ['96ccb14ef981fd85',735,298,'80994c143be0d50d5a9ef0fb0b713fc4b1693f6f30ae2de45d197b2be3ba5dac']
];

// Independently discover the two hit consumers by syntax, without line offsets.
function tails(source){
  return [...source.matchAll(/^ {24}uint _\d+ = asuint\(_rh[FH]\.t\);[\s\S]*?(?=^ {20}\}\r?$)/gm)].map(m=>m[0]);
}
// Walk corresponding declarations in order, mapping only reachable local
// variables. All free references, assignment targets, reads and literals stay
// identical. Reject unknown calls and statements in either copy.
function normalized(block,hit,count){
  const scopes=[new Map([[hit,'hit']])];
  let n=0;
  const calls=new Set(['asfloat','asuint','clamp','exp2','float','heap_buf','heap_srv_raw','if','int',
    'Load','min','NonUniformResourceIndex','shifted','sqrt','uint2']);
  const code=block.split(/\r?\n/).map(s=>s.split('//')[0].trim()).filter(Boolean).map(line=>{
    assert.match(line,/^((?:precise )?(?:int|uint|float|bool)[234]? _\d+\b|_\d+ = |if \(|else$|[{}]$)/);
    for(const [,fn] of line.matchAll(/\b(\w+)(?:<\w+>)?\s*\(/g))assert(calls.has(fn),fn);
    if(line==='{')scopes.push(new Map());
    if(line==='}')assert(scopes.length>1&&scopes.pop());
    const decl=line.match(/^(?:precise )?(?:int|uint|float|bool)[234]? (_\d+)\b/);
    if(decl){
      assert(!scopes.some(s=>s.has(decl[1])));
      scopes.at(-1).set(decl[1],'tmp'+n++);
    }
    return line.replace(/\b_\w+\b/g,word=>scopes.findLast(s=>s.has(word))?.get(word)??word);
  });
  assert.equal(scopes.length,1);
  assert.equal(n,count);
  return code;
}

for(const [id,lines,locals,expected] of fixtures){
  const file=id+'.compute.hlsl',raw=readFileSync(join(source,file));
  test(id+' baseline matches the reviewed control and deployed cone files',()=>{
    const control=study.rows.find(r=>r.id===id&&r.mode==='control');
    assert.equal(sha(raw),control.source);
    assert.equal(sha(readFileSync(join(source,'trace_shadow_rays.hlsli'))),control.header);
    for(const suffix of ['dxil','views','interface']){
      const key=id+'.compute.'+suffix;
      const original=readFileSync(join(cone,key));
      assert(original.equals(readFileSync(join(runtime,key))));
      if(suffix==='dxil')assert.equal(sha(original),control.sha256);
      else assert(original.equals(readFileSync(join(source,key))));
    }
  });
  test(id+' only the two equivalent tails are folded, leaving both query paths byte-exact',()=>{
    const before=raw.toString(),blocks=tails(before);
    assert.equal(blocks.length,2);
    const [fixed,heap]=blocks;
    assert.equal(fixed.split('\n').length-1,lines);
    assert.equal(heap.split('\n').length-1,lines);
    assert.deepEqual(normalized(fixed,'_rhF',locals),normalized(heap,'_rhH',locals));
    const out=transform(file,raw);
    assert.equal(sha(out),expected);
    assert.equal(sha(raw),pins[file]);
    const after=out.toString();
    assert.deepEqual(tails(after),[fixed]);
    assert.equal((after.match(/jjamSharedHit/g)??[]).length,4);
    // Invert just the graft. This checks the entire prefix, intervening
    // control flow (including shows_structure and miss), suffix and scopes.
    const split=after.split(fixed);
    assert.equal(split.length,2);
    const restored=split[0]
      .replace(/^ {20}ShadowRaysHit jjamSharedHit;\r?\n/m,'')
      .replace(/^ {24}jjamSharedHit = _rhF;\r?\n/m,()=>fixed)
      .replace(/^ {24}jjamSharedHit = _rhH;\r?\n {20}\}\r?\n {20}\{\r?\n {24}ShadowRaysHit _rhF = jjamSharedHit;\r?\n$/m,()=>heap)
      +split[1];
    assert(restored===before);
    assert.equal((after.match(/\bshadow_rays_trace\(/g)??[]).length,2);
    assert.equal((after.match(/\bshadow_rays_miss\(/g)??[]).length,1);
  });
  test(id+' rejects unreviewed sources and already transformed inputs',()=>{
    const changed=Buffer.from(raw);
    changed[changed.indexOf('_rhH')]^=1;
    assert.throws(()=>transform(file,changed),/unexpected shadow source/);
    assert.throws(()=>transform(file,transform(file,raw)),/unexpected shadow source/);
    assert.throws(()=>transform('0e64f14fae060d04.compute.hlsl',raw));
    assert.throws(()=>transform('../'+file,raw));
    assert.throws(()=>transform(file,raw.toString()));
  });
}
