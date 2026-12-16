// Matched settings and baseline, separate test directory. Never starts a game.
import { SeedStore } from './seed.mjs';
import { pairedCache60 } from './warm.mjs';
import { verifyCone } from '../goal-cone/variant.mjs';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { readFileSync, lstatSync } from 'node:fs';
import { verifyTrial } from './launch.mjs';
export const digest='c8e5b03b2452caf7c343af0f434c64b2b25dbd19fc176833af815bd0d25c09b9';
const initial='9dc1907b88c9f0cfffb4719ba5a4195920652970264c8f5ffdc44f21804fe12c';
export const root=resolve(import.meta.dirname,'..');
export const prior=join(root,'play-road','logs','2026-12-15T04-05-27-648Z-4k30-road');
export function paired(create=false){
  assert.equal(process.platform,'win32');
  const req=JSON.parse(readFileSync(join(prior,'request.json')));
  assert.equal(verifyTrial(prior,req),'road');
  assert.equal(req.snapshotSha256,initial);
  const store=new SeedStore(root);
  const key=create?initial:digest;
  if(!create)assert.equal(store.freezeRoad().digest,digest);
  const test=store.paired60(key,create);
  const cache=pairedCache60(key,create);
  assert.equal(cache,join(test.work,'cache'));
  assert.deepEqual(store.paired60(key),test);
  assert(!lstatSync(join(test.work,'started.json'),{throwIfNoEntry:false}));
  verifyCone();
  return {...test,cache};
}
if(import.meta.main){
  const args=process.argv.slice(2);
  assert(args.length===1&&['prepare','verify'].includes(args[0]));
  const result=paired(args[0]==='prepare');
  console.log(JSON.stringify({...result,launch:false,when:new Date().toISOString()}));
}
