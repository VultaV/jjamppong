//! Standalone checks using real Win32 events and the staged wait loop.
//! No adapter, queue or game is opened. Only device removal and failure reporting are simulated.
use std::cell::Cell;
use std::time::{Duration,Instant};
use windows::Win32::Foundation::{CloseHandle,HANDLE};
use windows::Win32::System::Threading::{CreateEventW,SetEvent};

#[path="../bench-lmb-relay/crates/larp-gpu/src/host/cardwait.rs"]
mod cardwait;

struct Host { device: FakeDevice }
struct FakeDevice;
thread_local!(static REMOVED: Cell<bool> = const { Cell::new(false) });
impl FakeDevice {
    #[allow(non_snake_case)]
    unsafe fn GetDeviceRemovedReason(&self) -> Result<(),()> {
        if REMOVED.get() { Err(()) } else { Ok(()) }
    }
}
fn host()->Option<Host>{Some(Host{device:FakeDevice})}
fn started()->u64{3505}
fn finished()->u64{3500}
thread_local!(static TIMED: Cell<bool> = const {Cell::new(false)});
fn fail(text:std::fmt::Arguments)->!{
    if !REMOVED.get(){assert!(TIMED.get(),"timeout callback was missed");}
    panic!("{text}")
}
mod stall { pub fn say(text:&str){assert!(text.contains("3505, finished 3500"));} }

struct Event(HANDLE);
impl Event {
    fn new(ready:bool)->Self{Self(unsafe{CreateEventW(None,false,ready,None)}.unwrap())}
}
impl Drop for Event {fn drop(&mut self){unsafe { CloseHandle(self.0) }.unwrap();}}

#[test]
fn fast_completion() {
    let e=Event::new(true);
    cardwait::wait(e.0,"fast",|| panic!("slow callback"));
    unsafe{SetEvent(e.0)}.unwrap();
    cardwait::observed_wait(e.0,"fast",|| panic!("slow callback"),|| panic!("timeout callback"));
}
#[test]
fn slow_callback_signals_real_event_once() {
    let e=Event::new(false);
    let t=Instant::now();
    cardwait::observed_wait(e.0,"slow",|| {
        assert!(t.elapsed()>=Duration::from_secs(5));
        unsafe {SetEvent(e.0)}.unwrap();
    },|| panic!("timeout callback"));
    assert!(t.elapsed()>=Duration::from_secs(5));
}
#[test]
#[should_panic(expected="host GPU device removed while waiting for removed")]
fn removal_before_slow_or_expiry() {
    let e=Event::new(false);
    REMOVED.set(true);
    cardwait::observed_wait(e.0,"removed",|| panic!("slow callback"),|| panic!("timeout callback"));
}
#[test]
#[should_panic(expected="card wait for mock exceeded LARP_CARD_WAIT_BOUND_S after 30 s, submissions started 3505, finished 3500")]
fn unchanged_timeout_and_callback_order() {
    assert!(std::env::var_os("LARP_CARD_WAIT_BOUND_S").is_none());
    let e=Event::new(false);
    let t=Instant::now();
    let count=Cell::new(0);
    cardwait::observed_wait(e.0,"mock",||{
        assert!(t.elapsed()>=Duration::from_secs(5));
        assert_eq!(count.replace(1),0);
    },||{
        assert!(t.elapsed()>=Duration::from_secs(30));
        assert_eq!(count.replace(2),1);
        TIMED.set(true);
    });
}
