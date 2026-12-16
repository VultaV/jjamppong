import assert from 'node:assert/strict';
import test from 'node:test';
import {join,resolve} from 'node:path';
import {base} from './vram-package.mjs';
import {target} from './water-pilot.mjs';
import {location} from './pilot-review.mjs';
import {offloadRoot} from './warm.mjs';
import {pilotRuntime,trialRoot,recordingPath} from './lmb-storage.mjs';

const dir=join('D:\\','Jjamppong-QA','play-lmb');
test('historical and unassigned pilot runs retain the project root',()=>{
  for(const n of [1,29,32,36,37,50]){
    assert.equal(target('lmb-pad-'+n).runtime,join(base,'play-lmb'));
  }
  const previous=location('lmb-pad-37');
  assert.equal(resolve(previous.frames,'../../..'),join(base,'play-lmb'));
});
for(const trial of ['pad-38','pad-39','pad-40','pad-41','pad-42','pad-43','pad-44','pad-45','pad-46','pad-47','pad-48','pad-49']){
const run=join(dir,'logs','2026-12-16T01-02-03-004Z-4k'+(trial==='pad-48'?'30':'60')+'-lmb-'+trial);
const work=join(dir,'tests',trial);
test(trial+' routes both isolated save data and capture evidence to D',()=>{
  assert.equal(trialRoot,dir);
  const {runtime,arm,report}=target('lmb-'+trial);
  assert.equal(runtime,dir);
  assert.equal(join(runtime,'tests',arm,'data'),join(work,'data'));
  assert.equal(join(runtime,'logs',run.split('\\').at(-1)),run);
  assert.equal(join(run,'frames','../../..'),dir);
  assert.equal(report,join(base,'reports/vram/lmb-pilot'));
  assert.equal(offloadRoot('lmb-'+trial),join('D:\\','Jjamppong-QA','lmb-'+trial));
  assert.equal(target(trial).runtime,join(base,'play-water'));
  for(const id of ['lmb-'+trial,trial.replace('-','-0'),trial+'/sub',trial+':bad','control'])assert.throws(()=>pilotRuntime(id));
});
test(trial+' recording allowlist covers QA lifecycle and excludes alternate names and trial IDs',()=>{
  for(const path of [join(dir,'tests'),work,join(dir,'logs'),run,join(run,'frames'),join(run,'frames/bench')])
    assert.doesNotThrow(()=>recordingPath(path,true));
  recordingPath(join(work,'started.json'),false);
  for(const item of ['request.json','play.log','play.log.err','frametimes.us','exit.json',
     'frames/frame-4096.png','frames/bench/step-001.txt','frames/bench/step-007.txt','frames/bench/player.png','frames/bench/stop']){
    recordingPath(join(run,item),false);
    const nativePath=join(run.replace('4k60','4k30'),item);
    if(trial==='pad-49')assert.throws(()=>recordingPath(nativePath,false));
    else recordingPath(nativePath,false);
    if(trial==='pad-48')assert.throws(()=>recordingPath(join(run.replace('4k30','4k60'),item),false));
  }
  for(const p of [join(dir,'tests/pad-37/started.json'),join(work,'data/save'),join(work,'extra.json'),
    join(run,'frames/frame-1.png.exe'),join(run,'frames/bench/step-7.txt'),join(run,'frames/player.png'),
    join(run.replace(trial,'pad-37'),'request.json'),join(run.replace(trial,'pad-50'),'request.json'),
    join(run.replace('play-lmb','play-lmb-qs'),'exit.json'),join(run,'other.log'),run+'\\..\\request.json']){
      assert.throws(()=>recordingPath(p,false));
  }
  assert.throws(()=>recordingPath(join(work,'started.json'),true));
  assert.throws(()=>recordingPath(join(run,'frames'),false));
});
}
