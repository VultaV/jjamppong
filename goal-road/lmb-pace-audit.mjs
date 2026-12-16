// Read-only trace audit. The replay consumes observed sizes, not measured expiry times.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {decodeTiles} from './pilot-tile-log.mjs'

const root = join(import.meta.dirname, '..')
const incident = 'reports/vram/lmb-focus/incident-15.json'
const frame = 1902
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const key = e => [e.generation, e.slot, e.offset, e.bytes].join('/')
const unmap = new Set(['idleNull', 'earlyNull', 'deadNull'])
const extent = ns => ns.length ? [Math.min(...ns), Math.max(...ns)] : null
const sum = events => events.reduce((n,e) => n + e.bytes, 0)

function load() {
  const {mixed} = JSON.parse(readFileSync(join(root, incident)))
  assert.equal(mixed.id, 'lmb-pad-15')
  const paths = Object.keys(mixed.hashes).filter(path =>
    /^play-lmb\/logs\/[\dTZ-]+-4k60-lmb-pad-15\/play\.log\.err$/.test(path))
  assert.equal(paths.length, 1, 'expected exactly one pad-15 error log')
  const file = paths[0]
  const raw = readFileSync(join(root, file))
  const digest = sha256(raw)
  assert.equal(digest, mixed.hashes[file], 'pad-15 play.log.err SHA-256 mismatch')
  const trace = decodeTiles(raw.toString('utf8'))
  assert(trace.available, 'pad-15 journal unavailable')
  return {source:{incident,file,sha256:digest}, trace}
}

// NullSent is a batch marker. Only bind preceding unmap plans from the same
// submission, and only once. A wrapped prefix does not prove a preceding plan.
export function inspect(trace) {
  const {events, wrapped, missed} = trace
  const pending = new Map(), sent = new Map(), returned = new Map()
  const ambiguous = new Set(), released = new Set()
  const delta = [], delay = [], takes = []
  let prefix = Boolean(wrapped), prefixReturns = 0, unknownReturns = 0
  let interrupted = 0, invalidOrder = 0
  for (const e of events) {
    const k = key(e)
    if (e.action === 'release') {
      released.add(e.generation)
    } else if (e.action === 'nullSent') {
      prefix = false
      for (const [id,plan] of pending) {
        if (plan.started === e.started && plan.us <= e.us) sent.set(id,e)
        else interrupted++
      }
      pending.clear()
    } else if (unmap.has(e.action)) {
      prefix = false
      if (pending.has(k) || sent.has(k)) {
        interrupted++
        ambiguous.add(k)
      }
      sent.delete(k)
      returned.delete(k)
      pending.set(k,e)
    } else if (e.action === 'returning') {
      const marker = sent.get(k)
      if (pending.delete(k)) interrupted++
      sent.delete(k)
      const uncertain = ambiguous.delete(k) || released.has(e.generation)
      if (missed || uncertain || !marker) {
        if (prefix && !missed && !uncertain) prefixReturns++
        else unknownReturns++
      } else if (e.us < marker.us || e.started < marker.started) {
        invalidOrder++
        unknownReturns++
      } else {
        delta.push(e.finished - marker.started)
        delay.push(e.us - marker.us)
      }
      returned.set(k,e)
    } else if (e.action === 'take') {
      prefix = false
      const prior = missed || released.has(e.generation) ? null : returned.get(k)
      takes.push({seq:e.seq, key:k, priorReturnSeq:prior?.seq ?? null})
      returned.delete(k)
      ambiguous.delete(k)
      if (pending.delete(k) || sent.delete(k)) interrupted++
    }
  }
  const returns = events.filter(e => e.action === 'returning')
  const releases = events.filter(e => e.action === 'release')
  const pieces = returns.filter(e => e.frame === frame)
  const heaps = releases.filter(e => e.frame === frame)
  return {
    journal:{count:events.length, wrapped, missed, seq:extent(events.map(e => e.seq))},
    counts:Object.fromEntries(Object.entries(Object.groupBy(events,e=>e.action)).map(([k,v])=>[k,v.length])),
    returns:{
      count:returns.length, matched:delta.length, unpairedPrefix:prefixReturns,
      unknown:unknownReturns, interrupted, invalidOrder,
      pendingAtEnd:pending.size, sentWithoutReturn:sent.size,
      finishedMinusSentStarted:extent(delta), negativeDelta:delta.filter(n=>n<0).length,
      nullSentToReturnUs:extent(delay)
    },
    takes,
    burst:{
      frame, returning:pieces.length, bytes:sum(pieces), release:heaps.length, releasedHeapBytes:sum(heaps),
      returnSeq:extent(pieces.map(e=>e.seq)), returnUs:extent(pieces.map(e=>e.us)),
      sizeCounts:Object.fromEntries(Object.entries(Object.groupBy(pieces,e=>e.bytes)).map(([k,v])=>[k,v.length])),
      sizesSha256:sha256(lines(pieces))
    },
    limits:[
      '남은 기록의 시작이 프레임 중간일 수 있다. 앞부분에서 짝을 찾지 못한 반환은 순서를 판정할 수 없다.',
      'NullSent는 일괄 전송 표시다. finished와 started는 CPU가 읽은 제출 번호이며 개별 GPU 접근 완료를 증명하지 않는다.',
      'take는 동일한 세대, 슬롯, 오프셋, 크기의 이전 반환만 대조했다. 부분 중첩이나 누락된 기록의 재사용은 판정하지 않는다.',
      '반환 조각과 힙 해제는 다른 사건이다. 재생에는 반환 순서와 크기만 사용하며 만료 시각과 장치 오류 원인은 알 수 없다.'
    ]
  }
}

const lines = pieces => pieces.map(e => e.bytes + '\n').join('')

export function audit() {
  const {source,trace} = load()
  return {source, ...inspect(trace)}
}

export function sizes() {
  const {trace} = load()
  assert.equal(trace.missed, 0, 'journal has dropped samples')
  // decodeTiles verifies consecutive seq. Do not sort by size or timestamp.
  const pieces = trace.events.filter(e => e.frame === frame && e.action === 'returning')
  assert(pieces.length > 0)
  return lines(pieces)
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  assert(!args.length || (args.length === 1 && args[0] === 'sizes'), 'usage: node lmb-pace-audit.mjs [sizes]')
  process.stdout.write(args.length ? sizes() : JSON.stringify(audit(),null,2) + '\n')
}
