// Obtain actual compiler resource counters and check key-specific D3D cache witnesses.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {shadowPairStats,validateBlob,delta} from './rdna.mjs';
import {base,read,fresh} from './vram-package.mjs';
import {hitPackage,hitInputs} from './lmb-hit-pack.mjs';
import {variant} from '../goal-cone/variant.mjs';
import {lab} from './lmb-hit-compile.mjs';
import {location} from './pilot-review.mjs';

export function witnesses(){
  const {folder}=hitPackage();
  const pairs=hitInputs();
  const comparison=JSON.parse(read(join(base,'reports/vram/lmb-profile/hit-26.json')));
  const data=shadowPairStats(pairs.flatMap(({file})=>[variant,folder].map(p=>read(join(p,file)))));
  const result=pairs.map((p,i)=>{
    const [orig,alt]=data.rows.slice(2*i,2*i+2);
    assert.equal(orig.dxil,p.before);
    assert.equal(alt.dxil,p.after);
    assert.notEqual(orig.key,alt.key);
    const stages=[...comparison.controls,comparison.trial].map(t=>{
      const {run,req}=location(t.id);
      assert.equal(JSON.parse(read(join(run,'exit.json'))).code,0);
      assert.equal(req.balance,t.id);
      const test=t.id==='lmb-pad-26',prog=t.programs[i];
      assert.equal(prog.id,p.file.slice(0,16));
      assert.equal(prog.sha256,test?alt.dxil:orig.dxil);
      const entries=[orig,alt].map(({key})=>{
        assert(/^[a-f0-9]{32}$/.test(key));
        const path=join(base,'play-lmb/tests',t.id.slice(4),'cache/pipelines/blobs',key.slice(0,2),key.slice(2));
        return existsSync(path)?validateBlob(read(path)):null;
      });
      assert(entries[0],'no original pipeline in seed or run');
      assert.equal(Boolean(entries[1]),test,'changed pipeline must be unique to selected variant');
      return {id:t.id,original:entries[0],changed:entries[1],reported:prog.reports,listedMs:prog.listedMsPerFrame};
    });
    return {file:p.file,orig,alt,delta:delta(orig.stats,alt.stats),stages};
  });
  return {scope:'Compiled twice in opposite order, no GPU dispatch. A pipeline blob may be present in the initial cache. Neither cached objects nor register counts establish speed or pixel parity.',
    device:data.device,root:data.root,result};
}
if(import.meta.main){
 const [op,...extra]=process.argv.slice(2);
 assert(!extra.length&&['write','verify'].includes(op));
 const report=witnesses(),f=join(lab,'driver.json');
 if(op==='write')fresh(f,JSON.stringify(report,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(f)),report);
 for(const row of report.result)console.log(row.file,row.delta,row.stages.map(s=>[s.id,!!s.changed,s.listedMs]));
}
