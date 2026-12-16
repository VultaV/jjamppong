//! Offline CPU-only workload model. Uses the actual renderer's expiry policy.
//! stdin is a sequence of observed return sizes, not observed expiry times.
//! Re-queue them all at the expiry threshold to stress a burst. No GPU work.
#![allow(dead_code)]
use std::collections::VecDeque;
use std::io::{self, BufRead};

const IDLE_US: u64 = 2_000_000;
#[path = "../bench-lmb-pace/crates/larp-gpu/src/vram_idle.rs"]
mod vram_idle;
use vram_idle::{Pace, Token};

fn scenario(name: &str, hz: u64, slack: Option<u64>, level: u32, sizes: &[u64]) {
    let mut queue: VecDeque<Token> = (0..sizes.len()).map(|i| (0, 1, i as u32)).collect();
    let mut normal = VecDeque::new();
    let mut idle: u64 = sizes.iter().sum();
    let mut p = Pace::EMPTY;
    let mut seen = 0;
    let mut peak_bytes = 0;
    let mut frames = 0;
    let mut last_us = 0;
    let mut rows = Vec::new();
    while !queue.is_empty() {
        let t = frames * 1_000_000 / hz;
        let mut bytes = 0;
        let mut count = 0;
        // Multiple submission callbacks in one presentation period.
        for _ in 0..4 {
            let spread = p.begin(frames, slack, level, idle, 0);
            while let Some(((_,_,i),early)) = p.next(&mut normal,&mut queue,IDLE_US+t,spread) {
                assert!(!early);
                assert_eq!(i as usize, seen);
                let size = sizes[seen];
                p.accepted(size);
                seen += 1;
                count += 1;
                bytes += size;
                idle -= size;
                last_us = t;
            }
        }
        peak_bytes = peak_bytes.max(bytes);
        rows.push(format!("[{count},{bytes}]"));
        frames += 1;
        assert!(frames < 128);
    }
    assert_eq!((idle,seen),(0,sizes.len()));
    assert_eq!(p.scheduled, sizes.iter().sum());
    if name == "spread" {
        assert!(p.peak <= 128 && peak_bytes <= 16 << 20 && last_us <= 1_000_000);
    } else {
        assert_eq!(frames, 1);
    }
    println!(r#"{{"policy":"{}","hz":{},"frames":{},"tokens":{},"bytes":{},"peakTokens":{},"peakBytes":{},"lastUs":{},"limitedFrames":{},"batches":[{}]}}"#,
        name,hz,frames,seen,p.scheduled,p.peak,peak_bytes,last_us,p.limited_frames,rows.join(","));
}
fn main(){
    let sizes:Vec<_> = io::stdin().lock().lines().map(|s|s.unwrap().trim().parse::<u64>().unwrap()).collect();
    assert!(sizes.iter().all(|v| matches!(*v, 65536 | 1048576)));
    assert_eq!(sizes.len(),2450);
    assert_eq!(sizes.iter().sum::<u64>(),180224000);
    for hz in [30,60] {
        scenario("spread", hz, Some(1<<30), 0, &sizes);
        scenario("pressure", hz, Some(1<<30), 1, &sizes);
        scenario("unknown", hz, None, 0, &sizes);
        scenario("lowHeadroom", hz, Some(256<<20), 0, &sizes);
    }
}
