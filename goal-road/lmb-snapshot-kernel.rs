// Test-only GPU producers and consumers. The two result vectors per slot
// are written independently using a CBV load and a raw SRV load.
fn snapshot_kernel(device: &ID3D12Device, params: &[D3D12_ROOT_PARAMETER], source: &str)
    -> (ID3D12RootSignature, ID3D12PipelineState) {
    use windows::core::s;
    let signature = root_signature_from_params(device, params).unwrap();
    let shader = compile(source, s!("main"), s!("cs_5_1")).unwrap();
    let mut desc = D3D12_COMPUTE_PIPELINE_STATE_DESC {
        pRootSignature: std::mem::ManuallyDrop::new(Some(signature.clone())),
        CS: D3D12_SHADER_BYTECODE { pShaderBytecode: shader.as_ptr().cast(), BytecodeLength: shader.len() },
        ..Default::default()
    };
    // SAFETY: bytecode and signature outlive creation. Drop only our cloned reference.
    let pipeline: windows::core::Result<ID3D12PipelineState> =
        unsafe { device.CreateComputePipelineState(&desc) };
    unsafe { std::mem::ManuallyDrop::drop(&mut desc.pRootSignature) };
    (signature,pipeline.unwrap())
}

let writer = snapshot_kernel(device, &[
    root_param_constants(0,1),
    root_param_descriptor(D3D12_ROOT_PARAMETER_TYPE_UAV,0)
],r"
cbuffer Input : register(b0) { uint value; }
RWByteAddressBuffer outputData : register(u0);
[numthreads(1,1,1)] void main() { outputData.Store(4, value); }
");
let reader = snapshot_kernel(device, &[
    root_param_descriptor(D3D12_ROOT_PARAMETER_TYPE_CBV,0),
    root_param_descriptor(D3D12_ROOT_PARAMETER_TYPE_SRV,0),
    root_param_descriptor(D3D12_ROOT_PARAMETER_TYPE_UAV,0)
],r"
cbuffer Stored : register(b0) { uint4 cbval; }
ByteAddressBuffer srvData : register(t0);
RWByteAddressBuffer outputData : register(u0);
[numthreads(1,1,1)] void main() {
    outputData.Store4(0, cbval);
    outputData.Store4(16, srvData.Load4(0));
}
");
