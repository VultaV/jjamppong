import assert from 'node:assert/strict';
import test from 'node:test';
import {join} from 'node:path';
import {stage} from './water-stage.mjs';
import {focusSource,focusEngine} from './pilot-quality.mjs';
import {base,read} from './vram-package.mjs';
import {decodeTiles} from './pilot-tile-log.mjs';
import {parseLmb} from './lmb-report.mjs';
import {audit} from './lmb-source-audit.mjs';
import {evidence} from './lmb-trial-evidence.mjs';
import {assertReleaseAllowed} from './water-run.mjs';
import {auto} from './water-auto.mjs';

test('archived sources and the two rejected trials reproduce without accepting an FPS estimate',async()=>{
 const p=join(base,'reports/vram');
 assert.deepEqual(audit(),JSON.parse(read(join(p,'lmb-compare/source-audit.json'))));
 const e=await evidence();
 assert.deepEqual(e,JSON.parse(read(join(p,'lmb-focus/incident-15.json'))));
 assert(!e.comparable);
 assert.equal(e.mixed.reportedFaultAddress,null);
 assert.deepEqual([e.mixed.journal.kept,e.mixed.journal.wrapped,e.mixed.journal.missed],[4096,20789,0]);
 assert.deepEqual([e.control.armed,e.control.png[0],e.control.begin],[4095,4096,4174]);
});

test('reject retired host-map requests before preparing inputs or starting a process',async()=>{
 for(const mode of ['mix4','mix16','rotate16']){
   assertReleaseAllowed('check',focusEngine,mode);
   assert.throws(()=>assertReleaseAllowed('play',focusEngine,mode),/retired/);
   await assert.rejects(auto('invalid-id',true,true,true,false,false,false,mode),/retired/);
 }
});

test('source chain removes experimental locks and keeps split sync fix, raw DRED precedes flight lock',()=>{
 const s=stage(false,'recovery-quality');
 assert.equal(s.origin,focusSource);
 assert.equal(s.output,'f43d9a87b2a0c3bcc24158144eb7f30110fbb0869a4a87eeb5854a8872892196');
 const gpu=(version,f)=>read(join(base,'bench-lmb-'+version,'crates/larp-gpu/src',f+'.rs')).toString();
 assert.equal(gpu('recovery','renderopt'),gpu('minute','renderopt'));
 assert.equal(gpu('recovery','barriers'),gpu('focus','barriers'));
 const h=gpu('recovery','host');
 const report=h.slice(h.indexOf('pub(crate) fn log_removal_context()'),h.indexOf('static SUBMISSION_US:'));
 assert.match(report,/SAID\.swap[\s\S]+dred_hw_on\(\)[\s\S]+removal_report\(None\)[\s\S]+tile_log::dump\(\)[\s\S]+LINE\.try_lock\(\)/);
 assert.match(h,/fn removal_report\(&self, context: Option<\&\[\&HostList\]>\) -> String \{\s*let runs = context.unwrap_or_default\(\);/);
 assert.match(h,/if context\.is_some\(\) \{\s*text\.push_str\(&crate::shadow::near\(va\)\);\s*text\.push_str\(&crate::descriptor::host::near_heaps\(va\)\);/);
 assert.equal(h.match(/self\.removal_data\(/g).length,2);
 assert(!gpu('recovery','renderopt').includes('JJAM_LMB_HOST_MAP'));
});

test('never silently accept a partial, mixed version, or out of order journal',()=>{
 const prefix='Jjamppong tile v2 ';
 const lines=[prefix+'start count=32768 wrapped=1 missed=0'];
 for(let i=0;i<32768;i+=12){
   const rows=Array.from({length:Math.min(12,32768-i)},(_,j)=>[2+i+j,0,1,2,1,11,0,0,0,0,0,0,0]);
   lines.push(prefix+'rows='+JSON.stringify(rows));
 }
 lines.push(prefix+'end count=32768');
 const text=lines.join('\n');
 const j=decodeTiles(text);
 assert.equal(j.events.length,32768);
 assert.equal(j.events.at(-1).seq,32769);
 assert.throws(()=>decodeTiles(text.replace('tile v2','tile v1')));
 assert.throws(()=>decodeTiles(text.replaceAll('tile v2','tile v1')));
 assert.throws(()=>decodeTiles(text.replace('[[2,','[[4,')));
 assert.throws(()=>decodeTiles(lines.slice(0,-1).join('\n')));
});
test('parse host heap events without misclassifying them as budget samples',()=>{
 const line='2026-12-15T17:42:23.257031Z  INFO larp_gpu::renderopt: Jjamppong LMB host stripes v1 count=606782 locks=16384 map=Mixed(14)';
 assert.equal(parseLmb(line).budgets.length,0);
 for(const bad of [line.replace('Mixed','Other'),line.replace('16384','4096'),line.replace('606782','2048'),line+' x'])
   assert.throws(()=>parseLmb(bad));
});
