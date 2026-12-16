// Quarantine live splitting at the renderer boundary, even on direct launch.
// Keep planning-only evidence conservative when host callbacks are opaque.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export function guardSubmission(buf){
 assert.equal(createHash('sha256').update(buf).digest('hex'),'57a6b017485a119f27707c46e2fcdf9d6fe594c276ee1243a0b7d2289b7b5569');
 const eol=buf.includes('\r\n')?'\r\n':'\n';
 let s=buf.toString().replaceAll('\r\n','\n');
 const replace=(needle,text)=>{
   const parts=s.split(needle);
   assert.equal(parts.length,2,needle);
   s=parts.join(text);
 };
 replace('//! `LARP_SEND_AS_PREPARED` defaults to live. Set it to `0` or `off` to disable\n//! splitting, or `report` to time proposed cuts in a single submission.',
   '//! This diagnostic build permits only explicit report mode. The default is off.\n//! Every submission is kept intact, including those with unknown dependencies.');
 replace('/// The switch\'s value, read once.',[
   '// A missing, malformed or inherited live setting must not enable splitting.',
   'fn guarded_mode(value: Option<&str>) -> u8 {',
   '    match value { Some("report") => REPORT, _ => OFF }',
   '}',
   '',
   '/// The switch\'s value, read once.'].join('\n'));
 replace(['        let m = match std::env::var("LARP_SEND_AS_PREPARED").unwrap_or_default().trim().to_ascii_lowercase().as_str() {',
   '            "0" | "off" => OFF,','            "report" => REPORT,','            _ => LIVE,','        };'].join('\n'),
   '        let m = guarded_mode(std::env::var("LARP_SEND_AS_PREPARED").ok().as_deref());');
 replace('struct Summary {','struct Summary {\n    // Opaque host callbacks may publish and retire acceleration structures.\n    intact: bool,');
 replace('        // HostList::wrote would lock again and clone every host texture.',
   '        s.intact |= h.rt_read.load(Relaxed) || h.rt_write.load(Relaxed);\n        // HostList::wrote would lock again and clone every host texture.');
 replace('                Step::Host(_) => {}','                Step::Host(_) => s.intact = true,');
 replace('    let n = sums.len();\n    let total: u64 = sums.iter().map(|s| s.weight).sum();',[
   '    // No cut on either side, even if the first or last list owns the hazard.',
   '    // Whole retains the submission lock through a single detach and send.',
   '    if sums.iter().any(|s| s.intact) {',
   '        return Cuts::Whole;',
   '    }',
   '    let n = sums.len();',
   '    let total: u64 = sums.iter().map(|s| s.weight).sum();'].join('\n'));
 const marker='    #[test]\n    fn only_heavy_batches_are_split_at_title_list_boundaries() {';
 replace(marker,[
   '    #[test]',
   '    fn guard_keeps_live_unreachable() {',
   '        for v in [None, Some(""), Some("1"), Some("on"), Some("live"), Some("0"), Some("bad"), Some("report ")] {',
   '            assert_eq!(guarded_mode(v), OFF);',
   '        }',
   '        assert_eq!(guarded_mode(Some("report")), REPORT);',
   '    }',
   '',
   '    #[test]',
   '    fn guard_keeps_the_entire_call_for_any_opaque_or_rt_list() {',
   '        for groups in [2, 3] {',
   '            for index in 0..4 {',
   '                let mut lists = [96, 96, 96, 96].map(|weight| Summary { weight, ..Summary::default() });',
   '                assert!(matches!(cut_bounds_with(&lists, groups, 256, || false), Cuts::Split(_)));',
   '                lists[index].intact = true;',
   '                assert_eq!(cut_bounds_with(&lists, groups, 256, || unreachable!()), Cuts::Whole);',
   '            }',
   '        }',
   '    }',
   '',marker].join('\n'));
 return s.replaceAll('\n',eol);
}
