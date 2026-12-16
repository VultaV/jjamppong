import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {gpuSums} from './lmb-gpu-sums.mjs';
import {cardTimes} from './card-times.mjs';

const file = new URL('../bench-lmb-relay/crates/larp-gpu/src/cardzones.rs',import.meta.url);
const src = readFileSync(file,'utf8').replaceAll('\r\n','\n');
const take = 'SUMS[queue].lock().unwrap_or_else(|e| e.into_inner()).take()';
const header = 'pub(crate) fn report() {';

test('borrow each work map exactly once before gaps are added, with no hot path instrumentation', () => {
  const out = gpuSums(src);
  assert.equal(out.split(header)[0],src.split(header)[0]);
  assert.equal(out.split(take).length,2);
  assert.equal(out.split('jjam_sums::line(').length,2);
  assert(out.indexOf('jjam_sums::line(') < out.indexOf('let mut gap = |s: Sum'));
  for (const op of ['.EndQuery(','.ResolveQueryData(','queue_clock(','FRAMES.swap(','FULL.swap(']) {
    assert.equal(out.split(op).length,src.split(op).length);
  }
  assert(out.includes('std::env::var("LARP_CARD_TIMES").as_deref() == Ok("1")'));
  assert(out.includes('std::env::var("JJAM_GPU_SUMS").as_deref() == Ok("1")'));
  assert.equal(gpuSums(src.replaceAll('\n','\r\n')),out.replaceAll('\n','\r\n'));
});

test('separate target and markers leave old card-times reader intact', () => {
  const out = gpuSums(src);
  assert(out.includes('tracing::info!(target: "larp_gpu::jjam_sums", "{}", line);'));
  const when = '2026-12-15T19:11:12.123456Z  INFO ';
  const primary = when+"larp_gpu::cardzones: the card's time by what ran (LARP_CARD_TIMES), per frame over 2 frames: graphics queue 0.00 ms in 0 kinds, compute queue 0.00 ms in 0 kinds, 0.0 marks not taken (list full); the heaviest as ms a frame (stretches a frame, the longest stretch in ms): ; the draws of all pipelines by their last stage's program (the pixel program where there is one), the heaviest thirty of 0 as ms a frame: ";
  const extra = ['graphics','compute'].map(q=>when+'larp_gpu::jjam_sums: Jjamppong GPU sums v1 queue='+q+' frames=2 hz=10000000 kinds=0 stretches=0 total=0 draw=0 compute=0 fsr=0 layer=0 other=0 min_us=25 draw_tail=0 compute_tail=0 fsr_errors=0 entries=-');
  const original = cardTimes(primary);
  assert.equal(original.status,'ok');
  assert.deepEqual(cardTimes([...extra,primary].join('\n')),original);
});

test('refuse repeated transformation and upstream changes to the report sites', () => {
  assert.throws(()=>gpuSums(gpuSums(src)));
  assert.throws(()=>gpuSums(src.replace(take,'None')));
  assert.throws(()=>gpuSums(src+src));
});
