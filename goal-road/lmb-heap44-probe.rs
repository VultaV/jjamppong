
// Dedicated regression test, compiled only into a separate unit-test crate.
// Replays the observed ownership order. Issues no draws, dispatches or GPU
// tile mappings. Never feed a title GPU address to the host process.
#[cfg(all(test, windows))]
#[test]
#[ignore = "requires an isolated RX 9070 XT, test-only RT allocation trace"]
fn replay44_heap_hardware() {
    const MIB: u64 = 1 << 20;
    let host = crate::host::host().expect("D3D12 host");
    let desc = host.nr_adapter().expect("actual DXGI descriptor");
    let name = String::from_utf16_lossy(&desc.Description);
    let name = name.trim_end_matches('\0');
    assert!(name.contains("RX 9070 XT") && desc.VendorId == 0x1002);
    let budget = host.adapter_memory() >> 20;
    assert!(budget >= 14 * 1024);
    println!("adapter={name} dedicated_mib={budget}");
    let size = heap_size_of(Kind::CardTilesFixed);
    let expected = match size / MIB {
        4 => (143, 35, 432), 16 => (36, 4, 512), 32 => (18, 0, 576),
        64 => (9, 0, 576), 128 => (5, 0, 640), _ => panic!("unrecognized capacity"),
    };
    let state = || {
        let guard = pools();
        let slots = &guard[Kind::CardTilesFixed as usize].heaps;
        let mut used = 0;
        let mut total = 0;
        for h in slots.iter().flatten() {
            assert_eq!(h.size, size);
            total += size;
            used += size - h.free_bytes;
        }
        (slots.len(), slots.iter().filter(|h| h.is_none()).count(), total / MIB, used)
    };
    assert_eq!(state(), (0,0,0,0));
    let mut items: Vec<Option<Tiles>> = Vec::new();
    let mut returns = 0;
    let mut free_start = false;
    let mut live = 0;
    for line in include_str!("heap44-events.txt").lines() {
        let fields: Vec<u64> = line.split_whitespace().map(|x| x.parse().unwrap()).collect();
        match fields.as_slice() {
            &[1, n, slot, offset] => {
                assert!(!free_start && (n == 65536 || n == MIB));
                let piece = tiles(&host.device, Kind::Card, crate::hostmem::Pool::RayTracing, n)
                    .expect("fixed tile heap");
                assert_eq!(piece.kind, Kind::CardTilesFixed);
                if size == 4 * MIB {
                    assert_eq!((piece.number as u64, piece.at()), (slot, offset));
                }
                live += n;
                items.push(Some(piece));
            }
            &[2, i] => {
                if !free_start {
                    let peak = state();
                    assert_eq!(peak, (expected.0, 0, expected.0 as u64 * size / MIB, live));
                    free_start = true;
                }
                let piece = items[i as usize].take().expect("each return exactly once");
                live -= piece.len;
                drop(piece);
                returns += 1;
            }
            _ => panic!("invalid fixture"),
        }
    }
    let (made, released, retained, used) = state();
    assert_eq!((made, released, retained), expected);
    assert_eq!((items.len(), returns, used), (6069, 2903, 368 * MIB + MIB / 2));
    assert_eq!(live, used);
    println!("capacity_mib={} allocations={} returns={returns} heaps={made} releases={released} retained_mib={retained} live_bytes={used}",
             size / MIB, items.len());
    drop(items);
    // Exactly one empty spare remains. No queue work uses these pieces.
    assert_eq!(state(), (made, made-1, size/MIB, 0));
    // SAFETY: status query on this test's live D3D12 device.
    unsafe { host.device.GetDeviceRemovedReason() }.expect("device removed during replay");
}
