// LMB v0.5.2's card-copy dependencies adapted for both kinds of Pool::Bind
// snapshot. Off in ordinary runs. The two paths share a slab and must agree
// for the lifetime of the process.
pub(crate) fn snapshot_enabled() -> bool {
    static ENABLED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ENABLED.get_or_init(|| {
        let enabled = std::env::var("JJAM_LMB_SNAPSHOT").as_deref() == Ok("1");
        if enabled { tracing::info!("Jjamppong card snapshot v1 enabled"); }
        enabled
    })
}

#[derive(Clone, Copy)]
enum SnapshotStep { Before { reused: bool }, After }

fn snapshot_plan(compute: bool, src: Option<*mut core::ffi::c_void>, dst: *mut core::ffi::c_void,
                 step: SnapshotStep) -> ([Buffer; 2], usize) {
    use windows::Win32::Graphics::Direct3D12::{D3D12_BARRIER_ACCESS_CONSTANT_BUFFER,
        D3D12_BARRIER_SYNC_CLEAR_UNORDERED_ACCESS_VIEW, D3D12_BARRIER_SYNC_RAYTRACING};
    let shader = if compute { SYNC_COMPUTE_SHADING | D3D12_BARRIER_SYNC_RAYTRACING.0 as u32 }
                 else { SYNC_ALL_SHADING };
    let reader = shader | if compute { 0 } else { SYNC_DRAW };
    let writer = shader | SYNC_COPY | D3D12_BARRIER_SYNC_CLEAR_UNORDERED_ACCESS_VIEW.0 as u32;
    let writing = ACCESS_UNORDERED_ACCESS | ACCESS_COPY_DEST;
    let reading = D3D12_BARRIER_ACCESS_CONSTANT_BUFFER.0 as u32 | ACCESS_SHADER_RESOURCE;
    let mut batch = [Buffer { sync: [0;2], access: [0;2], resource: std::ptr::null_mut(),
                             offset: 0, size: u64::MAX }; 2];
    let mut n = 0;
    let mut add = |resource, stage, access, copy| {
        let b = &mut batch[n];
        b.resource = resource;
        b.sync = [stage, SYNC_COPY];
        b.access = [access, copy];
        if matches!(step, SnapshotStep::After) {
            b.sync.swap(0,1);
            b.access.swap(0,1);
        }
        n += 1;
    };
    if !matches!(step, SnapshotStep::Before { reused: false }) {
        add(dst, reader, reading, ACCESS_COPY_DEST);
    }
    if let Some(buffer) = src {
        add(buffer, writer, writing, ACCESS_COPY_SOURCE);
    }
    (batch,n)
}

type CopySpan<'a> = (&'a ID3D12Resource, u64, u64);
fn snapshot_fence(list: &ID3D12GraphicsCommandList7, compute: bool, source: Option<CopySpan<'_>>,
                  dest: CopySpan<'_>, step: SnapshotStep) {
    // Copy regions can be smaller than a resource. D3D12 buffer barriers
    // must cover the entire resource, even when the copy uses only 4 bytes.
    debug_assert!(dest.2 > 0 && dest.1.checked_add(dest.2).is_some());
    debug_assert!(source.is_none_or(|(buffer,off,len)| len > 0 && len <= dest.2 &&
        off.checked_add(len).is_some() && buffer.as_raw() != dest.0.as_raw()));
    let (batch,n) = snapshot_plan(compute,source.map(|s| s.0.as_raw()),dest.0.as_raw(),step);
    if n == 0 { return; }
    let group = D3D12_BARRIER_GROUP {
        Type: D3D12_BARRIER_TYPE_BUFFER,
        NumBarriers: n as u32,
        Anonymous: D3D12_BARRIER_GROUP_0 { pBufferBarriers: batch.as_ptr().cast() },
    };
    // SAFETY: the caller supplies an open list. Both resources and the
    // repr(C) Buffer array stay live through this recording call.
    unsafe { list.Barrier(&[group]) };
}
pub(crate) fn snapshot_before(list: &ID3D12GraphicsCommandList7, compute: bool,
    source: Option<CopySpan<'_>>, dest: &ID3D12Resource, offset: u64, size: u64, reused: bool) {
    snapshot_fence(list,compute,source,(dest,offset,size),SnapshotStep::Before { reused });
}
pub(crate) fn snapshot_after(list: &ID3D12GraphicsCommandList7, compute: bool,
    source: Option<CopySpan<'_>>, dest: &ID3D12Resource, offset: u64, size: u64) {
    snapshot_fence(list,compute,source,(dest,offset,size),SnapshotStep::After);
}

#[cfg(test)]
mod snapshot_cases {
    use super::*;
    #[test]
    fn dependency_matrix() {
        let mut storage=[0u8;2];
        let src=storage.as_mut_ptr().cast();
        let dst=storage[1..].as_mut_ptr().cast();
        for compute in [false,true] {
            for reused in [false,true] {
                for source in [None,Some(src)] {
                    let (pre,a)=snapshot_plan(compute,source,dst,SnapshotStep::Before { reused });
                    let (post,b)=snapshot_plan(compute,source,dst,SnapshotStep::After);
                    assert_eq!(a, reused as usize + source.is_some() as usize);
                    assert_eq!(b, 1 + source.is_some() as usize);
                    assert_eq!(post[0].resource,dst);
                    assert_eq!(post[0].sync,[SYNC_COPY,if compute { 0x180 } else { 0x1002 }]);
                    assert_eq!(post[0].access,[ACCESS_COPY_DEST,0x82]);
                    if source.is_some() {
                        assert_eq!(post[1].resource,src);
                        assert_eq!(post[1].sync,[SYNC_COPY,if compute {0x8380} else {0x9200}]);
                        assert_eq!(post[1].access,[ACCESS_COPY_SOURCE,0x410]);
                    }
                    for p in &pre[..a] {
                        let q=post[..b].iter().find(|q| q.resource == p.resource).unwrap();
                        assert_eq!(p.sync,[q.sync[1],q.sync[0]]);
                        assert_eq!(p.access,[q.access[1],q.access[0]]);
                    }
                    for p in pre[..a].iter().chain(&post[..b]) {
                        assert_eq!((p.offset,p.size),(0,u64::MAX));
                    }
                }
            }
        }
    }
}
