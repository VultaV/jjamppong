// Read complete records from one AMD 11 / AMD 3 tracing log.
// native_actions.rs 700-704,751-769 caches the last *layout per seat*.
// Repeated entries or exits can therefore be silent. vehicle.rs 396-439
// maps an unavailable seat read to None even on the debug change path.
import {readFileSync,statSync} from 'node:fs';

const linePrefix=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z)\s+(INFO|DEBUG|WARN|ERROR|TRACE)\s+(\w+(?:::\w+)*): (.*)$/;
const ready=/^pipelines: the title's render phases are built, it was held until every queued pipeline was made(?: [a-z_]+=\d+)*$/;
const layout=/^keyboard controls: active pad sources seat=(Driver|BoatDriver|None) sprint_or_handbrake=(\d{1,2}) jump=(\d{1,2}) crouch_or_horn=(\d{1,2}) reload=(\d{1,2})$/;
const change=/^vehicle controls: seat changed seat=(None|Driver|BoatDriver|AircraftPilot|Passenger) veh_type=(?:None|Some\((\d{1,10})\)) wheelchair=(true|false)$/;
const qa=/^Jjamppong QA started seq=([1-9]\d?) id=([1-9]\d{0,19}) frame=([1-9]\d{0,19}) action=(PanLeft|PanRight|TiltUp|TiltDown|Walk|Back|StrafeLeft|StrafeRight)$/;
const fault=/\b(?:host GPU failure|host GPU device removed|GPU page fault|page fault at GPU address|DXGI_ERROR_(?:DEVICE_(?:REMOVED|HUNG|RESET)|DRIVER_INTERNAL_ERROR)|0x887a00(?:0[567]|20))\b/i;

function timeKey(at){
  const ms=Date.parse(at);
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,19)!==at.slice(0,19))return null;
  // Compare timestamps at the original precision, including within a millisecond.
  return at.slice(0,19)+(at.includes('.')?at.slice(20,-1):'').padEnd(9,'0');
}
function observation(level,target,message){
  if(level==='INFO'&&target==='larp_hle::vehicle'&&
    /^vehicle controls: wheelchair detected, keeping on-foot LT\/RT aim and shoot veh_type=(?:None|Some\(\d{1,10}\))$/.test(message))
    return ['Passenger','wheelchair'];
  if(level==='INFO'&&target==='larp_hle::native_actions'&&message.startsWith('keyboard controls: active pad sources')){
    const m=layout.exec(message);
    if(m&&m.slice(2).every(v=>+v<16&&String(+v)===v))return [m[1],'layout'];
    return ['Unknown','invalid'];
  }
  if(level==='DEBUG'&&target==='larp_hle::vehicle'&&message.startsWith('vehicle controls: seat changed')){
    const m=change.exec(message);
    if(!m||+m[2]>0xffff_ffff||m[3]==='true'&&m[1]!=='Passenger')return ['Unknown','invalid'];
    // vehicle.rs 57-58,691-696 classifies a missing vehicle type as Driver.
    // That label is evidence of a driver seat, not of a specific road vehicle.
    const type=+m[2];
    const kind=[1,5,6].includes(type)?'AircraftPilot':[9,10,11].includes(type)?'BoatDriver':'Driver';
    if(m[1]==='None'?m[2]!==undefined:m[1]!=='Passenger'&&m[1]!==kind)return ['Unknown','invalid'];
    return [m[1],'seat_change'];
  }
  // AMD 11 gameinput/bench.rs 95-100,203-219,231-244. Only successful
  // non-Player starts require checked_seat() == Some(Seat::None).
  if(level==='INFO'&&target==='larp_hle::modules::gameinput::bench'){
    const m=qa.exec(message);
    if(m&&+m[1]<=96&&BigInt(m[3])<=0xffff_ffff_ffff_ffffn){
      const age=BigInt(m[3])-BigInt(m[2]);
      if(age>=0n&&age<=30n)return ['OnFoot','checked_qa'];
    }
  }
  return null;
}

const point=(at,line,state)=>({at,line,state});
export function parseDrive(raw){
  const text=Buffer.isBuffer(raw)?raw.toString('utf8'):raw;
  if(typeof text!=='string')throw new TypeError('expected log text');
  let start=null,previous=null,known=null,last=null,stop=null,priorKey=null;
  const samples=[],intervals=[],transitions=[];
  let line=0,partial=false;
  function span(next){
    // Between samples occupancy is unknown, even for equal endpoints.
    if(previous&&previous.line<next.line)
      intervals.push({from:previous,to:next,occupancy:'unknown'});
    previous=next;
  }
  for(let pos=0;pos<text.length;){
    const end=text.indexOf('\n',pos);
    if(end<0){partial=true;break}
    const row=text.slice(pos,end).replace(/\x1b\[[\d;:]*m/g,'').trimEnd();
    pos=end+1;
    ++line;
    const fields=linePrefix.exec(row);
    if(!fields)continue;
    const [,at,level,target,message]=fields;
    const key=timeKey(at);
    const render=level==='INFO'&&target==='larp_gpu::pipeline::make'&&ready.test(message);
    const evidence=observation(level,target,message);
    const failed=target.startsWith('larp_gpu::')&&fault.test(message);
    if(!key){
      if(render||evidence||failed)throw new Error('invalid evidence timestamp at line '+line);
      continue;
    }
    if(render&&start)throw new Error('multiple render sessions at line '+line);
    if(failed){
      stop=point(at,line,'gpu_fault');
      if(start&&key>=priorKey)span(stop);
      break;
    }
    if(render){
      start=point(at,line,'render_ready');
      previous=start;
      priorKey=key;
    }
    if(!start)continue;
    if(key>=priorKey)last=point(at,line,'log_end');
    if(!evidence)continue;
    if(key<priorKey)throw new Error('out-of-order evidence at line '+line);
    priorKey=key;
    const [seat,source]=evidence;
    const next=point(at,line,seat==='None'?'NoneOrUnavailable':seat);
    samples.push({...next,source});
    if(source==='invalid')known=null;
    else if(seat==='None'){
      if(previous.state==='Driver')transitions.push({kind:'possible_exit',from:previous,to:next});
    }else{
      // These bracket changes between distinct, known samples. Neither the
      // transition instant nor uninterrupted occupancy follows from a bracket.
      if(seat==='Driver'&&(!known||known.state==='Driver')&&previous.state!=='Driver'){
        transitions.push({kind:'driver_observed',from:previous,to:next});
      }else if(known&&known.state!==seat){
        const kind=seat==='Driver'?'entered_driver':
          known.state==='Driver'?(seat==='OnFoot'?'driver_to_foot':'driver_to_other_seat'):
          seat==='OnFoot'?'other_seat_to_foot':'other_seat_change';
        transitions.push({kind,from:known,to:next});
      }
      known=next;
    }
    span(next);
  }
  if(last&&!stop)span(last);
  return {renderReady:start,through:stop??last,ignoredPartialLine:partial,
    driverSamples:samples.filter(s=>s.state==='Driver').length,
    checkedFootSamples:samples.filter(s=>s.state==='OnFoot').length,
    currentSeat:null,movement:null,continuousDrivingSeconds:null,
    samples,transitions,intervals};
}
export {parseDrive as parse};

if(import.meta.main){
  try{
    const [path,...extra]=process.argv.slice(2);
    if(!path||extra.length||/^(?:[\\/]{2}|[a-z][a-z\d+.-]*:\/\/)/i.test(path)||
       (path!=='-'&&!statSync(path).isFile()))throw new Error('usage');
    console.log(JSON.stringify(parseDrive(readFileSync(path==='-'?0:path)),null,2));
  }catch(error){
    // Never pass through filesystem error messages, paths or raw input.
    const line=/^((?:invalid evidence timestamp|multiple render sessions|out-of-order evidence) at line \d+)$/.exec(error.message);
    console.error(JSON.stringify({error:line?.[1]??'Expected one readable local log or - for stdin'}));
    process.exitCode=1;
  }
}
