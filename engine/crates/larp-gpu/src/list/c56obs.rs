// Observation only. No command or barrier may be suppressed by this module.
// A stamp describes a successful direct, distinct-buffer copy's closing wait.
// Its integer identity is compared only within the same translated stream.
use std::cell::Cell;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) struct Stamp(u64, u64);
#[derive(Clone, Copy, Default)]
struct Pending {
    active: bool,
    previous: Option<Stamp>,
    done: Option<Stamp>,
}
thread_local! {
    static CURRENT: Cell<Pending> = const { Cell::new(Pending{active:false,previous:None,done:None}) };
}
static CALLS: AtomicU64 = AtomicU64::new(0);
static OWNED: AtomicU64 = AtomicU64::new(0);
static INDIRECT: AtomicU64 = AtomicU64::new(0);
static COMPUTE: AtomicU64 = AtomicU64::new(0);
// Disjoint counts. Exactly one increment per direct distinct-buffer copy.
static OTHER: AtomicU64 = AtomicU64::new(0);
static FIRST: AtomicU64 = AtomicU64::new(0);
static BROKEN: AtomicU64 = AtomicU64::new(0);
static CANDIDATE: AtomicU64 = AtomicU64::new(0);
static SENT: AtomicU64 = AtomicU64::new(0);
static HEAD: AtomicU64 = AtomicU64::new(0);
static LINKS: AtomicU64 = AtomicU64::new(0);
static POTENTIAL: AtomicU64 = AtomicU64::new(0);

pub(crate) fn submitted(list:&crate::host::HostList) {
    SENT.fetch_add(1,Relaxed);
    let n=list.c56_direct.load(Relaxed);
    if n==0 { return; }
    let pairs=list.c56_pairs.load(Relaxed);
    HEAD.fetch_add(1,Relaxed);
    LINKS.fetch_add(pairs,Relaxed);
    POTENTIAL.fetch_add(n.saturating_sub(1+pairs),Relaxed);
}

pub(super) fn plain(prior: Option<Stamp>, f: impl FnOnce()->bool) -> (bool,Option<Stamp>) {
    let outer=CURRENT.replace(Pending {active:true,previous:prior,done:None});
    let ok=f();
    let inside=CURRENT.replace(outer);
    (ok,if ok {inside.done} else {None})
}

pub(super) fn calls(n:u64){CALLS.fetch_add(n,Relaxed);}
pub(super) fn attempt(){OWNED.fetch_add(1,Relaxed);}

fn classify(p:Pending,before:Stamp,clean:bool) -> &'static AtomicU64 {
    if !p.active { &OTHER }
    else if p.previous.is_none() { &FIRST }
    else if p.previous!=Some(before) || !clean { &BROKEN }
    else { &CANDIDATE }
}

pub(super) fn complete(list:&crate::host::HostList, same:bool, before:u64, was_pending:bool) {
    if same { INDIRECT.fetch_add(1,Relaxed); return; }
    if list.compute { COMPUTE.fetch_add(1,Relaxed); return; }
    let identity=list.id();
    let mut p=CURRENT.get();
    let clean=!was_pending && !list.c56_pending();
    let class=classify(p,Stamp(identity,before),clean);
    class.fetch_add(1,Relaxed);
    list.c56_direct.fetch_add(1,Relaxed);
    if std::ptr::eq(class,&CANDIDATE){list.c56_pairs.fetch_add(1,Relaxed);}
    if p.active {
        p.done=Some(Stamp(identity,list.indirect_epoch()));
        CURRENT.set(p);
    }
}
pub(crate) fn report(reset:bool) {
    let [calls,attempts,scratch,compute,outside,first,broken,eligible]=
      [&CALLS,&OWNED,&INDIRECT,&COMPUTE,&OTHER,&FIRST,&BROKEN,&CANDIDATE].map(|x|x.swap(0,Relaxed));
    let [submitted,heads,links,other]=[&SENT,&HEAD,&LINKS,&POTENTIAL].map(|x|x.swap(0,Relaxed));
    tracing::info!(through=crate::queue::presented(),reset,calls,attempts,scratch,compute,outside,
      first,broken,eligible,submitted,heads,links,other,"Jjamppong C56 recorded v1");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn c56_classifies_only_matching_recording_and_epoch() {
        let a=Stamp(1,10);
        let p=Pending{active:true,previous:Some(a),done:None};
        assert!(std::ptr::eq(classify(p,a,true),&CANDIDATE));
        for stamp in [Stamp(2,10),Stamp(1,11)] {
            assert!(std::ptr::eq(classify(p,stamp,true),&BROKEN));
        }
        assert!(std::ptr::eq(classify(p,a,false),&BROKEN));
        assert!(std::ptr::eq(classify(Pending{previous:None,..p},a,true),&FIRST));
        assert!(std::ptr::eq(classify(Pending::default(),a,true),&OTHER));
    }
    #[test]
    fn c56_intervening_or_skipped_op_cannot_reuse_previous() {
        assert!(plain(Some(Stamp(5,6)),||true).1.is_none());
        assert!(plain(None,||{
            CURRENT.set(Pending{done:Some(Stamp(4,0)),..CURRENT.get()});
            false
        }).1.is_none());
        assert!(!CURRENT.get().active);
    }
}
