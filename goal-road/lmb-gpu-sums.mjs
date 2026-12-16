import assert from 'node:assert/strict';

// Only borrow the detached work map. BETWEEN and its subcategories are
// appended separately by the existing report and never enter these totals.
export function gpuSums(sourceText) {
  let raw = sourceText.replaceAll('\r\n','\n');
  assert(!raw.includes('jjam_sums'), 'already instrumented');
  function once(before,after) {
    const parts = raw.split(before);
    assert.equal(parts.length,2,'expected one relay site: '+before.slice(0,72));
    raw = parts.join(after);
  }
  const frames = '    let frames = FRAMES.swap(0, Ordering::Relaxed).max(1) as f64;';
  once(frames,frames+'\n    let mut jjam_sums_lines = Vec::new();');
  const take = 'SUMS[queue].lock().unwrap_or_else(|e| e.into_inner()).take()';
  once('        let Some(sums) = '+take+' else {',[
    '        let sums = '+take+';',
    '        if jjam_sums::enabled() {',
    '            jjam_sums_lines.push(jjam_sums::line(',
    '                ["graphics", "compute"][queue], frames as u64, hz.unwrap_or(0),',
    '                sums.as_ref().unwrap_or(&std::collections::HashMap::new()),',
    '            ));',
    '        }',
    '        let Some(sums) = sums else {',
  ].join('\n'));
  const main = '    tracing::info!(\n        "the card\'s time by what ran (LARP_CARD_TIMES)';
  once(main,'    for line in jjam_sums_lines {\n        tracing::info!(target: "larp_gpu::jjam_sums", "{}", line);\n    }\n'+main);
  raw += fragment;
  return sourceText.includes('\r\n') ? raw.replaceAll('\n','\r\n') : raw;
}

const fragment = `
mod jjam_sums {
    use super::{DRAWS, Sum};
    use std::collections::HashMap;
    use std::fmt::Write;

    pub(super) fn enabled() -> bool {
        static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        *ON.get_or_init(|| {
            std::env::var("LARP_CARD_TIMES").as_deref() == Ok("1")
                && std::env::var("JJAM_GPU_SUMS").as_deref() == Ok("1")
        })
    }

    // Accept both "stage hash" and "friendly name [stage hash]". Do not
    // expose friendly names or any other arbitrary text in machine output.
    fn signature(name: &str) -> Option<(&str, &str)> {
        let name = name.strip_suffix(']').and_then(|s| s.rsplit_once('[')).map_or(name, |(_, s)| s);
        let (stage, hash) = name.split_once(' ')?;
        (matches!(stage, "pixel" | "vertex" | "mesh" | "geometry" | "hull" | "domain" | "amplification" | "compute")
            && hash.len() == 16 && hash.bytes().all(|b| b.is_ascii_hexdigit())).then_some((stage, hash))
    }

    // All time fields are integer ticks over the *whole* interval. Stage
    // entries and tails partition draw/compute. They are not extra work.
    pub(super) fn line(queue: &str, frames: u64, hz: u64, sums: &HashMap<String, Sum>) -> String {
        const MIN_US: u128 = 25;
        let (mut total, mut stretches) = (0u128, 0u128);
        let (mut draw, mut compute, mut fsr, mut layer, mut other, mut fsr_errors) = (0u128, 0u128, 0u128, 0u128, 0u128, 0u128);
        let mut shaders: HashMap<(&str, &str), u128> = HashMap::new();
        for (name, s) in sums {
            let ticks = u128::from(s.ticks);
            total += ticks;
            stretches += u128::from(s.stretches);
            let name = name.as_str();
            if let Some(programs) = name.strip_prefix(DRAWS) {
                draw += ticks;
                let last = programs.rsplit(" + ").next().unwrap_or(programs);
                if let Some(key) = signature(last).filter(|key| key.0 != "compute") {
                    *shaders.entry(key).or_default() += ticks;
                }
            } else if name == "draws" {
                draw += ticks;
            } else if name == "layer: FSR upscale" {
                fsr += ticks;
            } else if name.starts_with("layer: ") {
                layer += ticks;
                if matches!(name, "layer: FSR unpaired" | "layer: FSR dispatch failed") {
                    fsr_errors += u128::from(s.stretches);
                }
            } else if let Some(key) = signature(name).filter(|key| key.0 == "compute") {
                compute += ticks;
                *shaders.entry(key).or_default() += ticks;
            } else if name == "dispatches" || name.starts_with("compute ") {
                compute += ticks;
            } else {
                other += ticks;
            }
        }
        let mut draw_tail = draw;
        let mut compute_tail = compute;
        let mut visible: Vec<_> = shaders.into_iter().filter(|(_, ticks)| {
            hz != 0 && frames != 0 && *ticks * 1_000_000 >= MIN_US * u128::from(hz) * u128::from(frames)
        }).collect();
        visible.sort_unstable_by_key(|&(key, ticks)| (std::cmp::Reverse(ticks), key));
        let mut entries = String::new();
        for ((stage, hash), ticks) in visible {
            if stage == "compute" {
                compute_tail -= ticks;
            } else {
                draw_tail -= ticks;
            }
            if !entries.is_empty() {
                entries.push(',');
            }
            write!(entries, "{stage}.{hash}.{ticks}").unwrap();
        }
        if entries.is_empty() {
            entries.push('-');
        }
        format!(
            concat!(
                "Jjamppong GPU sums v1 queue={} frames={} hz={} kinds={} stretches={} total={} ",
                "draw={} compute={} fsr={} layer={} other={} min_us={} draw_tail={} compute_tail={} ",
                "fsr_errors={} entries={}"
            ),
            queue, frames, hz, sums.len(), stretches, total, draw, compute, fsr, layer, other,
            MIN_US, draw_tail, compute_tail, fsr_errors, entries
        )
    }

    #[cfg(test)]
    mod tests {
        use super::{line, Sum};
        use std::collections::HashMap;

        #[test]
        fn jjam_sums_conservation_and_aggregated_threshold() {
            let rows = [
                ("draws: vertex 0000000000000001 + pixel 0123456789abcdef", 21),
                ("draws: lovely [pixel 0123456789abcdef]", 29),
                ("draws", 5),
                ("compute 0123456789abcdef", 49),
                ("named [compute abcdef0123456789]", 60),
                ("dispatches", 3),
                ("layer: FSR upscale", 20),
                ("layer: after FSR upscale", 10),
                ("layer: FSR unpaired", 1),
                ("layer: FSR dispatch failed", 2),
                ("list start, before a draw or dispatch", 11),
            ];
            let sums = rows.into_iter().map(|(name, ticks)| {
                (name.to_owned(), Sum { ticks, stretches: 2, longest: ticks })
            }).collect();
            assert_eq!(line("graphics", 2, 1_000_000, &sums), concat!(
                "Jjamppong GPU sums v1 queue=graphics frames=2 hz=1000000 kinds=11 stretches=22 total=211 ",
                "draw=55 compute=112 fsr=20 layer=13 other=11 min_us=25 draw_tail=5 compute_tail=52 ",
                "fsr_errors=4 entries=compute.abcdef0123456789.60,pixel.0123456789abcdef.50"
            ));
        }

        #[test]
        fn jjam_sums_missing_clock_empty_queue_and_integer_totals() {
            let mut sums = HashMap::new();
            let empty = line("compute", 1, 0, &sums);
            assert!(empty.contains("hz=0 kinds=0 stretches=0 total=0 "));
            assert!(empty.ends_with("draw_tail=0 compute_tail=0 fsr_errors=0 entries=-"));
            for name in ["compute ffffffffffffffff", "draws: missing"] {
                sums.insert(name.to_owned(), Sum { ticks: u64::MAX, stretches: 1, longest: u64::MAX });
            }
            let full = line("compute", 1, 0, &sums);
            assert!(full.contains("kinds=2 stretches=2 total=36893488147419103230 "));
            assert!(full.ends_with("draw_tail=18446744073709551615 compute_tail=18446744073709551615 fsr_errors=0 entries=-"));
        }
    }
}
`;
