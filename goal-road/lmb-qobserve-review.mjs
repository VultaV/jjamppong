// The snapshot belongs to this first apply, never inferred for a different trial.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {priorities,evidence,fromLog} from './lmb-preset-evidence.mjs';
import {stage} from './water-stage.mjs';
import {incident} from './lmb-qobserve-incident.mjs';
import {location} from './pilot-review.mjs';
import {qobserveArm,qobserveSource,qobserveEngine,validateQobserve} from './pilot-quality.mjs';
const marker='Jjamppong first quality ';
const switches=new Set(['water_reflection_ssr','rt_lod_light_shadows','rt_dynamic_shadows']);
const numeric='directional_screen_space_shadow_quality';
const levels=['low','medium','high','ultra'];
function check(key,num,label){
 const n=Number(num);
 assert(Number.isFinite(n)&&String(n)===num);
 if(switches.has(key))assert.equal(['off','on'][n],label);
 else if(key===numeric)assert.equal(Number(label),Number(n.toFixed(3)));
 else{
   assert(Number.isInteger(n));
   assert.equal(levels[n]??String(n),label);
 }
 return {number:n,label};
}
export function snapshot(log,known){
 const lines=log.split(/\r?\n/).filter(l=>l.includes(marker));
 assert.equal(lines.length,priorities.length,'incomplete first apply');
 const rows=new Map();
 for(const line of lines){
   const [,key,x,y,flag,initial,actual]=/^Jjamppong first quality ([a-z_]+) initial=(-?[\d.]+) actual=(-?[\d.]+) override=(true|false) initial_name=([a-z0-9.-]+) actual_name=([a-z0-9.-]+)$/.exec(line)??[];
   assert(priorities.includes(key)&&!rows.has(key),'invalid or duplicate first apply row '+line);
   const before=check(key,x,initial),after=check(key,y,actual),override=flag==='true';
   assert.equal(override,Object.hasOwn(known,key),'conflicting override '+key);
   if(override)assert.deepEqual(known[key],{prior:initial,value:actual},key);
   else assert.deepEqual(before,after,'unexpected change '+key);
   rows.set(key,{key,before,after,override});
 }
 return priorities.map(k=>rows.get(k));
}
export function status(q,setting){
 if(setting==='default'||!setting)return 'preset-default';
 if(q.after.label===setting)return 'same';
 if(levels.includes(q.after.label)&&levels.includes(setting))return levels.indexOf(q.after.label)>levels.indexOf(setting)?'higher-setting':'lower-setting';
 return 'different';
}
export function audit(){
 const {req,run}=location(qobserveArm);
 assert(validateQobserve(req)&&req.sha256===qobserveEngine);
 const source=stage(false,'qobserve');
 assert.equal(source.output,qobserveSource);
 assert.deepEqual(source.changed.map(c=>c.path),['crates/larp-hle/src/settings.rs']);
 const log=read(join(run,'play.log')),s=log.toString();
 const failure=incident();
 const known=fromLog(s);
 const reference=JSON.parse(read(join(base,'reports/vram/lmb-compare/preset-38.json')));
 assert.deepEqual(reference,evidence());
 assert.deepEqual(known,reference.runs.find(r=>r.n===29).actual);
 const rows=snapshot(s,known).map((q,i)=>{
   const a=reference.matrix[i];assert.equal(q.key,a.key);
   return {...q,original:a.original,experimental:a.experimental,comparison:status(q,a.experimental)};
 });
 const groups=Object.fromEntries(['same','higher-setting','lower-setting','different','preset-default'].map(k=>[k,rows.filter(r=>r.comparison===k).length]));
 return {trial:qobserveArm,source:qobserveSource,engine:qobserveEngine,log:sha(log),save:req.fullDigest,
   failure,groups,rows,scope:'Stopped after initial settings. No gameplay metrics or claim about effective shader output or console image quality.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['write','verify'].includes(op));
 const result=audit(),file=join(base,'reports/vram/lmb-qobserve/quality.json');
 if(op==='write')fresh(file,JSON.stringify(result,null,2)+'\n');
 assert.deepEqual(result,JSON.parse(read(file)));
 console.log(result.groups);
 console.table(result.rows.map(r=>[r.key,r.before.label,r.after.label,r.experimental,r.comparison]));
}
