import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {decodeTiles} from './pilot-tile-log.mjs';
import {fixture} from './lmb-heap44-probe.mjs';

const trace=decodeTiles(read(join(location('lmb-pad-44').run,'play.log.err')).toString());
test('test fixture identifies returned allocation indices once, without GPU addresses',()=>{
 const text=fixture(trace).toString();
 const rows=text.trimEnd().split('\n');
 assert.equal(rows.length,8972);
 assert(rows.slice(0,6069).every(s=>/^1 (65536|1048576) \d+ \d+$/.test(s)));
 const returned=rows.slice(6069);
 assert(returned.every(s=>/^2 \d+$/.test(s)&&Number(s.slice(2))<6069));
 assert.equal(new Set(returned).size,2903);
});
test('broken or reordered captures cannot produce a hardware fixture',()=>{
 for(const patch of [{wrapped:1},{missed:2},{available:false}])assert.throws(()=>fixture({...trace,...patch}));
 const bad=trace.events.filter(x=>x.seq!==1212);
 assert.throws(()=>fixture({...trace,events:bad}));
 assert.throws(()=>fixture({...trace,events:[...trace.events,trace.events.find(x=>x.action==='returning')]}));
});
