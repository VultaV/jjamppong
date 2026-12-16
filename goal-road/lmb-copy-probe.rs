// Appended inside host::wait_test_support. Run this exact test alone.
#[cfg(windows)]
#[test]
#[ignore = "requires an isolated hardware D3D12 device with enhanced barriers"]
fn jjam_snapshot_copy_hardware() {
    fn buffer(
        device: &ID3D12Device,
        heap: D3D12_HEAP_TYPE,
        state: D3D12_RESOURCE_STATES,
        bytes: u64,
    ) -> ID3D12Resource {
        let desc = D3D12_RESOURCE_DESC {
            Dimension: D3D12_RESOURCE_DIMENSION_BUFFER,
            Width: bytes,
            Height: 1,
            DepthOrArraySize: 1,
            MipLevels: 1,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Layout: D3D12_TEXTURE_LAYOUT_ROW_MAJOR,
            Flags: if heap == D3D12_HEAP_TYPE_DEFAULT {
                D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS
            } else {
                D3D12_RESOURCE_FLAG_NONE
            },
            ..Default::default()
        };
        let mut resource = None;
        // SAFETY: committed buffers have no suballocation or aliasing.
        unsafe {
            device.CreateCommittedResource(
                &D3D12_HEAP_PROPERTIES { Type: heap, ..Default::default() },
                D3D12_HEAP_FLAG_NONE, &desc, state, None, &mut resource,
            )
        }.unwrap();
        resource.unwrap()
    }

    fn upload(device: &ID3D12Device, words: &[u32]) -> ID3D12Resource {
        let bytes = std::mem::size_of_val(words);
        let data = buffer(device, D3D12_HEAP_TYPE_UPLOAD, D3D12_RESOURCE_STATE_GENERIC_READ, bytes as u64);
        let mut mapped = std::ptr::null_mut();
        // SAFETY: exactly the committed size, before any GPU submission.
        unsafe {
            data.Map(0, Some(&D3D12_RANGE::default()), Some(&mut mapped)).unwrap();
            std::ptr::copy_nonoverlapping(words.as_ptr().cast::<u8>(), mapped.cast::<u8>(), bytes);
            data.Unmap(0, None);
        }
        data
    }

    let host = host().expect("D3D12 device with enhanced barriers");
    // SAFETY: the host retains the adapter throughout this isolated test.
    let desc = unsafe { host.adapter.as_ref().unwrap().GetDesc1() }.unwrap();
    assert!(hardware_adapter(&desc), "requires a hardware adapter");
    let _submission = host.submitted.lock().unwrap();
    assert_eq!(submissions(), (0, 0), "run this exact test alone");
    println!("D3D12 adapter: {}", adapter_name(host));
    let device = &host.device;

    const SLOT: usize = 256 / 4;
    const ROUNDS: usize = 32;
    const WORDS: usize = ROUNDS * 4 * SLOT;
    const BYTES: u64 = (WORDS * 4) as u64;
    const SOURCE: u64 = 4;
    const A: u32 = 0x1122_3344;
    const B: u32 = 0xa5b6_c7d8;
    const POISON: u32 = 0xcdcd_cdcd;
    for (kind, compute, label) in [
        (D3D12_COMMAND_LIST_TYPE_DIRECT, false, "DIRECT"),
        (D3D12_COMMAND_LIST_TYPE_COMPUTE, true, "COMPUTE"),
    ] {
        // Use a physical queue of each type, independent of the game's queue mapping.
        let src = buffer(device, D3D12_HEAP_TYPE_DEFAULT, D3D12_RESOURCE_STATE_COMMON, 256);
        let dst = buffer(device, D3D12_HEAP_TYPE_DEFAULT, D3D12_RESOURCE_STATE_COMMON, BYTES);
        let back = buffer(device, D3D12_HEAP_TYPE_READBACK, D3D12_RESOURCE_STATE_COPY_DEST, BYTES);
        let values = upload(device, &[A, B]);
        let zeros = upload(device, &[0; 4]);
        let mut expected = vec![POISON; WORDS];
        let poison = upload(device, &expected);
        // SAFETY: fresh queue, allocator and list of matching type for each recording.
        let queue: ID3D12CommandQueue = unsafe {
            device.CreateCommandQueue(&D3D12_COMMAND_QUEUE_DESC { Type: kind, ..Default::default() })
        }.unwrap();
        let submit = |record: &mut dyn FnMut(&ID3D12GraphicsCommandList7)| {
            let allocator: ID3D12CommandAllocator = unsafe { device.CreateCommandAllocator(kind) }.unwrap();
            let list: ID3D12GraphicsCommandList = unsafe {
                device.CreateCommandList(0, kind, &allocator, None)
            }.unwrap();
            let list7 = list.cast::<ID3D12GraphicsCommandList7>().unwrap();
            record(&list7);
            unsafe { list.Close() }.unwrap();
            let command = list.cast::<ID3D12CommandList>().unwrap();
            let fence: ID3D12Fence = unsafe { device.CreateFence(0, D3D12_FENCE_FLAG_NONE) }.unwrap();
            // Keep in-flight COM references until completion. On Signal failure or
            // watchdog panic, intentionally retain them until the test process exits.
            let held = std::mem::ManuallyDrop::new((
                queue.clone(), allocator, list, fence.clone(), src.clone(), dst.clone(),
                back.clone(), values.clone(), zeros.clone(), poison.clone(),
            ));
            // SAFETY: closed list, isolated queue and no allocator resets.
            unsafe {
                queue.ExecuteCommandLists(&[Some(command)]);
                queue.Signal(&fence, 1).unwrap();
            }
            wait_for_marker(&fence, 1);
            drop(std::mem::ManuallyDrop::into_inner(held));
            unsafe { device.GetDeviceRemovedReason() }.unwrap();
        };

        // A missing zero fill must be distinguishable from untouched memory.
        // Separate executions isolate setup and readback from the tested barriers.
        submit(&mut |list| unsafe { list.CopyBufferRegion(&dst, 0, &poison, 0, BYTES) });
        submit(&mut |list| {
            for i in 0..ROUNDS * 4 {
                let start = i * SLOT;
                let offset = (start * 4) as u64;
                let (word, size) = match i % 4 {
                    0 => (Some(A), 4u64),
                    1 => (Some(B), 4),
                    2 => (Some(A), 16),
                    _ => (None, 16),
                };
                let source = word.map(|value| {
                    let at = if value == A { 0 } else { 4 };
                    // SAFETY: every real write targets the SAME four source bytes.
                    // No waits, list boundaries or extra barriers separate snapshots.
                    unsafe { list.CopyBufferRegion(&src, SOURCE, &values, at, 4) };
                    (&src, SOURCE, 4u64)
                });
                crate::barriers::snapshot_before(list, compute, source, &dst, offset, size, i != 0);
                let copied = if let Some((from, at, len)) = source {
                    // SAFETY: each 256-byte destination slot has room for 16 bytes.
                    unsafe { list.CopyBufferRegion(&dst, offset, from, at, len) };
                    len
                } else {
                    0
                };
                if copied < size {
                    // SAFETY: the separate zero upload covers the entire tail.
                    unsafe { list.CopyBufferRegion(&dst, offset + copied, &zeros, 0, size - copied) };
                }
                crate::barriers::snapshot_after(list, compute, source, &dst, offset, size);
                expected[start..start + size as usize / 4].fill(0);
                expected[start] = word.unwrap_or(0);
            }
        });
        submit(&mut |list| unsafe { list.CopyBufferRegion(&back, 0, &dst, 0, BYTES) });
        let mut actual = vec![0u32; WORDS];
        let mut mapped = std::ptr::null_mut();
        // SAFETY: readback has completed and is exactly BYTES long. Never map
        // either of the default-heap resources or write to the readback buffer.
        unsafe {
            back.Map(0, None, Some(&mut mapped)).unwrap();
            std::ptr::copy_nonoverlapping(mapped.cast::<u8>(), actual.as_mut_ptr().cast::<u8>(), BYTES as usize);
            back.Unmap(0, Some(&D3D12_RANGE::default()));
        }
        for (i, (got, want)) in actual.iter().zip(&expected).enumerate() {
            assert_eq!(got, want, "{label} snapshot slot {}, byte {}", i / SLOT, (i % SLOT) * 4);
        }
        println!("{label}: {} snapshots, {BYTES} bytes including guards verified", ROUNDS * 4);
    }
}
