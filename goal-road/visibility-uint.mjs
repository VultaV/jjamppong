// Second stage only: transform the four exact in-memory flag-uint outputs.
// In these programs table 1 entries 18 and 19 are paired R8_UINT destinations.
// The slot 21 helper remains independent. No shader source or binary I/O.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

export const pins=Object.freeze({
  '002e93a6cc2aa355.compute.hlsl':'a103fed868cd0f7b308165c7471ed48fb0c8ad4a114955e690740238438c4608',
  '0e64f14fae060d04.compute.hlsl':'1f7e2a16a7f4da3376da1a58387a26132ce6910e62e8ee9f510d4952e85a02e4',
  '96ccb14ef981fd85.compute.hlsl':'19a9e1866b58d7f3009c4c5f32e4789d6392daaf1d7dafc34149ac0bc16da44b',
  'dbdbf36298727135.compute.hlsl':'89b8716a25ac7d5509aec2cf1ea02a14d4e4943335bc8bcca179e5f667b40d24',
});

// Each row names a packed output, its x/y address, then the zero test,
// visibility and class. The first 96cc store uses an already packed uint.
const specs={
  '002e93a6cc2aa355.compute.hlsl':{
    root:92,base:108,offsets:[17877,17887],rows:[
      [17955,17954,17951,17872,17880,17890],
      [18044,18043,18040,17976,17978,17983],
    ],
  },
  '0e64f14fae060d04.compute.hlsl':{
    root:103,base:118,offsets:[19576,19588],rows:[
      [19658,19657,19654,19571,19581,19591],
      [19749,19748,19744,19679,19681,19686],
      [19840,19839,19836,19770,19772,19777],
      [19932,19931,19927,19861,19863,19868],
    ],
  },
  '96ccb14ef981fd85.compute.hlsl':{
    root:103,base:118,offsets:[22644,22649],rows:[
      [22752,22751,22749,22692],
      [22864,22863,22860,22791,22793,22799],
      [22973,22972,22969,22901,22903,22908],
      [23082,23081,23078,23010,23012,23017],
    ],
  },
  'dbdbf36298727135.compute.hlsl':{
    root:90,base:106,offsets:[33665,33675],named:true,rows:[
      [33751,33750,33747,33660,33668,33678],
      [33848,33847,33844,33772,33774,33779],
    ],
  },
};

const typed='jjam_visibility_u18_u19';
const helper='RWTexture2D<uint> '+typed+'(uint i) { RWTexture2D<uint> r = ResourceDescriptorHeap[i]; return r; }';
const anchor='RWTexture2D<uint> jjam_tile_flags_u21(uint i) { RWTexture2D<uint> r = ResourceDescriptorHeap[i]; return r; }';
const pack=(zero,value,tag)=>'(uint(mad(63.0f, sqrt((_'+zero+' == 0.0f) ? 0.0f : _'+value+'), 0.5f)) << 2u) | ((3u < _'+tag+') ? 3u : _'+tag+')';

export function transform(name,bytes){
  assert(typeof name==='string' && Object.hasOwn(pins,name),'unsupported visibility shader name');
  assert(Buffer.isBuffer(bytes) && createHash('sha256').update(bytes).digest('hex')===pins[name],
    'expected exact output of flag-uint.transform');
  const text=bytes.toString('utf8'),lines=text.split('\n');
  const {root,base,offsets,rows,named}=specs[name];
  const original=named?'heap_RWTexture2D_float4':'heap_rwtex2d';
  const table=named?'table_lists':'_54';
  const has=stmt=>lines.filter(line=>line.trim()===stmt).length===1;
  assert(has(anchor) && !text.includes(typed),'unexpected helper definition');
  assert(has('uint4 _'+root+' = asuint('+(named?'_69':'_71')+'_m0[1u]);') &&
         has('uint _'+base+' = _'+root+'.y;'),'unrecognized root table 1');
  const defs=offsets.map((id,k)=>{
    const delta=(18+k)*32;
    const line='uint _'+id+' = min((((_'+base+' + '+delta+'u) >> 5u) << 2u), 2147483584u);';
    assert(has(line) && text.split('+ '+delta+'u)').length===2,'unexpected visibility offset');
    return line;
  });
  const edits=new Map();
  for(const [id,x,y,a,b,c] of rows){
    // Keep the shader's float math, quantization, class clamp and OR intact.
    // Only drop the final bitcast to a float lane and the replicated swizzle.
    if(b===undefined) assert(a===22692 && has('uint _22692;') &&
      has('_22692 = '+pack(22678,22680,22686)+';'),'unexpected packed visibility source');
    const bits=b===undefined?'_'+a:pack(a,b,c);
    edits.set('float _'+id+' = asfloat('+bits+');','uint _'+id+' = '+bits+';');
    for(const offset of offsets){
      const index=table+'.Load<uint>((_'+offset+' >> 2u) * 4 + 0)';
      const target=', 999999u))[uint2(_'+x+', _'+y+')] = _'+id;
      edits.set(original+'(min(asuint(asfloat('+index+'))'+target+'.xxxx;',
                typed+'(min('+index+target+';');
    }
  }
  assert.equal(edits.size,rows.length*3,'nonunique visibility statements');
  const uses=new RegExp('\\b_(?:'+[...offsets,...rows.map(r=>r[0])].join('|')+')\\b');
  const out=lines.map(line=>{
    if(line===anchor)return anchor+'\n'+helper;
    const key=line.trimStart();
    if(!edits.has(key)){
      assert(!uses.test(key)||defs.includes(key),'unexpected visibility load, store or alias');
      return line;
    }
    const replacement=edits.get(key);
    edits.delete(key);
    return line.slice(0,line.length-key.length)+replacement;
  }).join('\n');
  assert.equal(edits.size,0,'missing paired visibility store or packed value');
  assert.equal(out.split(typed+'(').length-1,1+rows.length*2,'incorrect visibility store count');
  return Buffer.from(out,'utf8');
}

