use std::sync::mpsc::{Sender, channel};
use std::time::Duration;

use super::*;

pub(crate) struct QueueGate(ID3D12Fence, Sender<()>);

impl QueueGate {
    pub(crate) fn new(host: &Host, queue: usize, timeout: Duration) -> Self {
        Self::on_queue(host, &host.queues[queue], timeout)
    }

    fn on_queue(host: &Host, queue: &ID3D12CommandQueue, timeout: Duration) -> Self {
        let fence: ID3D12Fence =
            unsafe { host.device.CreateFence(0, D3D12_FENCE_FLAG_NONE) }.unwrap();
        unsafe { queue.Wait(&fence, 1) }.unwrap();
        let (cancel, stopped) = channel();
        let watchdog_fence = fence.clone();
        // Keep a synchronous submission from hanging the suite if it
        // incorrectly waits for this queue before the test can resume it.
        std::thread::spawn(move || {
            if stopped.recv_timeout(timeout).is_err() {
                let _ = unsafe { watchdog_fence.Signal(1) };
            }
        });
        Self(fence, cancel)
    }

    pub(crate) fn is_closed(&self) -> bool {
        unsafe { self.0.GetCompletedValue() == 0 }
    }
}

impl Drop for QueueGate {
    fn drop(&mut self) {
        let result = unsafe { self.0.Signal(1) };
        let _ = self.1.send(());
        if !std::thread::panicking() {
            result.expect("release the host queue gate");
        }
    }
}

#[derive(Debug)]
pub(crate) struct QueueState {
    pub signalled: u64,
    pub completed: u64,
    pub waited_for_other: u64,
}

pub(crate) fn queue_state(host: &Host, queue: usize) -> QueueState {
    QueueState {
        signalled: host.signalled[queue].load(Ordering::Acquire),
        completed: unsafe { host.fences[queue].GetCompletedValue() },
        waited_for_other: host.waited.lock().unwrap_or_else(|e| e.into_inner())[queue],
    }
}

pub(crate) fn adapter_name(host: &Host) -> String {
    let adapter = host
        .adapter
        .as_ref()
        .expect("identify the test's D3D12 adapter");
    let description = unsafe { adapter.GetDesc1() }.expect("describe the test's D3D12 adapter");
    String::from_utf16_lossy(&description.Description)
        .trim_end_matches('\0')
        .to_owned()
}

#[test]
#[ignore = "requires a D3D12 adapter with graphics and copy queues"]
fn sparse_unmap_waits_for_pending_copies() {
    let host = host().expect("a D3D12 device with enhanced barriers");
    println!("D3D12 adapter: {}", adapter_name(host));
    let _submission = host.submitted.lock().unwrap();
    let gate = QueueGate::on_queue(host, &host.copy_queue, Duration::from_secs(5));
    let progress: ID3D12Fence =
        unsafe { host.device.CreateFence(0, D3D12_FENCE_FLAG_NONE) }.unwrap();

    // Publish the queued gate through the same fence as an outstanding upload.
    COPIES_UNSIGNALLED.store(true, Ordering::Relaxed);
    host.signal_copies();
    let pending = host.copy_sent.load(Ordering::Acquire);

    let ordered = host.tiles_after_copies();
    host.tiles_send(false, |graphics| {
        let waited = host.copy_waited.lock().unwrap()[crate::queues::GRAPHICS];
        assert_eq!(waited == pending, ordered, "new mapping copy policy");
        unsafe { graphics.Signal(&progress, 1) }.unwrap()
    });
    if !ordered {
        wait_for_marker(&progress, 1);
    }
    assert!(gate.is_closed(), "the copy gate timed out before the unmap");

    host.tiles_send(true, |graphics| {
        assert_eq!(
            host.copy_waited.lock().unwrap()[crate::queues::GRAPHICS],
            pending,
            "the unmap reached the graphics queue before the copy wait"
        );
        unsafe { graphics.Signal(&progress, 2) }.unwrap();
    });
    assert!(unsafe { host.copy_fence.GetCompletedValue() } < pending);
    assert_eq!(unsafe { progress.GetCompletedValue() }, if ordered { 0 } else { 1 });

    drop(gate);
    wait_for_marker(&progress, 2);
    assert!(unsafe { host.copy_fence.GetCompletedValue() } >= pending);
}

#[cfg(windows)]
fn transfer_word(host: &Host, heap: D3D12_HEAP_TYPE, state: D3D12_RESOURCE_STATES) -> ID3D12Resource {
    // Committed staging buffers avoid allocating two full-size pooled heaps.
    let desc = D3D12_RESOURCE_DESC {
        Dimension: D3D12_RESOURCE_DIMENSION_BUFFER,
        Width: 4,
        Height: 1,
        DepthOrArraySize: 1,
        MipLevels: 1,
        SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
        Layout: D3D12_TEXTURE_LAYOUT_ROW_MAJOR,
        ..Default::default()
    };
    let mut buffer = None;
    unsafe {
        host.device.CreateCommittedResource(
            &D3D12_HEAP_PROPERTIES { Type: heap, ..Default::default() },
            D3D12_HEAP_FLAG_NONE,
            &desc,
            state,
            None,
            &mut buffer,
        )
    }
    .unwrap();
    buffer.unwrap()
}

// Run this exact test in separate processes with LARP_TILES_AFTER_COPIES
// unset (AMD default), 0 and 1. The host caches that policy on first use.
#[cfg(windows)]
#[test]
#[ignore = "requires an isolated process and a hardware D3D12 adapter with tiled resources tier 2"]
fn sparse_idle_geometry_unmap_orders_later_copy() {
    use crate::queues::GRAPHICS;
    use crate::sparse::idle_test;

    let host = host().expect("a D3D12 device with enhanced barriers");
    let desc = unsafe { host.adapter.as_ref().unwrap().GetDesc1() }.unwrap();
    assert!(hardware_adapter(&desc), "requires a hardware adapter");
    let setting = std::env::var("LARP_TILES_AFTER_COPIES").ok();
    let ordered = match setting.as_deref().map(str::trim) {
        None => desc.VendorId == 0x1002,
        Some("0") => false,
        Some("1") => true,
        _ => panic!("unset LARP_TILES_AFTER_COPIES or use 0 or 1"),
    };
    println!(
        "D3D12 adapter: {}, override={setting:?}, ordered={ordered}",
        adapter_name(host)
    );
    assert_eq!(host.tiles_after_copies(), ordered);
    let _submission = host.submitted.lock().unwrap();
    assert_eq!(submissions(), (0, 0), "run this test alone");
    let upload = transfer_word(host, D3D12_HEAP_TYPE_UPLOAD, D3D12_RESOURCE_STATE_GENERIC_READ);
    let readback = transfer_word(host, D3D12_HEAP_TYPE_READBACK, D3D12_RESOURCE_STATE_COPY_DEST);
    const WORD: u32 = 0x5a17_c0de;
    let mut data = std::ptr::null_mut();
    // SAFETY: the CPU owns the four-byte upload until the copy is submitted.
    unsafe {
        upload.Map(0, None, Some(&mut data)).unwrap();
        data.cast::<u32>().write(WORD);
        upload.Unmap(0, None);
    }
    let fence = || -> ID3D12Fence {
        unsafe { host.device.CreateFence(0, D3D12_FENCE_FLAG_NONE) }.unwrap()
    };
    let graphics = fence();
    let probe = fence();

    // Like Host::submit, hold retired resources and tile allocations until
    // both queues finish, including when a failed assertion unwinds the test.
    let number = STARTED.fetch_add(1, Ordering::AcqRel) + 1;
    retire((upload.clone(), readback.clone()));
    let before = host.tiles_sent.load(Ordering::Relaxed);
    let (buffer, first, second) = idle_test::two_tiles(host);
    let mapped = before + 1;
    assert_eq!(host.tiles_sent.load(Ordering::Relaxed), mapped);
    host.copies_behind_tiles();
    wait_for_marker(&host.tiles_fence, mapped);
    assert_eq!(host.tiles_waited.load(Ordering::Relaxed), mapped);

    let gate = QueueGate::new(host, GRAPHICS, Duration::from_secs(5));
    idle_test::unmap_first(host, &buffer, first);
    let expected = mapped + u64::from(ordered);
    assert_eq!(host.tiles_sent.load(Ordering::Relaxed), expected);
    unsafe {
        host.queues[GRAPHICS].Signal(&graphics, 1).unwrap();
        host.copy_queue.Signal(&probe, 1).unwrap();
    }
    host.copies_behind_tiles();
    assert_eq!(host.tiles_waited.load(Ordering::Relaxed), expected);
    // Only the probe may pass the gated unmap in the negative control.
    // Put an independent safety wait AFTER it so even a missing production
    // wait cannot race the real upload against UpdateTileMappings.
    unsafe {
        host.copy_queue.Signal(&probe, 2).unwrap();
        host.copy_queue.Wait(&graphics, 1).unwrap();
    }
    let survivor = D3D12_TILED_RESOURCE_TILE_SIZE_IN_BYTES as u64;
    // Separate executions let the buffer decay to COMMON between copies.
    for (from, to, offset, at) in [
        (&upload, buffer.resource(), 0, survivor),
        (buffer.resource(), &readback, survivor, 0),
    ] {
        host.copy_send(
            number,
            &[CopyUp { class: CopyClass::Pieces, to, from, offset, at, len: 4 }],
        );
    }
    let copied = host.copy_sent.load(Ordering::Acquire) + 1;
    host.signal_copies();
    assert_eq!(host.copy_sent.load(Ordering::Acquire), copied);
    if ordered {
        wait_for_marker(&probe, 1);
        // Give an accidentally unordered signal time to reach the CPU.
        std::thread::sleep(Duration::from_millis(100));
        assert_eq!(unsafe { probe.GetCompletedValue() }, 1);
    } else {
        wait_for_marker(&probe, 2);
    }
    assert_eq!(unsafe { host.tiles_fence.GetCompletedValue() }, mapped);
    assert_eq!(unsafe { graphics.GetCompletedValue() }, 0);
    assert!(unsafe { host.copy_fence.GetCompletedValue() } < copied);
    assert!(gate.is_closed(), "graphics gate timed out");
    drop(gate);
    wait_for_marker(&probe, 2);
    wait_for_marker(&host.copy_fence, copied);
    wait_for_marker(&graphics, 1);
    wait_for_marker(&host.tiles_fence, expected);
    // SAFETY: both copies have completed, and the second tile is still held.
    let got = unsafe {
        readback.Map(0, None, Some(&mut data)).unwrap();
        let word = data.cast::<u32>().read();
        readback.Unmap(0, None);
        word
    };
    drop((second, buffer));
    crate::sparse::send(host);
    unsafe { host.queues[GRAPHICS].Signal(&graphics, 2) }.unwrap();
    wait_for_marker(&graphics, 2);
    FINISHED.store(number, Ordering::Release);
    bury(number);
    assert_eq!(got, WORD, "copy to the surviving geometry tile");
}

fn wait_for_marker(fence: &ID3D12Fence, value: u64) {
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    loop {
        let completed = unsafe { fence.GetCompletedValue() };
        assert_ne!(
            completed,
            u64::MAX,
            "device removed waiting for marker {value}"
        );
        if completed >= value {
            return;
        }
        assert!(
            std::time::Instant::now() < deadline,
            "timed out waiting for marker {value}"
        );
        std::thread::sleep(Duration::from_millis(1));
    }
}

// One fresh process per mode. No overrides survive process exit.
#[cfg(windows)]
#[test]
#[ignore = "requires an isolated D3D12 process and hardware tiled resources tier 2"]
fn sparse_rt_pressure_idle_hardware() {
    use crate::queues::GRAPHICS;

    let early = std::env::var("JJAM_RT_PRESSURE_IDLE").as_deref() == Ok("1");
    let host = host().expect("a D3D12 device with enhanced barriers");
    // SAFETY: the selected adapter is retained by the host for the test.
    let desc = unsafe { host.adapter.as_ref().unwrap().GetDesc1() }.unwrap();
    assert!(hardware_adapter(&desc), "requires a hardware adapter");
    println!("D3D12 adapter: {}", adapter_name(host));
    let _submission = host.submitted.lock().unwrap();
    assert_eq!(submissions(), (0, 0), "run this exact test alone");
    let fence = || -> ID3D12Fence {
        // SAFETY: independent markers owned through both completion waits.
        unsafe { host.device.CreateFence(0, D3D12_FENCE_FLAG_NONE) }.unwrap()
    };
    let graphics = fence();
    let copy = fence();

    // Keep every retired resource and tile behind an unfinished submission.
    // If an assertion fails, unwind the spans, send pending unmaps and wait
    // before propagating the failure. A queue error or timeout must NOT bury.
    let number = STARTED.fetch_add(1, Ordering::AcqRel) + 1;
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        if early {
            crate::sparse::idle_test::rt_pressure(host);
        } else {
            crate::sparse::idle_test::rt_control(host);
        }
    }));
    crate::sparse::send(host);
    host.copies_behind_tiles();
    // SAFETY: the submission lock covers all sends. Graphics runs all the
    // mappings, and neither queue receives further work before these waits.
    unsafe {
        host.queues[GRAPHICS].Signal(&graphics, 1).unwrap();
        host.copy_queue.Signal(&copy, 1).unwrap();
    }
    wait_for_marker(&graphics, 1);
    wait_for_marker(&copy, 1);
    FINISHED.store(number, Ordering::Release);
    bury(number);
    if let Err(payload) = result {
        std::panic::resume_unwind(payload);
    }
}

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
