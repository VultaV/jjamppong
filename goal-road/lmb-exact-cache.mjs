// Produce a read-only verifier from the pinned build's exact cache key code.
// The helper may report a miss. It never repairs or writes an entry.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {merged} from './remat-proof.mjs';
import {stage} from './water-stage.mjs';
export function program(){
 const tree=stage(false,'zero-product');
 assert.equal(tree.output,'088fd677ff291fc6bf2990840438181a4e46089ec5abb48b31ddff70f5049e53');
 const source=join(base,'bench-lmb-zero/crates/larp-gpu/src/shader_cache.rs');
 const cache=read(source).toString();
 const doc=f=>read(join(import.meta.dirname,f)).toString();
 const proof=doc('remat-proof.rs');
 const common=proof.slice(proof.indexOf('// ORIGINAL_HASH_FNS'),proof.indexOf('fn verify('));
 const post=cache.slice(cache.indexOf('fn postfx_key('),cache.indexOf('/// Says that a program was given out with screen effects'));
 assert(post.startsWith('fn postfx_key(')&&post.includes('*hasher.finalize().as_bytes()'));
 const probe=doc('lmb-zero-probe.rs');
 const joined=probe.replace('fn main() -> Result<()> {',()=>[
  'use larp_shader::emit::Strips;',post,common,
  'fn main() -> Result<()> {',
 ].join('\n'));
 const pos=joined.indexOf('        let rules = blake3::Hash::from(emit::rules_for(&c));');
 assert(pos>0);
 const body=joined.slice(0,pos)+String.raw`
        let rules=emit::rules_for(&c);
        assert_eq!(mode,"1");
        let build=fingerprint();
        let key=key_of(&build,&postfx_key(rules,strips),&c);
        let shader=emit::with_postfx_strips(strips,|| emit::translate(&c)).unwrap();
        assert_eq!(shader.stage,HwStage::Cs);
        let dx=shader.dxil;
        let k=key.to_hex();
        let root=std::path::Path::new("play-lmb/tests/pad-24/cache/shaders");
        let f=root.join(&k[..2]).join(&k[2..]);
        let hit=f.try_exists()?;
        if hit {
            let meta=f.symlink_metadata()?;
            assert!(meta.is_file()&&(44..=32<<20).contains(&meta.len()));
            let b=fs::read(f)?;
            assert_eq!(b.len() as u64,meta.len());
            let n=b.len()-32;
            let mut h=blake3::Hasher::new();
            h.update(key.as_bytes()).update(&b[..n]);
            assert_eq!(h.finalize().as_bytes(),&b[n..]);
            assert_eq!(&b[..8],b"VSH5\x07\0\0\0");
            assert_eq!(u32::from_le_bytes(b[8..12].try_into().unwrap()) as usize,dx.len());
            assert_eq!(b.get(12..12+dx.len()),Some(dx.as_slice()),"runtime DXIL mismatch {id}");
        }
        out.push_str(&format!("{{\"id\":\"{id}\",\"container\":\"{}\",\"build\":\"{}\",\"key\":\"{}\",\"rules\":\"{}\",\"dxil\":\"{}\",\"bytes\":{},\"hit\":{hit},\"stripped\":{stripped}}}\n",
            blake3::hash(&c),blake3::Hash::from(build),key,blake3::Hash::from(rules),blake3::hash(&dx),dx.len()));
    }
    print!("{out}");
    Ok(())
}
`;
 return merged(body,cache,source);
}
if(import.meta.main)process.stdout.write(program());
