import assert from 'node:assert/strict';

// Transform only the expected cached DXGI query site. Preserve file line endings.
export function patchBudget(cardmemSource) {
  assert.equal(typeof cardmemSource, 'string');
  assert(!cardmemSource.includes('lmb_budget'), 'already patched');
  const newline = cardmemSource.includes('\r\n') ? '\r\n' : '\n';
  let src = cardmemSource.replaceAll('\r\n', '\n');
  assert.equal(src.replaceAll('\n', newline), cardmemSource, 'mixed line endings');
  function once(anchor, replacement) {
    const i = src.indexOf(anchor);
    assert(i >= 0 && i === src.lastIndexOf(anchor), 'missing or duplicate anchor ' + anchor);
    src = src.slice(0, i) + replacement + src.slice(i + anchor.length);
  }
  const configure = 'pub fn ask(budget: Option<u64>) {\n    ASKED.store(budget.unwrap_or(0), Relaxed);';
  once(configure, configure + '\n    crate::lmb_budget::configure();');
  const look = 'struct Look {\n    frame: u64,';
  once(look, look + '\n    lmb: crate::lmb_budget::Tracker,');
  const init = 'static LOOK: Mutex<Look> = Mutex::new(Look { frame: 0, at: None, figures: None, heaps: 0, placed: 0 });';
  once(init, [
    'static LOOK: Mutex<Look> = Mutex::new(Look {',
    '    frame: 0, at: None, figures: None, heaps: 0, placed: 0,',
    '    lmb: crate::lmb_budget::Tracker::EMPTY,',
    '});',
    '',
    'pub(crate) fn lmb_snapshot() -> Option<crate::lmb_budget::Tracker> {',
    '    LOOK.try_lock().ok().map(|l| l.lmb)',
    '}',
  ].join('\n'));
  const refresh = [
    'fn refresh_look(l: &mut Look) {',
    '    let frame = crate::frame::current();',
    '    if l.at.is_some_and(|at| l.frame == frame && at.elapsed() < HELD) {',
    '        return;',
    '    }',
    '    l.figures = fresh_figures();',
  ].join('\n');
  once(refresh, refresh + '\n    l.lmb.observe(l.figures.map(|f| (f.system, f.used)));');
  return src.replaceAll('\n', newline);
}
