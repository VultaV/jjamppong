// Offline only. Keep the two inline queries, descriptors and miss path intact.
// Only their read-only, lane-local consumers may reconverge.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const half='002e93a6cc2aa355.compute.hlsl',eighth='96ccb14ef981fd85.compute.hlsl';
export const pins=Object.freeze({
  [half]:'deeaa1911ed771cedf4bbec7a76e98575ae7387683f3b791b87b83456b272fb4',
  [eighth]:'93701b1474ccc83bcf36edb51e6eaa15041262b7e8265a1085a61d7f227e29a7'
});

// Pinned decompiler output only. No reassociation or renaming of live-ins/outs.
function canonical(lines,hit,count){
  const body=lines.map(s=>s.split('//')[0].trim()).join('\n');
  const names=new Map([[hit,'hit']]);
  for(const [,name] of body.matchAll(/^(?:precise )?(?:int|uint|float|bool)[234]? (_\d+)\b/gm)){
    assert(!names.has(name));
    names.set(name,'local'+names.size);
  }
  assert.equal(names.size,count+1);
  assert(!/Wave|Interlocked|Barrier|\.Store|\.Sample|ddx|ddy|shadow_rays_|_rp[HF]\b/.test(body));
  return body.replace(/\b_\w+\b/g,key=>names.get(key)??key);
}

export function transform(name,bytes){
  assert(typeof name==='string'&&Object.hasOwn(pins,name)&&Buffer.isBuffer(bytes));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),pins[name],'unexpected shadow source');
  const [branch,fixed,heap,n,count]=name===half?[2461,2474,2907,411,193]:[2620,2633,3390,735,298];
  const source=bytes.toString('utf8'),eol=source.includes('\r\n')?'\r\n':'\n',lines=source.split(eol);
  const block=start=>lines.slice(start-1,start-1+n);
  const indent=' '.repeat(20),inner=indent+'    ';
  assert(!source.includes('jjamSharedHit'));
  assert(lines[branch-1].startsWith(indent+'if (('));
  assert.equal(lines[fixed+n-1],indent+'}');
  assert.equal(lines[heap+n-1],indent+'}');
  assert.equal(canonical(block(fixed),'_rhF',count),canonical(block(heap),'_rhH',count));
  // Separate lexical block retains the fixed branch's original names verbatim.
  return Buffer.from([
    ...lines.slice(0,branch-1),
    indent+'ShadowRaysHit jjamSharedHit;',
    ...lines.slice(branch-1,fixed-1),
    inner+'jjamSharedHit = _rhF;',
    ...lines.slice(fixed+n-1,heap-1),
    inner+'jjamSharedHit = _rhH;',
    indent+'}',indent+'{',
    inner+'ShadowRaysHit _rhF = jjamSharedHit;',
    ...block(fixed),
    ...lines.slice(heap+n-1)
  ].join(eol));
}
