// Harden only jobs enrolled in the 44 readiness experiment. A failed
// speculative update has never owned the previous or the next generation.
import assert from 'node:assert/strict';
import {sha} from './shadow-local.mjs';
import {refit44} from './lmb-refit44.mjs';

const helper=`
static REFIT45: [AtomicU64; 6] = [const { AtomicU64::new(0) }; 6];

fn note_post45(job: &Job) {
    if let Some(plan) = job.refit44 {
        REFIT45[3].fetch_add(1, Ordering::Relaxed);
        if plan.denied { REFIT45[4].fetch_add(1, Ordering::Relaxed); }
    }
}

// No MAP mutation for a guarded, unpublished job. The list may contain
// another command for this address, so return exactly one claim.
fn reject45(at: u64, access: &mut ListAccess) {
    access.cancel_write44(at);
    REFIT45[5].fetch_add(1, Ordering::Relaxed);
}

#[test]
fn refit45_rejects_just_one_claim() {
    let list = u64::MAX - 451;
    let dest = u64::MAX - 452;
    let mut access = ListAccess::new(list);
    {
        let mut active = COPY_ACCESS.lock().unwrap_or_else(|e| e.into_inner());
        assert!(!active.contains_key(&dest));
        assert!(access.write(&mut active, dest));
        assert!(access.write(&mut active, dest));
    }
    reject45(dest, &mut access);
    assert_eq!(access.writes, [dest]);
    {
        let active = COPY_ACCESS.lock().unwrap_or_else(|e| e.into_inner());
        assert_eq!(active[&dest].writers.len(), 1);
    }
    drop(access);
    assert!(!COPY_ACCESS.lock().unwrap_or_else(|e| e.into_inner()).contains_key(&dest));
}
`;

export function refit45(original){
 let source=refit44(original);
 assert.equal(sha(source),'2a24042052dd56895d1fde43c3cda711ca84ad6e66a3f15aa7ae05bd85307c67');
 const eol=source.includes('\r\n')?'\r\n':'\n';
 function change(a,b,n=1){
   const parts=source.split(a.replaceAll('\n',eol));
   assert.equal(parts.length,n+1,a);
   source=parts.join(b.replaceAll('\n',eol));
 }
 change('fn refit44_enabled() -> bool {',helper+'\nfn refit44_enabled() -> bool {');
 const report='    tracing::info!(checked, denied, raced, rebuilt, accepted, "Jjamppong RT refit readiness v1");';
 change(report,report+`
    let [emitted, requested, denied_posts, posted, denied_posted, released] =
        std::array::from_fn(|i| REFIT45[i].load(Ordering::Relaxed));
    let n = |i: usize| C[i].load(Ordering::Relaxed);
    let scratch: u64 = (C_SCRATCH_NONE..=C_SCRATCH_UNALIGNED).map(n).sum();
    tracing::info!(emitted, requested, denied_posts, posted, denied_posted, released,
        scratch, no_memory = n(C_NO_MEMORY), larger = n(C_LARGER), unplaced = n(C_UNPLACED),
        "Jjamppong RT refit accounting v1");`);
 const count='                    REFIT44_STATS[0].fetch_add(1, Ordering::Relaxed);';
 change(count,count+`
                    if !job.posts.is_empty() {
                        REFIT45[1].fetch_add(job.posts.len() as u64, Ordering::Relaxed);
                        if plan.denied { REFIT45[2].fetch_add(job.posts.len() as u64, Ordering::Relaxed); }
                    }`);
 change('let preserve = job.refit44.is_some_and(|plan| plan.denied);','let preserve = job.refit44.is_some();');
 change('if j.transforms.is_empty() {\n                return true;\n            }\n            discard(j.dest);',
   'if j.transforms.is_empty() {\n                return true;\n            }\n            if j.refit44.is_none() { discard(j.dest); }');
 change('if j.decodes.is_empty() && j.positions.is_empty() {\n                return true;\n            }\n            discard(j.dest);',
   'if j.decodes.is_empty() && j.positions.is_empty() {\n                return true;\n            }\n            if j.refit44.is_some() { reject45(j.dest, &mut access); } else { discard(j.dest); }');
 change('if !denied { discard_previous(job.dest, previous.as_ref()); }',
   'if job.refit44.is_some() { reject45(job.dest, &mut access); } else { discard_previous(job.dest, previous.as_ref()); }',5);
 const build='            l4.BuildRaytracingAccelerationStructure(desc, info.as_ref().map(std::slice::from_ref));';
 change(build,build+'\n            if jobs[*k].refit44.is_some() { REFIT45[0].fetch_add(1, Ordering::Relaxed); }');
 const slot='                let old = SLOTS.lock().unwrap_or_else(|e| e.into_inner()).insert(dest, (post.clone(), from));';
 change(slot,slot+'\n                note_post45(job);');
 const copy='            unsafe { l.list.CopyBufferRegion(&copy.buffer, copy.offset(dest), &post.resource, offset, 8) };';
 change(copy,copy+'\n            note_post45(job);');
 return source;
}
