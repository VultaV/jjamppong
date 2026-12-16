import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {priorities} from './lmb-preset-evidence.mjs';
import {observeQuality,needle} from './lmb-qobserve.mjs';
import {snapshot,status} from './lmb-qobserve-review.mjs';

test('the first apply addition is strictly observational and reversible',()=>{
 const src=readFileSync(new URL('../bench-lmb-profile/crates/larp-hle/src/settings.rs',import.meta.url));
 const r=observeQuality(src).toString(),original=src.toString();
 const i=original.indexOf(needle)+needle.length,j=i+(r.length-original.length);
 assert.equal(r.slice(0,i)+r.slice(j),original);
 const change=r.slice(i,j);
 assert.equal(change.split('get(block.cast_const(), o.def.target)').length,2);
 assert(!/\b(?:put|mut|set|write|apply_draw_scale|ui_layout|unwrap|expect)\b/.test(change));
 for(const k of priorities)assert.equal(change.split('"'+k+'"').length,2);
 assert.throws(()=>observeQuality(Buffer.concat([src,Buffer.from('\n')])));
});

const known={rt_local_shadows:{prior:'low',value:'high'}};
const lines=priorities.map(key=>{
 const sw=['rt_lod_light_shadows','rt_dynamic_shadows','water_reflection_ssr'].includes(key);
 const number=sw?1:2,name=sw?'on':key==='directional_screen_space_shadow_quality'?'2':'high';
 const forced=Object.hasOwn(known,key);
 return 'Jjamppong first quality '+key+' initial='+(forced?0:number)+' actual='+number+' override='+forced+
  ' initial_name='+(forced?'low':name)+' actual_name='+name;
});
const log=lines.join('\r\n');
test('23 initial values agree with logged overrides and numeric codes',()=>{
 const rows=snapshot(log,known);
 assert.equal(rows.length,23);
 assert.equal(rows.filter(r=>r.override).length,1);
 assert.equal(status(rows[0],'high'),'same');
 assert.equal(status(rows[0],'default'),'preset-default');
 assert.equal(status(rows[0],'low'),'higher-setting');
 assert.equal(status(rows[0],'ultra'),'lower-setting');
 assert.equal(status(rows[3],'off'),'different');
});
test('missing, duplicate, malformed or contradictory records never imply quality',()=>{
 for(const candidate of [lines.slice(1).join('\n'),log+'\n'+lines[0],log.replace(lines[0],lines[1]),
   log.replace('actual=2','actual=1'),log.replace('override=false','override=true'),
   log.replace('initial=2','initial=1'),log.replace('actual_name=high','actual_name=ultra'),
   log.replace('initial=2','initial=NaN'),log.replace('initial_name=low','initial_name=medium')])
   assert.throws(()=>snapshot(candidate,known));
 assert.throws(()=>snapshot(log,{}));
});
