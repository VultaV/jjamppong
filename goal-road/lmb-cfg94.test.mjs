// Synthetic DXIL control-flow fixtures. No local dependencies.
import test from 'node:test';
import assert from 'node:assert/strict';
import {compare,inspectCfg} from './lmb-cfg94.mjs';

// Two independent numeric query handles. DXC can rotate the loop (entry
// plus latch), and can merge identical aborts once both branches exit.
function query(q,exit,merge,rotated){
  const b=q*100,line=['; <label>:'+b+'  ; preds = ...'];
  const label=i=>line.push('; <label>:'+(b+i)+'   ; preds = ...');
  const dest=i=>'label %'+(b+i);
  const jump=i=>line.push('br '+dest(i));
  const call=(ret,name,op,tail='')=>line.push(ret+' @dx.op.rayQuery_'+name+'(i32 '+op+', i32 %'+q+tail+')');
  const proceed=i=>{call('%'+(b+i)+' = call i1','Proceed.i1',180);
    line.push('br i1 %'+(b+i)+', '+dest(2)+', '+dest(7))};
  call('call void','TraceRayInline',179,', i32 213');
  jump(1);label(1);proceed(10);
  label(2);line.push('br i1 %41, '+dest(3)+', '+dest(4));
  label(3);call('call void','Abort',181);jump(7);
  label(4);line.push('br i1 %42, '+dest(5)+', '+dest(rotated?6:1));
  label(5);call('call void','CommitNonOpaqueTriangleHit',182);
  if(merge)jump(3);
  else{call('call void','Abort',181);jump(exit?7:rotated?6:1)}
  if(rotated){label(6);proceed(11)}
  label(7);call('%'+(b+12)+' = call i32','StateScalar.i32',184);
  line.push(q===1?'br label %200':'ret void');
  return line.join('\n');
}
const ir=(exit,merge=false,rotated=true)=>[
  'define void @main() {','br label %100',query(1,exit,merge,rotated),
  query(2,exit,merge,rotated),'}','; trailing metadata comment'
].join('\n');
const edit=(s,a,b)=>{
  const changed=s.replace(a,b);
  assert.notEqual(changed,s,'mutation did not touch the input');
  return changed;
};

for(const rotated of [false,true])for(const merged of [false,true]){
  test('compares query edges, rotated='+rotated+', merged abort='+merged,()=>{
    const a=ir(false,false,rotated),b=ir(true,merged,rotated).replaceAll('\n','\r\n');
    const result=compare(a,b);
    assert.equal(result.changed,true);
    assert.equal(result.before.length,2);
    for(const [i,x] of result.before.entries()){
      const y=result.after[i];
      assert.equal(x.afterAccepted,'proceed');assert.equal(y.afterAccepted,'status');
      assert.equal(x.q,i+1);assert.equal(x.q,y.q);
      assert.equal(y.acceptedAbort===y.capAbort,merged);
      assert.equal(y.retry===y.entry,!rotated);
    }
  });
}
test('an unchanged retry edge is explicitly reported as no improvement',()=>{
  assert.equal(compare(ir(false),ir(false)).changed,false);
  assert.throws(()=>compare(ir(true),ir(false)),/control CFG/);
  assert.throws(()=>compare(ir(false),edit(ir(true),'Abort(i32 181, i32 %1)\nbr label %107\n; <label>:106',
    'Abort(i32 181, i32 %1)\nbr label %106\n; <label>:106')),/partial/);
});
test('rejects missing abort, wrong query, opcode, cap, status or retry edge',()=>{
  for(const [from,to] of [
    ['call void @dx.op.rayQuery_Abort(i32 181, i32 %1)',''],
    ['CommitNonOpaqueTriangleHit(i32 182, i32 %1)','CommitNonOpaqueTriangleHit(i32 182, i32 %2)'],
    ['Proceed.i1(i32 180','Proceed.i1(i32 179'],
    ['br label %107','br label %106'],
    ['StateScalar.i32(i32 184','StateScalar.i32(i32 185'],
    ['label %105, label %106','label %105, label %107'],
    ['label %105, label %106','label %105, label %104'],
    ['label %105, label %106','label %105, label %999'],
    ['; <label>:107','; <label>:101'],
    ['br label %107','call void @dx.op.someEffect(i32 1)\nbr label %107'],
    ['define void @main()', 'define void @other()']
  ])assert.throws(()=>inspectCfg(edit(ir(true),from,to)),assert.AssertionError);
});
test('rejects unrelated change to trace literal even with correct exits',()=>{
  assert.throws(()=>compare(ir(false),edit(ir(true),'i32 213','i32 212')),/intrinsic/);
});
