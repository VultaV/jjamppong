// Review a completed QA minute from disk. Never modify the trace or request input.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readdirSync} from 'node:fs';
import {location,replay} from './pilot-review.mjs';
import {nativeProof} from './water-pilot.mjs';
import {retainStats} from './lmb-retain-stats.mjs';
import {minuteEnd,slowFrames} from './pilot-lows.mjs';
import {span} from './pilot-pair.mjs';
import {isNativeMinute,isMinute,focusEngine,qualityProof} from './pilot-quality.mjs';
import {assessNative} from './native-check.mjs';
import {parseOffResults} from './offresults.mjs';
import {read} from './vram-package.mjs';
import {hash} from './launch.mjs';
import {report} from './lmb-report.mjs';
import {records} from './pad.mjs';
import {checkAnchors} from './lmb-anchor-check.mjs';

const expected=['armed','begin','right','right_end','left','left_end','done'];
export function minuteWindow(log,snap,values,captures){
 assert(Number.isSafeInteger(snap)&&snap>0&&captures.has(snap));
 assert(!/camera minute veto|interrupted=true|QA refused|capture: picture not saved|0x887a00(?:0[567]|20)|GPU page fault|device removed:|panicked at/i.test(log));
 const {rows,tail}=records(log);
 assert(!tail&&rows[0]==='pad ready');
 assert(rows.length===15||rows.length===16);
 const start=/^started seq=7 id=(\d+) frame=(\d+) action=CameraMinute$/.exec(rows[13]);
 const end=/^released seq=7 frame=(\d+) interrupted=false$/.exec(rows[14]);
 assert(start&&end&&+start[1]===snap&&+start[2]>=snap&&+start[2]-snap<=30);
 if(rows.length===16){
   const stop=/^stopped frame=(\d+)$/.exec(rows[15]);assert(stop&&+stop[1]>=+end[1]);
 }
 const events=log.split(/\r?\n/).filter(s=>s.includes('Jjamppong camera minute')).map(s=>{
   const m=/^(\S+Z)\s+INFO\s+larp_hle::modules::gameinput::bench: Jjamppong camera minute v1 event="([a-z_]+)" frame=(\d+) elapsed_ms=(\d+)$/.exec(s);
   assert(m);
   const e={name:m[2],frame:+m[3],ms:+m[4],utc:Date.parse(m[1])};
   assert([e.utc,e.frame,e.ms].every(Number.isSafeInteger));
   return e;
 });
 assert.deepEqual(events.map(e=>e.name),expected);
 const [armed,begin,right,r,left,l,done]=events;
 assert(armed.frame===+start[2]&&done.frame===+end[1]&&armed.ms===0);
 for(const [i,e] of events.entries()){
   assert(Math.abs(e.utc-armed.utc-e.ms)<150,'wall clock discontinuity');
   if(i)assert(e.ms>events[i-1].ms&&e.frame>events[i-1].frame);
 }
 for(const [e,at] of [[begin,2000],[right,22000],[left,37000],[done,64000]])
   assert(e.ms>=at&&e.ms<=at+500);
 for(const [a,b] of [[right,r],[left,l]])assert(b.frame-a.frame===10&&b.ms-a.ms<1250);
 const first=begin.frame+1,last=minuteEnd(values,first);
 assert(last<done.frame&&l.frame<last&&done.frame-1<=values.length);
 for(const f of captures)assert(f<=armed.frame||f>done.frame,'capture during timed session');
 for(const event of events.slice(1)){
   const elapsed=values.slice(armed.frame-1,event.frame-1).reduce((a,b)=>a+b,0);
   assert(Math.abs(elapsed/1000-event.ms)<180,'event clock disagrees with Present intervals');
 }
 return {first,last,events};
}
// The older full-run audit requires 60 s *between sampled draws*. A 60 s
// timing window has shorter sample coverage. Keep its startup and routing
// checks, then inspect the actual measured frame range independently.
export function nativeMinuteProof(req,log,{first,last}){
 assert(req.mode==='off'&&req.profile==='4k30'&&req.cap===30&&req.scale===null&&req.titleScale==='1/1');
 assert(req.guardProfile===true&&req.requiredExtent==='3840x2160'&&req.requiredPages===32768);
 assert(req.rt==='hardware'&&req.fg===false&&req.oneQueue===true);
 assert.deepEqual(req.output,[3840,2160]);
 const options={RESOLUTION:'3840x2160',FRAME_RATE:'30',UPSCALER:'off',RT:'hardware',FRAME_GENERATION:'off'};
 for(const [k,v] of Object.entries(options))assert.equal(req.memory['LARP_'+k],v,k);
 assert(!Object.keys(req.memory).some(k=>/^LARP_(?:FSR_PATH|UPSCALER_SCALE)$/i.test(k)));
 assert(Number.isSafeInteger(first)&&Number.isSafeInteger(last)&&first>1&&last>=first);
 assert(nativeProof(log).length,'missing post-ready native route');
 const {signals,record}=assessNative(log,{},32768);
 for(const key of ['version','memory','ownsBudget','verifiedPages','verifiedHeap','noFailure'])
   assert.equal(signals[key],true,'native guard '+key);
 const blocked=record.reasons.filter(s=>/^(invalid_|missing_|repeated_rt_init|fg_not_excluded|external_upscaler_not_excluded|rt_not_verified|output_not_consistently_4k|unknown_shadow_commands|gpu_fault)/.test(s));
 assert.deepEqual(blocked,[],'conflicting native route or malformed evidence');
 const {route,fg,rtEnabled,rtTier}=record.controls;
 assert(route.status==='mode_6_layer_not_requested'&&route.fsrDispatchLines===0);
 assert(fg==='no_request_or_route_in_samples'&&rtEnabled&&rtTier==='1.1');
 const thirds=[[],[],[]];
 let capWrites=0;
 for(const line of log.split(/\r?\n/)){
   if(line.includes('LARP_FRAME_RATE')){
     // The title logs changes only. An unchanged cap has no write receipt.
     assert(/made 30 \(LARP_FRAME_RATE\)$/.test(line),'unexpected frame cap');
     capWrites++;
   }
   const marker=/Jjamppong (?:MRT candidate present_counter|presentation route frame)=(\d+) /.exec(line);
   if(!marker)continue;
   const n=+marker[1];
   if(first<=n&&n<=last)thirds[Math.floor(3*(n-first)/(last-first+1))].push(line);
 }
 const samples=thirds.map(lines=>{
   const {mrt,presentation:p,anomalies}=parseOffResults(lines.join('\n'));
   assert(!anomalies.count&&p.samples&&p.swap['3840x2160']===p.samples&&!p.mismatches,'missing 4K presentation samples');
   // A clipped scissor can be intentional. Count only full views and
   // reject conflicting render/depth extents even on a clipped example.
   const q=mrt.qualified;
   assert(q.samples>0&&q.sizes['3840x2160']===q.samples,'missing full native MRT samples');
   for(const sizes of [mrt.color,mrt.depth,mrt.swap])assert.equal(sizes['3840x2160'],mrt.samples,'mixed native MRT extents');
   assert.equal(mrt.viewport['0,0,3840,2160'],mrt.samples,'mixed native MRT viewports');
   return {presentSamples:p.samples,matchedMrt:q.samples,mrtCounters:q.counters,clipped:mrt.excluded.scissor??0};
 });
 return {pages:req.requiredPages,extent:req.requiredExtent,requestedCap:req.cap,capWrites,
   route:route.status,rtTier,fg,samplesByFrameThird:samples,
   scope:'Full viewport and scissor examples in each third of the frame range. Draw counters sample recorded commands and cannot certify every displayed pixel.'};
}

export async function reviewMinute(id){
 const {req,run,frames,folder,arm}=location(id);
 assert(isMinute(req.sha256));
 const {code,signal}=JSON.parse(read(join(run,'exit.json')));
 assert(code===0&&signal===null);
 const proof=await replay(id);
 assert.deepEqual(proof.proof.map(p=>p.op),['player','wake','pan-right','pan-left','tilt-up','tilt-down']);
 const receipt=JSON.parse(read(join(folder,'minute-'+arm+'.json')));
 const snap=receipt.frame;
 assert(receipt.id===id&&Number.isSafeInteger(snap)&&snap>proof.proof.at(-1).frames[2]);
 assert.equal(receipt.digest,hash(read(join(frames,'frame-'+snap+'.png'))));
 const bench=join(frames,'bench');
 assert.equal(read(join(bench,'step-007.txt')).toString(),snap+' camera-minute\n');
 assert.equal(readdirSync(bench).filter(s=>/^step-/i.test(s)).length,7);
 const raw=read(join(run,'play.log.err')),data=report(raw),log=raw.toString();
 const hostMaps=log.split(/\r?\n/).filter(s=>s.includes('Jjamppong LMB host stripes v1'));
 if(req.sha256===focusEngine&&req.hostMap!=='base'){
   const map={mix4:'Mixed(12)',mix16:'Mixed(14)',rotate16:'Rotated(14)'}[req.hostMap];
   const size=req.hostMap==='mix4'?4096:16384;
   assert(hostMaps.some(s=>s.includes('locks='+size+' map='+map)),'host mapping unconfirmed');
   assert(hostMaps.every(s=>s.includes('map='+map.split('(')[0]+'(')));
 }else assert.equal(hostMaps.length,0);
 assert.equal(data.sha256,proof.logPrefixSHA256);
 assert.equal(receipt.release,data.qa[14]);
 const {flags:f,intervals}=data.water;
 assert(f.hostRtOn&&!f.hostRtOff&&!f.deviceFaultMarker&&!f.panicMarker&&!f.samplesWithFg&&!f.samplesRequestingFg);
 const framesText=read(join(run,'frametimes.us')).toString().split(/\r?\n/);
 assert.equal(framesText.pop(),'');
 const values=framesText.map(x=>{assert(/^[1-9]\d*$/.test(x)&&+x<=0xffffffff);return +x});
 const saved=new Set(readdirSync(frames).flatMap(s=>{
   const m=/^frame-(\d+)\.png$/.exec(s);return m?[+m[1]]:[];
 }));
 const {first,last,events}=minuteWindow(log,snap,values,saved);
 const window=span(intervals,first,last,values,req.cap);
 const snapshots=log.split(/\r?\n/).filter(s=>s.includes('Jjamppong card snapshot'));
 assert.equal(snapshots.length,req.cardSnapshot?1:0,'unexpected card snapshot mode');
 if(req.cardSnapshot){
   const m=/^(\S+Z)\s+INFO\s+larp_gpu::barriers: Jjamppong card snapshot v1 enabled$/.exec(snapshots[0]);
   assert(m&&Date.parse(m[1])<Date.parse(window.startUtc),'no copy implementation evidence before measurement');
 }
 const inWindow=s=>Date.parse(s)>=Date.parse(window.startUtc)&&Date.parse(s)<=Date.parse(window.endUtc);
 const native=isNativeMinute(req.sha256)?nativeMinuteProof(req,log,window):null;
 const dispatch=native?[]:qualityProof(log).filter(inWindow);
 if(!native)assert(dispatch.length>=2);
 const inRange=m=>+m[1]>=first&&+m[1]<=last;
 const routes=[...log.matchAll(/Jjamppong presentation route frame=(\d+) .*swap_w=(\d+) swap_h=(\d+) /g)].filter(inRange);
 assert(routes.length&&routes.every(m=>m[2]==='3840'&&m[3]==='2160'));
 const matchedMrt=native?native.samplesByFrameThird.reduce((n,s)=>n+s.matchedMrt,0):
   [...log.matchAll(/MRT candidate present_counter=(\d+).*? color_w=2560 color_h=1440 depth_w=2560 depth_h=1440\b/g)].filter(inRange).length;
 assert(matchedMrt);
 assert(window.coveringIntervals.through.every(t=>intervals.find(row=>row.through===t).rt.site_drops===0),'RT skips or missing evidence');
 const anchors=checkAnchors(log,window.coveringIntervals.through,req.anchorMode);
 const retention=retainStats(log,window,req.retainUploads===true);
 return {id,source:req.verified.source,exe:req.sha256,hostMap:req.hostMap??'original',hostMaps,logHash:data.sha256,save:req.fullDigest,events,window,
   ...(retention?{retention}:{}),
   ...(anchors?{anchors}:{}),...(native?{native}:{}),
   slowest:slowFrames(values,window,saved),dispatches:dispatch.length,presentSamples:routes.length,matchedMrt,
   notes:'Closed 60-second timed QA camera window. Saved frames excluded by rejection of the entire trial. No movement route or image-quality certification.'};
}
if(import.meta.main){
 assert.equal(process.argv.length,3);
 console.log(JSON.stringify(await reviewMinute(process.argv[2]),null,2));
}
