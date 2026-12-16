// Evidence for the PS5 Pro *named preset*. A title default is never assigned
// a guessed level, and the preset cannot certify a real console comparison.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {launcherPresets} from './lmb-pass-intake.mjs';
import {location} from './pilot-review.mjs';
const dir=join(base,'reports/vram/lmb-compare');
const pins=['240146b7fab8f905008e259fbed0ebc8beb507c9d9ff3d8dcac95d79fabb15f2','7f564e7e5eb424214db1b0595ee75f06ec76cbdded1f283609fa1c23f09dbcb8'];
export const priorities=Object.freeze(['rt_directional_shadows','rt_local_shadows','rt_lod_light_shadows','rt_dynamic_shadows',
 'directional_shadow_quality','local_shadow_quality','shadow_soft_shadows','directional_screen_space_shadow_quality',
 'global_illumination_quality','lighting_quality','reflection_quality','mirror_quality','bvh_quality','texture_quality',
 'texture_streaming_quality','volumetrics_quality','volumetrics_lighting_quality','water_quality','water_reflection_ssr',
 'water_lighting_quality','water_simulation_quality','water_surface_wave_sim_quality','timecycle_quality']);
export function parsePreset(bytes){
 const out=Object.create(null);
 for(const line of bytes.toString().split(/\r?\n/).map(s=>s.trim())){
   if(!line||line.startsWith(';'))continue;
   const [,key,value]=/^([a-z0-9_.*]+)\s*=\s*(.+)$/.exec(line)??[];
   assert(key&&value&&!Object.hasOwn(out,key),'invalid preset line');
   out[key]=value;
 }
 for(const key of priorities)assert(Object.hasOwn(out,key));
 return {...out};
}
export function fromLog(text){
 const matches=text.split(/\r?\n/).filter(l=>l.includes("the title's first settings apply: ours put in: "));
 assert.equal(matches.length,1);
 const actual={};
 for(const [,key,value,prior] of matches[0].matchAll(/(\w+) ([\w./]+) \(the title's ([\w./]+)\)/g)){
   assert(!Object.hasOwn(actual,key));
   actual[key]={prior,value};
 }
 assert.equal(actual.resolution.value,'3840x2160');
 for(const key of priorities.slice(0,4))assert(actual[key]);
 assert(matches[0].endsWith('draw_scale 115%'));
 return actual;
}
export function evidence(){
 const bytes=read(join(dir,'source-audit.json'));
 assert.equal(sha(bytes),'60692509d0d8040672c2ede567b002cf106d4ccd7c23447d87f8b96f368f94b6');
 const presets=JSON.parse(bytes).versions.map((v,i)=>{
   const ini=launcherPresets(v).get('PS5 Pro.ini');
   assert.equal(sha(ini),pins[i]);
   return {tag:v.tag,version:v.version,sha:pins[i],settings:parsePreset(ini)};
 });
 const [a,b]=presets.map(p=>p.settings);
 const delta=[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k]).map(key=>({key,from:a[key],to:b[key]}));
 const runs=[29,32,37,38].map(n=>{
   const {run,req}=location('lmb-pad-'+n);
   const log=read(join(run,'play.log')),actual=fromLog(log.toString());
   assert.equal(JSON.parse(read(join(run,'exit.json'))).code,0);
   assert.equal(req.rt,'hardware');assert.equal(req.fg,false);
   assert.equal(actual.frame_rate.value,String(req.cap));
   return {n,mode:req.mode,log:sha(log),actual};
 });
 const matrix=priorities.map(key=>({key,original:a[key],experimental:b[key],
    firstApplied:runs.map(r=>r.actual[key]?.value??null)}));
 return {presets,delta,runs,matrix,limits:'Null means the first-application log does not expose the field. No inferred title defaults, visual or console equivalence.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['write','verify'].includes(op));
 const result=evidence(),path=join(dir,'preset-38.json');
 if(op==='write')fresh(path,JSON.stringify(result,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(path)),result);
 console.table(result.delta);console.log(result.matrix.filter(r=>r.firstApplied.every(v=>v===null)).length,'unknown');
}
