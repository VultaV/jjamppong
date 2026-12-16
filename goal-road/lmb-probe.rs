// Inside sparse::idle_test. Only called by the isolated hardware test.
// The harness holds the submission lock, queues real D3D12 tile mappings,
// then waits for GRAPHICS and COPY markers before releasing retired heaps.
pub(crate) fn rt_pace_probe(host: &Host) {
    vram_idle::init();
    let mode = vram_idle::mode();
    assert!(mode.pace && !mode.early && mode.stats);
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            NOW.set(None);
            PRESSURE.set(None);
        }
    }
    let _reset = Reset;
    let reserve = |class: Class, n: u64| {
        let buffer = Sparse::new(n * TILE, TILE, D3D12_RESOURCE_STATE_COMMON, class).unwrap();
        let span = buffer.span(0, n * TILE).unwrap();
        (buffer, span)
    };
    let check = |b: &Sparse, n: usize| {
        let r = registry();
        let entry = &r.buffers[&b.id];
        assert_eq!(entry.chunks.len(), n);
        assert!(entry.chunks.values().all(|k| k.mapped));
    };
    let (rt, coverage) = reserve(Class::Structures, 300u64);
    let (geometry, geo_span) = reserve(Class::Geometry, 1u64);
    let (dead, dead_span) = reserve(Class::Structures, 1u64);
    send(host);
    check(&rt, 300);
    check(&geometry, 1);
    check(&dead, 1);
    drop(coverage);
    drop(geo_span);
    let due = {
        let r = registry();
        assert_eq!((r.rt_idle.len(),r.idle.len()),(300,1));
        r.idle.front().unwrap().0 + IDLE_US
    };
    let submit_at = |level: u32, helper: bool| {
        // Use the real budget check. No injected headroom or GPU completion.
        let _ = crate::cardmem::figures();
        assert!(crate::cardmem::rt_idle_slack().is_some_and(|n| n >= 512<<20));
        assert!(!URGENT.load(Ordering::Acquire));
        PRESSURE.set(Some(level));
        NOW.set(Some(due));
        if helper { send_for_pieces(host); } else { send(host); }
        NOW.set(None);
    };
    submit_at(0,true);
    check(&rt, 172);
    check(&geometry, 0);
    submit_at(0,false);
    check(&rt, 172);
    let pin = rt.span(299 * TILE, TILE).unwrap();
    assert_eq!(registry().buffers[&rt.id].chunks[&299].users, 1);
    let dead_id = dead.id;
    drop((dead_span,dead));
    send(host);
    assert!(!registry().buffers.contains_key(&dead_id));
    check(&rt, 172);
    // Simulate a present boundary inside this isolated test. Do not
    // modify application counters or issue a swap-chain presentation.
    registry().pace.frame_boundary_for_probe();
    submit_at(0,false);
    check(&rt,44);
    submit_at(4,true);
    check(&rt,1);
    {
        let r = registry();
        assert_eq!(r.buffers[&rt.id].chunks[&299].users, 1);
        assert_eq!(r.pace.peak,171);
        assert_eq!(r.pace.scheduled,299*TILE);
        assert_eq!(r.pace.limited_frames,2);
        assert_eq!(r.pace.bypasses,1);
        println!("RT probe scheduled={} limited_frames={} bypasses={} remaining=1 geometry=0 dead=0",r.pace.scheduled,r.pace.limited_frames,r.pace.bypasses);
    }
    drop((pin,rt,geometry));
    send(host);
    let r = registry();
    assert!(r.buffers.is_empty());
    let stats=r.idle_stats[Class::Structures as usize];
    assert_eq!((stats.idle,stats.errors,stats.early),(0,0,0));
    for i in 0..CLASSES {
        assert_eq!(MAPS[i].load(Ordering::Relaxed), UNMAPS[i].load(Ordering::Relaxed));
        assert_eq!(HELD[i].load(Ordering::Relaxed), 0);
    }
}
