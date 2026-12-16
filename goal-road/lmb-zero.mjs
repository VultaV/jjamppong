// Adapt the last eight SOUND_LEGACY_MULS shader IDs in LARP More Better 42e1644.
// Route their default translation through the local exact 0*x path. No change
// to wave size, FP16, fusion, any explicit replacement DXIL or global FP flags.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read} from './vram-package.mjs';
export const selected=Object.freeze([
 '0a5ecfee6b79e13b','0ea6fac38d096770','27eda70a9b51b1b7','34fb51b8a0312e82',
 '5cf00dc39042edaf','c89f7bd38af4f529','2dc364df5d3278b8','940c2635dc1312f4',
]);
const code=String.raw`
// Jjamppong. IDs adapted from LARP More Better 42e1644 (shadow, filtering, GI).
// Use this translator's existing exact legacy-product path. No global option changes.
const JJAM_ZERO_IDS: [u64; 8] = [
    ${selected.map(s=>'0x'+s).join(',\n    ')},
];

fn jjam_zero_rule(h: u64, enabled: bool, amd: bool, rx9: bool) -> bool {
    enabled && amd && rx9 && JJAM_ZERO_IDS.contains(&h)
}

fn jjam_zero_for(h: u64) -> bool {
    static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    let on = *ON.get_or_init(|| std::env::var("JJAM_LMB_ZERO_PRODUCT").as_deref() == Ok("1"));
    on && jjam_zero_rule(h, on, super::host_is_amd(),
        super::RX_9000.load(std::sync::atomic::Ordering::Relaxed))
}

pub(super) fn jjam_exact_zero() -> bool {
    jjam_zero_for(current_hash())
}

fn feed_jjam_zero(f: &mut Feed, enabled: bool) -> bool {
    if enabled {
        f.u64(0x4a4a_5a45_524f_0001); // JJZERO v1
    }
    enabled
}

#[cfg(test)]
mod jjam_zero_tests {
    use super::*;

    #[test]
    fn jjam_zero_selection_and_scoped_hash() {
        let original = current_hash();
        for h in JJAM_ZERO_IDS {
            let _h = enter_hash(h);
            assert!(jjam_zero_rule(current_hash(), true, true, true));
            assert!(!jjam_zero_rule(h, false, true, true));
            assert!(!jjam_zero_rule(h, true, false, true));
            assert!(!jjam_zero_rule(h, true, true, false));
            {
                let _inner = enter_hash(h ^ 1);
                assert!(!jjam_zero_rule(current_hash(), true, true, true));
            }
            assert_eq!(current_hash(), h);
        }
        assert_eq!(current_hash(), original);
        assert!(!jjam_zero_rule(0x39f0e9aeb156a61c, true, true, true));
    }

    #[test]
    fn jjam_zero_digest_isolated() {
        let mut feed = Feed(blake3::Hasher::new());
        feed.u64(12);
        let prior = feed.0.finalize();
        assert!(!feed_jjam_zero(&mut feed, false));
        assert_eq!(feed.0.finalize(), prior);
        assert!(feed_jjam_zero(&mut feed, true));
        assert_ne!(feed.0.finalize(), prior);
    }
}
`;
export function zeroOutputs(src){
 const out={};
 function replace(file,key,value,tail=''){
   const rel='crates/larp-shader/src/emit/'+file;
   const s=read(join(src,rel)).toString('utf8'),normalized=s.replaceAll('\r\n','\n');
   assert(!normalized.includes('jjam_zero')&&!normalized.includes('jjam_exact_zero'));
   const parts=normalized.split(key);
   assert.equal(parts.length,2,file);
   const text=parts.join(value)+tail;
   out[rel]=Buffer.from(s.includes('\r\n')?text.replaceAll('\n','\r\n'):text);
 }
 const water='    any |= feed_water_fallback(&mut f, h);';
 replace('by_hash.rs',water,water+'\n    any |= feed_jjam_zero(&mut f, jjam_zero_for(h));',code);
 const fast='let fast_mul = super::shader_opt() & super::FAST_MUL_LEGACY != 0';
 replace('lower.rs',fast+';',fast+'\n            && !super::by_hash::jjam_exact_zero();');
 const gate='if crate::emit::shader_opt() & crate::emit::FAST_MUL_LEGACY == 0';
 replace('bitcode/opt.rs',gate+' {',gate+'\n            || crate::emit::by_hash::jjam_exact_zero()\n        {');
 return out;
}
