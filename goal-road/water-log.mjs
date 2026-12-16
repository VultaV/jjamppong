// node goal-road/water-log.mjs path/to/play.log.err [--counter N]
// Parse an offline snapshot. Never run the game or reproduce arbitrary log text.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const hashes=new Set(('07fb4c723c4241ed 1aa247ed3653b616 5dc3b25986622949 6871d6e4b3ac9a10 '+
  '6f225b641c5b0708 926c46bab3b86bd6 a10179ab7eda0dc3 cad2edef5ecea3ba d3c330847c597f3c '+
  'd72397c79be4bd1a ecbdc68c0c21db6f').split(' '));
const variants=new Set(['replacement','translation','lean','fallback','quad']);
const rt='builds updates tops rehydrates copies refused site_drops';
const waits='present_us gpu_wait_us pso_wait_us';
const schema={
  batch:'at keys dropped',
  direct:'at shader variant logical calls gx gy gz part_x last_x',
  indirect:'at shader variant logical calls limit',
  interval:'through elapsed_us frames max_us over100 timed '+waits+' rt_valid '+rt+' memory_valid budget_frame used budget',
  presentation:'frame scene_w scene_h swap_w swap_h requested generated_each running xefg_requested xefg dlssfg_presented',
  upscaler:'picked answered layer_wanted',
};
const bool=new Set('timed rt_valid memory_valid running xefg_requested xefg dlssfg_presented layer_wanted'.split(' '));
function integer(n){
  assert(Number.isSafeInteger(n)&&n>=0,'invalid or unsafe unsigned integer');
  return n;
}
function fields(kind,text){
  const result={};
  for(const pair of text.trim().split(/\s+/)){
    const m=/^([a-z_][a-z0-9_]*)=(?:"([a-z0-9_]+)"|([a-z0-9_]+))$/.exec(pair);
    assert(m,'malformed field');
    const [,k,q,bare]=m,v=q??bare;
    assert(schema[kind].split(' ').includes(k)&&!Object.hasOwn(result,k),'unexpected or duplicate field');
    if(k==='shader'||k==='variant'){
      assert((k==='shader'?hashes:variants).has(v),'unknown water shader or variant');
      result[k]=v;
    }else if(bool.has(k)){
      assert(bare==='true'||bare==='false','invalid boolean');
      result[k]=bare==='true';
    }else{
      assert(/^(0|[1-9]\d*)$/.test(bare),'invalid number');
      result[k]=integer(+bare);
    }
  }
  assert(Object.keys(result).length===schema[kind].split(' ').length,'missing field');
  return result;
}
const take=(row,names)=>Object.fromEntries(names.split(' ').map(k=>[k,row[k]]));
function timing(row,previous,utc){
  const {through,elapsed_us,frames,max_us,over100,timed,rt_valid,memory_valid}=row;
  assert(frames>0&&elapsed_us>=1e7&&through>=frames&&max_us<=elapsed_us&&over100<=frames&&
    (max_us>100000)===(over100>0)&&(!previous||through>previous.through),'invalid timing window');
  const rtCounts=take(row,rt);
  assert(rt_valid||Object.values(rtCounts).every(x=>x===0),'nonzero reset counters');
  assert(memory_valid||!(row.budget_frame||row.used||row.budget),'invalid memory snapshot');
  return {utc,through,frames,elapsed_us,fps:+(frames*1e6/elapsed_us).toFixed(4),max_us,over100,
    counterGap:previous?through-previous.through-frames:null,
    timed,waitsUs:timed?take(row,waits):null,rt:rt_valid?rtCounts:null,
    cachedMemory:memory_valid&&row.budget>0?take(row,'budget_frame used budget'):null};
}
function command(kind,text,batch,counter,groups){
  const halves=text.split(/\s+counts=/);
  assert(halves.length===2&&/^[\d,\s[\]]+$/.test(halves[1]),'invalid counts field');
  const {at,shader,variant,logical,calls,...shape}=fields(kind,halves[0]);
  assert(batch&&batch.at===at&&batch.seen.size<batch.keys&&logical>0,'orphan or extra command');
  assert(Object.values(shape).every(n=>n>0&&n<=0xffffffff),'invalid dimensions or limit');
  if(kind==='direct'){
    const {gx,part_x,last_x}=shape;
    assert(calls===1?part_x===gx&&last_x===gx:
      calls===Math.ceil(gx/65535)&&part_x===65535&&last_x===gx-(calls-1)*65535,'invalid split');
  }else assert(calls===1||calls===4,'invalid indirect calls');
  const key=[shader,variant,kind,calls,...Object.keys(shape).sort().map(k=>shape[k])].join('/');
  assert(!batch.seen.has(key),'duplicate batch key');
  batch.seen.add(key);
  const spans=JSON.parse(halves[1]);
  assert(Array.isArray(spans)&&spans.length&&spans.length<=4096,'invalid run array');
  let last=-1,all=0,selected=0;
  for(const span of spans){
    assert(Array.isArray(span)&&span.length===3,'invalid run');
    const [a,b,n]=span.map(integer);
    assert(n>0&&a<=b&&a>last&&a>=batch.floor&&b<=at,'invalid counter range');
    batch.points+=b-a+1;
    assert(batch.points<=4096,'too many batch points');
    all=integer(all+(b-a+1)*n);
    if(counter!==null&&a<=counter&&counter<=b)selected=n;
    last=b;
  }
  assert(all===logical,'logical count mismatch');
  const count=counter===null?all:selected;
  if(!count)return;
  const row=groups.get(key)??{shader,variant,kind,callsPerCommand:calls,...shape,commands:0,apiCalls:0};
  row.commands=integer(row.commands+count);
  row.apiCalls=integer(row.commands*calls);
  groups.set(key,row);
}

export function parseWater(text,counter=null){
  if(counter!==null)integer(counter);
  const groups=new Map(),windows=[],presentation=[],upscaler=[];
  let batch=null,batches=0,anchors=0,lineNo=0;
  const flags={hostRtOn:false,hostRtOff:false,deviceFaultMarker:false,panicMarker:false};
  const close=()=>assert(!batch||batch.seen.size===batch.keys,'incomplete batch');
  for(const raw of text.replace(/^\uFEFF/,'').split(/\r?\n/)){
    lineNo++;
    const line=raw.replace(/\x1b\[[0-9;]*m/g,'').trim();
    try{
      const match=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)\s+INFO\s+([\w:]+): (.*)$/.exec(line);
      if(/\b(?:DXGI_ERROR_DEVICE_(?:HUNG|REMOVED|RESET)|0x887a000[567])\b/i.test(line))flags.deviceFaultMarker=true;
      if(/\bpanicked at\b/i.test(line))flags.panicMarker=true;
      if(!match){
        assert(!/larp_gpu::water_(?:report|interval): Jjamppong water /.test(line),'invalid water prefix');
        continue;
      }
      const [,utc,source,msg]=match;
      if(source==='larp_gpu::host'&&msg.startsWith('times between presents over '))anchors++;
      if(source==='larp_gpu::rt'){
        if(/^host ray tracing: on\b/.test(msg))flags.hostRtOn=true;
        if(/^host ray tracing: off\b/.test(msg))flags.hostRtOff=true;
      }
      if(source==='larp_gpu::host'&&msg.startsWith('Jjamppong presentation route ')){
        const row=fields('presentation',msg.slice('Jjamppong presentation route '.length));
        const fgObserved=!!(row.generated_each||row.running||row.xefg||row.dlssfg_presented);
        presentation.push({utc,...row,fgObserved});
      }
      if(source==='vodka::hooks'&&msg.startsWith('Jjamppong upscaler route '))
        upscaler.push({utc,...fields('upscaler',msg.slice('Jjamppong upscaler route '.length))});
      if(!/^larp_gpu::water_(?:report|interval)$/.test(source))continue;
      const m=/^Jjamppong water (batch|interval|direct|indirect) v1 (.+)$/.exec(msg);
      assert(m&&Number.isFinite(Date.parse(utc)),'unknown water format');
      const [,kind,body]=m;
      assert((kind==='interval')===source.endsWith('interval'),'water source mismatch');
      if(kind==='interval'){
        windows.push(timing(fields(kind,body),windows.at(-1),utc));
      }else if(kind==='batch'){
        close();
        const {at,keys,dropped}=fields(kind,body);
        const floor=batch?.at??0;
        assert(!dropped,'dropped observations');
        assert(at>floor&&keys<=64,'bad batch boundary or key count');
        batch={at,keys,floor,seen:new Set(),points:0};
        batches++;
      }else command(kind,body,batch,counter,groups);
    }catch(error){throw new Error('line '+lineNo+': '+error.message);}
  }
  close();
  assert(batch,'no water batches');
  assert(!anchors||anchors===batches,'missing batch or Present report');
  const records=[...groups.values()];
  const byShader={},totals={direct:0,indirect:0,directCalls:0,indirectCalls:0};
  for(const {shader,kind,commands,apiCalls} of records){
    const counts=byShader[shader]??={direct:0,indirect:0};
    counts[kind]=integer(counts[kind]+commands);
    totals[kind]=integer(totals[kind]+commands);
    totals[kind+'Calls']=integer(totals[kind+'Calls']+apiCalls);
  }
  const nearest=(a,k)=>counter===null?null:a.reduce((b,x)=>
    !b||Math.abs(x[k]-counter)<Math.abs(b[k]-counter)?x:b,null);
  // Only a preceding, contiguous observation establishes a lower bound.
  const chosen=counter===null?windows:windows.filter(w=>
    w.counterGap===0&&counter>w.through-w.frames&&counter<=w.through);
  return {schema:1,counter,batches,anchors,lastDrain:batch.at,
    counterClosed:counter===null?null:counter<batch.at,
    totals,byShader,records,intervalRows:windows.length,intervals:chosen,
    flags:{...flags,upscaler,presentationSamples:presentation.length,
      samplesWithFg:presentation.filter(x=>x.fgObserved).length,
      samplesRequestingFg:presentation.filter(x=>x.requested||x.xefg_requested).length,
      nearestRoute:nearest(presentation,'frame'),lastRoute:presentation.at(-1)??null},
    limits:[
      'Recorded CPU commands only. Queue counters advance before Present finishes. Lists may be discarded or replayed.',
      'Indirect limit is a ceiling. GPU groups and completed work are unknown. No image result is inferred.',
      'Counts cover logged batches. The final counter may continue across a drain. Missing whole log sections cannot be excluded.',
      'Counter selection excludes the first and discontinuous intervals. Timing windows are approximate. Waits may overlap.',
      'Memory values are cached bytes of unknown age. budget_frame and through use different counters. A zero budget is unavailable.',
      'site_drops counts site records. Route samples do not prove internal resolution or all-frame FG state.'
    ]};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const args=process.argv.slice(2);
    assert(args.length===1||(args.length===3&&args[1]==='--counter'&&/^(0|[1-9]\d*)$/.test(args[2])),
      'usage: node water-log.mjs play.log.err [--counter N]');
    const bytes=readFileSync(args[0]);
    assert(bytes.at(-1)===10,'snapshot must end with a complete line');
    console.log(JSON.stringify(parseWater(bytes.toString('utf8'),args.length===3?Number(args[2]):null),null,2));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
