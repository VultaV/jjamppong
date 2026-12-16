// Offline evidence check. No executable launch, state migration, network access or file replacement.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {sha} from './shadow-local.mjs';
import {estimate} from './vram-ceiling.mjs';
import {report} from './vram-trend.mjs';
import {plan} from './vram-plan.mjs';

const project=resolve(import.meta.dirname,'..'),dir=resolve(project,'reports/vram/checked');
const files={};
function read(name){
 const data=readFileSync(resolve(dir,name));
 files[name]=sha(data);
 return data.toString('utf8').replace(/\r/g,'');
}
const json=f=>JSON.parse(read(f));
export function verify(){
 const source=json('stage.json'),release=json('release.json');
 assert.equal(source.output,release.source);
 assert.equal(release.status,'built_not_launched');
 assert.equal(release.signature,'NotSigned');
 assert.equal(release.defender,0);
 assert.equal(release.sha256,'F2145B52995AC99C67592F6B59DC982493B1A677AD2AEABE55A4267445888264');
 const bin=readFileSync(resolve(project,'bench-vram2/target/release/vodka.exe'));
 assert.equal(sha(bin).toUpperCase(),release.sha256);
 assert.equal(bin.length,release.length);
 for(const marker of [release.id,'JJAM_RT_PRESSURE_IDLE','JJAM_RT_IDLE_STATS','JJAM_BAND_STATS','Jjamppong band drops v1','Jjamppong RT idle v1'])assert(bin.includes(marker));
 assert(read('release.log').includes('Finished '+String.fromCharCode(96)+'release'));
 assert.deepEqual(json('plan.json'),plan());
 assert.deepEqual(json('../trend.json'),report());
 const bounds=estimate();
 assert.deepEqual(json('../ceiling.json'),bounds);
 const testSha='B792F5EAF8D510CDE946291CCC3226E7F3CE0E5337D64A236575F0BEA71DBD2C';
 assert.equal(sha(readFileSync(resolve(project,'bench-vram2/target/debug/deps/larp_gpu-0e3959a110f593a5.exe'))).toUpperCase(),testSha);
 for(const [file,id] of [['scan.txt',testSha],['release-scan.txt',release.sha256]]){
   const log=read(file);
   assert(log.includes(id)&&log.includes('found no threats')&&log.includes('ExitCode 0'));
 }
 const seen=new Set(),separate=[];
 for(const [name,count] of [['component',42],['stream',143]]){
   const text=read(name+'.txt');
   assert(text.includes('test result: ok. '+count+' passed; 0 failed;'));
   const start=seen.size;
   for(const [,id] of text.matchAll(/^test (\S+) \.\.\. ok$/gm))seen.add(id);
   assert.equal(seen.size-start,count);
   for(const [,id] of text.matchAll(/^test (\S+) \.\.\. ignored,/gm))separate.push(id);
 }
 const runs=[];
 function one(file,expected){
    const text=read(file+'.txt');
    assert(text.includes('test result: ok. 1 passed; 0 failed;'));
    const id=text.match(/^test (\S+) \.\.\. /m)[1];
    assert(id.endsWith(expected));
    runs.push({file,id});
    return text;
 }
 for(const mode of ['control','stats','pressure']){
   const geo=one('geometry-'+mode,'sparse_idle_geometry_unmap_orders_later_copy');
   const copy=one('copy-'+mode,'sparse_unmap_waits_for_pending_copies');
   const rt=one('rt-'+mode,'sparse_rt_pressure_idle_hardware');
   for(const text of [geo,copy,rt])assert(text.includes('AMD Radeon RX 9070 XT'));
   assert(geo.includes('ordered=true'));
   if(mode==='pressure'){
     assert(rt.includes('early: 18874368,')&&rt.includes('early: 2228224,'));
     assert.equal(rt.match(/errors: 0/g)?.length,2);
   }else assert(rt.includes('stats '+(mode==='stats'))&&rt.includes('early: 0,'));
 }
 for(const block of [128,64]){
   assert(one(block===128?'heap-default':'heap-64','card_heap_places_largest_buffer_and_reuses_its_space').includes('card heap '+block+' MiB'));
   one('array-'+block,'hardware_read_partial_array_keeps_old_then_recovers');
   one('mip-'+block,'hardware_read_drop_and_recovery_queue_only_allocated_textures');
 }
 for(const id of separate)assert(runs.some(x=>x.id===id));
 const repeated=read('repeat.txt');
 const entries=repeated.match(/^Simulated pressure and time.+$/gm);
 assert.equal(entries.length,12);
 assert.equal(repeated.match(/test result: ok\. 1 passed; 0 failed;/g)?.length,12);
 assert(entries.every(x=>read('rt-pressure.txt').includes(x)));
 const tests=read('tests.txt');
 assert(tests.includes('pass 425')&&tests.includes('fail 0')&&tests.includes('skipped 0'));
 return {version:2,source:source.output,release:release.sha256,gameLaunched:false,officialScore:null,
   componentTests:seen.size,separateHardwareCases:new Set(runs.map(x=>x.id)).size,
   separateInvocations:runs.length,extraIdenticalPressureRuns:entries.length,offlineNodeTests:425,
   insufficientSnapshots:bounds.insufficient,availableSnapshots:bounds.available,runs,files};
}
if(import.meta.main){
 const result=verify();
 const p=resolve(dir,'evidence.json');
 if(process.argv[2]==='--save')writeFileSync(p,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 else assert.deepEqual(JSON.parse(readFileSync(p)),result);
 const {runs,files:hashes,...summary}=result;
 console.log(JSON.stringify({...summary,files:Object.keys(hashes).length}));
}
