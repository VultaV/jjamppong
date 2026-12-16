// Check pipeline construction. This cannot prove a dispatch or a visual result.
import assert from 'node:assert/strict';

const targets = ['2f03a2df10503cef', '9991e29feaa26e3e'];
export function sunPlans(log) {
  const seen = new Map();
  for (const line of log.split(/\r?\n/)) {
    if (!line.includes('Jjamppong sun plan')) continue;
    const m = /^(\S+Z)\s+INFO\s+larp_gpu::pipeline::host: Jjamppong sun plan v1 hash=([0-9a-f]{16}) lean=true promoted=0$/.exec(line);
    assert(m && Number.isFinite(Date.parse(m[1])), 'malformed or promoted sun plan');
    const [, utc, hash] = m;
    assert(targets.includes(hash) && !seen.has(hash), 'unexpected or duplicate sun plan');
    seen.set(hash, utc);
  }
  return {plans: Object.fromEntries(seen), complete: targets.every(h => seen.has(h))};
}
