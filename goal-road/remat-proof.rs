//! Offline CPU translation identity check. No DX device, guest execution, dumps or cache writes.
//! Build through remat-proof.mjs to use the exact hash functions from the pinned source.
use larp_shader::emit;
use std::{fs,io::{BufReader,Read},path::{Path,PathBuf}};
const IDS: [&str; 3]=["39f0e9aeb156a61c","2620618869072a85","eb9a057a81d18c42"];
const BASE:&str = "play-off/tests/c8e5b03b2452caf7c343";
fn cache_dir(mode:&str)->PathBuf{Path::new(BASE).join(mode).join("cache")}
fn word(b:&[u8])->usize{u32::from_le_bytes(b[..4].try_into().unwrap()) as usize}

// Build-time substitution. No write access to the renderer source tree.
// ORIGINAL_HASH_FNS
fn fingerprint()->[u8;32] {
    let limit = emit::loop_limit();
    let mut hash = blake3::Hasher::new();
    // ORIGINAL_BUILD_HASH
    *hash.finalize().as_bytes()
}
fn key_of(build:&[u8;32],rules:&[u8;32],container:&[u8])->blake3::Hash{
    let mut h=blake3::Hasher::new();
    h.update(b"shader.dxil\0").update(&2u32.to_le_bytes()).update(build)
        .update(&[emit::host_uses_wave32() as u8,emit::differs_by_diagnostics(container) as u8])
        .update(rules).update(container);
    h.finalize()
}
fn verify(mode:&str,key:blake3::Hash,bytes:&[u8])->bool{
    let k=key.to_hex();
    let f=cache_dir(mode).join("shaders").join(&k[..2]).join(&k[2..]);
    if !f.try_exists().unwrap(){return false}
    let m=f.symlink_metadata().unwrap();
    assert!(m.is_file() && (48..=32<<20).contains(&m.len()));
    let b=fs::read(&f).unwrap();
    assert_eq!(b.len() as u64,m.len());
    let n=b.len()-32;
    let mut h=blake3::Hasher::new();
    h.update(key.as_bytes()).update(&b[..n]);
    assert!(h.finalize().as_bytes()==&b[n..],"invalid VSH5 digest");
    assert!(&b[..8]==b"VSH5\x07\0\0\0" && word(&b[8..])==bytes.len());
    assert!(12+bytes.len()<=n && &b[12..12+bytes.len()]==bytes,"DXIL mismatch");
    true
}
fn main(){
    assert_eq!(std::env::args_os().len(),1);
    let case=match std::env::var("LARP_SHADER_PROFILES").as_deref(){
        Ok("39f0e9aeb156a61c=balanced_remat")=>"remat",
        Err(std::env::VarError::NotPresent)=>"card",
        _=>panic!("unrecognized probe"),
    };
    let control=std::env::var("LARP_PAIRED_SHADOWS").ok();
    let case=match control.as_deref(){
        None=>case,Some("0") if case=="card"=>"shadow_offline",_=>panic!("bad control")
    };
    emit::set_host_amd(true);
    assert!(emit::set_host_rx_9000(0x1002,0x7550));
    emit::set_host_max_wave(64);
    emit::set_view_heap_limit(999999);
    emit::set_view_title_limit(606782);
    assert_eq!(emit::shader_opt(),32767);
    assert!(emit::fog_heap() && !emit::fog_uint() && emit::classifier_uint());
    let build=fingerprint();
    let file=cache_dir("native2-card").join("pipelines/created-shaders.bin");
    let m=file.symlink_metadata().unwrap();
    assert!(m.is_file()&&m.len()==197231144);
    let mut stream=BufReader::new(fs::File::open(&file).unwrap().take(m.len()));
    let mut tag=[0;8];stream.read_exact(&mut tag).unwrap();assert_eq!(&tag,b"VICPSHD1");
    let mut left=m.len()-8;
    let mut count=0;
    let mut data=Vec::new();
    let mut found:[Option<Vec<u8>>;3]=[None,None,None];
    while left!=0{
        let mut size=[0;4];stream.read_exact(&mut size).unwrap();
        let n=word(&size);assert!(n<=16<<20);
        left=left.checked_sub(4+n as u64).unwrap();
        data.resize(n,0);stream.read_exact(&mut data).unwrap();
        count+=1;
        if n<32||&data[..4]!=b"DXBC"{continue}
        let len=word(&data[24..]);assert!((32..=n).contains(&len));
        let c=&data[..len];let hash=blake3::hash(c).to_hex();
        if let Some(i)=IDS.iter().position(|id|*id==&hash[..16]){
            if let Some(old)=&found[i]{assert!(old.as_slice()==c)}else{found[i]=Some(c.to_vec())}
        }
    }
    let after=file.symlink_metadata().unwrap();
    assert!(after.len()==m.len()&&m.modified().unwrap()==after.modified().unwrap());
    assert!(found[0].is_some());
    println!("run {case} {} {count} {}",blake3::Hash::from(build),emit::host_uses_wave32());
    for(i,c)in found.iter().enumerate(){
        let Some(c)=c else{continue};
        let strips=emit::postfx_strips_for(c, emit::Strips{dof:true,heat_haze:true,..Default::default()});
        assert!(!strips.any());
        let rules=emit::rules_for(c);
        let key=key_of(&build,&rules,c);
        let shader=emit::with_postfx_strips(strips,||emit::translate(c)).unwrap();
        assert_eq!(shader.stage,larp_shader::HwStage::Cs);
        let dx=&shader.dxil;
        let a=verify("native2-card",key,dx);
        let b=verify("native2-remat",key,dx);
        println!("probe {} {} {} {} {} {} {} {} {}",IDS[i],blake3::hash(c),blake3::Hash::from(rules),
            key,dx.len(),blake3::hash(dx),a,b,c.len());
    }
}
