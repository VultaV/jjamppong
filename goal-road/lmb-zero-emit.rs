//! One controlled translation. Refuse to write unless the old generated shader
//! exactly matches an integrity-checked compute entry in trial 21's shader cache.
use larp_shader::{emit,HwStage};
use std::{env,fs,io::{BufReader,Read,Write},path::Path};

const TARGET: &str = "c89f7bd38af4f529833045abea8732f255da67fe908637e7884511cdc3d0c790";
const OFF: &str = "02183b3dad3bbf93f054aab9fdae31b468071098599005de00ef27a0ab9ba03b";
const ON: &str = "d3fa317bdee1ef2548d15358a195cba517ff63c9b680a31bb6192b296f22bf0d";
const CACHE: &str = "play-lmb/tests/pad-21/cache";
fn word(a:&[u8])->usize { u32::from_le_bytes(a[..4].try_into().unwrap()) as usize }

fn source()->Vec<u8> {
    let p=Path::new(CACHE).join("pipelines/created-shaders.bin");
    let meta=p.symlink_metadata().unwrap();
    assert!(meta.is_file()&&meta.len()==197204672);
    let mut reader=BufReader::new(fs::File::open(&p).unwrap().take(meta.len()));
    let mut hdr=[0;8];reader.read_exact(&mut hdr).unwrap();assert_eq!(&hdr,b"VICPSHD1");
    let mut left=meta.len()-8;
    let mut found=None;
    let mut buf=Vec::new();
    while left>0 {
        let mut n=[0;4];reader.read_exact(&mut n).unwrap();
        let n=word(&n);assert!(n<=16<<20);left=left.checked_sub(4+n as u64).unwrap();
        buf.resize(n,0);reader.read_exact(&mut buf).unwrap();
        if !buf.starts_with(b"DXBC"){continue;}
        let len=word(&buf[24..]);assert!((32..=n).contains(&len));
        if blake3::hash(&buf[..len]).to_hex().as_str()==TARGET {found=Some(buf[..len].to_vec());}
    }
    let end=p.symlink_metadata().unwrap();
    assert!(end.is_file()&&meta.modified().unwrap()==end.modified().unwrap()&&meta.len()==end.len());
    found.expect("no matching shader in trial")
}

fn matches()->Vec<u8>{
    let mut result=None;
    for d in fs::read_dir(Path::new(CACHE).join("shaders")).unwrap(){
        let d=d.unwrap();assert!(d.file_type().unwrap().is_dir());
        for f in fs::read_dir(d.path()).unwrap(){
            let f=f.unwrap();
            assert!(f.file_type().unwrap().is_file());
            let n=f.metadata().unwrap().len();
            if !(12708+44..=12708+65536).contains(&n){continue;}
            let b=fs::read(f.path()).unwrap();
            if !b.starts_with(b"VSH5\x07\0\0\0") || word(&b[8..])!=12708 {continue;}
            let shader=&b[12..12+12708];
            if blake3::hash(shader).to_hex().as_str()!=OFF {continue;}
            let key=format!("{}{}",d.file_name().to_str().unwrap(),f.file_name().to_str().unwrap());
            let hash=blake3::Hash::from_hex(&key).unwrap();
            let mut h=blake3::Hasher::new();
            h.update(hash.as_bytes()).update(&b[..b.len()-32]);
            assert_eq!(h.finalize().as_bytes(),&b[b.len()-32..]);
            println!("verified VSH5 {key}");
            result=Some(shader.to_vec());
        }
    }
    result.expect("no byte-identical baseline shader")
}

fn interface(dx:&[u8])->Vec<Vec<u8>>{
    assert!(dx.starts_with(b"DXBC")&&word(&dx[24..])==dx.len());
    let mut parts=Vec::new();
    for i in 0..word(&dx[28..]){
        let part=&dx[word(&dx[32+4*i..])..];
        if &part[..4]!=b"DXIL" && &part[..4]!=b"HASH" && &part[..4]!=b"STAT"{
            parts.push(part[..8+word(&part[4..])].to_vec());
        }
    }
    assert!(parts.iter().any(|p|p.starts_with(b"PSV0")));
    parts
}
fn main(){
    assert!(env::args_os().len()==1&&env::var("JJAM_LMB_ZERO_PRODUCT").unwrap()=="1");
    emit::set_host_amd(true);
    assert!(emit::set_host_rx_9000(0x1002,0x7550));
    emit::set_host_max_wave(64);emit::set_view_heap_limit(999999);emit::set_view_title_limit(606782);
    assert_eq!(emit::shader_opt(),32767);
    let c=source();
    let old=matches();
    let strips=emit::postfx_strips_for(&c,emit::Strips{dof:true,heat_haze:true,..Default::default()});
    assert!(strips.any());
    let s=emit::with_postfx_strips(strips,||emit::translate(&c)).unwrap();
    assert_eq!(s.stage,HwStage::Cs);
    assert_eq!(blake3::hash(&s.dxil).to_hex().as_str(),ON);
    assert_eq!(interface(&old),interface(&s.dxil));
    let mut out=fs::File::create_new("reports/vram/lmb-zero/c89f7bd38af4f529.compute.dxil").unwrap();
    out.write_all(&s.dxil).unwrap();
    out.sync_all().unwrap();
    println!("matched program {TARGET} and reflection. new DXIL {ON}");
}
