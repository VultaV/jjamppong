// Trial 102 reused the isolated controller from trial 101.
// Transform only the pinned trial-95 controller buffer, leaving the caller's bytes intact.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
export const outputPin='205f5d1ffd6d2a30856a5c02b524e66311735210faff7ed7c47f64619441bc96';
export const pin='e436e9e4bfb430b6dbfe976e450dc3947eeb1039b20b8248eda59a6061401a41';
const old='arm.strip_prefix("pad-").and_then(|s| s.parse::<u8>().ok()).is_some_and(|n| (1..=99).contains(&n))';
const entry='fn isolated(dir: &Path) -> bool {';
const helper=`fn camera_test_arm(arm: &str) -> bool {
    matches!(arm, "pad-101" | "pad-102") || ${old}
}

#[cfg(test)]
#[test]
fn camera_test_arm_101() {
    for i in 0..=999 {
        assert_eq!(camera_test_arm(&format!("pad-{i}")), (1..=99).contains(&i) || matches!(i, 101 | 102));
    }
    for s in ["pad-0101", "pad-+101", "pad-1010", "pad-101/", "pad-101 ", "xpad-101"] {
        assert!(!camera_test_arm(s));
    }
}

`;
export function transform(input) {
  assert.equal(sha(input),pin);
  const raw=input.toString(),nl=raw.includes('\r\n')?'\r\n':'\n';
  const t=raw.replaceAll('\r\n','\n');
  for(const k of [old,entry])assert.equal(t.split(k).length,2);
  const result=t.replace(old,'camera_test_arm(arm)').replace(entry,helper+entry);
  assert.equal(result.replace(helper,'').replace('camera_test_arm(arm)',old),t);
  const output=Buffer.from(result.replaceAll('\n',nl));
  assert.equal(sha(output),outputPin);
  return output;
}
