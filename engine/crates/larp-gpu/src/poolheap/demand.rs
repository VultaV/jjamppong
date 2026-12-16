//! Experimental per-group backing for an already verified exact layout.
//! The call site retains the original budget, page and creation checks.
//! The table never accepts a wider set of aliases than the original plan.
use super::*;
use std::sync::OnceLock;
use windows::Win32::Graphics::Direct3D12::ID3D12Device;

fn gate(mode: exact::Mode, flag: Option<&str>) -> bool {
    mode == exact::Mode::Placed && flag == Some("1")
}
pub(super) fn enabled() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| {
        gate(
            exact::mode(),
            std::env::var("JJAM_TEXTURE_DEMAND").ok().as_deref(),
        )
    })
}

pub(super) type Creation = (u32, Option<[u32; 5]>);
struct Group {
    creation: OnceLock<Creation>,
    bytes: u64,
    align: u64,
    proof: Arc<exact::Proof>,
    count: usize,
    // Retain across view replacement, until the first registration ends. The
    // resources themselves keep their own strong references via hold().
    backing: OnceLock<Option<ID3D12Heap>>,
}
pub(super) struct Groups(BTreeMap<u64, Group>, HashMap<u64, u64>);
impl Groups {
    pub(super) fn new(plan: &exact::Plan) -> Option<Self> {
        if !plan.worth_placing() || plan.items.len() != plan.proofs.len() {
            return None;
        }
        let mut groups = BTreeMap::new();
        let mut registrations = HashSet::new();
        let mut separate = 0u64;
        for (addr, &(key, serial, bytes, align)) in &plan.items {
            let proof = plan.proofs.get(addr)?;
            if serial == 0
                || !registrations.insert(serial)
                || bytes == 0
                || align != PAGE as u64
                || !bytes.is_multiple_of(align)
                || !key.is_multiple_of(align)
                || key.checked_add(bytes)? > plan.size
            {
                return None;
            }
            separate = separate.checked_add(bytes)?;
            let group = groups.entry(key).or_insert_with(|| Group {
                creation: OnceLock::new(),
                bytes,
                align,
                proof: proof.clone(),
                count: 0,
                backing: OnceLock::new(),
            });
            if bytes != group.bytes || align != group.align || !Arc::ptr_eq(proof, &group.proof) {
                return None;
            }
            group.count += 1;
        }
        if groups.len() != plan.groups || plan.own != separate {
            return None;
        }
        let mut end = 0;
        let mut allocated = 0u64;
        for (&offset, g) in &groups {
            if offset < end || g.count < 2 {
                return None;
            }
            end = offset.checked_add(g.bytes)?;
            allocated = allocated.checked_add(g.bytes)?;
        }
        if allocated > plan.size {
            return None;
        }
        Some(Self(
            groups,
            plan.items
                .values()
                .map(|&(key, serial, _, _)| (serial, key))
                .collect(),
        ))
    }
    // The original proof checks every peer's serial, including the requester.
    // As soon as one registration ends, this proof can never pass again.
    // Remove the owning reference. Each resource holds its own heap separately.
    pub(super) fn retire(&mut self, serial: u64) -> Option<ID3D12Heap> {
        let key = self.1.remove(&serial)?;
        self.0.remove(&key)?.backing.into_inner().flatten()
    }
    pub(super) fn acquire(
        &self,
        device: &ID3D12Device,
        key: u64,
        proof: &Arc<exact::Proof>,
        creation: Creation,
    ) -> Option<ID3D12Heap> {
        let group = self.0.get(&key)?;
        if !Arc::ptr_eq(proof, &group.proof) || *group.creation.get_or_init(|| creation) != creation
        {
            return None;
        }
        group.backing.get_or_init(||{
            if !AliasPolicy::new(None,None,None).fits(crate::cardmem::fresh_figures(),group.bytes){
                tracing::info!("JJAM exact demand group skipped for this reservation, insufficient verified budget");
                return None
            }
            let desc=D3D12_HEAP_DESC{
                SizeInBytes:group.bytes,Alignment:group.align,Flags:D3D12_HEAP_FLAG_NONE,
                Properties:D3D12_HEAP_PROPERTIES{Type:D3D12_HEAP_TYPE_DEFAULT,..Default::default()}
            };
            let mut result:Option<ID3D12Heap>=None;
            // SAFETY: one complete allocation with a legal heap alignment.
            unsafe{device.CreateHeap(&desc,&mut result)}.ok()?;
            let heap=result?;
            crate::hostmem::heap(crate::hostmem::Pool::AliasPool,&heap);
            crate::host::name(&heap,||format!("exact render group bytes={}",group.bytes));
            if alias_pool_high() && let Ok(d)=device.cast::<ID3D12Device1>()
                && let Ok(pageable)=heap.cast::<ID3D12Pageable>() {
                let objects=[Some(pageable)];
                let priorities=[D3D12_RESIDENCY_PRIORITY_HIGH];
                // SAFETY: a single live heap and one matching priority value.
                let _=unsafe{d.SetResidencyPriority(1,objects.as_ptr(),priorities.as_ptr())};
            }
            tracing::info!(bytes=group.bytes,"JJAM exact demand allocated");
            Some(heap)
        }).clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn never_promote_probe_or_off_to_sharing() {
        for mode in [
            exact::Mode::Probe,
            exact::Mode::Invalid,
            exact::Mode::Off,
            exact::Mode::Placed,
        ] {
            for value in [None, Some("1"), Some("0"), Some("on"), Some("1 ")] {
                assert_eq!(
                    gate(mode, value),
                    mode == exact::Mode::Placed && value == Some("1")
                );
            }
        }
    }
}
