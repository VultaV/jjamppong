//! Validate only the two known GPU cache formats. No loads or writes.
use std::path::Path;
use std::fs;
use std::io::Read;
fn hex(s:&str,n:usize)->bool{s.len()==n&&s.bytes().all(|b|b.is_ascii_hexdigit()&&!b.is_ascii_uppercase())}
fn valid_entry(sh:&str,file:&str,b:&[u8],shader:bool)->bool{
    if b.len()<=48 || !hex(sh,2) || !hex(file,if shader{62}else{30}) {return false;}
    if shader {
        if &b[..4]!=b"VSH5"||u32::from_le_bytes(b[4..8].try_into().unwrap())>=8||
            u32::from_le_bytes(b[8..12].try_into().unwrap()) as usize>b.len()-44||&b[12..16]!=b"DXBC"{return false;}
        let key=blake3::Hash::from_hex(format!("{sh}{file}")).unwrap();
        let (data,digest)=b.split_at(b.len()-32);
        blake3::Hasher::new().update(key.as_bytes()).update(data).finalize().as_bytes()==digest
    }else{
        &b[..8]==b"VICBLOB1"&&u64::from_le_bytes(b[8..16].try_into().unwrap())==b.len() as u64-32&&
            blake3::hash(&b[32..]).as_bytes()[..16]==b[16..32]
    }
}
fn main(){
    use std::os::windows::fs::MetadataExt;
    let mut args=std::env::args_os().skip(1);
    let base=args.next().unwrap();
    let root=Path::new(&base);
    assert!(root.is_absolute()&&root.ends_with("cache")&&args.next().is_none());
    let dir=|p:&Path|{let m=fs::symlink_metadata(p).unwrap();assert!(m.is_dir()&&m.file_attributes()&0x400==0)};
    for a in root.ancestors(){dir(a);}
    dir(&root.join("pipelines"));
    for (path,shader) in [("shaders",true),("pipelines/blobs",false)]{
        let d=root.join(path);dir(&d);
        let mut n=0u64;
        for i in 0..256{
            let sh=format!("{i:02x}");let shard=d.join(&sh);dir(&shard);
            for entry in fs::read_dir(shard).unwrap(){
                let entry=entry.unwrap();let name=entry.file_name().into_string().unwrap();
                let s=entry.path().symlink_metadata().unwrap();
                assert!(s.is_file()&&s.file_attributes()&0x400==0&&s.len()<=32*1024*1024);
                let mut b=Vec::new();
                fs::File::open(entry.path()).unwrap().take(s.len()+1).read_to_end(&mut b).unwrap();
                assert!(s.len()==b.len() as u64&&valid_entry(&sh,&name,&b,shader),"cache integrity");
                n+=1;
            }
        }
        assert!(n>0);println!("{path} {n} checked");
    }
}
