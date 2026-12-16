
// Appended only to the derived D3D12 unit-test copy. Mock the retirement inputs,
// never a D3D queue, fence or object. No command list or game memory is used.
#[cfg(all(test, windows))]
static TEST_FRAME: AtomicU64 = AtomicU64::new(1866);
#[cfg(all(test, windows))]
fn test_slack() -> Option<u64> {
    match std::env::var("JJAM_HOLD_CASE").unwrap().as_str() {
        "stale" => None,
        "pressure" => Some(MIN_SLACK),
        "open" | "disabled" => Some(1 << 30),
        _ => panic!("bad case"),
    }
}
#[cfg(all(test, windows))]
#[test]
#[ignore = "RX 9070 XT isolated heap allocation test with controlled inputs"]
fn hardware_hold_50() {
    use super::{pools, tiles};
    let case = std::env::var("JJAM_HOLD_CASE").unwrap();
    assert_eq!(enabled(), case != "disabled");
    let host = crate::host::host().expect("D3D12 host");
    let desc = host.nr_adapter().expect("adapter");
    let adapter = String::from_utf16_lossy(&desc.Description);
    let adapter = adapter.trim_end_matches('\0');
    assert!(adapter.contains("RX 9070 XT") && desc.VendorId == 0x1002);
    let snapshot = || {
        let q = PENDING.lock().unwrap();
        (q.accepted, q.drained, q.rows.len(), q.bytes, q.full, q.pressure, q.stale)
    };
    let pooled = || {
        let p = pools();
        let heaps = p[Kind::CardTilesFixed as usize].heaps.iter().flatten();
        heaps.map(|h| (h.generation, h.free_bytes)).collect::<Vec<_>>()
    };
    assert!(pooled().is_empty());
    let allocate = |bytes| tiles(&host.device, Kind::Card, crate::hostmem::Pool::RayTracing, bytes).expect("fixed tiles");
    // Every heap has both observed sizes. Detached generation IDs cannot be
    // reused by a later allocation even if the pool recycles a slot number.
    let mut pieces = Vec::new();
    for _ in 0..50 {
        for _ in 0..32 { pieces.push(allocate(65536)); }
        for _ in 0..2 { pieces.push(allocate(1<<20)); }
    }
    let full = pooled();
    assert_eq!(full.len(), 50);
    assert!(full.iter().all(|(_,unused)| *unused == 0));
    for p in pieces { drop(p); }
    let spare = pooled();
    assert_eq!(spare.len(), 1);
    assert_eq!(spare[0].1, FIXED_TILE_HEAP);
    let before = snapshot();
    match case.as_str() {
        "open" => assert_eq!(before, (48,0,48,BYTES,1,0,0)),
        "disabled" => assert_eq!(before, (0,0,0,0,0,0,0)),
        "pressure" => assert_eq!(before, (0,0,0,0,0,49,0)),
        "stale" => assert_eq!(before, (0,0,0,0,0,0,49)),
        _ => unreachable!(),
    }
    let reuse = allocate(65536);
    assert_eq!(pooled()[0].0, spare[0].0);
    drop(reuse);
    assert_eq!(pooled(), spare);
    drain(8137);
    assert_eq!(snapshot(), before);
    TEST_FRAME.store(1868,Relaxed);
    drain(8136);
    assert_eq!(snapshot(), before);
    drain(8137);
    let after = snapshot();
    assert_eq!((after.1,after.2,after.3), (before.0,0,0));
    drain(8138);
    assert_eq!(snapshot(), after);
    assert_eq!(pooled(), spare);
    println!("adapter={adapter} case={case} heaps=50 pieces=1700 spare=1 hold={} full={} pressure={} stale={} extra_mib={} drained={} remaining={}",
        before.0, before.4, before.5, before.6, before.3 >> 20, after.1, after.3);
}

