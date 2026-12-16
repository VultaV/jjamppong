import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {page} from './lmb-mask-view.mjs';
import {history} from './lmb-mask-history.mjs';

test('all 132 complete GPU intervals and the historical FPS range stay independently visible',()=>{
 const {rows,stock,candidateIntervalUs}=history();
 assert.equal(rows.reduce((s,r)=>s+r.reports,0),132);
 assert.deepEqual(stock.allIntervalsUs,[225.756,253.778]);
 assert.deepEqual(candidateIntervalUs,[184.745,203.438]);
 assert.equal(new Set(rows.slice(0,-1).map(r=>r.prefix)).size,1);
 assert.notEqual(rows.at(-1).prefix,rows[0].prefix);
 for(const k of ['fps','low'])assert(rows.at(-1)[k]>stock[k][0]&&rows.at(-1)[k]<stock[k][1]);
 const dir=join(base,'reports/vram/lmb-mask'),html=page();
 assert.equal(read(join(dir,'history.html')).toString(),html);
 assert.equal((html.match(/class="range"/g)||[]).length,12);
 assert(html.includes('19.9%')&&html.includes('29차 기준과 37차 수정본만 보기'));
 for(const [,rel] of html.matchAll(/href="([^"]+)"/g))assert(read(join(dir,rel)).length>0);
});
