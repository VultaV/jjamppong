// Trial 31. Recreate the cone tile generator before testing one slice predicate.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {variant,verifyCone} from '../goal-cone/variant.mjs';
import {interfaceParts} from './lmb-quad-pack.mjs';
import {flow} from './remat-ir.mjs';
import {sha} from './shadow-local.mjs';
import {base,fresh,pathCheck,read} from './vram-package.mjs';

const sdk='C:\\Program Files (x86)\\Windows Kits\\10\\bin\\10.0.26100.0\\x64';
const origin=join(base,'bench-lmb-profile/shaders/replace');
const name='1aa247ed3653b616.compute.hlsl',bin=name.replace('.hlsl','.dxil');
const header='view_heap_layout.hlsli';
export const lab=join(base,'reports/vram/lmb-water-31');
const dxc=(...a)=>execFileSync(join(sdk,'dxc.exe'),a,{cwd:sdk,windowsHide:true,shell:false,
  timeout:60000,encoding:'utf8',maxBuffer:32<<20});

export function transform(source){
  assert(Buffer.isBuffer(source));
  assert.equal(sha(source),'0f9841e25a4a0225ab9e6bd6f9f26446c374c57ea1703af4cdc4194a72a03074','unexpected water source');
  const text=source.toString(),eol=text.includes('\r\n')?'\r\n':'\n',lines=text.split(eol);
  const comment=lines.findIndex(l=>l.includes('The slice is lit when'));
  const start=lines.indexOf('bool slice_lit(Buffer<float4> cells, uint first)');
  const condition=lines.indexOf('        if (w == 0u) return true;');
  assert(comment>0&&comment+3<start&&start<condition&&condition<lines.indexOf('}',start));
  lines.splice(comment,3,
    '//   A+0x2c0, s16 = A+0x1e0 [0x510], s17 = [0x514]. A slice is lit if any set bit 0 through 11 has a',
    '//   nonzero word at element + bit + 1. Skip clear bits and zero words. If none qualify, test bit 12',
    '//   and its word at element + 13 by the same rule.');
  lines[condition]='        if (w != 0u) return true;';
  return Buffer.from(lines.join(eol));
}

// Pinned DXC only. Normalize numeric labels and SSA names back to cone, then
// require exact main() instructions, including every load, store and atomic.
function body(ir){
  const fn=/^define void @main\(\) \{\r?\n([\s\S]*?)^\}/m.exec(ir);
  assert(fn);
  return fn[1].split(/\r?\n/).map(line=>line.replace(/^; <label>:(\d+).*/,'block %$1')
    .split(';')[0].trim()).filter(Boolean).join('\n');
}
function compareBody(before,after){
  // i is 0..11, so DXC drops the redundant &31 and hoists i+1 to the
  // common path. Both a clear bit and a zero word now advance the loop.
  const expected=body(before)
    .replace('%322 = and i32 %321, 31\n%323 = shl i32 1, %322','%323 = shl i32 1, %321')
    .replace('br i1 %325, label %349, label %326\nblock %326\n%327 = add nuw nsw i32 %321, 1',
      '%327 = add nuw nsw i32 %321, 1\nbr i1 %325, label %334, label %326\nblock %326')
    .replace('br i1 %333, label %349, label %334','br i1 %333, label %334, label %349');
  const actual=body(after).replace(/%(\d+)\b/g,(_,s)=>{
    const id=Number(s);
    if(id<322||id===326)return '%'+id;
    return '%'+(id===325?327:id+1);
  });
  assert(actual===expected,'unexpected DXIL change outside the two slice branches and loop increment');
}

export function compileStudy(build=false){
  assert.equal(typeof build,'boolean');
  const {tools,args}=JSON.parse(read(join(base,'reports/native2-remat/shadow-local/study.json')));
  assert.deepEqual(args,['-nologo','-T','cs_6_6','-E','main','-HV','2021','-O3','-Qstrip_reflect']);
  assert.deepEqual(tools,{
    'dxc.exe':'854d5f29dbbe25b584942855e65d673db3164f7f68e20fb784be9cd747d14814',
    'dxcompiler.dll':'97abd3b3083607dc29cc3f8eae56c39c349b76ee3c20deeb2f66258708e55bd8',
    'dxil.dll':'fda4dde92222ddb8564c3173ce48faa56f7e1c7b46b0b67dada1182ee07a4123'
  });
  for(const [file,pin] of Object.entries(tools))assert.equal(sha(readFileSync(join(sdk,file))),pin);
  verifyCone();
  const cone=read(join(variant,bin)),shared=read(join(origin,header)),original=read(join(origin,name));
  assert.equal(sha(cone),'390ffec10220d516bfd2aa332ad335ef0f5f6582a26103cc7ea283abb41088c7');
  assert.equal(sha(shared),'c8ce2a708043a71674e141b669468fc117f5e6a9119922fcd3a390a394d10b3f');
  const source={before:original,after:transform(original)};
  const row={name,bin},ir={};
  if(build){pathCheck(join(base,'reports/vram'));mkdirSync(lab)}
  for(const mode of ['before','after']){
    const dir=join(lab,mode),f=join(dir,name),h=join(dir,header),out=join(dir,bin);
    if(build){
      mkdirSync(join(pathCheck(lab),mode));
      fresh(f,source[mode]);fresh(h,shared);
      dxc(...args,f,'-Fo',out);
    }
    assert.deepEqual(readdirSync(pathCheck(dir)).sort(),[name,header,bin].sort());
    assert(read(f).equals(source[mode])&&read(h).equals(shared));
    const bytes=read(out);
    assert.equal(bytes.equals(cone),mode==='before');
    ir[mode]=dxc('-dumpbin',out);
    const {instructions,blocks,calls}=flow(ir[mode]);
    assert.equal(calls['atomicBinOp.i32'],3);
    assert.equal(calls['bufferStore.f32'],1);
    row[mode]={source:sha(source[mode]),hash:sha(bytes),bytes:bytes.length,abi:interfaceParts(bytes),instructions,blocks,calls};
  }
  assert.deepEqual(row.after.abi,row.before.abi);
  assert.deepEqual(row.after.calls,row.before.calls);
  compareBody(ir.before,ir.after);
  assert.equal(row.after.hash,'9d8fe3b32bdbcd6ac52ce0f5edd79911995c0109e173c26769ca79edaf6e1246');
  const info={tools,args,shared:sha(shared),row},receipt=join(lab,'compiled.json');
  if(build)fresh(receipt,JSON.stringify(info,null,2)+'\n');
  assert.deepEqual(JSON.parse(read(receipt)),info);
  return row;
}

if(import.meta.main){
  const [op,...extra]=process.argv.slice(2);
  assert(!extra.length&&['build','verify'].includes(op));
  console.log(compileStudy(op==='build'));
}
