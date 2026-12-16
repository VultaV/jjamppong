// Isolate just the no-FG buffer count from LMB 42e1644's asked_buffers().
// No new waits, queue ownership changes, Reflex toggles or latency promises.
import assert from 'node:assert/strict';
import {presentKind} from './lmb-present-kind.mjs';
export function triple(source){
 let text=presentKind(source);
 const eol=text.includes('\r\n')?'\r\n':'\n';
 function replace(before,after){
   before=before.replaceAll('\n',eol);after=after.replaceAll('\n',eol);
   assert.equal(text.split(before).length,2,before);
   text=text.replace(before,()=>after);
 }
 replace('fn buffers() -> u32 {\n    if !crate::xefg::on() && crate::streamline::active() {\n        crate::streamline::buffers()\n    } else {\n        BUFFERS\n    }\n}',[
   'fn jjam_plain_buffers(xe: bool, requested: u32) -> u32 {',
   '    if !xe && requested == 0 { 3 } else { BUFFERS }',
   '}',
   '',
   '#[test]',
   'fn jjam_triple_plain_swap_only() {',
   '    assert_eq!(jjam_plain_buffers(false, 0), 3);',
   '    assert_eq!(jjam_plain_buffers(true, 0), 2);',
   '    for asked in 1..=4 {',
   '        assert_eq!(jjam_plain_buffers(false, asked), 2);',
   '        assert_eq!(jjam_plain_buffers(true, asked), 2);',
   '    }',
   '}',
   '',
   'fn buffers() -> u32 {',
   '    let xe = crate::xefg::on();',
   '    if !xe && crate::streamline::active() {',
   '        crate::streamline::buffers()',
   '    } else {',
   '        jjam_plain_buffers(xe, crate::dlssfg::offdiag_requested())',
   '    }',
   '}', ].join('\n'));
 const hdr='            crate::hdr::apply_swap_chain(&swap_chain, format);';
 // Once per creation, outside the submission hot loop. Query actual allocation.
 replace(hdr,[
   '            if let Ok(active) = swap_chain.GetDesc1() {',
   '                tracing::info!("Jjamppong LMB buffer v1 requested={} actual={} width={} height={} fg={} xe={} streamline={}",',
   '                    desc.BufferCount, active.BufferCount, active.Width, active.Height,',
   '                    crate::dlssfg::offdiag_requested(), crate::xefg::on(), crate::streamline::active());',
   '            }',hdr].join('\n'));
 return text;
}
