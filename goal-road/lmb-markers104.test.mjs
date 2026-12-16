import test from 'node:test';
import assert from 'node:assert/strict';
import {markerMode,markerPolicy} from './lmb-markers104.mjs';

test('only the exact diagnostic run requests hardware reporting without program marks',()=>{
  for(const mode of ['native103','native101','native95',undefined]){
    for(const id of ['lmb-pad-103','lmb-pad-104','lmb-pad-1040','lmb-pad-0104','pad-104',undefined]){
      const isTest=mode==='native103'&&id==='lmb-pad-104';
      assert.equal(markerMode(mode,id),isTest?'hw':'1');
      assert.equal(markerPolicy(mode,id),
        'Jjamppong trial82 DRED requested auto_breadcrumbs=off page_faults=on program_markers='+(isTest?'0':'1'));
    }
  }
});
