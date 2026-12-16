import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {before,lmbRtPool44,targetState} from './lmb-rt-pool44.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const source=readFileSync(new URL('../bench-lmb-triple/crates/larp-gpu/src/heaps.rs',import.meta.url),'utf8');
const updated=lmbRtPool44(source);
const between=(text,a,b)=>{
 const start=text.indexOf(a),end=text.indexOf(b,start+1);
 assert(start>=0&&end>start);
 return text.slice(start,end);
};

test('only the pinned control is accepted and the isolated target must have no unrelated edits',()=>{
 assert.equal(hash(source),before);
 assert.equal(hash(updated),'31f54fbe13858e2368480982ccac2fd642c183b65a28815cf3c9f3353e2594b7');
 assert.throws(()=>lmbRtPool44(source+' '),/original/);
 assert.throws(()=>lmbRtPool44(updated),/original/);
 const output=Buffer.from(updated);
 assert.equal(targetState(Buffer.from(source),output),'original');
 assert.equal(targetState(output,output),'applied');
 assert.throws(()=>targetState(Buffer.from(updated+' '),output),/preserving existing edits/);
});
test('only four exact values opt in, default and invalid values share the 4 MiB limit',()=>{
 const select=between(updated,'fn jjam_rt_fixed_capacity','fn jjam_rt_fixed_heap_size');
 const arms=[...select.matchAll(/^\s*Some\("(\d+)"\) => (\d+) << 20,/gm)].map(m=>[m[1],Number(m[2])]);
 assert.deepEqual(arms,[['16',16],['32',32],['64',64],['128',128]]);
 assert.equal(select.match(/=>/g).length,5);
 assert.match(select,/match raw \{[\s\S]*_ => FIXED_TILE_HEAP,\s*\}\s*\}/);
 assert.match(updated,/const FIXED_TILE_HEAP: u64 = 4 << 20;/);
 const load=between(updated,'fn jjam_rt_fixed_heap_size','/// Where a buffer');
 assert.match(load,/OnceLock<u64>/);
 assert.match(load,/let Some\(raw\) = std::env::var_os\("JJAM_RT_FIXED_HEAP_MB"\) else \{ return FIXED_TILE_HEAP \}/);
 assert.match(load,/jjam_rt_fixed_capacity\(raw.to_str\(\)\)/);
 assert.match(load,/Jjamppong RT fixed heap v1 capacity_mib=\{\} max_piece_mib=\{\}/);
 assert.doesNotMatch(load,/\.trim\(|\.parse\(|set_var|unwrap\(/);
});
test('non-RT sizing, heap growth, retirement and diagnostics retain the original paths',()=>{
 const runtime=s=>between(s,'fn selected_heap_size(', '#[cfg(test)]\nmod tests {');
 assert.equal(runtime(updated),runtime(source).replace('Kind::CardTilesFixed => FIXED_TILE_HEAP,',
   'Kind::CardTilesFixed => jjam_rt_fixed_heap_size(),'));
 assert.match(runtime(updated),/let size = heap_size_of\(kind\);[\s\S]+SizeInBytes: size,/);
 assert.match(runtime(updated),/Event::Released, \[h.generation, 0, 0, h.size\]/);
});
test('RT piece eligibility and the independent geometry pool are unchanged',()=>{
 const from=s=>s.slice(s.indexOf('fn fixed_kind('));
 assert.match(from(updated),/Pool::RayTracing\) && len <= FIXED_TILE_HEAP => \{\s*Kind::CardTilesFixed/);
 assert.equal(from(updated),from(source));
 const tiles=s=>between(s,'pub(crate) struct Tiles {','/// The kind a chunk of');
 assert.equal(tiles(updated),tiles(source));
});
test('the candidate includes device-free Rust tests for explicit sizes and original ownership',()=>{
 assert.match(updated,/fn jjam_rt_fixed_default_and_invalid_stay_at_four_mib\(\)/);
 assert.match(updated,/fn jjam_rt_fixed_opt_in_keeps_generation_and_piece_routing\(\)/);
 assert.match(updated,/assert_eq!\(classify\(len\), Kind::Card\)/);
 assert.match(updated,/assert_eq!\(classify\(len\), kind\)/);
 assert.match(updated,/placed buffer heap CardTilesFixed gen=37 bytes=\{bytes\}/);
});
