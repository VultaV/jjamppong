// Separate A/B build only. No launcher, config, or filesystem changes.
// LMB 42e1644, crates/larp-hle/src/settings.rs:196, 335, 1408, 1437, 1536.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const flightSettings='b05143037d1e39d38393fd881aa457018e4a75b48fbd817be3e193f1635e6ede';
const helpers=`
// This A/B build limits only local RT shadows. The original title grade
// is the ceiling unless the pool was created at Low, even by an override.
// Both callers hold STATE. Each installation's first apply replaces the
// ceiling before queued changes may read it. The setting is Kind::I32.
const JJAM_LOCAL_KEY: &str = "rt_local_shadows";
static JJAM_LOCAL_LIMIT: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(0);

fn jjam_local_boot_limit(title: f64, requested: Option<f64>) -> f64 {
    if requested.unwrap_or(title) == 0.0 { 0.0 } else { title }
}

fn jjam_local_value(current: f64, requested: Option<f64>, limit: f64) -> Option<f64> {
    match requested {
        Some(v) => Some(v.min(limit)),
        None if current > limit => Some(limit),
        None => None,
    }
}

#[test]
fn jjam_local_pool_and_title_are_distinct_limits() {
    for (title, request, expected, ceiling) in [
        (0.0, Some(2.0), Some(0.0), 0.0),
        (2.0, Some(2.0), Some(2.0), 2.0),
        (2.0, Some(3.0), Some(2.0), 2.0),
        (2.0, Some(1.0), Some(1.0), 2.0),
        (2.0, Some(0.0), Some(0.0), 0.0),
        (0.0, None, None, 0.0),
        (2.0, None, None, 2.0),
    ] {
        let limit = jjam_local_boot_limit(title, request);
        assert_eq!(limit, ceiling);
        assert_eq!(jjam_local_value(title, request, limit), expected);
        assert_eq!(jjam_local_value(3.0, None, limit), Some(ceiling));
        assert_eq!(jjam_local_value(0.0, Some(3.0), limit), Some(ceiling));
    }
}
`;

const apply=`        let requested = o.written();
        let effective = if o.def.key == JJAM_LOCAL_KEY {
            let limit = if first {
                let cap = jjam_local_boot_limit(was, requested);
                JJAM_LOCAL_LIMIT.store(cap as i32, Ordering::Relaxed);
                println!("Jjamppong local RT cap startup title={} requested={} actual={} ceiling={}",
                    o.number(was), requested.map_or_else(|| "default".to_owned(), |v| o.number(v)),
                    o.number(requested.unwrap_or(was).min(cap)), o.number(cap));
                cap
            } else {
                f64::from(JJAM_LOCAL_LIMIT.load(Ordering::Relaxed))
            };
            jjam_local_value(was, requested, limit)
        } else {
            requested
        };
        match effective {`;

const pending=`        // Keep an early F10 change pending until we know the pool size.
        if !s.applied && o.def.key == JJAM_LOCAL_KEY && o.queued.is_some() {
            local_waiting = true;
            continue;
        }
`;

const live=`            let v = if o.def.key == JJAM_LOCAL_KEY {
                // Reset-to-title is a request too. Limit it before manager.set().
                let limit = f64::from(JJAM_LOCAL_LIMIT.load(Ordering::Relaxed));
                let applied = v.min(limit);
                println!("Jjamppong local RT cap F10 requested={} actual={} ceiling={}",
                    o.number(v), o.number(applied), o.number(limit));
                applied
            } else {
                v
            };
`;

export function localCap(source){
    assert.equal(typeof source,'string','expected UTF-8 settings.rs text');
    assert.equal(createHash('sha256').update(source).digest('hex'),flightSettings,
        'expected unmodified bench-lmb-flight settings.rs');
    function replaceOnce(anchor,change){
        const start=source.indexOf(anchor);
        assert(start>=0&&start===source.lastIndexOf(anchor),'missing or ambiguous settings anchor '+anchor);
        source=source.replace(anchor,()=>change);
    }
    const queued='static QUEUED: AtomicBool = AtomicBool::new(false);\n';
    replaceOnce(queued,queued+helpers);
    replaceOnce('        match o.written() {',apply);
    const scale='    let mut recalc_draw_scale = false;\n';
    replaceOnce(scale,scale+'    let mut local_waiting = false;\n');
    const take='        let Some(pick) = o.queued.take() else {';
    replaceOnce(take,pending+take);
    const write='            // SAFETY: our copy, BLOCK_SIZE bytes.\n            unsafe { put(block, o.def.target, v) };';
    replaceOnce(write,live+write);
    replaceOnce('    QUEUED.store(false, Ordering::Release);','    QUEUED.store(local_waiting, Ordering::Release);');
    return source;
}
