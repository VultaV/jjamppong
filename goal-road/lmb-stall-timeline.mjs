// Offline evidence from closed sessions. Usage: node lmb-stall-timeline.mjs [29 38 39 40 41]
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {read} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
import {location} from './pilot-review.mjs';
import {fenceSample} from './lmb-relay-review.mjs';

const defaults=Object.freeze([29,38,39,40]);
const bench='larp_hle::modules::gameinput::bench',host='larp_gpu::host';
const pipe='larp_gpu::pipeline::make',stall='larp_gpu::stall';
const rounded=x=>Math.round(x*1000)/1000;
function micros(at){
    const m=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?Z$/.exec(at);
    assert(m&&Number.isFinite(Date.parse(at))&&new Date(at).toISOString().startsWith(m[1]),'invalid UTC timestamp');
    const us=Date.parse(m[1]+'Z')*1000+Number((m[2]??'').padEnd(6,'0'));
    assert(Number.isSafeInteger(us));
    return us;
}
function progress(rows){
    for(let i=1;i<rows.length;i++)assert(rows[i].fromPlayerMs>=rows[i-1].fromPlayerMs&&
        rows[i].frame>=rows[i-1].frame,'nonmonotonic frame samples');
    const delta=rows.length>=2?rows.at(-1).frame-rows[0].frame:null;
    return {count:rows.length,first:rows[0]??null,last:rows.at(-1)??null,delta,
        advanced:delta===null?null:delta>0};
}

export function parseStallTimeline(text,exit){
    assert(typeof text==='string'&&text.endsWith('\n'),'incomplete closed log');
    assert(Number.isInteger(exit.code)&&exit.signal===null,'expected a recorded process exit');
    const entries=[];
    for(const [n,line] of text.split(/\r?\n/).entries()){
        const m=/^(\S+Z)\s+(INFO|WARN|ERROR)\s+([\w:]+):\s+(.+)$/.exec(line);
        if(m)entries.push({line:n+1,at:m[1],level:m[2],target:m[3],msg:m[4]});
    }
    function rows(target,level,re){
        return entries.flatMap(e=>{
            if(e.target!==target||e.level!==level)return [];
            const m=re.exec(e.msg);
            return m?[{...e,args:m.slice(1)}]:[];
        });
    }
    function one(target,level,re,required=false){
        const found=rows(target,level,re);
        assert(found.length<=1&&(!required||found.length===1),'missing or repeated event '+re.source);
        return found[0];
    }
    const start=one(bench,'INFO',/^Jjamppong QA started seq=1 id=(\d+) frame=(\d+) action=Player$/,true);
    const release=one(bench,'INFO',/^Jjamppong QA released seq=1 frame=(\d+) interrupted=false$/,true);
    const t0=micros(start.at);
    const point=(e,extra={})=>e?{line:e.line,at:e.at,fromPlayerMs:(micros(e.at)-t0)/1000,...extra}:null;
    const player=point(start,{id:+start.args[0],frame:+start.args[1]});
    const released=point(release,{frame:+release.args[0]});
    assert(start.line<release.line&&released.fromPlayerMs>=0&&released.frame>=player.frame,'invalid PLAYER order');
    const drain=point(one(pipe,'INFO',/^pipelines: startup queue drained,/));
    const render=one(pipe,'INFO',/^pipelines: the title's render phases are built, it was held until every queued pipeline was made queued_at_its_start=(\d+) ms=(\d+)\b/);
    const renderReady=point(render,{queued:+render?.args[0],heldMs:+render?.args[1]});
    const padReady=point(one(bench,'INFO',/^Jjamppong QA pad ready$/));
    const guestReady=entries.filter(e=>/\bguestReady\b/.test(e.msg)).map(e=>point(e));
    const cameras=rows(bench,'INFO',/^Jjamppong isolated camera v1 frame=(\d+) can_pan=(true|false) why="([^"]+)"$/)
        .map(e=>point(e,{frame:+e.args[0],canPan:e.args[1]==='true',why:e.args[2]}));
    const director=rows(bench,'INFO',/^Jjamppong isolated wake v1 frame=(\d+) can_wake=\w+ can_nudge=\w+ director="gameplay"$/)[0];
    const routes=rows(host,'INFO',/^Jjamppong presentation route frame=(\d+) /).map(e=>point(e,{frame:+e.args[0]}));
    assert(routes.length,'no presentation route evidence');
    const afterReady=events=>renderReady?events.filter(e=>e.fromPlayerMs>renderReady.fromPlayerMs):[];
    const near=routes.findLast(e=>e.fromPlayerMs>=5000&&e.fromPlayerMs<=6700);
    const later=routes.find(e=>e.fromPlayerMs>6700&&e.fromPlayerMs<=8500);
    const hitches=rows(host,'WARN',/^hitch: frame interval exceeded threshold /).map(e=>{
        const get=k=>{
            const m=new RegExp(' '+k+'=(\\d+(?:\\.\\d+)?)(?: |$)').exec(e.msg);
            assert(m&&Number.isFinite(+m[1]),'malformed hitch '+k);
            return +m[1];
        };
        const p=point(e,{dtMs:get('dt_ms'),presentMs:get('present_ms'),gpuWaitMs:get('gpu_wait_ms'),
            psoWaitMs:get('pso_wait_ms'),draws:get('draws')});
        return {...p,approxPresentStartMs:rounded(p.fromPlayerMs-p.presentMs)};
    }).filter(e=>e.fromPlayerMs>=6000&&e.fromPlayerMs<=8000);
    const fences=rows(host,'WARN',/^Jjamppong LMB relay v1 /).map(e=>point(e,{sample:fenceSample(e.msg)}));
    const stalls=rows(stall,'WARN',/^stall: no frame begun for (\d+) s \(frame (\d+)\);/).map(e=>
        point(e,{seconds:+e.args[0],frame:+e.args[1]}));
    const waits=rows(stall,'WARN',/^stall: thread \d+ "larp-relay": CardWait at \S+ for (\d+) ms/).map(e=>
        point(e,{waitMs:+e.args[0]}));
    const error=one(host,'ERROR',/^card wait for the relay exceeded LARP_CARD_WAIT_BOUND_S after (\d+) s, submissions started (\d+), finished (\d+)/);
    const timeout=point(error,{seconds:+error?.args[0],started:error?.args[1],finished:error?.args[2]});
    const post=progress(afterReady(routes)),camera=progress(afterReady(cameras));
    const endMs=(micros(exit.at)-t0)/1000;
    assert([released,renderReady,drain,...hitches,...routes,...cameras,...fences,...waits,...stalls,timeout]
        .every(p=>!p||p.fromPlayerMs<=endMs+1),'event after recorded exit');
    return {player,released,padReady,guestReady,startupDrained:drain,renderReady,
        firstGameplayDirector:point(director,{frame:+director?.args[0]}),
        firstPanAllowed:afterReady(cameras).find(e=>e.canPan)??null,
        near6700:{routes:progress([near,later].filter(Boolean)),hitches,
            drainedBeforeWindow:drain?drain.fromPlayerMs<=6000:null},
        afterRenderReady:{routes:post,camera},
        relay:{fences,allSamplesEqual:fences.length<2?null:fences.every(f=>isDeepStrictEqual(f.sample,fences[0].sample)),
            spanMs:fences.length>=2?rounded(fences.at(-1).fromPlayerMs-fences[0].fromPlayerMs):null,waits,timeout},
        stalls,exit:{...exit,fromPlayerMs:endMs},
        outcome:timeout?'relay-timeout':exit.code!==0?'other-exit':post.advanced?'frame-progress':'unconfirmed'};
}

export function timeline(ids=defaults){
    assert(Array.isArray(ids)&&ids.length>0,'expected trial ids');
    const names=ids.map(id=>{
        assert((typeof id==='string'||Number.isInteger(id))&&/^(?:lmb-pad-)?[1-9]\d?$/.test(id),'invalid trial id');
        return 'lmb-pad-'+String(id).replace(/^lmb-pad-/,'');
    });
    assert.equal(names.length,new Set(names).size,'duplicate trial id');
    const trials=names.map(id=>{
        const {run,file,frames,req}=location(id);
        assert.equal(req.balance,id);
        const end=read(join(run,'exit.json')),raw=read(join(run,'play.log.err')),actions=read(file);
        const facts=parseStallTimeline(raw.toString(),JSON.parse(end));
        const input=JSON.parse(actions.toString().split(/\r?\n/)[0]);
        assert(input.seq===1&&input.action==='player'&&input.changed===true&&input.playerAfter===false&&
            input.status==='released'&&input.before[1]===facts.player.id&&input.after>=facts.released.frame,'PLAYER receipt mismatch');
        assert.equal(read(join(frames,'bench','step-001.txt')).toString(),facts.player.id+' player\n');
        return {id,engine:req.sha256,source:req.verified.source,errSha256:sha(raw),exitSha256:sha(end),
            actionsSha256:sha(actions),...facts};
    });
    return {origin:'QA started seq=1 action=Player in play.log.err. Line numbers are one-based. Times are UTC.',
        scope:[
            'guestReady lists literal messages only. Pad readiness, startup drain, render phases and director state do not guarantee advancing frames.',
            'Hitch records are logged 6000–8000 ms after PLAYER. Warnings can be suppressed during startup. The estimated start subtracts reported Present time from warning time.',
            'The route bracket uses the nearest samples around 6700 ms within 5000–8500 ms. Frame changes are sampled counters, not display completion or gameplay FPS.',
            'Equal fence samples are endpoints only. A relay wait does not establish the cause or prove a GPU reset.'
        ],trials};
}

if(import.meta.main){
    const ids=process.argv.slice(2);
    console.log(JSON.stringify(timeline(ids.length?ids:defaults),null,2));
}
