import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// The source fragment is appended to the anchor's host.rs. No files are
// written here, including when checking a prospective stage.
export function retainUploads(hostSourceText) {
  const raw = hostSourceText.replaceAll('\r\n', '\n');
  const once = site => {
    const at = raw.indexOf(site);
    assert(at >= 0 && at === raw.lastIndexOf(site), 'expected one anchor site: '+site.slice(0,80));
    return at;
  };
  assert(!raw.includes('jjam_retain'), 'retain already staged');
  const method = once('    fn object_send(&self, number: u64, coalesce: Option<&mut PreludeSends>) {');
  const take = once('        let uploads = crate::texevents::take_objects();');
  const marker = [
    '        keep_small(number, (lease, list), Vec::new());',
    '        // Until this submission has finished (it is counted started).',
  ].join('\n')+'\n';
  const original = [
    '        for u in uploads {',
    '            retire(u.buffer);',
    '            retire(u.host);',
    '        }',
    '    }',
  ].join('\n');
  const insert = once(marker+original)+marker.length;
  assert(method < take && take < insert && raw.indexOf('\n    }',method) === insert+original.lastIndexOf('\n    }'),
    'unexpected object_send body');
  const meter = once('    fn intervals_line(&mut self) {');
  const report = once('            crate::water_report::report();');
  assert(insert < meter && meter < report && report < raw.indexOf('\n    }',meter), 'unexpected report hook');
  const opt = [
    '        if jjam_retain::enabled() {',
    '            let counts = jjam_retain::drain(',
    '                uploads.into_iter().map(|u| (u.buffer, u.host)),',
    '                |a, b| a.as_raw() == b.as_raw(),',
    '                retire,',
    '                retire,',
    '            );',
    '            jjam_retain::record(counts);',
    '            return;',
    '        }',
  ].join('\n')+'\n';
  const fragment = readFileSync(new URL('./lmb-retain.rs', import.meta.url),'utf8').replaceAll('\r\n','\n');
  const out = raw.slice(0,insert)+opt+raw.slice(insert,report)+
    '            jjam_retain::report();\n'+raw.slice(report)+'\n'+fragment;
  return hostSourceText.includes('\r\n') ? out.replaceAll('\n','\r\n') : out;
}
