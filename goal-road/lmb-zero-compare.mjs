// Distinguish the three routes in the original executable.
// Verify both the shader folder and runtime selection.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {evidence} from './lmb-gpu-review.mjs';
import {compareFrames} from './camera-shift.mjs';
import {profileEngine,profileSource} from './pilot-quality.mjs';
import {zeroPackage} from './lmb-zero-pack.mjs';
import {boundPackage} from './lmb-zero-bind.mjs';
import {sha} from './shadow-local.mjs';
const profile=join(base,'reports/vram/lmb-profile');
const report=join(base,'reports/vram/lmb-zero');
const name='c89f7bd38af4f529';
const json=f=>JSON.parse(read(f));
export function route(log,trial,folder){
 const rows=log.split(/\r?\n/);
 const loads=rows.filter(s=>s.includes('shader replacements: folder read folder='));
 assert.equal(loads.length,1);
 const listed=trial===23,fallback=trial===22;
 assert([21,22,23].includes(trial));
 assert(loads[0].endsWith('folder='+folder+' usable='+(listed?96:95)+' with_structure_views=64 with_interface=6 refused='+(fallback?1:0)));
 const denied=rows.filter(s=>s.includes('shader replacement refused'));
 assert.equal(denied.length,fallback?1:0);
 if(fallback)assert(denied[0].includes('constant buffer b129 space1.')&&denied[0].endsWith(join(folder,name+'.compute.dxil')));
 const use=rows.filter(s=>s.includes('shader replaced hash="'+name+'"'));
 const start=rows.find(s=>s.includes('camera minute v1 event="begin"'));
 assert(start);
 assert.equal(use.length,0);
 const skipped=rows.filter(s=>s.includes('shader replacement not used: screen effects are left out')&&s.includes('hash="'+name+'"'));
 assert.equal(skipped.length,listed?1:0);
 return {load:loads[0],notice:denied[0]??skipped[0]??null,
   status:fallback?'binding-refused':listed?'postfx-kept-translation':'control'};
}
async function run(n){
 const id='lmb-pad-'+n;
 const {req,arm,folder,frames,run}=location(id);
 const {balance,zeroProduct,...settings}=req;
 assert(balance===id&&req.sha256===profileEngine&&req.verified.source===profileSource);
 const pack=n===21?{folder:join(base,'variants/cone')}:n===22?zeroPackage():boundPackage();
 assert.equal(zeroProduct,pack.receipt);
 const log=read(join(run,'play.log.err'));
 const routeInfo=route(log.toString(),n,pack.folder);
 const data=await evidence(String(n));
 assert.equal(data.logSHA256,sha(log));
 assert.deepEqual(data,json(join(profile,'gpu-'+n+'.json')));
 const g=data.queues.graphics;
 const program=g.entries.find(e=>e.hash===name&&e.stage==='compute');
 assert(program&&program.reports===data.card.reports);
 const {window}=json(join(profile,'review-'+n+'.json'));
 const {mode,...cache}=json(join(folder,'warm-'+arm+'.json'));
 assert.equal(mode,id);
 const {frame}=json(join(folder,'minute-'+arm+'.json'));
 const picture=join(frames,'frame-'+frame+'.png');
 return {id,settings,cache,routeInfo,picture,pictureSha256:sha(read(picture)),window,
    program,perFrame:g.perFrame,reports:data.card.reports,frames:data.card.frames};
}
export async function controls(){
 const trials=[];
 for(const n of [21,22,23]){
    const r=await run(n);
    const first=trials[0];
    if(first){
       assert.deepEqual(r.settings,first.settings);
       assert.deepEqual(r.cache,first.cache);
       r.alignment={};
       for(const axis of ['x','y']){
          const {action}=await compareFrames([first.picture,first.picture,r.picture],axis);
          const {direction,medianX4kPx,medianY4kPx,agree,matches}=action;
          r.alignment[axis]={direction,...(axis==='x'?{medianX4kPx}:{medianY4kPx}),agree,matches};
       }
    }
    trials.push(r);
 }
 return {schema:1,scope:'Three runs used original translation. 22 refused at folder load; 23 loaded then skipped to preserve disabled effects. No treatment sample in this set.',trials};
}
if(import.meta.main){
 const op=process.argv[2];
 assert(process.argv.length===3&&['write','verify'].includes(op));
 const data=await controls(),p=join(report,'controls.json');
 if(op==='write')fresh(p,JSON.stringify(data,null,2)+'\n');
 assert.deepEqual(json(p),data);
 for(const r of data.trials)console.log(r.id,r.routeInfo.status,r.window.fps,r.window.low1Fps,r.program.listedMsPerFrame,r.alignment);
}
