// Generate one heap-capacity experiment from the pinned triple-buffer source.
// Only the explicit "write" command can change the isolated D: source file.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {dirname,join} from 'node:path';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
export const before='ddcce91a41e512fa426769aec53276e6192931f3646c7ff56fb8006206e0f520';
const relative='crates/larp-gpu/src/heaps.rs';
const baseline=join(import.meta.dirname,'../bench-lmb-triple',relative);
const target=join('D:/Jjamppong-Builds/lmb-053-submit/src',relative);

export function lmbRtPool44(source){
 assert.equal(typeof source,'string');
 assert.equal(hash(source),before,'requires original bench-lmb-triple heaps.rs');
 function replaceOnce(needle,replacement){
   assert.equal(source.split(needle).length,2,needle);
   source=source.replace(needle,()=>replacement);
 }
 replaceOnce('//! byte before it is read too. Those two never move and lie in small card',
   '//! byte before it is read too. Those two never move and lie in separate card');
 replaceOnce("/// A heap's size for [`Kind::CardTilesFixed`]. Port of the standalone",
   "/// Default fixed RT heap size and permanent per-piece limit. Port of the standalone");
 replaceOnce('/// of [`FIXED_TILE_HEAP`] apart from the buffers a frame makes (LarpCity',
   '/// sized independently of the buffers a frame makes (LarpCity');
 replaceOnce('/// move) go to heaps of their own of [`FIXED_TILE_HEAP`] (LarpCity #5692, `15e0c686`); the',
   '/// move) use a separate pool up to the original 4 MiB piece limit (LarpCity #5692). The');
 const anchor='const FIXED_TILE_HEAP: u64 = 4 << 20;';
 replaceOnce(anchor,[anchor,'',
   '// Capacity only. Keep the original routing limit and the CardTilesFixed',
   '// generation in the tile journal and DRED names for every experiment.',
   'fn jjam_rt_fixed_capacity(raw: Option<&str>) -> u64 {',
   '    match raw {',
   '        Some("16") => 16 << 20,',
   '        Some("32") => 32 << 20,',
   '        Some("64") => 64 << 20,',
   '        Some("128") => 128 << 20,',
   '        _ => FIXED_TILE_HEAP,',
   '    }',
   '}',
   '',
   'fn jjam_rt_fixed_heap_size() -> u64 {',
   '    static SIZE: std::sync::OnceLock<u64> = std::sync::OnceLock::new();',
   '    *SIZE.get_or_init(|| {',
   '        let Some(raw) = std::env::var_os("JJAM_RT_FIXED_HEAP_MB") else { return FIXED_TILE_HEAP };',
   '        let bytes = jjam_rt_fixed_capacity(raw.to_str());',
   '        if bytes == FIXED_TILE_HEAP {',
   '            tracing::warn!("JJAM_RT_FIXED_HEAP_MB expects 16, 32, 64 or 128, using 4 MiB");',
   '        } else {',
   '            tracing::info!("Jjamppong RT fixed heap v1 capacity_mib={} max_piece_mib={}",',
   '                bytes >> 20, FIXED_TILE_HEAP >> 20);',
   '        }',
   '        bytes',
   '    })',
   '}'
 ].join('\n'));
 replaceOnce('Kind::CardTilesFixed => FIXED_TILE_HEAP,','Kind::CardTilesFixed => jjam_rt_fixed_heap_size(),');
 // The old tests checked the active environment against a literal default.
 // Keep the default under an explicit test, also allow opted-in test runs.
 replaceOnce('assert_eq!(heap_size_of(Kind::CardTilesFixed), FIXED_TILE_HEAP);',[
   'let setting = std::env::var("JJAM_RT_FIXED_HEAP_MB").ok();',
   '        assert_eq!(heap_size_of(Kind::CardTilesFixed), jjam_rt_fixed_capacity(setting.as_deref()));'
 ].join('\n'));
 replaceOnce('assert_eq!(selected_heap_size(Kind::CardTilesFixed, || unreachable!(), card), FIXED_TILE_HEAP);',[
   'assert_eq!(selected_heap_size(Kind::CardTilesFixed, || unreachable!(), card),',
   '                    heap_size_of(Kind::CardTilesFixed));'
 ].join('\n'));
 const test='    #[test]\n    fn fixed_chunks_have_small_card_heaps_of_their_own() {';
 replaceOnce(test,[
   '    #[test]',
   '    fn jjam_rt_fixed_default_and_invalid_stay_at_four_mib() {',
   '        assert_eq!(FIXED_TILE_HEAP, 4 << 20);',
   '        assert_eq!(jjam_rt_fixed_capacity(None), 4 << 20);',
   '        for raw in ["", "0", "4", "8", "15", "17", "256", "-16", "+16", "016",',
   '                    " 16", "32 ", "64\\n", "128MiB", "16.0", "18446744073709551616"] {',
   '            assert_eq!(jjam_rt_fixed_capacity(Some(raw)), 4 << 20, "{raw:?}");',
   '        }',
   '    }',
   '',
   '    #[test]',
   '    fn jjam_rt_fixed_opt_in_keeps_generation_and_piece_routing() {',
   '        use crate::hostmem::Pool;',
   '        let kind = Kind::CardTilesFixed;',
   '        for (raw, mib) in [("16", 16_u64), ("32", 32), ("64", 64), ("128", 128)] {',
   '            let bytes = jjam_rt_fixed_capacity(Some(raw));',
   '            assert_eq!(bytes, mib << 20);',
   '            assert!(bytes.is_multiple_of(STEP));',
   '            assert_eq!(heap_name(kind, bytes, 37),',
   '                format!("placed buffer heap CardTilesFixed gen=37 bytes={bytes}"));',
   '            for geometry in [false, true] {',
   '                let classify = |len| route_tiles(Kind::Card, Pool::RayTracing, len, geometry);',
   '                for len in [64 << 10, 1 << 20, 4 << 20] {',
   '                    assert_eq!(classify(len), kind);',
   '                }',
   '                for len in [(4 << 20) + STEP, bytes] {',
   '                    assert_eq!(classify(len), Kind::Card);',
   '                }',
   '            }',
   '        }',
   '    }',
   '',test
 ].join('\n'));
 return source;
}

export function targetState(current,generated){
 if(current.equals(generated))return 'applied';
 assert.equal(hash(current),before,'target differs from control, preserving existing edits');
 return 'original';
}

function writeAtStart(fd,bytes){
 assert.equal(fs.writeSync(fd,bytes,0,bytes.length,0),bytes.length);
 fs.ftruncateSync(fd,bytes.length);
 fs.fsyncSync(fd);
}

function main(op){
 assert.equal(process.platform,'win32');
 for(let path=target;;path=dirname(path)){
   const s=fs.lstatSync(path);
   assert(!s.isSymbolicLink()&&fs.realpathSync.native(path)===path);
   assert(path===target?s.isFile()&&s.nlink===1:s.isDirectory());
   if(dirname(path)===path)break;
 }
 const generated=Buffer.from(lmbRtPool44(fs.readFileSync(baseline,'utf8')));
 const fd=fs.openSync(target,op==='write'?'r+':'r');
 try{
   const info=fs.fstatSync(fd,{bigint:true}),named=fs.lstatSync(target,{bigint:true});
   assert(info.isFile()&&info.nlink===1n&&named.dev===info.dev&&named.ino===info.ino);
   const current=fs.readFileSync(fd);
   const state=targetState(current,generated);
   if(op==='write'&&state==='original'){
     try{
       writeAtStart(fd,generated);
       assert(fs.readFileSync(target).equals(generated));
     }catch(error){
       writeAtStart(fd,current);
       throw error;
     }
   }
   if(op!=='plan')assert(fs.readFileSync(target).equals(generated),'candidate missing');
   console.log(JSON.stringify({target,before,after:hash(generated),size:generated.length,
     state:op==='plan'?state:'applied'}));
 }finally{fs.closeSync(fd)}
}

if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['plan','write','verify'].includes(op));
 main(op);
}
