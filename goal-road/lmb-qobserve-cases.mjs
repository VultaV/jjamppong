// Offline profiles only. Never touch the launcher, a seed or a running game's INI.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync,readdirSync} from 'node:fs';
import {base,pathCheck,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {audit} from './lmb-qobserve-review.mjs';
const lab=join(base,'reports/vram/lmb-qobserve');
export const baseline='fdd633facdd57094710228591834480a2569480b3ef889665785db4f40fca0b9';
const candidates=Object.freeze({
 directional_screen_space_shadow_quality:'2',
 reflection_quality:'high',
 global_illumination_quality:'high',
 lighting_quality:'high',
 bvh_quality:'ultra'
});
export function original(){
 const path=join(base,'play-lmb/tests/pad-29/data/7952987A/settings.ini');
 const raw=read(path);
 assert.equal(sha(raw),baseline);
 return raw;
}
export function profile(raw,k,setting){
 assert.equal(sha(raw),baseline);
 assert(Object.hasOwn(candidates,k)&&candidates[k]===setting);
 const lines=raw.toString('latin1').split('\n');
 let section='',count=0;
 for(let i=0;i<lines.length;i++){
   const line=lines[i].trim();
   if(line.startsWith('['))section=line;
   if(line.split('=')[0].trim()!==k)continue;
   assert.equal(section,'[untested]');
   assert.equal(line,k+' = default');
   lines[i]=lines[i].replace(' = default',' = '+setting);
   count++;
 }
 assert.equal(count,1);
 const out=Buffer.from(lines.join('\n'),'latin1');
 assert(!out.equals(raw));
 assert(Buffer.from(out.toString('latin1').replace(k+' = '+setting,k+' = default'),'latin1').equals(raw));
 return out;
}
export function prepare(create=false){
 const dir=join(lab,'profiles');
 const result=audit(),snapshot=read(join(lab,'quality.json'));
 assert.deepEqual(result,JSON.parse(snapshot));
 assert(!result.failure.completed&&result.failure.gameplayFps===null);
 const raw=original();
 const files=new Map(),cases=[];
 for(const [k,setting] of Object.entries(candidates)){
   const row=result.rows.find(r=>r.key===k);
   assert(!row.override&&setting===row.experimental&&['different','lower-setting'].includes(row.comparison));
   const bytes=profile(raw,k,setting),name=k+'.ini';
   files.set(name,bytes);
   cases.push({field:k,initial:row.after.label,value:setting,file:name,sha256:sha(bytes)});
 }
 const report={source:baseline,snapshot:sha(snapshot),applied:false,testedInGame:false,cases,
   scope:'One setting per file, for startup only. All files stay in the report. Do not hot-switch reflection quality. No baseline settings or saves modified.'};
 files.set('cases.json',Buffer.from(JSON.stringify(report,null,2)+'\n'));
 if(create){pathCheck(lab);mkdirSync(dir);}
 pathCheck(dir);
 if(create)for(const [name,data] of files)fresh(join(dir,name),data);
 assert.deepEqual(readdirSync(dir).sort(),[...files.keys()].sort());
 for(const [name,data] of files)assert(read(join(dir,name)).equals(data));
 assert(original().equals(raw));
 return report;
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['write','verify'].includes(op));
 const report=prepare(op==='write');
 console.log(report.cases.map(r=>r.field+' '+r.initial+' -> '+r.value));
}
