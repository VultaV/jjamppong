// One translator override for the timed 4K Quality trial. The cone files stay intact.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';
import {profileEngine,profileSource} from './pilot-quality.mjs';
import {gate} from './lmb-ir-audit.mjs';

export const arm27='lmb-pad-27';
export const spec27='39f0e9aeb156a61c=balanced_sink_remat';

export function validate27(req){
 if(req.balance!==arm27){
   assert(!('shaderProfile' in req),'shader profile reserved for trial 27');
   return false;
 }
 assert(req.sha256===profileEngine&&req.verified?.engine===profileEngine&&req.verified.source===profileSource,
   'trial 27 requires the pinned profile build');
 assert(req.qaPad===true&&req.qaDrive===false&&Object.hasOwn(req,'shaderProfile')&&req.shaderProfile===spec27,
   'trial 27 requires the isolated single shader profile');
 return true;
}

export function requireApproval27(){
 const report=JSON.parse(read(join(base,'reports/vram/lmb-profile/ir.json')));
 assert(report.approve27===true&&gate(report),'trial 27 needs verified IR and driver results');
}
