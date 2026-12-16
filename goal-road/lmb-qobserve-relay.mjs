// Only compares the two upstream functions and cardwait file. No inference
// about upstream GPU command generation or the cause of the timeout.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {base,read,fresh} from './vram-package.mjs';
import {sha} from './shadow-local.mjs';
const lab=join(base,'reports/vram/lmb-qobserve');
function functionText(s,key){
 const start=s.indexOf(key);
 assert(start>0&&s.lastIndexOf(key)===start);
 const end=s.indexOf('\n}',start);
 assert(end>start);
 return s.slice(start,end+2);
}
export function compare(){
 const releases=['09feacd','42e1644','bench-lmb-qobserve'];
 const data=releases.map((tag,i)=>{
   const folder=i===2?join(base,tag):join(base,'reports/vram/lmb-compare',tag);
   const dir=join(folder,'crates/larp-gpu/src');
   const host=read(join(dir,'host.rs')).toString().replaceAll('\r\n','\n');
   const worker=functionText(host,'fn relay_worker()');
   const wait=functionText(host,'fn wait_card(event:');
   const cardwait=sha(read(join(dir,'host/cardwait.rs')));
   return {tag,worker,wait,cardwait};
 });
 const [a,b,c]=data;
 assert.equal(a.worker,b.worker);
 assert.equal(a.wait,b.wait);
 assert.equal(a.cardwait,b.cardwait);
 const boost='    let _mmcss = boost_mmcss_games();\n';
 const observed='jjam_relay_wait_card(event, "the relay", || jjam_relay_slow(host, queue, target));';
 assert(c.worker.includes(boost)&&c.worker.includes(observed));
 assert.equal(c.worker.replace(boost,'').replace(observed,'wait_card(event, "the relay");'),a.worker);
 return {hashes:data.map(({tag,worker,wait,cardwait})=>({tag,relay_worker:sha(worker),wait_card:sha(wait),cardwait})),
   workerAdditions:[boost.trim(),observed],scope:'Function bodies with LF endings and exact cardwait file. Does not compare all queue producers, driver state, or runtime settings.'};
}
if(import.meta.main){
 const [op,...rest]=process.argv.slice(2);
 assert(!rest.length&&['write','verify'].includes(op));
 const data=compare(),p=join(lab,'relay.json');
 if(op==='write')fresh(p,JSON.stringify(data,null,2)+'\n');
 assert.deepEqual(JSON.parse(read(p)),data);
 console.log('Both upstream relay workers, wait_card functions and cardwait files match.');
}
