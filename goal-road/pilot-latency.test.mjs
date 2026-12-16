import test from 'node:test';
import assert from 'node:assert/strict';
import {entry,wholeReports} from './pilot-latency.mjs';
import {location} from './pilot-review.mjs';
import {read} from './vram-package.mjs';
import {join} from 'node:path';
const text=read(join(location('lmb-pad-9').run,'play.log.err')).toString();
test('entry isolates the fixed pre-wake window and nested CPU waits',()=>{
 const x=entry(text);
 assert.equal(x.kept_preloaded,7748);assert.equal(x.over100,3);
 assert.equal(x.hitches[0].dt_ms,934.9);assert.equal(x.hitches[0].gpu_wait_ms,0);
 assert.equal(x.longestChunks[0].durationMs,421.567);assert.equal(x.longestChunks[0].calls,3);
 for(const s of ['seq=2 ','kept_preloaded=','timeline='])assert.throws(()=>entry(text.replaceAll(s,'bad##')));
});
test('GPU reports must fit inside the specified window',()=>{
 const startUtc='2026-12-15T16:30:41Z',endUtc='2026-12-15T16:31:11Z';
 const c=wholeReports(text,{startUtc,endUtc});
 assert(Date.parse(c.precedingEnd)>Date.parse(startUtc)&&c.precedingEnd<c.firstReportUtc);
 assert(Date.parse(c.lastReportUtc)<Date.parse(endUtc));
 assert.throws(()=>wholeReports(text,{startUtc,endUtc:'2026-12-15T16:30:48Z'}));
});
