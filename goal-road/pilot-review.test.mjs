import test from 'node:test';
import assert from 'node:assert/strict';
import {order,status} from './pilot-review.mjs';

test('Completed proof permits only a single entry and an ordered camera pair',()=>{
 for(const extra of [[],['wake'],['wake','nudge']])
   assert(order(['player',...extra,'pan-right','pan-left']));
 for(const extra of [['nudge'],['wake','wake'],['walk'],['player']])
   assert(!order(['player',...extra,'pan-right','pan-left']));
 assert(!order(['player','pan-right']));
 assert(!order(['player','pan-left','pan-right']));
 assert(order(['player','wake','pan-right','pan-left','tilt-up','tilt-down']));
 assert(!order(['player','wake','pan-right','pan-left','tilt-up']));
});
test('Closed runs do not report commands as available',()=>{
 for(const name of ['lmb-pad-1','lmb-pad-2']){
   const live=status(name);
   assert(live.closed&&live.stopped);
   assert.deepEqual(live.advertised,[]);
   assert.equal(live.save,'v457');
 }
 assert.throws(()=>status('lmb-pad-3/../pad-2'));
});
