// Fresh, independent test inputs. Never read live saves or the running cache.
import {SeedStore} from './seed.mjs';
import {diagnosticCache} from './warm.mjs';
import {digest,root} from './prepare60.mjs';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
export const modes=['atlas-flags','atlas-control','atlas-visibility','atlas-performance','atlas-calibration'];
export function input(mode,create=false){
 assert(modes.includes(mode));
 const store=new SeedStore(root);
 const entry=store.diagnostic(mode,create);
 assert.equal(entry.digest,digest);assert.equal(entry.derived,digest);
 assert.equal(entry.iniSha256,'6e2dc5c9f8963f434ad60c9fbef823543efc8b2d1e013f3563f7d1526baa0b02');
 assert.equal(entry.work,join(root,'play-off','tests',digest.slice(0,20),mode));
 assert.equal(diagnosticCache(mode,create),join(entry.work,'cache'));
 assert.deepEqual(store.diagnostic(mode),entry);
 assert.deepEqual(readdirSync(entry.work).sort(),['cache','data']);
 return entry;
}
if(import.meta.main){
 const [action,mode,...rest]=process.argv.slice(2);
 assert(!rest.length&&['verify','create'].includes(action));
 const {derived,iniSha256}=input(mode,action==='create');
 console.log(JSON.stringify({mode,derived,iniSha256,launch:false}));
}
