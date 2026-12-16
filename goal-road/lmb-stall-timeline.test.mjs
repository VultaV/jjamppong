import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStallTimeline,timeline} from './lmb-stall-timeline.mjs';

const {trials}=timeline();
test('closed trials are matched to the original controller receipts and requests',()=>{
    assert.deepEqual(trials.map(t=>t.id),[29,38,39,40].map(n=>'lmb-pad-'+n));
    assert.deepEqual(trials.map(t=>t.player.id),[489,503,484,470]);
    assert.deepEqual(trials.map(t=>t.released.frame),[500,514,495,480]);
    for(const t of trials){
        for(const k of ['actionsSha256','exitSha256','errSha256'])assert.match(t[k],/^[a-f0-9]{64}$/);
        assert(t.padReady.fromPlayerMs<0&&t.released.fromPlayerMs>0);
        assert.equal(t.guestReady.length,0);
        assert(t.renderReady&&t.startupDrained&&t.firstGameplayDirector);
    }
    assert.deepEqual(timeline(['lmb-pad-40',29]).trials,[trials[3],trials[0]]);
    for(const ids of [[],[29,'lmb-pad-29'],['../39'],['pad-40'],[null],[{}],['41 ']])
        assert.throws(()=>timeline(ids));
});

test('controls show sampled frame advance, even with different startup ordering',()=>{
    const [a,b]=trials;
    for(const t of [a,b]){
        assert.equal(t.outcome,'frame-progress');
        assert.deepEqual(t.near6700.hitches,[]);
        assert.equal(t.near6700.routes.delta,61);
        assert(t.afterRenderReady.routes.advanced&&t.afterRenderReady.camera.advanced&&t.firstPanAllowed);
        assert(t.afterRenderReady.camera.first.frame<t.firstPanAllowed.frame);
        assert.equal(t.relay.timeout,null);
        assert.equal(t.relay.allSamplesEqual,null);
        assert.deepEqual(t.stalls,[]);
    }
    assert(a.startupDrained.line<a.renderReady.line&&a.near6700.drainedBeforeWindow);
    assert(b.startupDrained.line>b.renderReady.line&&!b.near6700.drainedBeforeWindow);
});

test('warnings, blocked fences and repeated counters stay distinct from render readiness',()=>{
    for(const [t,frame,dt,present,estimated,target,span] of [
        [trials[2],881,207.3,200.2,6714.752,'3545',25008.481],
        [trials[3],863,207.1,200.1,6660.179,'3478',25010.678]
    ]){
        const {near6700:w,afterRenderReady:p,relay}=t;
        assert.equal(t.outcome,'relay-timeout');
        assert.equal(w.hitches.length,1);
        const h=w.hitches[0];
        assert.deepEqual([h.dtMs,h.presentMs,h.approxPresentStartMs,h.draws,h.psoWaitMs],[dt,present,estimated,18,0]);
        assert.equal(w.routes.first.frame,854);
        assert.equal(w.routes.advanced,null);
        assert.equal(p.routes.count,0);
        assert.equal(p.routes.advanced,null);
        assert.equal(p.camera.advanced,false);
        assert.equal(p.camera.first.frame,frame);
        assert.equal(p.camera.last.frame,frame);
        assert.equal(t.firstGameplayDirector.frame,frame);
        assert.equal(t.firstPanAllowed,null);
        assert.equal(t.stalls[0].frame,frame);
        assert.equal(t.stalls[0].seconds,20);
        assert.equal(relay.timeout.seconds,30);
        assert.equal(relay.fences.length,2);
        assert.equal(relay.fences[0].sample.target,target);
        assert.equal(+relay.fences[0].sample.gfx_done,+target-1);
        assert(relay.allSamplesEqual&&relay.waits.length>=1);
        assert.equal(relay.spanMs,span);
        assert(h.line<relay.fences[0].line&&relay.fences[0].line<t.renderReady.line);
        assert(t.renderReady.line<t.stalls[0].line&&t.stalls[0].line<relay.timeout.line);
    }
});

const bench='INFO larp_hle::modules::gameinput::bench: Jjamppong ';
const route='INFO larp_gpu::host: Jjamppong presentation route frame=';
const pipeline="INFO larp_gpu::pipeline::make: pipelines: the title's render phases are built, it was held until every queued pipeline was made queued_at_its_start=1 ms=5";
const exit={at:'2026-12-16T00:00:09.888Z',code:0,signal:null};
const sample=[
    '2026-12-15T23:59:59.980099Z  '+bench+'QA started seq=1 id=7 frame=10 action=Player',
    '2026-12-16T00:00:00.001100Z  '+bench+'QA released seq=1 frame=13 interrupted=false',
    '2026-12-16T00:00:00.102000Z  INFO qa: guestReady',
    '2026-12-16T00:00:01.000000Z  '+pipeline,
    '2026-12-16T00:00:06.200000Z  '+route+'854 scene_w=3840',
    '2026-12-16T00:00:06.680100Z  WARN larp_gpu::host: hitch: frame interval exceeded threshold dt_ms=240.1 present_ms=0.1 gpu_wait_ms=210.0 pso_wait_ms=0.0 draws=18',
    ''
].join('\r\n');

test('a long interval alone does not imply a Present delay, stall, or frame advance',()=>{
    const s=parseStallTimeline(sample,exit);
    assert.equal(s.released.fromPlayerMs,21.001);
    assert.equal(s.guestReady[0].line,3);
    assert.equal(s.renderReady.line,4);
    assert.equal(s.near6700.hitches[0].presentMs,0.1);
    assert.equal(s.near6700.hitches[0].fromPlayerMs,6700.001);
    assert.equal(s.afterRenderReady.routes.advanced,null);
    assert.equal(s.afterRenderReady.camera.advanced,null);
    assert.equal(s.outcome,'unconfirmed');
    const next='2026-12-16T00:00:07.000000Z  '+route+'915 scene_w=3840\n';
    assert.equal(parseStallTimeline(sample+next,exit).outcome,'frame-progress');
    assert.throws(()=>parseStallTimeline(sample+next.replace('915','731'),exit));
});

test('rejects incomplete, contradictory or malformed evidence',()=>{
    for(const text of [sample.slice(0,-1),sample+sample,sample.replace('interrupted=false','interrupted=true'),
        sample.replace('present_ms=0.1','present_ms=?'),sample.replace('2026-12-15','2026-13-15'),
        sample+'2026-12-16T00:00:08.000000Z  WARN larp_gpu::host: Jjamppong LMB relay v1 queue=graphics\n'])
        assert.throws(()=>parseStallTimeline(text,exit));
    assert.throws(()=>parseStallTimeline(sample,{...exit,at:'2026-12-15T23:59:59Z'}));
});
