import assert from 'node:assert/strict';
const once=(text,at,next)=>{
 const pieces=text.split(at);
 assert.equal(pieces.length,2,'expected one site: '+at.slice(0,75));
 return pieces.join(next);
};
// Surround the existing copies without moving or duplicating them. Both
// branches still publish reads to meet(), including the padded prefix only.
export function snapshotHost(text){
 let raw=text.replaceAll('\r\n','\n');
 assert(!raw.includes('snapshot_before('));
 for(const padded of [false,true]){
   const len=padded?'copy_len':'len',size=padded?'need':'len';
   const before=[
    '            order_card_copy(',
    '                was_readable,',
    '                '+len+',',
    '                || transition(&buffer, constants, D3D12_RESOURCE_STATE_COPY_DEST),',
    '                || uav_barrier_for(&shadow.buffer),',
    '                |barriers| self.list.ResourceBarrier(barriers),',
    '            );'].join('\n');
   const span=padded?'(copy_len > 0).then_some((&shadow.buffer, offset, copy_len))':'Some((&shadow.buffer, offset, len))';
   const args='&self.list7, self.compute, region, &buffer, at, '+size;
   raw=once(raw,before,[
    '            let scoped = crate::barriers::snapshot_enabled();',
    '            let region = '+span+';',
    '            if scoped {',
    '                crate::barriers::snapshot_before('+args+', was_readable);',
    '            } else {',before.replace(/^/gm,'    '),'            }'].join('\n'));
   const after='            self.list'+(padded?'\n                ':'')+
     '.ResourceBarrier(&[transition(&buffer, D3D12_RESOURCE_STATE_COPY_DEST, constants)]);';
   raw=once(raw,after,[
     '            if scoped {',
     '                crate::barriers::snapshot_after('+args+');',
     '            } else {',after.replace(/^/gm,'    '),'            }'].join('\n'));
 }
 return raw;
}

// Reuse the first probe's independent queues, bounded waits, allocations
// and expected data rather than maintaining a second GPU harness.
export function shaderProbe(template,kernel){
 const replace=(a,b)=>{template=once(template,a,b)};
 replace('jjam_snapshot_copy_hardware','jjam_snapshot_shader_hardware');
 replace('    const SLOT:',kernel.split('\n').map(s=>s?'    '+s:'').join('\n')+'\n    const SLOT:');
 replace('D3D12_RESOURCE_STATE_COPY_DEST, BYTES);','D3D12_RESOURCE_STATE_COPY_DEST, 2 * BYTES);');
 replace('let values = upload(device, &[A, B]);','let observed = buffer(device, D3D12_HEAP_TYPE_DEFAULT, D3D12_RESOURCE_STATE_COMMON, BYTES);');
 replace('back.clone(), values.clone(),','back.clone(), observed.clone(), writer.clone(), reader.clone(),');
 replace('let source = word.map(|value| {','let word = word.map(|value| value ^ (i as u32 * 257));\n                let source = word.map(|value| {');
 replace('                    let at = if value == A { 0 } else { 4 };\n','');
 replace('unsafe { list.CopyBufferRegion(&src, SOURCE, &values, at, 4) };',[
  'unsafe {',
  '                        list.SetComputeRootSignature(&writer.0);',
  '                        list.SetPipelineState(&writer.1);',
  '                        list.SetComputeRoot32BitConstant(0,value,0);',
  '                        list.SetComputeRootUnorderedAccessView(1,src.GetGPUVirtualAddress());',
  '                        list.Dispatch(1,1,1);',
  '                    }'].join('\n'));
 replace('                expected[start..start + size',[
  '                // SAFETY: 256-byte CBV/SRV slot and a separate 32-byte output per dispatch.',
  '                unsafe {',
  '                    list.SetComputeRootSignature(&reader.0);',
  '                    list.SetPipelineState(&reader.1);',
  '                    list.SetComputeRootConstantBufferView(0,dst.GetGPUVirtualAddress() + offset);',
  '                    list.SetComputeRootShaderResourceView(1,dst.GetGPUVirtualAddress() + offset);',
  '                    list.SetComputeRootUnorderedAccessView(2,observed.GetGPUVirtualAddress() + 32*i as u64);',
  '                    list.Dispatch(1,1,1);',
  '                }',
  '                expected[start..start + size'].join('\n'));
 replace('list.CopyBufferRegion(&back, 0, &dst, 0, BYTES)',[
  'list.CopyBufferRegion(&back, 0, &dst, 0, BYTES);',
  '            list.CopyBufferRegion(&back, BYTES, &observed, 0, ROUNDS as u64 * 4 * 32);'].join('\n'));
 replace('let mut actual = vec![0u32; WORDS];',[
  'for i in 0..ROUNDS * 4 {',
  '            let field = &expected[i*SLOT..i*SLOT+4];',
  '            let pair: [u32; 4] = field.try_into().unwrap();',
  '            expected.extend_from_slice(&pair);',
  '            expected.extend_from_slice(&pair);',
  '        }',
  '        let mut actual = vec![0u32; expected.len()];'].join('\n'));
 replace('is exactly BYTES long','holds the slab and both shader outputs');
 replace('actual.as_mut_ptr().cast::<u8>(), BYTES as usize','actual.as_mut_ptr().cast::<u8>(), actual.len()*4');
 replace('"{label} snapshot slot {}, byte {}", i / SLOT, (i % SLOT) * 4','"{label} readback word {i}"');
 replace('println!("{label}: {} snapshots, {BYTES} bytes including guards verified", ROUNDS * 4);',
         'println!("{label} UAV writes, {} CBV and SRV pairs, {} bytes verified", ROUNDS*4, actual.len()*4);');
 return template;
}
