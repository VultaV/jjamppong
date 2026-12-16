import assert from 'node:assert/strict';

// Generate an isolated source tree. Fail if any reviewed anchor has drifted.
export function paced(files,policy) {
  const output={};
  for(const [name,src] of Object.entries(files)){
    let s=src.replaceAll('\r\n','\n');
    const edit=(a,b)=>{
      const parts=s.split(a);
      assert.equal(parts.length,2,name+' '+a);
      s=parts.join(b);
    };
    if(name==='vram_idle'){
      edit('    pub early: bool,','    pub early: bool,\n    pub pace: bool,');
      edit('        Mode::new(enable("JJAM_RT_PRESSURE_IDLE"), enable("JJAM_RT_IDLE_STATS"))',
        '        Mode::new(enable("JJAM_RT_PRESSURE_IDLE"), enable("JJAM_RT_IDLE_STATS"))\n            .with_pacing(enable("JJAM_RT_PACE"))');
      edit('        Self { early, stats: early || stats }',`        Self { early, stats: early || stats, pace: false }
    }
    fn with_pacing(mut self, request: bool) -> Self {
        // Preserve the original 500 ms pressure experiment if requested.
        self.pace = request && !self.early;
        self.stats |= self.pace;
        self`);
      edit('self.early && rt &&','(self.early || self.pace) && rt &&');
      s+='\n'+policy.replaceAll('\r\n','\n').trim()+'\n';
    }else if(name==='cardmem'){
      s+=`
// A read of the existing cache only. Include placements since the last
// sample. No new DXGI calls or blocking locks inside sparse submission.
pub(crate) fn rt_idle_slack() -> Option<u64> {
    let cached = LOOK.try_lock().ok()?;
    let f = cached.figures?;
    if cached.at?.elapsed() >= HELD || cached.frame.abs_diff(crate::frame::current()) > 1 || f.budget == 0 {
        return None;
    }
    Some(f.target().saturating_sub(f.used).saturating_sub(cached.placed))
}
`;
    }else if(name==='sparse'){
      edit('    idle_stats: [vram_idle::Stats; CLASSES],','    pace: vram_idle::Pace,\n    idle_stats: [vram_idle::Stats; CLASSES],');
      edit('rt_idle: VecDeque::new(), idle_stats:', 'rt_idle: VecDeque::new(), pace: vram_idle::Pace::EMPTY, idle_stats:');
      edit('    NEXT_RT_US.store(short, Ordering::Release);',
        '    NEXT_RT_US.store(if vram_idle::mode().pace { u64::MAX } else { short }, Ordering::Release);');
      edit('let Registry { buffers, to_map, idle, rt_idle, idle_stats, dead, .. }',
           'let Registry { buffers, to_map, idle, rt_idle, idle_stats, dead, pace, .. }');
      edit('        while let Some(((at, id, c), early)) = batch.pop(idle, rt_idle, now, level) {',
`        let paced = vram_idle::mode().pace && !rt_idle.is_empty();
        let spread = paced && vram_idle::deadline(rt_idle, IDLE_US) <= now && {
            let a = idle_stats[Class::Positions as usize];
            let b = idle_stats[Class::Structures as usize];
            pace.begin(crate::queue::presented(), crate::cardmem::rt_idle_slack(), idle_pressure(),
                       a.idle.saturating_add(b.idle), a.errors.saturating_add(b.errors))
        };
        while let Some(((at, id, c), early)) = if paced {
            pace.next(idle, rt_idle, now, spread)
        } else {
            batch.pop(idle, rt_idle, now, level)
        } {`);
      edit('            if early { batch.accepted(e.chunk); }',
`            if paced && e.class != Class::Geometry && e.chunk <= 1 << 20 {
                pace.accepted(e.chunk);
            }
            if early { batch.accepted(e.chunk); }`);
      edit('    drop(reg);\n    for (class, row, held, chunks, refused, whole) in snapshots {',
`    let pace = reg.pace;
    drop(reg);
    if mode.pace {
        tracing::info!(limited_frames = pace.limited_frames, limited_calls = pace.limited_calls,
            scheduled = pace.scheduled, peak = pace.peak, bypasses = pace.bypasses, "Jjamppong RT pace v1");
    }
    for (class, row, held, chunks, refused, whole) in snapshots {`);
    }else throw Error(name);
    output[name]=src.includes('\r\n')?s.replaceAll('\n','\r\n'):s;
  }
  return output;
}
