// Read-only evidence check except for a single, non-overwriting receipt on "write".
// No game process, Cargo invocation, driver interaction or external submission.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {incident} from './lmb-incident44.mjs';

const [mode,...extra]=process.argv.slice(2);
assert(['write','verify'].includes(mode)&&!extra.length);
const dir=join(base,'reports/vram/lmb-quality44'),files={};
const log=name=>{
 const b=read(join(dir,name));files[name]=sha(b);return b.toString();
};
const data=name=>JSON.parse(log(name));
const proof=data('incident-44.json');
assert.deepEqual(proof,await incident());
const source=data('probe-source.json');
const verify=script=>execFileSync(process.execPath,[join(import.meta.dirname,script),'verify'],
 {encoding:'utf8',windowsHide:true,timeout:120000});
assert.deepEqual(JSON.parse(verify('lmb-heap44-probe.mjs')),source);
assert.equal(source.journal,proof.hashes.err);
assert.equal(source.deployed,false);
assert.equal(source.diff.length,4);
assert.equal(source.sourceFiles,1008);
const reflection=data('../lmb-reflection/outcome-43.json');
assert.equal(reflection.engine,proof.engine);
assert.deepEqual(JSON.parse(verify('lmb-reflection-review.mjs')).window,reflection.window);
const html=verify('lmb-43-frames.mjs').trim().split(/\s+/).at(-1);
assert.equal(html,sha(read(join(dir,'../lmb-reflection/frames-42-43.html'))));
const passed=(text,n,ignored=0)=>{
 const lines=text.split(/\r?\n/).filter(l=>l.startsWith('test result:'));
 assert.equal(lines.length,1);
 assert(lines[0].startsWith('test result: ok. '+n+' passed; 0 failed; '+ignored+' ignored;'));
};
const heap=[];
for(const mb of [4,16,32,64,128]){
 const text=log('hw-heap-'+mb+'.log');passed(text,1);
 assert(text.includes('test heaps::replay44_heap_hardware ... adapter=AMD Radeon RX 9070 XT dedicated_mib=16253'));
 const line=text.split(/\r?\n/).find(l=>l.startsWith('capacity_mib='));
 const a=proof.experiments.find(x=>x.heapMiB===mb);
 const expect={capacity_mib:mb,allocations:a.takes,returns:a.returns,heaps:a.created,releases:a.released,
  retained_mib:a.remainingCapacityMiB,live_bytes:a.liveMiB*1048576};
 assert.equal(line,Object.entries(expect).map(([k,v])=>k+'='+v).join(' '));
 heap.push(expect);
}
for(const mb of [4,32])for(const pressure of [0,1]){
 const text=log('hw-tiles-'+mb+'-'+pressure+'.log');passed(text,1);
 assert(text.includes('sparse_rt_pressure_idle_hardware ... D3D12 adapter: AMD Radeon RX 9070 XT'));
 assert(text.includes(pressure?'Simulated pressure and time on real D3D12 queues':'RT baseline with simulated level 4'));
 assert(!/errors: [1-9]/.test(text));
}
for(const build of ['default','refit','pool32']){
 const text=log('rust-'+build+'.log');passed(text,130,4);
 assert.equal((text.match(/test rt::refit44_tests::\S+ \.\.\. ok/g)??[]).length,3);
 assert.equal((text.match(/test heaps::tests::jjam_rt_fixed_\S+ \.\.\. ok/g)??[]).length,2);
}
passed(log('dstorage-recheck.log'),48);
const node=log('tests-complete.txt');
assert.match(node,/ℹ tests 776\s+ℹ suites 0\s+ℹ pass 776\s+ℹ fail 0\s+ℹ cancelled 0\s+ℹ skipped 0/);
for(const name of ['probe-compile.log','compile-ready.log','tests-complete-list.txt','../lmb-reflection/RESULT.md',
 'RESULT.md','../lmb-compare/LMB-052-053.md','../lmb-compare/release-diff-53.json'])log(name);
const receipt={id:proof.trial,engine:proof.engine,completed:proof.completed,exit:proof.exit,window:proof.window,
 prior:reflection.window,chart:html,files,heap,releaseChanges:source.diff,officialScore:null,
 limitations:'Allocator replay only. Separate synthetic sparse tests. No in-game run of the new candidates. No visual or performance conclusion from trial 44.'};
const path=join(dir,'proof-44.json'),bytes=Buffer.from(JSON.stringify(receipt,null,2)+'\n');
if(mode==='write')fresh(path,bytes);
assert(read(path).equals(bytes),'record changed');
console.log(mode,sha(bytes),Object.keys(files).length,'verified records');
