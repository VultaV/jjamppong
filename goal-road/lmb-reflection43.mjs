// Trial 43 changes one startup-only value in a freshly copied, pinned input.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha = data => createHash('sha256').update(data).digest('hex');
export const reflectionArm = 'lmb-pad-43';
export const beforeIni = 'fdd633facdd57094710228591834480a2569480b3ef889665785db4f40fca0b9';
export const afterIni = 'deb496a0755e896b97c9c6c683890682e428d364ccecde127328d0384ebb2997';
export const reflectionRequest = Object.freeze({
  inputSha256: 'd493055d7cd05ada26a986720ca6aad4557701a405d4c6a58004db3e05984161',
  fullDigest: '0912c4e30f41344f376dc21f10c7bfbe1da0a806ccf44ff680df6abf281f3272',
  reflectionIni: afterIni
});
export function reflectionRecords({records,summary}) {
  assert.equal(summary.digest,'b3c86fe0e301b8c789db6cd719130e301b876aa61facc1a8f043ed7f611dfd1a');
  assert.equal(summary.fullDigest,'b782e572100dc737ba8acfa8433d9a68bd1382ee4ea03f5a05b132e74b452b78');
  assert.equal(records.length,20);
  const [ini,...rest]=records;
  assert.equal(ini.relative,'7952987A/settings.ini');
  assert.equal(sha(ini.bytes),beforeIni);
  const bytes=Buffer.from(ini.bytes.toString('latin1').replace(/^reflection_quality = default(?=\r?$)/m,'reflection_quality = high'),'latin1');
  assert.equal(sha(bytes),afterIni);
  const revised=[{...ini,bytes,hash:afterIni},...rest];
  const digest=n=>sha(JSON.stringify(revised.slice(0,n).map(r=>[r.relative,r.hash])));
  assert.equal(digest(16),reflectionRequest.inputSha256);
  assert.equal(digest(20),reflectionRequest.fullDigest);
  return {records:revised,summary:{...summary,digest:digest(16),fullDigest:digest(20)}};
}
