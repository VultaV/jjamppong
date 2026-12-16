//! Fixed-size per-queue history for the frame loader. Only the normal host
//! submission owner publishes. Readers never need the submission lock.
use super::Host;
use std::sync::atomic::{AtomicBool, AtomicU64 as A, Ordering::{Relaxed,Acquire,Release},fence};
const LEN:usize=128;
const N:usize=12;
struct Slot { serial:A, fields:[A;N] }
impl Slot {
    const fn new()->Self{Self{serial:A::new(0),fields:[const{A::new(0)};N]}}
    fn publish(&self, id:u64, fields:[u64;N]) {
        self.serial.store(0, Relaxed);
        fence(Release);
        for (d,s) in self.fields.iter().zip(fields){d.store(s,Relaxed);}
        self.serial.store(id,Release);
    }
    fn read(&self,id:u64)->Option<[u64;N]> {
        if id==0 || self.serial.load(Acquire)!=id{return None;}
        let data=std::array::from_fn(|i| self.fields[i].load(Relaxed));
        fence(Acquire);
        (self.serial.load(Relaxed)==id).then_some(data)
    }
}
static RING:[[Slot;LEN];2]=[const{[const{Slot::new()};LEN]};2];
static COPY:[A;2]=[const{A::new(0)};2];
static OTHER:[A;2]=[const{A::new(0)};2];
static BOOT:AtomicBool=AtomicBool::new(false);

pub(super) fn copy(q:usize,value:u64){ COPY[q].store(value,Release); }
pub(super) fn other(q:usize,value:u64){ OTHER[q].store(value,Release); }

// A tail is the submission's final mark (also when the tail is empty).
pub(super) const TAIL:u64=1;
pub(super) const INTERMEDIATE:u64=2;
pub(super) const EMPTY:u64=3;
pub(super) const SYNC:u64=4;
pub(super) const UPLOAD:u64=5;
pub(super) const READBACK:u64=6;

#[derive(Copy,Clone)]
pub(super) struct Info {
    pub kind:u64, pub lists:usize, pub runs:usize, pub ordinal:u64,
}
pub(super) fn note(host:&Host,q:usize,value:u64,info:Info) {
    let [enqueued,waits,pending]=crate::residency::page40_snapshot(&host.queues[q]);
    let row=[crate::frame::current(),super::started(),super::finished(),info.kind,
       info.lists as u64,info.runs as u64,info.ordinal,COPY[q].load(Acquire),OTHER[q].load(Acquire),enqueued,waits,pending];
    RING[q][value as usize % LEN].publish(value,row);
}

fn span(target:u64,last:u64)->std::ops::RangeInclusive<u64>{
    target.saturating_sub(6).max(1)..=target.saturating_add(6).min(last)
}

pub(super) fn slow(host:&Host,q:usize,target:u64,why:&str) {
    let last=host.signalled[q].load(Acquire);
    let mut missing=0u64;
    for id in span(target,last) {
        if let Some([frame,started,finished,kind,lists,runs,ordinal,copy,other,enqueued,waits,pending])=
                RING[q][id as usize%LEN].read(id){
            tracing::info!("Jjamppong flight v1 why={why} q={q} target={target} id={id} frame={frame} started={started} finished={finished} kind={kind} lists={lists} runs={runs} ordinal={ordinal} copy={copy} other={other} enqueued={enqueued} waits={waits} pending={pending}");
        }else{missing+=1;}
    }
    tracing::info!("Jjamppong flight end v1 why={why} q={q} target={target} last={last} missing={missing}");
    crate::residency::page40_slow(&host.queues[q],target);
}

pub(super) fn boot(){
    if BOOT.load(Relaxed){return;}
    if let Some(h)=super::host() {
        let q=crate::queues::GRAPHICS;
        if h.signalled[q].load(Acquire)>=3551 && !BOOT.swap(true,Relaxed) {
            slow(h,q,3545,"boot");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn flight40_rejects_empty_and_reused_slots(){
        let s=Slot::new();
        assert_eq!(s.read(0),None);assert_eq!(s.read(7),None);
        s.publish(7,[3;N]); assert_eq!(s.read(7),Some([3;N]));
        s.publish(135,[9;N]);assert_eq!(s.read(7),None);assert_eq!(s.read(135),Some([9;N]));
    }
    #[test]
    fn flight40_samples_boundaries(){
        assert_eq!(span(3545,3549),3539..=3549);
        assert_eq!(span(3545,5000),3539..=3551);
        assert_eq!(span(2,6),1..=6);
        assert_eq!(span(u64::MAX,u64::MAX).count(),7);
    }
    #[test]
    fn flight40_consistent_with_reader(){
        let slot=Slot::new();
        std::thread::scope(|scope|{
            scope.spawn(||{
                for id in 1..=50000{slot.publish(id,[id;N]);}
            });
            for _ in 0..50000 {
                let id=slot.serial.load(Acquire);
                if let Some(row)=slot.read(id){assert_eq!(row,[id;N]);}
            }
        });
        assert_eq!(slot.read(50000),Some([50000;N]));
    }
}
