// Run from any directory with Node 24. Reads archived runs only. JSON goes to stdout.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { report } from './lmb-report.mjs'

const logRoot = join(import.meta.dirname, '..', 'play-lmb', 'logs')
const pads = [6, 7, 8, 9, 10, 11, 12]

function runtime(text) {
  const flags = {}
  for (const [, name, on] of text.matchAll(/^\S+Z\s+INFO larp_gpu::perf_flags: .*?\((LARP_\w+)\) on=(true|false)\r?$/gm)) {
    const value = on === 'true'
    if (Object.hasOwn(flags, name)) assert.equal(flags[name], value, name)
    flags[name] = value
  }
  const cache = /inflate_cache: dstorage: decoded zlib working set mb=(\d+)/.exec(text)
  const build = /build="VODKA-BUILD-ID:([^;"]+)/.exec(text)
  return { build: build?.[1] ?? null, flags, inflateCacheMiB: cache ? Number(cache[1]) : null }
}

function readRun(root, folder, pad) {
  const sources = {}
  function read(file) {
    const bytes = readFileSync(join(root, folder, file))
    sources[file] = { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
    return bytes
  }
  const { mode, profile, cap, scale, output, rt, fg, aliasShape, aliasRefresh, sha256 } = JSON.parse(read('request.json'))
  const exit = JSON.parse(read('exit.json'))
  assert(Number.isFinite(Date.parse(exit.at)) && Number.isInteger(exit.code), folder)
  const bytes = read('play.log.err')
  const r = report(bytes)
  // Reject an unfinished last line instead of labeling a prefix hash as the original.
  assert.equal(r.sha256, sources['play.log.err'].sha256, folder)
  const text = bytes.toString('utf8')
  const lastLogUtc = [...text.matchAll(/^(\d{4}-\d\d-\d\dT[\d:.]+Z)\s+/gm)].at(-1)?.[1]
  const error = /^(\S+Z)\s+ERROR larp_gpu::host: (host GPU device removed[^;\r\n]*(?:; page fault at GPU address [^;\r\n]+; allocations it lies in: [^;\r\n]+; recently freed allocations it lay in: [^;\r\n]+)?)/m.exec(text)
  const budget = r.budgets.at(-1)
  const discard = r.discard.at(-1)
  assert(budget && discard && Number.isFinite(Date.parse(lastLogUtc)), folder)
  const ageMs = sample => Date.parse(lastLogUtc) - Date.parse(sample.utc)
  assert(ageMs(budget) >= 0 && ageMs(discard) >= 0, folder)
  return {
    pad, folder, sources,
    requested: { mode, profile, cap, scale, output, rt, fg, aliasShape, aliasRefresh, exeSha256: sha256 },
    observed: runtime(text),
    renderReadyUtc: r.renderReady?.at ?? null, lastLogUtc, exit,
    deviceRemoved: error ? { utc: error[1], message: error[2] } : null,
    budget: { snapshots: r.budgets.length, missed: r.missed, ageAtLogEndMs: ageMs(budget), ...budget },
    discard: { snapshots: r.discard.length, ageAtLogEndMs: ageMs(discard), ...discard }
  }
}

export function compare(root = logRoot) {
  const dirs = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory())
  const runs = pads.map(pad => {
    const found = dirs.filter(d => d.name.endsWith('-lmb-pad-' + pad))
    assert.equal(found.length, 1, 'Expected exactly one archived run for pad-' + pad)
    return readRun(root, found[0].name, pad)
  })
  return {
    schema: 1,
    summary: {
      exitedZero: runs.filter(r => r.exit.code === 0).map(r => r.pad),
      deviceRemoved: runs.filter(r => r.deviceRemoved).map(r => r.pad),
      budgetExceeded: runs.filter(r => r.budget.over > 0).map(r => r.pad),
      wouldTrim: runs.filter(r => r.budget.would_trim > 0).map(r => r.pad),
      confirmedOnAll: Object.keys(runs[0].observed.flags).filter(k => runs.every(r => r.observed.flags[k] === true))
    },
    notes: [
      '각 실행에서 마지막으로 기록한 누적 표본을 사용했다. ageAtLogEndMs는 마지막 로그 시각까지의 미관측 시간이다.',
      '예산 수치는 바이트 단위다. would_trim은 가상 판정 횟수이며 메모리 해제를 뜻하지 않는다.',
      'DISCARD 총계는 whole, single, ranged의 합이다. 나머지 분류는 서로 겹칠 수 있다. 실제 GPU 쓰기나 특정 효과를 입증하지 않는다.',
      'requested는 실행 요청값이다. observed.flags에는 로그에 명시된 값만 담았다. 누락된 옵션은 상태를 알 수 없다.'
    ],
    discardColumns: ['layout', 'whole', 'single', 'ranged', 'uavOnly', 'rtv', 'depthUav', 'multiMip'],
    runs
  }
}

if (import.meta.main) {
  assert.equal(process.argv.length, 2)
  console.log(JSON.stringify(compare(), null, 2))
}
