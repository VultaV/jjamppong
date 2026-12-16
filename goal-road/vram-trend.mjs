// Offline analysis of a completed Native 2 recording. cardmem::summary logs a
// snapshot, heaps::report_layout and hostmem::age::report in that order.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

const root=resolve(import.meta.dirname,'..');
const id='2026-12-15T10-16-46-495Z-4k30-native2-remat';
const sha256='c0e5e36f14ab48d40abc40a500d1e0a5ee3a831df5796c7160e007eb1c5d1ece';
const mib=2**20;
const ageClasses='Target Depth Storage Sampled Twin Plane Transfer CopyBuffer CopyPiece CopyHeap AliasHeap'.split(' ');
const labels=['cardmem: card memory summary','heaps: Jjamppong cumulative sparse calls',
  'hostmem::age: Jjamppong memory checkpoint','hostmem::age: Jjamppong memory age','ownedslab: Jjamppong copy slabs'];
const time=s=>Date.parse(s.slice(0,19)+'Z')*1000+Number(s.slice(20,26));
const sum=(rows,key)=>rows.reduce((s,r)=>s+r[key],0);
const round=n=>Number(n.toFixed(6));

function fields(text,keys){
  const values={};
  for(const pair of text.split(' ')){
    const m=/^([a-z_]+)=(-?\d+|true|false)$/.exec(pair);
    assert(m&&!Object.hasOwn(values,m[1]),'bad or duplicate field '+pair);
    values[m[1]]=Number(m[2]);
  }
  for(const k of keys.split(' '))assert(Number.isSafeInteger(values[k])&&
    (k==='min_headroom_mb'||values[k]>=0),'bad or missing '+k);
  return values;
}

function summary(text){
  const split=text.indexOf(' free_in_layer_heaps_mb=');
  assert(text.startsWith('pools=')&&split>6,'missing pools');
  const pools={};
  for(const item of text.slice(6,split).split(', ')){
    const m=/^(\w+) (\d+)$/.exec(item);
    assert(m&&!Object.hasOwn(pools,m[1])&&Number.isSafeInteger(+m[2]),'invalid pool');
    pools[m[1]]=+m[2];
  }
  for(const k of ['RayTracing','Copies','Textures','Geometry'])assert(Object.hasOwn(pools,k),'missing '+k);
  const f=fields(text.slice(split+1),'card_mb budget_mb target_mb budget_samples over_target_samples at_budget_samples min_headroom_mb window_refused level free_in_layer_heaps_mb');
  assert(f.budget_samples===900&&f.level<=4&&f.target_mb<f.budget_mb&&
    f.at_budget_samples<=f.over_target_samples&&f.over_target_samples<=f.budget_samples,'invalid budget counts');
  // A floor of 0 MiB may mean exact equality or <1 MiB spare.
  assert(f.min_headroom_mb<=f.budget_mb-f.card_mb&&
    (f.min_headroom_mb>=0||f.at_budget_samples>0)&&
    (f.min_headroom_mb<=0||!f.at_budget_samples),'inconsistent minimum');
  return {rtMiB:pools.RayTracing,geometryMiB:pools.Geometry,texturesMiB:pools.Textures,
    copiesMiBFloor:pools.Copies,layerFreeMiB:f.free_in_layer_heaps_mb,
    cardMiB:f.card_mb,budgetMiB:f.budget_mb,targetMiB:f.target_mb,
    samples:f.budget_samples,overTarget:f.over_target_samples,atBudget:f.at_budget_samples,
    minHeadroomMiB:f.min_headroom_mb,refused:f.window_refused,level:f.level};
}

// Fail closed on missing boundaries, counter resets and orphaned records. The
// intermediate buffer layout can be busy. It never supplies a cycle number.
export function parseCycles(err){
  const rows=[];
  let r,stage=0,age=0,stamp=-1;
  for(const [i,line] of err.replace(/\x1b\[[0-9;]*m/g,'').split(/\r?\n/).entries()){
    const kind=labels.findIndex(label=>line.includes('larp_gpu::'+label));
    if(kind<0)continue;
    const m=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z) +INFO +larp_gpu::(.+)$/.exec(line);
    assert(m&&kind===stage&&m[2].startsWith(labels[kind]+' '),'unexpected record at line '+(i+1));
    const us=time(m[1]),body=m[2].slice(labels[kind].length+1),prev=rows.at(-1);
    assert(us>=stamp&&(!r||us-time(r.utc)<=10000),'out-of-order or detached record at '+(i+1));
    stamp=us;
    if(kind===0){
      r={cycle:rows.length,utc:m[1],lines:{summary:i+1},...summary(body)};
    }else if(kind===1){
      const x=fields(body,'maps unmaps reused_card geometry_misses');
      r.lines.sparse=i+1;
      Object.assign(r,{maps:x.maps,unmaps:x.unmaps,reusedCard:x.reused_card,geometryMisses:x.geometry_misses});
      for(const key of ['maps','unmaps','reusedCard','geometryMisses'])assert(!prev||r[key]>=prev[key],'sparse counter reset');
      r.newMaps=prev?r.maps-prev.maps:null;
      r.newUnmaps=prev?r.unmaps-prev.unmaps:null;
    }else if(kind===2){
      const x=fields(body,'cycle errors textures copies owned owned_bytes');
      assert(x.cycle===r.cycle&&!x.errors,'missing cycle or ledger error');
      assert(Math.floor(x.copies/mib)===r.copiesMiBFloor&&Math.floor(x.textures/mib)===r.texturesMiB,'checkpoint pool mismatch');
      r.lines.checkpoint=i+1;
      Object.assign(r,{copiesMiB:x.copies/mib,owned:x.owned,ownedMiB:x.owned_bytes/mib});
    }else if(kind===3){
      const name=ageClasses[age++],tag=' class='+name+' ';
      assert(body.includes(tag),'missing or reordered age class '+name);
      const x=fields(body.replace(tag,' '),'cycle objects born gone live crossed old');
      assert(x.cycle===r.cycle&&x.born-x.gone===x.live&&x.old<=x.crossed&&x.crossed<=x.live,'invalid age ledger');
      if(name.startsWith('Copy'))r['copy'+name.slice(4)+'MiB']=x.live/mib;
      if(name==='CopyHeap')Object.assign(r,{copyHeaps:x.objects,oldHeapMiB:x.old/mib});
      if(age<ageClasses.length)continue;
      assert(r.copyHeapMiB+r.copyPieceMiB+r.copyBufferMiB===r.copiesMiB,'copy pool differs from age ledger');
      age=0;
    }else{
      const x=fields(body,'size live kept created failed denied');
      assert(x.size===16*mib&&x.kept%x.size===0&&x.kept>=x.live&&x.kept<=x.size*x.created&&
        x.kept/mib<=r.copyHeapMiB,'invalid slab counters');
      r.lines.slabs=i+1;
      Object.assign(r,{slabKeptMiB:x.kept/mib,slabLiveMiB:x.live/mib,slabGapMiB:(x.kept-x.live)/mib,
        created:x.created,failed:x.failed,denied:x.denied,newDenied:prev?x.denied-prev.denied:null});
      for(const k of ['created','failed','denied'])assert(!prev||r[k]>=prev[k],'slab counter reset');
      rows.push(r);r=undefined;stage=0;continue;
    }
    stage++;
  }
  assert(rows.length&&stage===0,'empty or incomplete recording');
  return rows;
}

const means='rtMiB geometryMiB texturesMiB copiesMiB ownedMiB slabGapMiB cardMiB budgetMiB minHeadroomMiB newMaps newUnmaps newDenied'.split(' ');
function aggregate(rows){
  if(!rows.length)return null;
  return {cycles:rows.length,samples:sum(rows,'samples'),overTarget:sum(rows,'overTarget'),
    atBudget:sum(rows,'atBudget'),withOverrun:rows.filter(r=>r.minHeadroomMiB<0).length,
    allAtBudget:rows.filter(r=>r.atBudget===r.samples).length,refused:sum(rows,'refused'),
    mean:Object.fromEntries(means.map(k=>[k,round(sum(rows,k)/rows.length)]))};
}

export function correlation(rows,x,y){
  const a=sum(rows,x)/rows.length,b=sum(rows,y)/rows.length;
  let aa=0,bb=0,ab=0;
  for(const row of rows){
    const u=row[x]-a,v=row[y]-b;
    aa+=u*u;bb+=v*v;ab+=u*v;
  }
  return aa&&bb?round(ab/Math.sqrt(aa*bb)):null;
}

export function report(){
  const path='play-native2/logs/'+id+'/play.log.err';
  const bytes=readFileSync(resolve(root,path));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha256,'unexpected recording');
  const err=bytes.toString('utf8'),rows=parseCycles(err);
  const readyAt='2026-12-15T10:55:17.463661Z',readyLine=11851;
  assert(err.split(/\r?\n/)[readyLine-1].startsWith(readyAt+"  INFO larp_gpu::pipeline::make: pipelines: the title's render phases are built"));
  const boundary=rows.find(r=>r.lines.summary>readyLine);
  assert(rows.length===155&&boundary.cycle===76&&time(rows[75].utc)<time(readyAt)&&time(boundary.utc)>time(readyAt));
  const full=rows.slice(boundary.cycle+1);
  const peak=k=>full.reduce((a,b)=>b[k]>a[k]?b:a).cycle;
  const worst=full.reduce((a,b)=>b.minHeadroomMiB<a.minHeadroomMiB?b:a);
  const keys=['rtMiB','geometryMiB','slabGapMiB','newMaps','newUnmaps','newDenied','level','atBudget','minHeadroomMiB'];
  const changes=full.slice(1).map((r,i)=>Object.fromEntries(keys.map(k=>[k,r[k]-full[i][k]])));
  const relations=data=>Object.fromEntries(keys.slice(0,6).map(x=>[x,Object.fromEntries(
    keys.slice(6).map(y=>[y,correlation(data,x,y)]))]));
  return {id,source:{path,sha256,bytes:bytes.length},readyAt,readyLine,cycles:rows.length,
    boundaryCycle:boundary.cycle,firstFullCycle:full[0].cycle,lastFullCycle:full.at(-1).cycle,
    firstPressure:full.find(r=>r.level>0).cycle,firstOverrun:full.find(r=>r.minHeadroomMiB<0).cycle,
    firstDenied:full.find(r=>r.newDenied>0).cycle,peakRt:peak('rtMiB'),peakSlabGap:peak('slabGapMiB'),
    worstHeadroom:{cycle:worst.cycle,utc:worst.utc,MiB:worst.minHeadroomMiB},
    all:aggregate(full),byLevel:Array.from({length:5},(_,level)=>aggregate(full.filter(r=>r.level===level))),
    withOverrun:aggregate(full.filter(r=>r.minHeadroomMiB<0)),withoutOverrun:aggregate(full.filter(r=>r.minHeadroomMiB>=0)),
    pearson:{cycles:relations(full),successiveDifferences:relations(changes)},
    limits:[
      'Only whole 900-sample cycles after render readiness enter summaries. Cycle 76 straddles readiness. No extrapolation after cycle 154.',
      'RT is the RayTracing pool in whole MiB. Sparse queue calls include all resource classes. new* fields are differences from the previous checkpoint.',
      'Level and memory pools are endpoint readings. atBudget counts usage >= budget. Negative minimum means at least one overrun within the cycle.',
      'Slab gap is retained book capacity less aligned placements. A surviving resource may pin the entire heap. Recoverable bytes are unknown.',
      'Slab denials divert to a fallback and are separate from streaming pool refusals. Old heaps crossed ten checkpoints, regardless of recent use.',
      'Means weight cycles equally. Pearson r is descriptive for 78 cycles and 77 consecutive differences. Scene, time and GPU budget vary together.'
    ],rows};
}
if(import.meta.main){
  const json=JSON.stringify(report(),null,2)+'\n';
  if(process.argv[2]==='--save'){
    const dir=resolve(root,'reports/vram'),file=resolve(dir,'trend.json');
    mkdirSync(dir,{recursive:true});
    try{writeFileSync(file,json,{flag:'wx'})}
    catch(e){if(e.code!=='EEXIST')throw e;assert.equal(readFileSync(file,'utf8'),json,'different report already exists')}
  }else process.stdout.write(json);
}
