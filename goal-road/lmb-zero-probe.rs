//! Read-only translation probe. Run once per JJAM_LMB_ZERO_PRODUCT value.
//! Hash order from reports/vram/lmb-compare/42e1644/crates/larp-shader/src/emit/by_hash.rs:470-478.
use larp_shader::{emit, HwStage};
use std::{env, fs, io::{BufReader, Read}};

const IDS: [&str; 9] = [
    "0a5ecfee6b79e13b", "0ea6fac38d096770", "27eda70a9b51b1b7", "34fb51b8a0312e82",
    "5cf00dc39042edaf", "c89f7bd38af4f529", "2dc364df5d3278b8", "940c2635dc1312f4",
    "39f0e9aeb156a61c", // negative control from reports/native2-remat/proof.json:24-32
];
const CONTROL: &str = "39f0e9aeb156a61c22b50533c2ddd2dc3267b1a7a5f9c307e94b5d6bcb799c43";
const FILE: &str = "play-off/tests/c8e5b03b2452caf7c343/native2-card/cache/pipelines/created-shaders.bin";
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn scan() -> Result<[Option<Vec<u8>>; IDS.len()]> {
    let meta = fs::symlink_metadata(FILE)?;
    if !meta.is_file() || meta.len() != 197_231_144 { return Err("wrong native2-card input".into()) }
    let mut stream = BufReader::new(fs::File::open(FILE)?.take(meta.len()));
    let mut magic = [0; 8];
    stream.read_exact(&mut magic)?;
    if &magic != b"VICPSHD1" { return Err("bad shader history header".into()) }
    let mut left = meta.len() - 8;
    let mut data = Vec::new();
    let mut found: [Option<Vec<u8>>; IDS.len()] = std::array::from_fn(|_| None);
    for _ in 0..19_058 {
        let mut word = [0; 4];
        stream.read_exact(&mut word)?;
        let n = u32::from_le_bytes(word) as usize;
        left = left.checked_sub(4 + n as u64).ok_or("truncated shader record")?;
        if n > (16 << 20) { return Err("oversize shader record".into()) }
        data.resize(n, 0);
        stream.read_exact(&mut data)?;
        if !data.starts_with(b"DXBC") { continue }
        if n < 32 { return Err("short DXBC header".into()) }
        let len = u32::from_le_bytes(data[24..28].try_into()?) as usize;
        if !(32..=n).contains(&len) { return Err("invalid DXBC size".into()) }
        // Records may have a tail outside the DXBC container.
        let c = &data[..len];
        let hash = blake3::hash(c).to_hex();
        if let Some(i) = IDS.iter().position(|&id| id == &hash[..16]) {
            if i == IDS.len()-1 && hash.as_str() != CONTROL { return Err("wrong control".into()) }
            if let Some(old) = &found[i] {
                if old.as_slice() != c { return Err("ambiguous shader prefix".into()) }
            } else {
                found[i] = Some(c.to_vec());
            }
        }
    }
    let end = fs::symlink_metadata(FILE)?;
    if left != 0 || !end.is_file() || end.len() != meta.len() || end.modified()? != meta.modified()? {
        return Err("changed history or unexpected record count".into());
    }
    Ok(found)
}

fn main() -> Result<()> {
    let mode = env::var("JJAM_LMB_ZERO_PRODUCT")?;
    if env::args_os().len() != 1 || !matches!(mode.as_str(), "0" | "1") {
        return Err("set JJAM_LMB_ZERO_PRODUCT=0 or 1 and pass no arguments".into());
    }
    for key in ["LARP_SHADER_PROFILES", "LARP_PAIRED_SHADOWS", "LARP_SHADER_TUNE_JSON"] {
        if env::var_os(key).is_some() { return Err(format!("unset {key}").into()) }
    }
    emit::set_host_amd(true);
    assert!(emit::set_host_rx_9000(0x1002, 0x7550));
    emit::set_host_max_wave(64);
    emit::set_view_heap_limit(999999);
    emit::set_view_title_limit(606782);
    assert_eq!(emit::shader_opt(), 32767);
    assert!(!emit::host_uses_wave32() && emit::fog_heap() && !emit::fog_uint() && emit::classifier_uint());

    let mut out = String::new();
    for (id, item) in IDS.into_iter().zip(scan()?) {
        let Some(c) = item else {
            out.push_str(&format!("{{\"mode\":{mode},\"id\":\"{id}\",\"present\":false}}\n"));
            continue;
        };
        let strips = emit::postfx_strips_for(&c, emit::Strips { dof: true, heat_haze: true, ..Default::default() });
        let stripped = strips.any();
        let rules = blake3::Hash::from(emit::rules_for(&c));
        let shader = emit::with_postfx_strips(strips, || emit::translate(&c)).unwrap();
        assert_eq!(shader.stage, HwStage::Cs, "{id}");
        let dx = &shader.dxil;
        assert!(dx.len() > 32 && dx.starts_with(b"DXBC"), "invalid translation for {id}");
        out.push_str(&format!(
            "{{\"mode\":{mode},\"id\":\"{id}\",\"present\":true,\"container\":\"{}\",\"rules\":\"{rules}\",\"dxil\":\"{}\",\"bytes\":{},\"stripped\":{stripped}}}\n",
            blake3::hash(&c), blake3::hash(dx), dx.len()
        ));
    }
    print!("{out}");
    Ok(())
}
