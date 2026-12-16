import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {tlasGpu} from './lmb-tlas67-gpu.mjs';

// Entirely synthetic. Only the record grammar and shader identifiers are real.
const epoch=Date.UTC(2041,3,5);
const stamp=ms=>new Date(epoch+ms).toISOString();
const hash=text=>createHash('sha256').update(text).digest('hex');
const build='layer: ray-tracing structure builds';

function report(i){
  const end=2500+5000*i;
  const dense=i<=1;
  const frames=dense?150:120, hz=dense?2000000:1000000;
  const ticks=us=>frames*(hz/1000000)*us;
  const shadow=dense?2800:1000, compute=shadow+2000, layer=dense?3250:1000;
  const total=5000+compute+layer+500;
  const entries=[
    'pixel.aaaaaaaaaaaaaaaa.'+ticks(5000),
    'compute.002e93a6cc2aa355.'+ticks(shadow),
    'compute.96ccb14ef981fd85.'+ticks(600),
    'compute.39f0e9aeb156a61c.'+ticks(400),
    'compute.34fb51b8a0312e82.'+ticks(250)
  ];
  const sums=' INFO larp_gpu::jjam_sums: Jjamppong GPU sums v1 queue=';
  const card=stamp(end)+' INFO larp_gpu::cardzones: ';
  const ranked=[
    'draw 5.000 (5.0, 1.500)',
    'compute '+(compute/1000).toFixed(3)+' (8.0, 1.100)',
    build+(dense?' 3.250 (11.0, 0.500)':' 1.000 (2.0, 0.750)'),
    'other 0.500 (1.0, 0.500)',
    'between lists 0.375 (2.0, 0.250)',
    'between lists: compute after '+build+' 0.125 (1.0, 0.125)'
  ];
  return [
    stamp(end-2)+sums+'graphics frames='+frames+' hz='+hz+' kinds=4 stretches='+frames*(dense?25:16)+
      ' total='+ticks(total)+' draw='+ticks(5000)+' compute='+ticks(compute)+' fsr=0 layer='+ticks(layer)+
      ' other='+ticks(500)+' min_us=25 draw_tail=0 compute_tail='+ticks(750)+' fsr_errors=0 entries='+entries.join(','),
    stamp(end-1)+sums+'compute frames='+frames+' hz=0 kinds=0 stretches=0 total=0 draw=0 compute=0'+
      ' fsr=0 layer=0 other=0 min_us=25 draw_tail=0 compute_tail=0 fsr_errors=0 entries=-',
    card+"the card's time by what ran (LARP_CARD_TIMES), per frame over "+frames+' frames: graphics queue '+
      (total/1000).toFixed(2)+' ms in 4 kinds, compute queue 0.00 ms in 0 kinds, 0.0 marks not taken (list full)'+
      '; the heaviest as ms a frame (stretches a frame, the longest stretch in ms): '+ranked.join('; ')+
      "; the draws of all pipelines by their last stage's program (the pixel program where there is one), "+
      'the heaviest thirty of 1 as ms a frame: pixel 5.000',
    card+'the time submissions stood sent and not begun (LARP_CARD_TIMES), per frame over '+frames+
      ' frames, by the waits put on their queue ahead of them: behind a wait for the copy queue 0.250 ms in 2.0 stretches,'+
      ' of them 0.100 ms in 1.0 before a submission sent under 1 ms before the list ahead of it ended or after; '+
      '1.0 were sent before that, by 0.20 ms on average and 0.30 at most'
  ];
}

function fixture(edit=lines=>lines){
  const events=[
    ['armed',0,90,-500],['begin',0,100,0],['right',10000,370,10000],
    ['right_end',20000,610,20000],['left',30000,850,30000],
    ['left_end',40000,1090,40000],['done',60050,1571,60050]
  ].map(([name,ms,frame,offset])=>({name,frame,ms,utc:epoch+offset}));
  const lines=events.map(e=>new Date(e.utc).toISOString()+
    ' INFO larp_hle::modules::gameinput::bench: Jjamppong camera minute v1 event="'+e.name+
    '" frame='+e.frame+' elapsed_ms='+e.ms);
  for(let i=0;i<12;i++)lines.push(...(i===1?edit(report(i)):report(i)));
  const log=lines.sort((a,b)=>Date.parse(a.split(' ')[0])-Date.parse(b.split(' ')[0])).join('\r\n')+'\r\n';
  const review={
    id:'synthetic',exe:hash('fictional engine'),logHash:hash(log),events,dispatches:0,
    native:{extent:'3840x2160',rtTier:'1.1',requestedCap:30,
      fg:'no_request_or_route_in_samples',route:'mode_6_layer_not_requested'},
    window:{startUtc:stamp(0),endUtc:stamp(60000),targetFps:30,totalUs:60000000,
      frames:1470,first:101,last:1570,maxMs:50}
  };
  return [log,review];
}

test('whole intervals use frame weights and their own clock, excluding the partial first report',()=>{
  const [log,review]=fixture();
  const g=tlasGpu(log,review);
  assert.deepEqual(g,tlasGpu(Buffer.from(log),review));
  assert.equal(g.reports,11);
  assert.equal(g.frames,1350);
  assert.equal(g.rows[0].start,stamp(2500));
  assert.equal(g.rows.at(-1).end,stamp(57500));
  // 150 frames at 3.25 ms and 1,200 at 1 ms. An interval average would be 1.204545.
  assert.equal(g.rtStretchesPerFrame,3);
  assert.deepEqual(g.msPerFrame,{
    graphics:9.95,draw:5,compute:3.2,layer:1.25,other:0.5,rtBuild:1.25,
    betweenLists:0.375,copyWait:0.25,shadow002e:1.2,shadow96cc:0.6,shadowPair:1.8,
    compute39f0:0.4,reflection34fb:0.25,gather2dc3:null,gather940c:null
  });
  assert.match(g.limits.join(' '),/BLAS and TLAS/);
  assert.match(g.limits.join(' '),/overlap/);
});

test('the review binds exact log bytes, camera events and a full minute',()=>{
  const [log,r]=fixture();
  assert.throws(()=>tlasGpu(log+' ',r),/log hash mismatch/);
  assert.throws(()=>tlasGpu(log,{...r,events:r.events.slice(1)}),/camera events/);
  assert.throws(()=>tlasGpu(log,{...r,window:{...r.window,first:102,last:1571}}),/camera window/);
  assert.throws(()=>tlasGpu(log,{...r,window:{...r.window,totalUs:59999999}}),/complete minute/);
});

test('native RT validation rejects FSR, FG and contradictory review metadata',()=>{
  const [log,r]=fixture();
  for(const patch of [{extent:'2560x1440'},{requestedCap:60},{rtTier:'0'},{fg:'on'},{route:'fsr'}])
    assert.throws(()=>tlasGpu(log,{...r,native:{...r.native,...patch}}),/native 4K RT/);
  assert.throws(()=>tlasGpu(log,{...r,dispatches:1}),/native 4K RT/);
  assert.throws(()=>tlasGpu(...fixture(lines=>[...lines,stamp(7500)+' INFO Jjamppong FSR dispatch'])),/FSR activity/);
  assert.throws(()=>tlasGpu(...fixture(replace('fsr_errors=0','fsr_errors=1'))),/native FSR/);
});

// Rehash each changed fixture so a hash error cannot hide a decoder failure.
function replace(from,to){
  return lines=>{
    const changed=lines.map(s=>s.replace(from,to));
    assert.notDeepEqual(changed,lines);
    return changed;
  };
}

test('missing samples, marks and required groups fail even with a nested RT gap label',()=>{
  assert.throws(()=>tlasGpu(...fixture(()=>[])),/five-second/);
  assert.throws(()=>tlasGpu(...fixture(lines=>lines.filter(s=>!s.includes('queue=compute')))),/unpaired card/);
  assert.throws(()=>tlasGpu(...fixture(replace('0.0 marks','0.1 marks'))),/lost GPU marks/);
  assert.throws(()=>tlasGpu(...fixture(replace(build+' 3.250','other work 3.250'))),/RT build stretch/);
  for(const key of ['002e93a6cc2aa355','96ccb14ef981fd85','39f0e9aeb156a61c'])
    assert.throws(()=>tlasGpu(...fixture(replace(key,'bbbbbbbbbbbbbbbb'))),/missing compute group/);
});

test('an optional group or wait missing in one report remains unknown across the minute',()=>{
  const g=tlasGpu(...fixture(lines=>replace('34fb51b8a0312e82','cccccccccccccccc')(lines.slice(0,3))));
  for(const key of ['reflection34fb','copyWait']){
    assert.equal(g.rows[0].msPerFrame[key],null);
    assert.equal(g.rows[1].msPerFrame[key],0.25);
    assert.equal(g.msPerFrame[key],null);
  }
  assert.equal(g.msPerFrame.rtBuild,1.25);
});
