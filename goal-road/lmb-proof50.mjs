// Offline verification only. Does not start the game or an adapter probe.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {incident} from './lmb-incident49.mjs';
import {audit as match} from './lmb-dred49.mjs';
import {readSource} from './water-stage.mjs';
import {probe} from './lmb-hold50-probe.mjs';
import {model} from './lmb-hold50.mjs';
const root=join(base,'reports/vram'),lab=join(root,'lmb-hold50');
const exe=join('D:\\','Jjamppong-Builds','hold-50','probe-unit','debug','deps','larp_gpu-913b85cb55203091.exe');
const expected={disabled:[0,0,0,0],stale:[0,0,0,49],pressure:[0,0,49,0],open:[48,1,0,0]};
export function hardware(log,mode){
 const [admit,full,pressure,stale]=expected[mode];
 assert(log.includes('heaps::release_delay::hardware_hold_50 ... adapter=AMD Radeon RX 9070 XT case='+mode+
   ' heaps=50 pieces=1700 spare=1 hold='+admit+' full='+full+' pressure='+pressure+' stale='+stale+
   ' extra_mib='+admit*4+' drained='+admit+' remaining=0'));
 assert.match(log,/test result: ok\. 1 passed; 0 failed; 0 ignored;/);
 assert.equal(log.match(/case=/g)?.length,1);
 assert.doesNotMatch(log.replace('0 failed;', ''),/panic|failed|device removed/i);
 return {mode,admit,full,pressure,stale,extraMiB:admit*4,drained:admit};
}
export function proof(){
 const hashes={};
 const check=(name,folder=lab)=>{
   const b=read(join(folder,name));hashes[name]=sha(b);return b.toString();
 };
 const trial=join(root,'lmb-gap49');
 assert.deepEqual(JSON.parse(check('incident-49.json',trial)),incident());
 assert.deepEqual(JSON.parse(check('pipelines-44-49.json',trial)),match());
 const inputs=probe(false);
 assert.equal(inputs.original,'0319850248fbf2025c29ff9c31a44b175b53cedcd519a8002c17866b2d435ee9');
 assert.equal(inputs.output,'09d682fe51da438aa2c9bd3b9cb7a717e5ff3f1ec66f185da40f8d97c9edfbf6');
 const replay=model();
 assert.deepEqual(JSON.parse(check('model.json')),replay);
 for(const t of replay.trials)assert.equal(t.targetChecks.heldAtDeviceRemoval,null);
 const probeHash=sha(readSource(exe)).toUpperCase();
 assert.equal(probeHash,'C20FB014217CC90795968C6A11400DA95B153EAED3D3C4C1673CB813E91960BB');
 const scan=check('probe-scan.log');
 assert(scan.includes(probeHash)&&scan.includes(exe+' found no threats.')&&scan.trim().endsWith('ExitCode 0'));
 assert(check('probe-cargo.log').includes(exe));
 const modes=['0','1'].map(flag=>{
   const log=check('rust-hold-'+flag+'.log');
   assert.match(log,/test result: ok\. 171 passed; 0 failed; 8 ignored;/);
   assert.equal(log.match(/heaps::release_delay::tests::[^\r\n]+ \.\.\. ok/g)?.length,4);
   return {flag,passed:171,ignored:8};
 });
 const hardwareCases=Object.keys(expected).map(k=>hardware(check('hw-'+k+'.log'),k));
 return {source:inputs.original,probe:inputs.output,probeHash,modes,hardwareCases,hashes,
   gameRun:false,fps:null,deviceLossFixed:null,
   scope:'D3D12 heap allocation and software accounting only. Fixed test inputs for memory headroom, frame and submission counters. No tile mapping, shader timing or scene comparison.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['write','verify'].includes(op));
 const p=proof(),path=join(lab,'proof-50.json'),body=Buffer.from(JSON.stringify(p,null,2)+'\n');
 if(op==='write')fresh(path,body);
 assert(read(path).equals(body));
 console.log(sha(body),p.hardwareCases.length,p.gameRun);
}

