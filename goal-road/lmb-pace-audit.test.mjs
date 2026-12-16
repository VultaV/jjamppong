import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {audit, inspect, sizes} from './lmb-pace-audit.mjs'

test('pad-15 source, journal boundary and observed unmap sequences', () => {
  const a = audit()
  assert.equal(a.source.sha256, '428e259c84bf41f76b1643396a932d0cefa7782860a89403ffcb7dc18cad97ee')
  assert.deepEqual(a.journal, {count:4096, wrapped:20789, missed:0, seq:[20790,24885]})
  assert.deepEqual(a.returns,{
    count:3052, matched:602, unpairedPrefix:2450, unknown:0,
    interrupted:0, invalidOrder:0, pendingAtEnd:0, sentWithoutReturn:0,
    finishedMinusSentStarted:[0,1], negativeDelta:0, nullSentToReturnUs:[1663,17765]
  })
  assert.equal(a.counts.idleNull, 602)
  assert.equal(a.counts.nullSent, 22)
  assert.equal(a.counts.release, 36)
  assert.deepEqual(a.takes.map(t=>[t.seq,t.priorReturnSeq]),
    [[23412,23343],[23413,21366],[23443,21367],[23444,21368],[24085,23689]])
})

test('frame 1902 replay preserves return sequence even with timestamp ties', () => {
  const {burst} = audit()
  assert.equal(burst.frame,1902)
  assert.equal(burst.returning,2450)
  assert.equal(burst.release,33)
  assert.equal(burst.releasedHeapBytes,33*4194304)
  assert.deepEqual(burst.returnSeq,[20790,23272])
  assert.deepEqual(burst.returnUs,[35283068,35293525])
  assert.deepEqual(burst.sizeCounts,{65536:2430,1048576:20})
  const text = sizes()
  assert.match(text,/^(?:(?:65536|1048576)\n){2450}$/)
  assert.equal(text.trimEnd().split('\n').reduce((n,s)=>n+Number(s),0),180224000)
  assert.equal(burst.bytes,180224000)
  assert.equal(createHash('sha256').update(text).digest('hex'),burst.sizesSha256)
  // Independent digest of the raw v1 rows, action 8, in journal order with LF.
  assert.equal(burst.sizesSha256,'c03f8464c6db98f577835371e621065e93ab2f1859a0cb29cf06403fe99bed3c')
})

const event = (action, extra={}) => ({
  action, generation:3, slot:5, offset:0, bytes:65536, started:8, finished:8, ...extra
})
const plan = event('idleNull')
const sent = event('nullSent')
const give = event('returning')
function check(rows, context={}) {
  const events = rows.map((r,i)=>({seq:i+1,us:i+1,frame:1901,...r}))
  return inspect({events, missed:0, wrapped:0, ...context})
}

test('exact identity, one-shot pairing and absence of evidence at the edges', () => {
  const {returns:r} = check([give,plan,sent,give,give,plan],{wrapped:99})
  assert.equal(r.unpairedPrefix,1)
  assert.equal(r.matched,1)
  assert.equal(r.unknown,1)
  assert.equal(r.pendingAtEnd,1)
  for (const changed of [{generation:4},{slot:6},{bytes:1048576},{offset:65536}]) {
    const a = check([plan,sent,{...give,...changed}])
    assert.equal(a.returns.matched,0)
    assert.equal(a.returns.sentWithoutReturn,1)
  }
  const takes = check([give,event('take'),event('take')]).takes
  assert.deepEqual(takes.map(t=>t.priorReturnSeq),[1,null])
})

test('no implicit success for missed markers, reverse order, changed submission or interrupted ownership', () => {
  for (const rows of [[sent,plan,give],[plan,give,sent],[plan,{...sent,started:9},give],
    [plan,sent,event('take'),give],[plan,sent,{...give,us:1}],
    [plan,plan,sent,give],[plan,sent,event('release'),give]]) {
    const a = check(rows)
    assert.equal(a.returns.matched,0)
    assert.equal(a.returns.unknown,1)
    assert.equal(a.returns.finishedMinusSentStarted,null)
  }
  assert.equal(check([plan,sent,give],{missed:1}).returns.matched,0)
  assert.equal(check([give,event('take')],{missed:1}).takes[0].priorReturnSeq,null)
  assert.equal(check([give,event('release'),event('take')]).takes[0].priorReturnSeq,null)
  const suspect = check([plan,sent,{...give,finished:7}])
  assert.equal(suspect.returns.negativeDelta,1)
  assert.deepEqual(suspect.returns.finishedMinusSentStarted,[-1,-1])
})
