//! Optional D3D12 observation of the two classified fog readers. Never
//! rewrite the arguments, change the dispatch limits, or wait on the GPU.
//! Word 7 holds two sets of flags, 8/9 the largest x per reader on that list.
//! The diagnostics feature already owns these words, so the two are exclusive.
use super::{Clamp, HostList, ID3D12Resource, host, make_from, record_passes};
use std::sync::{Mutex, OnceLock};
const HASH: [&str; 2] = ["d9978c76c746d809", "982f3cccd5c04294"];
const PROGRAM: &str = include_str!("fog.hlsl");

pub(crate) fn enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| {
        cfg!(windows)
            && !cfg!(feature = "diagnostics")
            && crate::shadow_report::enabled()
            && std::env::var("JJAM_FOG_GRID").as_deref() == Ok("1")
    })
}

#[derive(Default, Clone, Copy, Debug)]
struct Samples {
    requests: u64,
    recorded: u64,
    lists: u64,
    repeated: u64,
    empty: u64,
    irregular: u64,
    excess: u64,
    largest: u32,
}
#[derive(Default)]
struct Counters {
    readers: [Samples; 2],
    invalid: u64,
}

impl Counters {
    fn add(&mut self, [flags, a, b]: [u32; 3]) {
        // Reject an impossible combination as a whole. Zero x is evidence
        // only if the shader also wrote SEEN and EMPTY for that role.
        let peaks = [a, b];
        if flags & !0x1f1f != 0
            || peaks.iter().enumerate().any(|(i, &x)| {
                let bits = (flags >> (8 * i)) & 255;
                if bits & 1 == 0 {
                    return bits != 0 || x != 0;
                }
                (x == 0 && bits & 4 == 0)
                    || (x > super::PART && bits & 16 == 0)
                    || (x <= super::PART && bits & 16 != 0 && bits & 8 == 0)
            })
        {
            self.invalid += 1;
            return;
        }
        for (i, peak) in peaks.into_iter().enumerate() {
            let f = (flags >> (i * 8)) & 255;
            if f == 0 {
                continue;
            }
            let r = &mut self.readers[i];
            r.lists += 1;
            r.repeated += u64::from(f & 2 != 0);
            r.empty += u64::from(f & 4 != 0);
            r.irregular += u64::from(f & 8 != 0);
            r.excess += u64::from(f & 16 != 0);
            r.largest = r.largest.max(peak);
        }
    }
}
fn counters() -> std::sync::MutexGuard<'static, Counters> {
    static DATA: OnceLock<Mutex<Counters>> = OnceLock::new();
    DATA.get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

pub(crate) fn receive(words: [u32; 3]) {
    if words != [0; 3] {
        counters().add(words);
    }
}

pub(crate) fn report() {
    if !enabled() {
        return;
    }
    let Counters { readers, invalid } = std::mem::take(&mut *counters());
    for (i, r) in readers.into_iter().enumerate() {
        if r.requests + r.lists + invalid != 0 {
            tracing::info!(
                shader = HASH[i],
                attempts = r.requests,
                recorded = r.recorded,
                returned_lists = r.lists,
                repeated = r.repeated,
                empty = r.empty,
                irregular = r.irregular,
                excess = r.excess,
                max_x = r.largest,
                invalid,
                "Jjamppong fog arguments"
            );
        }
    }
}

fn location(base: u64, width: u64, offset: u64) -> Option<u64> {
    if base == 0
        || !base.is_multiple_of(4)
        || !offset.is_multiple_of(4)
        || offset.checked_add(12)? > width
    {
        return None;
    }
    let start = base.checked_add(offset)?;
    start.checked_add(11)?;
    Some(start)
}

fn pipeline() -> Option<&'static Clamp> {
    static PROBE: OnceLock<Option<Clamp>> = OnceLock::new();
    PROBE
        .get_or_init(|| {
            let device = &host()?.device;
            match make_from(device, PROGRAM) {
                Ok(p) => Some(p),
                Err(error) => {
                    tracing::warn!(%error, "Jjamppong fog probe unavailable");
                    None
                }
            }
        })
        .as_ref()
}

// Caller has exactly one original 12-byte argument and no count buffer.
// Both SRVs are the source address; u0 is unused. u1 points only to the
// list's own 256-byte budget allocation, never to the title resource.
fn pass(source: u64, budget: u64, reader: usize) -> super::Pass {
    (source, source, budget, [0, reader as u32, 0, 0, 0, 0], 1)
}

pub(crate) fn record(list: &HostList, hash: &str, src: &ID3D12Resource, offset: u64) -> bool {
    if !enabled() {
        return false;
    }
    let Some(i) = HASH.iter().position(|&v| v == hash) else {
        return false;
    };
    counted_attempt(i, counters, || record_reader(list, i, src, offset))
}

// Publish the attempt and its result in the same report interval. Pipeline
// creation and command recording must run outside the reporting lock.
fn counted_attempt<'a>(
    i: usize,
    acquire: impl FnOnce() -> std::sync::MutexGuard<'a, Counters>,
    issue: impl FnOnce() -> bool,
) -> bool {
    let recorded = issue();
    let mut data = acquire();
    let row = &mut data.readers[i];
    row.requests += 1;
    row.recorded += u64::from(recorded);
    recorded
}

fn record_reader(list: &HostList, i: usize, src: &ID3D12Resource, offset: u64) -> bool {
    // SAFETY: a live indirect buffer from the existing shadow lookup.
    let Some(address) =
        (unsafe { location(src.GetGPUVirtualAddress(), src.GetDesc().Width, offset) })
    else {
        return false;
    };
    let Some(p) = pipeline() else {
        return false;
    };
    let Some(budget) = list
        .budget_with_notes(true)
        .filter(|b| *b != 0 && b.is_multiple_of(4))
    else {
        return false;
    };
    // Same ordering as record_check: the indirect read barrier is widened
    // for compute read. Only the list's own budget is written by atomics.
    list.note_gpu_work();
    record_passes(p, &list.list, budget, &[pass(address, budget, i)]);
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn report_during_recording_never_splits_attempt_and_result() {
        let data = Mutex::new(Counters::default());
        let acquire = || data.try_lock().expect("probe must not hold the report lock");
        for i in 0..HASH.len() {
            for success in [true, false] {
                // A delayed readback is reportable while this attempt is in flight.
                acquire().add([1, 42, 0]);
                let result = counted_attempt(i, acquire, || {
                    let during = std::mem::take(&mut *acquire());
                    assert_eq!(during.readers[0].lists, 1);
                    for row in during.readers {
                        assert_eq!((row.requests, row.recorded), (0, 0));
                    }
                    success
                });
                assert_eq!(result, success);
                let after = std::mem::take(&mut *acquire());
                for (j, row) in after.readers.into_iter().enumerate() {
                    assert_eq!(row.requests, u64::from(i == j));
                    assert_eq!(row.recorded, u64::from(i == j && success));
                    assert_eq!(row.lists, 0);
                }
            }
        }
    }

    #[test]
    fn bounded_addresses_only() {
        assert_eq!(location(4096, 36, 24), Some(4120));
        for a in [
            (0, 12, 0),
            (1024, 11, 0),
            (1024, 32, 24),
            (4096, 32, 3),
            (4097, 32, 0),
            (u64::MAX - 7, 32, 0),
            (4096, u64::MAX, u64::MAX - 3),
        ] {
            assert!(location(a.0, a.1, a.2).is_none());
        }
    }

    #[test]
    fn roles_are_separate_and_repeated_writes_are_not_summed() {
        let mut c = Counters::default();
        c.add([0x0503, 65535, 0]);
        c.add([0x1101, 93, 65536]);
        c.add([0x1900, 0, 10]);
        let [a, b] = c.readers;
        assert_eq!(c.invalid, 0);
        assert_eq!(
            (a.lists, a.repeated, a.empty, a.excess, a.largest),
            (2, 1, 0, 0, 65535)
        );
        assert_eq!(
            (b.lists, b.irregular, b.empty, b.excess, b.largest),
            (3, 1, 1, 2, 65536)
        );
    }

    #[test]
    fn corrupt_or_unobserved_packets_are_not_zero_sized_dispatches() {
        let mut c = Counters::default();
        c.add([0, 0, 0]);
        for bad in [
            [0, 1, 0],
            [1, 0, 0],
            [0x0200, 0, 2],
            [0x8001, 1, 0],
            [1, 65536, 0],
            [17, 12, 0],
        ] {
            c.add(bad);
        }
        assert_eq!(c.invalid, 6);
        assert!(c.readers.iter().all(|r| r.lists == 0));
    }

    #[test]
    fn only_exempt_classified_readers() {
        for hash in HASH {
            assert_eq!(
                super::super::bounded(hash),
                Some(super::super::Bound::Writer)
            );
            assert!(!super::super::guarded(hash));
        }
    }
}

// Exercise the actual PSO and root bindings on tiny committed buffers.
// Nothing in the source buffer is ever submitted as an indirect command.
#[cfg(all(test, windows, not(feature = "diagnostics")))]
#[test]
#[ignore = "requires a physical AMD D3D12 adapter"]
fn hardware_fog_argument_observation() -> windows::core::Result<()> {
    use crate::host::transition;
    use std::time::{Duration, Instant};
    use windows::Win32::Graphics::Direct3D12::*;
    use windows::core::Interface;
    let device = crate::host::amd_test_device()?;
    let probe = make_from(&device, PROGRAM)?;
    let buffer = |kind, bytes, state| -> windows::core::Result<ID3D12Resource> {
        let mut desc = crate::poolheap::buffer_desc(bytes);
        if kind != D3D12_HEAP_TYPE_DEFAULT {
            desc.Flags = D3D12_RESOURCE_FLAG_NONE;
        }
        let heap = D3D12_HEAP_PROPERTIES {
            Type: kind,
            ..Default::default()
        };
        let mut resource = None;
        // SAFETY: the heap, buffer description and out pointer live through creation.
        unsafe {
            device.CreateCommittedResource(
                &heap,
                D3D12_HEAP_FLAG_NONE,
                &desc,
                state,
                None,
                &mut resource,
            )?;
        }
        resource.ok_or_else(windows::core::Error::empty)
    };
    // Each region includes immutable guard words before and after 7..9.
    let cases: [(&[(usize, [u32; 3])], [u32; 3]); 8] = [
        (&[(0, [57600, 1, 1])], [1, 57600, 0]),
        (&[(1, [65535, 1, 1])], [0x0100, 0, 65535]),
        (&[(1, [65536, 1, 1]), (0, [0, 1, 1])], [0x1105, 0, 65536]),
        (
            &[(0, [31, 1, 1]), (0, [14, 1, 1]), (1, [129600, 1, 1])],
            [0x1103, 31, 129600],
        ),
        (
            &[(0, [64800, 1, 1]), (1, [64800, 1, 1])],
            [0x0101, 64800, 64800],
        ),
        (&[(0, [1, 65536, 1]), (1, [1, 1, 0])], [0x0d19, 1, 1]),
        (
            &[(1, [u32::MAX, 1, 1]), (1, [0, 0, 0])],
            [0x1f00, 0, u32::MAX],
        ),
        (&[], [0; 3]),
    ];
    let bytes = (256 * cases.len()) as u64;
    let upload = buffer(
        D3D12_HEAP_TYPE_UPLOAD,
        bytes * 2,
        D3D12_RESOURCE_STATE_GENERIC_READ,
    )?;
    let data = buffer(
        D3D12_HEAP_TYPE_DEFAULT,
        bytes,
        D3D12_RESOURCE_STATE_COPY_DEST,
    )?;
    let back = buffer(
        D3D12_HEAP_TYPE_READBACK,
        bytes,
        D3D12_RESOURCE_STATE_COPY_DEST,
    )?;
    let uav = D3D12_RESOURCE_STATE_UNORDERED_ACCESS;
    let direct = D3D12_COMMAND_LIST_TYPE_DIRECT;
    let mut incoming = vec![0xada8_babeu32; bytes as usize / 2];
    let mut passes = Vec::new();
    // SAFETY: the buffers are large enough for fixed non-overlapping ranges.
    // Keep all of them alive through fence completion. The source is a
    // separate upload region. Every offset is 4-byte aligned.
    unsafe {
        for (id, (groups, _)) in cases.iter().enumerate() {
            incoming[id * 64 + 7..id * 64 + 10].fill(0);
            for (j, (reader, shape)) in groups.iter().enumerate() {
                let off = bytes as usize / 4 + id * 64 + j * 8 + 1;
                incoming[off..off + 3].copy_from_slice(shape);
                let src =
                    location(upload.GetGPUVirtualAddress(), bytes * 2, (off * 4) as u64).unwrap();
                let dest = data.GetGPUVirtualAddress() + (id * 256) as u64;
                passes.push((dest, pass(src, dest, *reader)));
            }
        }
        let mut ptr = std::ptr::null_mut();
        upload.Map(0, Some(&D3D12_RANGE::default()), Some(&mut ptr))?;
        std::ptr::copy_nonoverlapping(incoming.as_ptr(), ptr.cast(), incoming.len());
        upload.Unmap(0, None);
        let queue: ID3D12CommandQueue = device.CreateCommandQueue(&D3D12_COMMAND_QUEUE_DESC {
            Type: direct,
            ..Default::default()
        })?;
        let allocator: ID3D12CommandAllocator = device.CreateCommandAllocator(direct)?;
        let list: ID3D12GraphicsCommandList =
            device.CreateCommandList(0, direct, &allocator, None)?;
        let fence: ID3D12Fence = device.CreateFence(0, D3D12_FENCE_FLAG_NONE)?;
        list.CopyBufferRegion(&data, 0, &upload, 0, bytes);
        list.ResourceBarrier(&[transition(&data, D3D12_RESOURCE_STATE_COPY_DEST, uav)]);
        for (addr, p) in &passes {
            record_passes(&probe, &list, *addr, std::slice::from_ref(p));
        }
        list.ResourceBarrier(&[transition(&data, uav, D3D12_RESOURCE_STATE_COPY_SOURCE)]);
        list.CopyBufferRegion(&back, 0, &data, 0, bytes);
        list.Close()?;
        queue.ExecuteCommandLists(&[Some(list.cast()?)]);
        queue.Signal(&fence, 1)?;
        let start = Instant::now();
        while fence.GetCompletedValue() < 1 {
            assert!(
                start.elapsed() < Duration::from_secs(10),
                "fog test fence did not complete"
            );
            std::thread::sleep(Duration::from_millis(1));
        }
        device.GetDeviceRemovedReason()?;
        let mut mapped = std::ptr::null_mut();
        back.Map(0, None, Some(&mut mapped))?;
        let actual = std::slice::from_raw_parts(mapped.cast::<u32>(), bytes as usize / 4).to_vec();
        back.Unmap(0, Some(&D3D12_RANGE::default()));
        for (id, (_, expected)) in cases.iter().enumerate() {
            incoming[id * 64 + 7..id * 64 + 10].copy_from_slice(expected);
            eprintln!("observed {id}: {:?}", &actual[id * 64 + 7..id * 64 + 10]);
        }
        assert_eq!(&actual[..], &incoming[..bytes as usize / 4]);
        eprintln!(
            "verified {} cases, {} probes, {} unmodified guard words",
            cases.len(),
            passes.len(),
            cases.len() * 61
        );
    }
    Ok(())
}
