// Exactly the named preset fields, on the first apply only, after all original writes.
import assert from 'node:assert/strict';
import {sha} from './shadow-local.mjs';
import {priorities} from './lmb-preset-evidence.mjs';
export const needle='    unsafe { ui_layout(block, first) };\n    if first {\n';
export function observeQuality(bytes){
 assert.equal(sha(bytes),'d6cc47c4c53ad3eb362d2e3eff3b8413d5c00da65325dfda3324cbc27c5d5eae');
 const s=bytes.toString();
 assert(s.indexOf(needle)>0&&s.indexOf(needle)===s.lastIndexOf(needle));
 assert.equal(priorities.length,23);
 assert.equal(new Set(priorities).size,23);
 assert(priorities.every(k=>/^[a-z_]+$/.test(k)));
 const lines=[
  '        // One snapshot, no writes. Observe only the already validated title settings block.',
  '        for o in &s.opts {',
  '            if !matches!(o.def.key,',
  ...priorities.map((k,i)=>'                '+(i?'| ':'  ')+JSON.stringify(k)),
  '            ) { continue; }',
  '            // SAFETY: the caller holds the settings block for this entire apply.',
  '            let observed = unsafe { get(block.cast_const(), o.def.target) };',
  '            if let (Some(initial), Some(effective)) = (o.title, observed) {',
  '                println!("Jjamppong first quality {} initial={} actual={} override={} initial_name={} actual_name={}",',
  '                    o.def.key, initial, effective, o.written().is_some(), o.number(initial), o.number(effective));',
  '            } else {',
  '                println!("Jjamppong first quality {} missing", o.def.key);',
  '            }',
  '        }',''];
 return Buffer.from(s.replace(needle,()=>needle+lines.join('\n')));
}
