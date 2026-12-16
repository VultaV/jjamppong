// Startup-only changes relative to trial 42. No in-session overrides.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reflectionRecords} from './lmb-reflection43.mjs';
const sha = bytes=>createHash('sha256').update(bytes).digest('hex');
export const quality44Arm='lmb-pad-44';
export const quality44Ini='f344bd4d66ec09d2b2321926d9c16fe78a51e074eaa754f0829fe6c15786ad1a';
export const quality44Request=Object.freeze({
  inputSha256:'0ad7255c61fbe7a775f9f947e80ffa1eee2c3322ddfd0117650f1856d473085b',
  fullDigest:'796fde28af07175bad072b40358858b9420b17ad74073f3e33a8769eb7e48a6d',
  qualityIni:quality44Ini
});
export const quality44Fields=Object.freeze({
  reflection_quality:'high', global_illumination_quality:'high',
  lighting_quality:'high', bvh_quality:'ultra', directional_screen_space_shadow_quality:'2'
});
export function quality44Bytes(start){
  const raw=start.toString('latin1');
  let section='',seen=new Set();
  const lines=raw.split('\n').map(line=>{
    const trimmed=line.trim();
    if(trimmed.startsWith('[')) section=trimmed;
    const key=trimmed.split('=')[0].trim();
    if(!Object.hasOwn(quality44Fields,key))return line;
    assert.equal(section,'[untested]');
    assert(!seen.has(key));seen.add(key);
    assert.equal(trimmed,key+' = default');
    return line.replace(' = default',' = '+quality44Fields[key]);
  });
  assert.equal(seen.size,Object.keys(quality44Fields).length);
  const bytes=Buffer.from(lines.join('\n'),'latin1');
  assert.equal(sha(bytes),quality44Ini);
  return bytes;
}
export function quality44Records(original){
  // Verify the original slots, order and the exact trial-43 input before branching.
  reflectionRecords(original);
  const [ini,...rest]=original.records;
  const bytes=quality44Bytes(ini.bytes);
  const records=[{...ini,bytes,hash:quality44Ini},...rest];
  const digest=n=>sha(JSON.stringify(records.slice(0,n).map(r=>[r.relative,r.hash])));
  assert.equal(digest(16),quality44Request.inputSha256);
  assert.equal(digest(20),quality44Request.fullDigest);
  return {records,summary:{...original.summary,digest:digest(16),fullDigest:digest(20)}};
}
