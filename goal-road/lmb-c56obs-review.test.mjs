import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {Script} from 'node:vm';
import {execFileSync} from 'node:child_process';
import {base,read} from './vram-package.mjs';
import {location} from './pilot-review.mjs';
import {parse} from './lmb-c56obs-review.mjs';
const dir=join(base,'reports/vram/lmb-c56obs');
test('only complete CPU bins count, including both partial bins overstates the window',()=>{
 const saved=JSON.parse(read(join(dir,'result.json')));
 const log=read(join(location('lmb-pad-36').run,'play.log.err')).toString();
 const w=JSON.parse(read(join(dir,'metrics-36.json'))).window;
 const scan=parse(log,w);
 assert.deepEqual(scan,saved.observed);
 assert(scan.whole.firstFrame>=w.first&&scan.whole.lastFrame<=w.last);
 assert(scan.whole.totals.frames<w.frames&&scan.overlap.totals.frames>w.frames);
 assert(scan.whole.totals.links>0&&scan.whole.totals.other>0);
 assert.equal(scan.whole.totals.heads+scan.whole.totals.links+scan.whole.totals.other,scan.whole.submittedDirect);
 const event=log.split(/\r?\n/).find(l=>l.includes('C56 recorded v1 through='+scan.whole.lastFrame+' '));
 assert(event);
 for(const invalid of ['',event+'\n'+event,event.replace('reset=false','reset=true'),
     event.replace(/ links=\d+/,' links=-1'),event.replace(/through=\d+/,'through=1')]){
    assert.throws(()=>parse(log.replace(event,invalid),w));
 }
 assert.throws(()=>parse(log,{...w,frames:w.frames+1}));
});
test('36 observer chart and raw reports replay from the game, not the synthetic probe alone',()=>{
 const html=read(join(dir,'frames-29-36.html'));
 for(const s of ['29차와 36차','연속 복사 횟수 계측','기존 동기화'])assert(html.includes(s));
 const scripts=[...html.toString().matchAll(/<script>([\s\S]*?)<\/script>/g)];
 assert(scripts.length>0);
 for(const [,s] of scripts)new Script(s);
 assert.deepEqual(html,execFileSync(process.execPath,[join(import.meta.dirname,'lmb-frames-view.mjs'),'29','36'],{windowsHide:true,timeout:90000}));
});
