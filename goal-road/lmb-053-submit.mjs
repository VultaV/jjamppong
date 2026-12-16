// Research only. Based on LMB 1d8f7e7, dstorage.rs:1313-1334 (GPL-3.0).
// Transform the copy of the trial-42 module in memory. No writes, env edits or launches.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const base = 'daf9cbfab70ed82247031ad012baef3ead5d2361048bb57733e63885d10f5c13';
export function lmb053Submit(source) {
  assert.equal(createHash('sha256').update(source).digest('hex'), base, 'requires the original trial-42 dstorage.rs');
  function replaceOnce(a,b) {
    assert.equal(source.split(a).length,2,a);
    source=source.replace(a,()=>b);
  }
  const submit='extern "system" fn submit(this: QueueRef) {';
  replaceOnce(submit, [
    '// Keep flush, status completion and clock accounting on every Submit.',
    '// Unlike LMB, retain a wake for missing lanes or outstanding staging starvation.',
    'fn jjam_submit_batch(lanes: &mut Lanes, id: u64, skip: bool) -> bool {',
    '    let pending = lanes.lanes.get(&id).map(|lane| lane.unsubmitted.len());',
    '    let wake = !skip || lanes.starved || pending != Some(0);',
    '    tracing::trace!(commands = pending.unwrap_or(0), wake, "dstorage: submit");',
    '    lanes.submit(id);',
    '    wake',
    '}',
    '',
    'fn jjam_skip_empty(raw: Option<&str>) -> bool {',
    '    raw == Some("1")',
    '}',
    '',
    submit].join('\n'));
  replaceOnce([
    '    let mut lanes = scheduler.lock();',
    '    let pending = lanes.lanes.get(&id).map_or(0, |l| l.unsubmitted.len());',
    '    tracing::trace!(commands = pending, "dstorage: submit");',
    '    lanes.submit(id);',
    '    // Workers recheck the lane predicate under this lock. Release it first',
    '    // so a woken worker can start a read without contending with Submit.',
    '    drop(lanes);',
    '    scheduler.work.notify_all();'].join('\n'),[
    '    static SKIP: OnceLock<bool> = OnceLock::new();',
    '    let skip = *SKIP.get_or_init(|| {',
    '        let on = jjam_skip_empty(std::env::var("JJAM_LMB_SKIP_EMPTY_WAKE").ok().as_deref());',
    '        tracing::info!(on, "dstorage: trial 053 skip empty wake");',
    '        on',
    '    });',
    '    let mut lanes = scheduler.lock();',
    '    let wake = jjam_submit_batch(&mut lanes, id, skip);',
    '    drop(lanes);',
    '    if wake {',
    '        scheduler.work.notify_all();',
    '    }'].join('\n'));
  const anchor='    #[test]\n    fn submit_reuses_the_lane_allocation_without_reordering_reads() {';
  replaceOnce(anchor,[
    '    #[test]',
    '    fn jjam053_opt_in_only() {',
    '        for value in [None, Some(""), Some("0"), Some("true"), Some(" 1")] {',
    '            assert!(!jjam_skip_empty(value));',
    '        }',
    '        assert!(jjam_skip_empty(Some("1")));',
    '    }',
    '',
    '    #[test]',
    '    fn jjam053_empty_submit_keeps_clocks_and_starvation_wake() {',
    '        for (class, priority) in (-1..=2).enumerate() {',
    '            let mut lanes = test_lanes(STAGING);',
    '            lanes.lanes.insert(1, Lane::new(priority, 8));',
    '            assert_eq!(lanes.lanes[&1].class, class);',
    '            lanes.now = 11;',
    '            lanes.lane_now[class] = 17;',
    '            assert!(!jjam_submit_batch(&mut lanes, 1, true));',
    '            assert_eq!((lanes.clock[class], lanes.lanes[&1].clock), (11, 17));',
    '            assert!(jjam_submit_batch(&mut lanes, 1, false));',
    '            assert!(jjam_submit_batch(&mut lanes, 2, true));',
    '            lanes.starved = true;',
    '            assert!(jjam_submit_batch(&mut lanes, 1, true));',
    '            assert!(lanes.starved);',
    '        }',
    '    }',
    '',
    '    #[test]',
    '    fn jjam053_idle_batches_keep_read_order_and_wake_for_work() {',
    '        for skip in [false, true] {',
    '            let mut lanes = test_lanes(STAGING);',
    '            lanes.lanes.insert(1, Lane::new(0, 8));',
    '            for tag in 0..6 {',
    '                let request = Request { tag, ..test_req(1, 0) };',
    '                lanes.lanes.get_mut(&1).unwrap().unsubmitted.push(Command::Read(QueuedRequest::new(request), None));',
    '                assert!(jjam_submit_batch(&mut lanes, 1, skip));',
    '                assert_eq!(jjam_submit_batch(&mut lanes, 1, skip), !skip);',
    '            }',
    '            for seq in 0..6 {',
    '                let job = lanes.start().unwrap();',
    '                assert_eq!((job.seq, job.request.tag), (seq, seq));',
    '                lanes.finish(&job, Ok(()));',
    '            }',
    '            assert!(lanes.start().is_none());',
    '        }',
    '    }',
    '',
    anchor].join('\n'));
  return source;
}
