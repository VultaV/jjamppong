// Read only. The offdiag draw marker records a command-list example, not GPU
// execution. Its counter is not a join key to an individual presentation.
import {lstatSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const markers={
  mrt:['larp_gpu::draw','MRT candidate','present_counter kind mrt color_w color_h depth_w depth_h vp_x vp_y vp_w vp_h sc_l sc_t sc_r sc_b swap_w swap_h depth_fmt color_fmts'],
  presentation:['larp_gpu::host','presentation route','frame scene_w scene_h swap_w swap_h requested generated_each running xefg_requested xefg dlssfg_presented'],
  upscaler:['vodka::hooks','upscaler route','picked answered layer_wanted'],
};
const prefix=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d{1,9})?Z +INFO +([\w:]+): Jjamppong (.*)$/;
const flags=new Set(['running','xefg_requested','xefg','dlssfg_presented','layer_wanted']);
const uint=/^(?:0|[1-9]\d{0,15})$/;
const component=/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const size=(w,h)=>w+'x'+h;
const count=(table,key)=>{ table[key]=(table[key]??0)+1; };
const dimensionsOk=x=>Number.isInteger(x)&&x>0&&x<=16384;

function fields(line,stream){
  if(line.length>1200)return null;
  const [target,label,names]=markers[stream],m=prefix.exec(line);
  if(!m||m[2]!==target||!m[3].startsWith(label+' ')||!Number.isFinite(Date.parse(m[1]+'Z')))return null;
  const entries=m[3].slice(label.length+1).replaceAll(/, +/g,',').split(' ');
  const keys=names.split(' '),r={};
  if(entries.length!==keys.length)return null;
  for(const [i,k] of keys.entries()){
    if(!entries[i].startsWith(k+'='))return null;
    const v=entries[i].slice(k.length+1);
    if(flags.has(k)){
      if(v!=='true'&&v!=='false')return null;
      r[k]=v==='true';
    }else if(k==='kind'){
      const kind=/^("?)((?:direct|indexed|mesh|indirect))\1$/.exec(v);
      if(!kind)return null;
      r[k]=kind[2];
    }else if(k==='color_fmts'){
      if(!/^\[\d{1,3}(?:,\d{1,3}){7}\]$/.test(v))return null;
      const fmts=v.slice(1,-1).split(',');
      if(fmts.some(f=>!uint.test(f)||+f>191)||fmts.filter(f=>+f!==0).length!==r.mrt)return null;
      r[k]=fmts.join(',');
    }else if(k.startsWith('vp_')){
      if(!component.test(v)||!Number.isFinite(+v)||Math.abs(+v)>32768||Math.fround(+v)!==+v)return null;
      r[k]=+v;
    }else if(k.startsWith('sc_')){
      if(!/^-?(?:0|[1-9]\d{0,9})$/.test(v)||+v< -2147483648||+v>2147483647)return null;
      r[k]=+v;
    }else{
      if(!uint.test(v)||!Number.isSafeInteger(+v))return null;
      r[k]=+v;
      if(/_(?:w|h)$/.test(k)&&!dimensionsOk(r[k]))return null;
    }
  }
  if(stream==='mrt'&&(!r.present_counter||r.present_counter%61||r.mrt<3||r.mrt>8||
    !r.depth_fmt||r.depth_fmt>191||r.vp_w<=0||r.vp_h<=0||r.sc_l>=r.sc_r||r.sc_t>=r.sc_b))return null;
  if(stream==='presentation'&&(!r.frame||r.requested>3||r.generated_each>3))return null;
  if(stream==='upscaler'&&(r.picked>0xffffffff||r.answered>0xffffffff))return null;
  return r;
}

// Deliberately a screen for large 16:9 examples, not a title pass classifier.
// Smaller examples are retained in the all-observations histograms.
function exclusion(r){
  const w=r.color_w,h=r.color_h;
  if(r.swap_w!==3840||r.swap_h!==2160)return 'otherOutput';
  if(w<1920||h<1080)return 'small';
  if(w>r.swap_w||h>r.swap_h||w*9!==h*16)return 'otherExtent';
  if(w!==r.depth_w||h!==r.depth_h)return 'depthMismatch';
  if(r.vp_x!==0||r.vp_y!==0||r.vp_w!==w||r.vp_h!==h)return 'viewport';
  if(r.sc_l!==0||r.sc_t!==0||r.sc_r!==w||r.sc_b!==h)return 'scissor';
  return null;
}

export function parseOffResults(stderr){
  if(typeof stderr!=='string')throw new TypeError('expected stderr text');
  const buckets=new Map(),anomalies={count:0,examples:[]},invalid=new Set();
  const issue=(stream,line,reason)=>{
    invalid.add(stream);anomalies.count++;
    if(anomalies.examples.length<12)anomalies.examples.push({stream,line,reason});
  };
  const mrt={samples:0,counters:0,atSampleLimit:0,color:{},depth:{},swap:{},viewport:{},scissor:{},
    excluded:{},qualified:{samples:0,counters:0,sizes:{},byCounter:{},kinds:{},afterReady:0,firstLine:null,lastLine:null}};
  const q=mrt.qualified;
  const presentation={samples:0,scene:{},swap:{},mismatches:0,firstFrame:null,lastFrame:null};
  const fg={status:'unknown',requested:{},generatedEach:{},running:0,xefgRequested:0,xefg:0,dlssfgPresented:0};
  const upscaler={status:'unknown',samples:0,routes:{},fsrDispatchLines:0};
  let readyLine=null,requested=false,routed=false,mode6=true,lineNo=0;
  for(let start=0;start<stderr.length;){
    const end=stderr.indexOf('\n',start);
    const line=stderr.slice(start,end<0?stderr.length:end).replace(/\r$/,'');
    start=end<0?stderr.length:end+1;
    lineNo++;
    if(line.includes("larp_gpu::pipeline::make: pipelines: the title's render phases are built")){
      if(readyLine!==null)issue('log',lineNo,'repeatedRenderReady');
      readyLine??=lineNo;
    }
    if(!line.includes('Jjamppong '))continue;
    if(line.includes('larp_gpu::fsr: Jjamppong FSR dispatch '))upscaler.fsrDispatchLines++;
    const stream=Object.keys(markers).find(k=>line.includes('Jjamppong '+markers[k][1]));
    if(!stream)continue;
    const r=fields(line,stream);
    if(!r){issue(stream,lineNo,'invalidMarker');continue;}
    if(stream==='upscaler'){
      upscaler.samples++;
      count(upscaler.routes,r.picked+'->'+r.answered+' layer_wanted='+r.layer_wanted);
      mode6&&=!r.layer_wanted&&(r.picked===6||r.picked===7)&&r.answered===6;
    }else if(stream==='presentation'){
      if(r.frame<=presentation.lastFrame)issue(stream,lineNo,'repeatedOrReversedFrame');
      presentation.samples++;
      presentation.firstFrame??=r.frame;
      presentation.lastFrame=r.frame;
      count(presentation.scene,size(r.scene_w,r.scene_h));
      count(presentation.swap,size(r.swap_w,r.swap_h));
      if(r.scene_w!==r.swap_w||r.scene_h!==r.swap_h)presentation.mismatches++;
      count(fg.requested,r.requested);
      count(fg.generatedEach,r.generated_each);
      fg.running+=+r.running;fg.xefgRequested+=+r.xefg_requested;
      fg.xefg+=+r.xefg;fg.dlssfgPresented+=+r.dlssfg_presented;
      requested||=r.requested>0||r.xefg_requested;
      routed||=r.generated_each>0||r.running||r.xefg||r.dlssfg_presented;
    }else{
      mrt.samples++;
      count(mrt.color,size(r.color_w,r.color_h));
      count(mrt.depth,size(r.depth_w,r.depth_h));
      count(mrt.swap,size(r.swap_w,r.swap_h));
      count(mrt.viewport,[r.vp_x,r.vp_y,r.vp_w,r.vp_h].join(','));
      count(mrt.scissor,[r.sc_l,r.sc_t,r.sc_r,r.sc_b].join(','));
      const group=buckets.get(r.present_counter)??{rows:[],seen:new Set(),count:0};
      buckets.set(r.present_counter,group);
      group.count++;
      if(group.count>12){if(group.count===13)issue(stream,lineNo,'overSampleLimit');continue;}
      const {kind,...shape}=r;
      const signature=JSON.stringify(shape);
      if(group.seen.has(signature))issue(stream,lineNo,'repeatedShape');
      group.seen.add(signature);
      group.rows.push({r,lineNo});
    }
  }
  mrt.counters=buckets.size;
  for(const group of buckets.values()){
    if(group.count!==group.seen.size){
      mrt.excluded.ambiguousCounter=(mrt.excluded.ambiguousCounter??0)+group.count;
      continue;
    }
    if(group.count===12)mrt.atSampleLimit++;
    const sizes=new Set();
    for(const {r,lineNo} of group.rows){
      const reason=exclusion(r);
      if(reason){count(mrt.excluded,reason);continue;}
      const res=size(r.color_w,r.color_h);
      count(q.sizes,res);count(q.kinds,r.kind);sizes.add(res);q.samples++;
      q.firstLine=Math.min(q.firstLine??lineNo,lineNo);
      q.lastLine=Math.max(q.lastLine??lineNo,lineNo);
      if(readyLine!==null&&lineNo>readyLine)q.afterReady++;
    }
    if(sizes.size)q.counters++;
    for(const res of sizes)count(q.byCounter,res);
  }
  if(readyLine===null)q.afterReady=null;
  const variable=Object.keys(q.sizes).length>1;
  q.status=invalid.has('mrt')||invalid.has('log')||!q.samples?'unknown':
    variable?'multiple_sizes':q.counters<2?'single_counter':'repeated_size';
  if(presentation.samples&&!invalid.has('presentation')&&!invalid.has('log')){
    fg.status=routed?'routing_observed':requested?'request_observed':'no_request_or_route_in_samples';
  }
  if(upscaler.samples&&!invalid.has('upscaler')&&!invalid.has('log')){
    upscaler.status=upscaler.fsrDispatchLines?'fsr_dispatch_observed':
      mode6?'mode_6_layer_not_requested':'other_or_mixed';
  }
  return {readyLine,mrt,presentation,fg,upscaler,anomalies,
    limits:['Qualified examples require a 3840x2160 swap, matching 16:9 color/depth from 1920x1080 through 3840x2160 and exact full viewport/scissor.',
      'Examples are distinct recorded shapes, up to 12 per sampled counter. Counter totals can overlap across sizes. Indirect commands can execute zero draws.',
      'A draw counter cannot be joined to a displayed frame. Render readiness is not gameplay. No primary-pass, constant-resolution or driver-output inference.',
      'FG is a snapshot of layer signals. Upscaler routes are logged on changes. Missing markers are not evidence of an inactive feature.']};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [path,...extra]=process.argv.slice(2);
  if(!path||extra.length||!lstatSync(path).isFile())throw new Error('usage: node offresults.mjs <play.log.err>');
  console.log(JSON.stringify(parseOffResults(readFileSync(path,'utf8')),null,2));
}
