// Pure transform of four reviewed CS_TraceShadowRays programs. The live UAV
// observation is for table 1, slot 21 (R8_UINT) only. Neither the shared
// include nor any of the other programs/views is an input to this patch.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

export const pins=Object.freeze({
  '002e93a6cc2aa355.compute.hlsl':'deeaa1911ed771cedf4bbec7a76e98575ae7387683f3b791b87b83456b272fb4',
  '0e64f14fae060d04.compute.hlsl':'27699d7e98ff5402998579873bfacc4ce0dc4bb46a3fcbaf91211ef9dcb96e6e',
  '96ccb14ef981fd85.compute.hlsl':'93701b1474ccc83bcf36edb51e6eaa15041262b7e8265a1085a61d7f227e29a7',
  'dbdbf36298727135.compute.hlsl':'a6f43736e1436427f3f04cbcfa7aecbac90f007f7a77366427c0eab9f08907d2',
});

// The initial load/clear use the offset inline. Two later aliases of its
// descriptor index serve the 2/16 update and the conditional 1 update.
const specs={
  '002e93a6cc2aa355.compute.hlsl':{
    root:'_92',base:'_108',offset:'_176',xy:'_270, _271',sample:'_301',saved:'_306',
    write:'_15434',condition:'_15428',finish:'_17807',wave:true,
  },
  '0e64f14fae060d04.compute.hlsl':{
    root:'_103',base:'_118',offset:'_167',xy:'_302, _303',sample:'_316',saved:'_320',
    write:'_15551',condition:'_15545',finish:'_19483',wave:false,
  },
  '96ccb14ef981fd85.compute.hlsl':{
    root:'_103',base:'_118',offset:'_260',xy:'_287, _286',sample:'_300',saved:'_304',
    write:'_15587',condition:'_15581',finish:'_22553',wave:false,split:true,
  },
  'dbdbf36298727135.compute.hlsl':{
    root:'_90',base:'_106',offset:'_185',xy:'_360, _361',sample:'_362',saved:'_366',
    write:'_17645',condition:'_17624',finish:'_33584',wave:true,vector:true,
  },
};
const include='#include "trace_shadow_rays.hlsli"';
const typed='jjam_tile_flags_u21';
const helper='RWTexture2D<uint> '+typed+'(uint i) { RWTexture2D<uint> r = ResourceDescriptorHeap[i]; return r; }';

export function transform(name,bytes){
  assert(typeof name==='string' && Object.hasOwn(pins,name),'unsupported shadow shader filename');
  assert(Buffer.isBuffer(bytes) && createHash('sha256').update(bytes).digest('hex')===pins[name],
    'expected exact unmodified bench-shadow shader bytes');
  const text=bytes.toString('utf8'),lines=text.split('\n');
  const {root,base,offset,xy,sample,saved,write,condition,finish,wave,split,vector}=specs[name];
  const slot='uint '+offset+' = min(((('+base+' + 672u) >> 5u) << 2u), 2147483584u);';
  const has=line=>lines.filter(row=>row.trim()===line).length===1;
  assert(has('uint4 '+root+' = asuint('+(vector?'_69':'_71')+'_m0[1u]);') &&
         has('uint '+base+' = '+root+'.y;') && has(slot) && text.split('+ 672u)').length===2,
    'expected unique root 1 slot 21');
  assert(!text.includes(typed),'unexpected helper collision');
  const load=(vector?'table_lists':'_54')+'.Load<uint>(('+offset+' >> 2u) * 4 + 0)';
  const descriptor='min(asuint(asfloat('+load+')), 999999u)';
  const index='min('+load+', 999999u)';
  const texture=vector?'heap_RWTexture2D_float4':'heap_rwtex2d_float';
  const clear=vector?texture:'heap_rwtex2d';
  const at=(fn,i)=>fn+'('+i+')[uint2('+xy+')]';
  const old=i=>at(texture,i),now=i=>at(typed,i);
  const lane=expr=>wave?'WaveReadLaneFirst('+expr+')':expr;
  const read=i=>'asuint('+old(i)+'.xxxx.x)';
  const mark16=expr=>expr+(wave?' | ('+saved+' & 16u)':' | (16u & '+saved+')');
  const mark1=expr=>wave?lane(expr)+' | 1u':'1u | '+expr;
  const edits=new Map();
  function replace(before,after){
    assert(!edits.has(before),'duplicate slot edit');
    edits.set(before,after);
  }

  // Keep the original memory order, number of loads/stores, and the exact
  // placement of lane broadcasts. In 96cc, _15614 is used again downstream.
  replace('float4 '+sample+' = '+old(descriptor)+'.xxxx;',
          'uint '+sample+' = '+now(index)+';');
  replace('uint '+saved+' = '+lane('asuint('+sample+'.x)')+';',
          'uint '+saved+' = '+lane(sample)+';');
  replace(at(clear,descriptor)+' = 0.0f.xxxx;',now(index)+' = 0u;');
  for(const alias of [write,finish])
    replace('uint '+alias+' = '+descriptor+';','uint '+alias+' = '+index+';');
  replace(old(write)+' = asfloat('+condition+' ? 2u : 0u).x;',
          now(write)+' = '+condition+' ? 2u : 0u;');
  if(split){
    replace('float4 _15611 = '+old(write)+'.xxxx;','uint _15611 = '+now(write)+';');
    replace('uint _15614 = asuint(_15611.x);','uint _15614 = _15611;');
  }
  replace(old(write)+' = asfloat('+mark16(split?'_15614':lane(read(write)))+').x;',
          now(write)+' = '+mark16(split?'_15614':lane(now(write)))+';');
  replace(old(finish)+' = asfloat('+mark1(read(finish))+').x;',
          now(finish)+' = '+mark1(now(finish))+';');

  // Reject unreviewed uses of the offset, its aliases or former float samples.
  // Each edit must match an entire statement exactly once.
  const tracked=[offset,write,finish,sample,...(split?['_15611']:[])];
  const use=new RegExp('\\b(?:'+tracked.join('|')+')\\b');
  replace(include,include+'\n'+helper);
  const out=lines.map(line=>{
    const key=line.trimStart();
    if(edits.has(key)){
      const replacement=edits.get(key);
      edits.delete(key);
      return line.slice(0,line.length-key.length)+replacement;
    }
    assert(key===slot || !use.test(key),'unexpected tile flag use');
    return line;
  }).join('\n');
  assert.equal(edits.size,0,'missing tile flag statement or include');
  assert.equal(out.split(typed+'(').length-1,8,'expected one helper, three loads and four stores');
  return Buffer.from(out,'utf8');
}

