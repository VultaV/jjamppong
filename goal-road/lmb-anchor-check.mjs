import assert from 'node:assert/strict';

// Additional QA check. Each periodic owner snapshot is emitted immediately
// before the existing 10 s water interval, plus one snapshot at startup.
export function checkAnchors(log,through,expected){
  const lines=log.split(/\r?\n/);
  if(expected==null && !log.includes('Jjamppong RT owner'))return null;
  assert(expected==null||['Observe','Guard'].includes(expected));
  assert(through.length>0&&through.every((v,i)=>Number.isSafeInteger(v)&&v>0&&(i===0||v>through[i-1])));
  let last=null,mode=expected;
  const byEnd=new Map();
  let pending=false;
  for(const line of lines){
    if(line.includes('Jjamppong RT owner event v1'))continue;
    if(line.includes('Jjamppong RT owner')){
      const m=/^(\S+Z)\s+INFO\s+larp_gpu::rt: Jjamppong RT owner v1 mode=(Observe|Guard) reads=(\d+) changed=(\d+) foreign=(\d+) conflict=(\d+) wrong=(\d+) rejected=(\d+)$/.exec(line);
      assert(m,'unexpected RT owner report');
      const utc=Date.parse(m[1]),values=m.slice(3).map(Number);
      assert(Number.isFinite(utc)&&values.every(Number.isSafeInteger));
      const [reads,changed,foreign,conflict,wrong,rejected]=values;
      mode??=m[2];
      assert.equal(m[2],mode,'unexpected owner mode');
      assert(changed+foreign+conflict+wrong<=reads);
      assert.equal(rejected,mode==='Guard'?foreign+conflict+wrong:0);
      if(last)assert(utc>=last.utc&&values.every((x,i)=>x>=last.values[i]),'reset owner counters');
      assert(!pending||byEnd.size===0&&last.before===null,'extra owner snapshot');
      const before=last?{values:last.values,utc:last.utc}:null;
      last={utc,values,before};
      pending=true;
    }else if(line.includes('Jjamppong water interval v1 ')){
      const m=/^(\S+Z)\s+INFO\s+larp_gpu::water_interval: Jjamppong water interval v1 through=(\d+) /.exec(line);
      assert(m&&pending&&last.before,'missing paired owner samples');
      const lag=Date.parse(m[1])-last.utc;
      assert(lag>=0&&lag<500&&!byEnd.has(+m[2]),'owner interval time or identity mismatch');
      const [reads,changed,foreign,conflict,wrong,rejected]=last.values.map((n,i)=>n-last.before.values[i]);
      assert(reads>=changed+foreign+conflict+wrong,'inconsistent owner deltas');
      byEnd.set(+m[2],{reads,changed,foreign,conflict,wrong,rejected});
      pending=false;
    }
  }
  const samples=through.map(frame=>{
    const sample=byEnd.get(frame);
    assert(sample,'owner coverage gap');
    assert.equal(sample.rejected,0,'explicit TLAS dispatch omitted');
    assert.equal(sample.foreign+sample.conflict+sample.wrong,0,'unresolved explicit TLAS read');
    return {through:frame,...sample};
  });
  assert(samples.some(r=>r.reads>0),'no explicit TLAS read in measured window');
  return {mode,samples};
}
