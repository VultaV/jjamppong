//! Isolated D3D12 lifetime check. Only the two catalog registrations are
//! synthetic. Allocate separate committed textures and never submit GPU work.
use crate::hostmem::{self, Place, Pool};
use windows::Win32::Graphics::Direct3D12::*;
use windows::Win32::Graphics::Dxgi::{
    Common::{
        DXGI_FORMAT, DXGI_FORMAT_R8G8B8A8_UNORM, DXGI_FORMAT_R16G16B16A16_FLOAT, DXGI_SAMPLE_DESC,
    },
    CreateDXGIFactory2, DXGI_ADAPTER_FLAG_REMOTE, DXGI_ADAPTER_FLAG_SOFTWARE,
    DXGI_CREATE_FACTORY_FLAGS, IDXGIAdapter1, IDXGIFactory4,
};
use windows::core::{Interface, Result};

fn card_bytes(pool: Pool) -> u64 {
    hostmem::now().pools[pool as usize][Place::Card as usize]
}

fn committed(
    device: &ID3D12Device,
    heap: &D3D12_HEAP_PROPERTIES,
    desc: &D3D12_RESOURCE_DESC,
) -> Result<ID3D12Resource> {
    let mut resource: Option<ID3D12Resource> = None;
    // SAFETY: Both descriptors and the output slot live through this call.
    unsafe {
        device.CreateCommittedResource(
            heap,
            D3D12_HEAP_FLAG_NONE,
            desc,
            D3D12_RESOURCE_STATE_RENDER_TARGET,
            None,
            &mut resource,
        )?;
    }
    resource.ok_or_else(windows::core::Error::empty)
}

fn check_pairs(
    device: &ID3D12Device,
    width: u64,
    height: u32,
    format: DXGI_FORMAT,
    label: &str,
) -> Result<()> {
    let desc = D3D12_RESOURCE_DESC {
        Dimension: D3D12_RESOURCE_DIMENSION_TEXTURE2D,
        Width: width,
        Height: height,
        DepthOrArraySize: 1,
        MipLevels: 1,
        Format: format,
        SampleDesc: DXGI_SAMPLE_DESC {
            Count: 1,
            Quality: 0,
        },
        Layout: D3D12_TEXTURE_LAYOUT_UNKNOWN,
        Flags: D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET,
        ..Default::default()
    };
    let heap = D3D12_HEAP_PROPERTIES {
        Type: D3D12_HEAP_TYPE_DEFAULT,
        ..Default::default()
    };
    // SAFETY: A complete single-plane 2D texture description on a live device.
    let info = unsafe { device.GetResourceAllocationInfo(0, &[desc]) };
    let (bytes, align) = (info.SizeInBytes, info.Alignment);
    assert!(
        (1..=(128 << 20)).contains(&bytes),
        "invalid RT size {bytes}"
    );
    assert!(align.is_power_of_two() && bytes % align == 0);
    let (catalog, candidates) = super::sample_pair(desc, bytes, align);
    let baseline = card_bytes(Pool::Textures);
    let alias = card_bytes(Pool::AliasPool);
    let check = |stage: &str, n: u64| {
        let s = catalog.snapshot().expect("active two-registration catalog");
        let expected = (n * bytes, n.saturating_sub(1) * bytes, n, n);
        assert_eq!(
            (s.live, s.repeat, s.registrations, s.objects),
            expected,
            "{label} {width}x{height} {stage}"
        );
        assert_eq!(
            s.backing, bytes,
            "one planned slot remains active at {stage}"
        );
        assert_eq!(card_bytes(Pool::Textures), baseline + s.live, "{stage}");
        assert_eq!(card_bytes(Pool::AliasPool), alias, "{stage}");
        s
    };
    for pair in 1..=2 {
        let first = usize::from(pair == 2);
        let second = 1 - first;
        let make = |i: usize| -> Result<ID3D12Resource> {
            let texture = committed(device, &heap, &desc)?;
            // SAFETY: Query the actual object before giving it to the observer.
            let actual = unsafe { texture.GetDesc() };
            assert_eq!(
                (actual.Width, actual.Height, actual.Format),
                (width, height, format)
            );
            // SAFETY: Query the device with its own returned description.
            let actual_info = unsafe { device.GetResourceAllocationInfo(0, &[actual]) };
            assert_eq!(
                (actual_info.SizeInBytes, actual_info.Alignment),
                (bytes, align)
            );
            hostmem::observed(&heap, &texture, Some(candidates[i].clone()));
            Ok(texture)
        };
        let a = make(first)?;
        check("first", 1);
        let a_ref = a.clone();
        drop(a);
        check("only first clone", 1);
        let b = make(second)?;
        assert!(
            a_ref.as_raw() != b.as_raw(),
            "expected independent resources"
        );
        let b_ref = b.clone();
        let peak = check("both with extra reference", 2);
        if pair == 1 {
            drop(b_ref);
            check("second original retained", 2);
            drop(a_ref);
            check("second original only", 1);
            drop(b);
        } else {
            drop(b);
            check("both clones retained", 2);
            drop(a_ref);
            check("second clone only", 1);
            drop(b_ref);
        }
        let end = check("final release", 0);
        eprintln!(
            "texture-live format={label} width={width} height={height} pair={pair} \
             bytes={bytes} align={align} peak_live={} peak_repeat={} backing={} \
             final_live={} final_repeat={} registrations={} objects={}",
            peak.live,
            peak.repeat,
            end.backing,
            end.live,
            end.repeat,
            end.registrations,
            end.objects
        );
    }
    Ok(())
}

#[test]
#[ignore = "run alone on a local AMD RX 9070 XT with the texture lifetime probe enabled"]
fn independent_render_target_pairs() -> Result<()> {
    let (device, _) = checked_device()?;
    check_pairs(device, 2560, 1440, DXGI_FORMAT_R8G8B8A8_UNORM, "rgba8")?;
    check_pairs(device, 3840, 2160, DXGI_FORMAT_R8G8B8A8_UNORM, "rgba8")?;
    check_pairs(device, 256, 128, DXGI_FORMAT_R16G16B16A16_FLOAT, "rgba16f")?;
    // SAFETY: A status query, with all test resources already released.
    unsafe { device.GetDeviceRemovedReason()? };
    eprintln!("texture-live passed pairs=6 textures=12");
    Ok(())
}

fn checked_device() -> Result<(&'static ID3D12Device, IDXGIAdapter3)> {
    assert_eq!(std::env::var("JJAM_TEXTURE_LIVE").as_deref(), Ok("1"));
    assert_eq!(std::env::var("JJAM_ALIAS_EXACT").as_deref(), Ok("probe"));
    let host = crate::host::offline_host().expect("offline D3D12 host");
    let device = &host.device;
    // SAFETY: Resolve the exact host device by LUID, independent of adapter order.
    let (adapter, physical) = unsafe {
        let factory = CreateDXGIFactory2::<IDXGIFactory4>(DXGI_CREATE_FACTORY_FLAGS(0))?;
        let adapter: IDXGIAdapter1 = factory.EnumAdapterByLuid(device.GetAdapterLuid())?;
        (adapter.GetDesc1()?, adapter.cast::<IDXGIAdapter3>()?)
    };
    let name = String::from_utf16_lossy(&adapter.Description);
    let name = name.split('\0').next().unwrap_or_default().trim();
    eprintln!(
        "texture-live adapter={name:?} vendor={:#06x} device={:#06x} dedicated_mib={}",
        adapter.VendorId,
        adapter.DeviceId,
        adapter.DedicatedVideoMemory >> 20
    );
    assert_eq!(adapter.VendorId, 0x1002, "expected AMD");
    assert_eq!(
        adapter.Flags & (DXGI_ADAPTER_FLAG_SOFTWARE.0 | DXGI_ADAPTER_FLAG_REMOTE.0) as u32,
        0,
        "requires a local physical GPU"
    );
    let model = name
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_uppercase();
    assert!(
        model == "RX 9070 XT" || model.ends_with(" RX 9070 XT"),
        "unexpected GPU"
    );
    Ok((device, physical))
}

// Exercise exactly the allocator's packed offsets, with no draw or dispatch.
// These aliased resources are NEVER accessed by the GPU. No equivalent
// lifetimes, render correctness, placement barriers or performance inferred.
use super::{Catalog, Creation, Seed};
use crate::poolheap::{AliasPolicy, Member, PAGE, exact};
use std::collections::BTreeMap;
use windows::Win32::Graphics::Dxgi::{
    DXGI_MEMORY_SEGMENT_GROUP_LOCAL, DXGI_QUERY_VIDEO_MEMORY_INFO, IDXGIAdapter3,
};

struct Synthetic {
    members: BTreeMap<usize, Member>,
    pages: Vec<(usize, [usize; 2])>,
    range: (usize, usize),
    plan: exact::Plan,
}

fn synthetic(device: &ID3D12Device) -> Synthetic {
    let mut members = BTreeMap::new();
    let mut pages = Vec::new();
    let mut at = PAGE;
    for (pair, (width, height, format)) in [
        (3840, 2160, DXGI_FORMAT_R8G8B8A8_UNORM),
        (2560, 1440, DXGI_FORMAT_R8G8B8A8_UNORM),
        (256, 128, DXGI_FORMAT_R16G16B16A16_FLOAT),
    ]
    .into_iter()
    .enumerate()
    {
        let desc = D3D12_RESOURCE_DESC {
            Dimension: D3D12_RESOURCE_DIMENSION_TEXTURE2D,
            Width: width,
            Height: height,
            DepthOrArraySize: 1,
            MipLevels: 1,
            Format: format,
            SampleDesc: DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            Flags: D3D12_RESOURCE_FLAG_ALLOW_RENDER_TARGET,
            ..Default::default()
        };
        // SAFETY: The device and description are live.
        let bytes = unsafe { device.GetResourceAllocationInfo(0, &[desc]) }.SizeInBytes as usize;
        assert!(bytes > 0 && bytes <= 40 << 20 && bytes % PAGE == 0);
        for _ in 0..2 {
            let object = 1 + members.len();
            members.insert(
                at,
                Member {
                    serial: object as u64,
                    object,
                    placement: 10,
                    end: at + bytes,
                    desc,
                    casts: Box::default(),
                },
            );
            for i in 0..bytes / PAGE {
                pages.push((at + i * PAGE, [pair + 1, i]));
            }
            at += bytes + PAGE;
        }
    }
    let range = (0, at);
    let plan = exact::plan(
        &members,
        range,
        10,
        &pages,
        &AliasPolicy::new(None, None, None),
        |m| {
            // SAFETY: The same committed description as above.
            let info = unsafe { device.GetResourceAllocationInfo(0, &[m.desc]) };
            Some((info.SizeInBytes, info.Alignment))
        },
    )
    .unwrap();
    assert!(plan.worth_placing() && plan.groups == 3 && plan.items.len() == 6);
    assert!(plan.own <= 128 << 20 && plan.size <= 64 << 20);
    for (a, m) in &members {
        let (offset, serial, size, align) = plan.items[a];
        assert_eq!(serial, m.serial);
        assert!(offset % align == 0 && offset + size <= plan.size);
        assert!(
            plan.proofs[a].matches(&members, *a, Some((m.object, &[])), 10, |start, end| Some(
                pages
                    .iter()
                    .copied()
                    .filter(|(p, _)| *p >= start && *p < end)
                    .collect()
            ))
        );
    }
    Synthetic {
        members,
        pages,
        range,
        plan,
    }
}

fn resident(adapter: &IDXGIAdapter3) -> Result<u64> {
    let mut samples = [0u64; 5];
    for v in &mut samples {
        std::thread::sleep(std::time::Duration::from_millis(8));
        let mut info = DXGI_QUERY_VIDEO_MEMORY_INFO::default();
        // SAFETY: Node zero of the matching adapter, output storage lives through this call.
        unsafe {
            adapter.QueryVideoMemoryInfo(0, DXGI_MEMORY_SEGMENT_GROUP_LOCAL, &mut info)?;
        }
        assert!(
            info.Budget.saturating_sub(info.CurrentUsage) > 256 << 20,
            "insufficient headroom"
        );
        *v = info.CurrentUsage;
    }
    samples.sort_unstable();
    Ok(samples[2])
}

#[test]
#[ignore = "standalone physical GPU only, allocation comparison, no GPU queue"]
fn compare_footprints() -> Result<()> {
    let (device, adapter) = checked_device()?;
    let heap_props = D3D12_HEAP_PROPERTIES {
        Type: D3D12_HEAP_TYPE_DEFAULT,
        ..Default::default()
    };
    for (pattern, expected) in [("all", 6), ("single", 3), ("thin", 2)] {
        for (run, strategy) in [0u8, 1, 2, 2, 1, 0].into_iter().enumerate() {
            let placed = strategy != 0;
            let Synthetic {
                members,
                pages,
                range,
                plan,
            } = synthetic(device);
            let backing = plan.size;
            let mut offsets = plan.items.clone();
            let desc = D3D12_HEAP_DESC {
                SizeInBytes: backing,
                Properties: heap_props,
                Alignment: plan.alignment,
                Flags: D3D12_HEAP_FLAG_NONE,
            };
            let groups =
                (strategy == 2).then(|| crate::poolheap::demand::Groups::new(&plan).unwrap());
            let proofs = plan.proofs.clone();
            let mut catalog = Catalog::default();
            catalog.add(range, 10, plan);
            let before = resident(&adapter)?;
            let base = card_bytes(Pool::Textures);
            let alias = card_bytes(Pool::AliasPool);
            let mut heap: Option<ID3D12Heap> = None;
            if strategy == 1 {
                // SAFETY: Valid nonempty size and flags; the heap is kept alive by
                // the held references of every successful resource.
                unsafe {
                    device.CreateHeap(&desc, &mut heap)?;
                }
                hostmem::heap(Pool::AliasPool, heap.as_ref().unwrap());
            }
            let mut textures = Vec::new();
            let mut separate_bytes = 0;
            for (&address, m) in &members {
                if pattern == "single" && m.serial % 2 == 0
                    || pattern == "thin" && m.desc.Width != 256
                {
                    continue;
                }
                let (offset, _, size, _) = offsets.remove(&address).unwrap();
                separate_bytes += size;
                let deferred = groups.as_ref().map(|g| {
                    g.acquire(
                        device,
                        offset,
                        &proofs[&address],
                        (D3D12_RESOURCE_STATE_RENDER_TARGET.0 as u32, None),
                    )
                    .expect("budget or placement unavailable")
                });
                let offset = if strategy == 2 { 0 } else { offset };
                if let Some(heap) = heap.as_ref().or(deferred.as_ref()) {
                    let mut t: Option<ID3D12Resource> = None;
                    // SAFETY: All offsets and sizes validated above. No recorded
                    // GPU commands exist for these inactive overlapping objects.
                    unsafe {
                        device.CreatePlacedResource(
                            heap,
                            offset,
                            &m.desc,
                            D3D12_RESOURCE_STATE_RENDER_TARGET,
                            None,
                            &mut t,
                        )?;
                    }
                    let t = t.unwrap();
                    assert!(crate::poolheap::hold(&t, heap));
                    textures.push(t);
                } else {
                    let seed = Seed {
                        range,
                        placement: 10,
                        serial: m.serial,
                        address,
                        object: m.object,
                        desc: m.desc,
                        casts: Box::default(),
                        flavor: Creation {
                            initial: D3D12_RESOURCE_STATE_RENDER_TARGET.0 as u32,
                            clear: None,
                        },
                    };
                    let c = catalog
                        .lookup(&members, &seed, |start, end| {
                            Some(
                                pages
                                    .iter()
                                    .copied()
                                    .filter(|(p, _)| *p >= start && *p < end)
                                    .collect(),
                            )
                        })
                        .unwrap();
                    let t = committed(device, &heap_props, &m.desc)?;
                    hostmem::observed(&heap_props, &t, Some(c));
                    textures.push(t);
                }
            }
            // Measurement includes the active layout.
            assert_eq!(textures.len(), expected);
            let observed = catalog.snapshot().unwrap();
            let accounted = card_bytes(Pool::Textures) - base + card_bytes(Pool::AliasPool) - alias;
            if placed {
                assert_eq!(
                    accounted,
                    if strategy == 2 && pattern == "thin" {
                        separate_bytes / 2
                    } else {
                        backing
                    }
                );
                assert_eq!(observed.live, 0);
            } else {
                assert_eq!(accounted, separate_bytes);
                assert_eq!(observed.live, separate_bytes);
                assert_eq!(
                    observed.net(),
                    i128::from(separate_bytes) - i128::from(backing)
                );
                eprintln!("{}", observed.line());
            }
            let during = resident(&adapter)?;
            drop(groups);
            drop(heap);
            assert_eq!(
                card_bytes(Pool::Textures) - base + card_bytes(Pool::AliasPool) - alias,
                accounted
            );
            drop(textures);
            let after = resident(&adapter)?;
            assert_eq!(card_bytes(Pool::Textures), base);
            assert_eq!(card_bytes(Pool::AliasPool), alias);
            assert_eq!(catalog.snapshot().unwrap().objects, 0);
            eprintln!(
                "footprint pattern={pattern} run={run} strategy={} resources={expected} separate={separate_bytes} backing={backing} accounted={accounted} dxgi_before={before} dxgi_during={during} dxgi_after={after}",
                strategy
            );
        }
    }
    // SAFETY: Status query only.
    unsafe {
        device.GetDeviceRemovedReason()?;
    }
    eprintln!("footprint sets=18 draws=0 dispatches=0");
    Ok(())
}

#[test]
#[ignore = "lifetime of groups in a single reservation, allocation only"]
fn demand_cooldown() -> Result<()> {
    let (device, adapter) = checked_device()?;
    for trial in 0..4 {
        let Synthetic { members, plan, .. } = synthetic(device);
        let mut groups = crate::poolheap::demand::Groups::new(&plan).unwrap();
        let before = resident(&adapter)?;
        let base = card_bytes(Pool::AliasPool);
        let mut large = Vec::new();
        let mut small = Vec::new();
        let mut small_bytes = 0;
        let initial = D3D12_RESOURCE_STATE_RENDER_TARGET.0 as u32;
        for (&a, m) in &members {
            let (key, _, size, _) = plan.items[&a];
            let proof = &plan.proofs[&a];
            let heap = groups.acquire(device, key, proof, (initial, None)).unwrap();
            assert!(
                groups
                    .acquire(device, key, proof, (initial + 1, None))
                    .is_none()
            );
            assert!(
                groups
                    .acquire(device, key, proof, (initial, Some([0u32; 5])))
                    .is_none()
            );
            assert_eq!(
                heap.as_raw(),
                groups
                    .acquire(device, key, proof, (initial, None))
                    .unwrap()
                    .as_raw()
            );
            let mut t: Option<ID3D12Resource> = None;
            // SAFETY: Same exact two-member group, all reservations begin at
            // zero and no GPU command is submitted against these textures.
            unsafe {
                device.CreatePlacedResource(
                    &heap,
                    0,
                    &m.desc,
                    D3D12_RESOURCE_STATE_RENDER_TARGET,
                    None,
                    &mut t,
                )?;
            }
            let t = t.unwrap();
            assert!(crate::poolheap::hold(&t, &heap));
            if m.desc.Width == 256 {
                small.push(t);
                small_bytes = size;
            } else {
                large.push(t);
            }
        }
        assert_eq!((small.len(), large.len()), (2, 4));
        let all = resident(&adapter)?;
        assert_eq!(card_bytes(Pool::AliasPool) - base, plan.size);
        drop(large);
        let thin = resident(&adapter)?;
        assert_eq!(card_bytes(Pool::AliasPool) - base, plan.size);
        // The first two trials use the prior reservation-wide lifetime.
        // The next two lose just one member of each large group. The small
        // group stays valid even after removing those registrations.
        let retired = if trial >= 2 {
            for (&address, m) in &members {
                let (key, serial, _, _) = plan.items[&address];
                if m.desc.Width != 256 && serial % 2 == 1 {
                    let old = groups.retire(serial).expect("retired group");
                    assert!(groups.retire(serial).is_none());
                    drop(old);
                }
                assert_eq!(
                    groups
                        .acquire(device, key, &plan.proofs[&address], (initial, None))
                        .is_some(),
                    m.desc.Width == 256
                );
            }
            assert_eq!(card_bytes(Pool::AliasPool) - base, small_bytes);
            let bytes = resident(&adapter)?;
            // Dispose of the last registration while both textures are alive.
            let guard = groups.retire(5).unwrap();
            drop(guard);
            assert_eq!(card_bytes(Pool::AliasPool) - base, small_bytes);
            bytes
        } else {
            resident(&adapter)?
        };
        drop(groups);
        let expired = resident(&adapter)?;
        assert_eq!(card_bytes(Pool::AliasPool) - base, small_bytes);
        drop(small);
        let after = resident(&adapter)?;
        assert_eq!(card_bytes(Pool::AliasPool), base);
        eprintln!(
            "cooldown trial={trial} backing={} small={small_bytes} before={before} all={all} thin={thin} retired={retired} expired={expired} after={after} refused_incompatible=12",
            plan.size
        );
    }
    // SAFETY: No command lists, status check only.
    unsafe {
        device.GetDeviceRemovedReason()?;
    }
    Ok(())
}
