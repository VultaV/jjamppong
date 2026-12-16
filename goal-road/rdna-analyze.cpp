// Offline compiler only. No command queues, GPU resources, dispatches or live process access.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <d3d12.h>
#include <dxgi1_6.h>
#include <wrl/client.h>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <cwctype>
#include <fcntl.h>
#include <io.h>
#include <vector>
#include "AmdExtD3D.h"
#include "AmdExtD3DShaderAnalyzerApi.h"
using Microsoft::WRL::ComPtr;
extern "C" {
__declspec(dllexport) extern const UINT D3D12SDKVersion = 620;
__declspec(dllexport) extern const char* D3D12SDKPath;
const char* D3D12SDKPath = ".\\D3D12\\";
}
static int fail(const char* stage,HRESULT hr=E_INVALIDARG) {
    std::printf("{\"stage\":\"%s\",\"hresult\":\"0x%08lX\"}\n",stage,static_cast<unsigned long>(hr));
    return 2;
}
static bool input(std::vector<unsigned char>& bytes) {
    if(_setmode(_fileno(stdin),_O_BINARY)==-1)return false;
    UINT n=0;
    if(std::fread(&n,4,1,stdin)!=1 || n<40 || n>(1u<<20))return false;
    bytes.resize(n);
    if(std::fread(bytes.data(),1,n,stdin)!=n || std::fgetc(stdin)!=EOF || std::ferror(stdin))return false;
    auto word=[&](UINT offset){UINT w;std::memcpy(&w,&bytes[offset],4);return w;};
    if(std::memcmp(bytes.data(),"DXBC",4) || word(24)!=n)return false;
    const UINT count=word(28);
    if(!count||count>32||count>(n-32)/4)return false;
    UINT end=32+4*count, programs=0;
    for(UINT i=0;i<count;i++) {
        const UINT offset=word(32+4*i);
        if(offset<end || offset>n-8 || word(offset+4)>n-offset-8)return false;
        end=offset+8+word(offset+4);
        if(!std::memcmp(&bytes[offset],"DXIL",4)){
            if(word(offset+4)<24 || (word(offset+8)>>16)!=5)return false;
            ++programs;
        }
    }
    return end==n && programs==1;
}
static HRESULT root(ID3D12Device* device,ID3D12RootSignature** result,bool light,bool stable,bool exportLayout) {
    // Mirror the recorded shadow compute bindings. Matching register layout does
    // not establish identity with a running pipeline, its cache or its timings.
    D3D12_DESCRIPTOR_RANGE1 table{D3D12_DESCRIPTOR_RANGE_TYPE_SRV,1,252,1,
        D3D12_DESCRIPTOR_RANGE_FLAG_DATA_STATIC_WHILE_SET_AT_EXECUTE,0};
    D3D12_ROOT_PARAMETER1 p[34]{};
    D3D12_DESCRIPTOR_RANGE1 views[25]{};
    p[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS;
    p[0].Constants={0,0,12};
    p[1].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;
    p[1].DescriptorTable={1,&table};
    const UINT regs[]={255,253,248};
    for(UINT i=0;i<3;i++) {
        p[2+i].ParameterType=D3D12_ROOT_PARAMETER_TYPE_SRV;
        p[2+i].Descriptor={regs[i],1,i<2?D3D12_ROOT_DESCRIPTOR_FLAG_DATA_VOLATILE:
                                           D3D12_ROOT_DESCRIPTOR_FLAG_DATA_STATIC_WHILE_SET_AT_EXECUTE};
    }
    if(stable&&!light)for(UINT i=2;i<4;i++)p[i].Descriptor.Flags=D3D12_ROOT_DESCRIPTOR_FLAG_DATA_STATIC_WHILE_SET_AT_EXECUTE;
    if(light) {
        p[0].Constants.Num32BitValues=8;
        const UINT cb[]={128,131,129,130},srv[]={128,130,129};
        for(UINT i=0;i<4;i++) {
            p[1+i].ParameterType=D3D12_ROOT_PARAMETER_TYPE_CBV;
            p[1+i].Descriptor={cb[i],1,D3D12_ROOT_DESCRIPTOR_FLAG_DATA_STATIC_WHILE_SET_AT_EXECUTE};
        }
        for(UINT i=0;i<3;i++) {
            p[5+i].ParameterType=D3D12_ROOT_PARAMETER_TYPE_SRV;
            p[5+i].Descriptor={srv[i],1,stable?D3D12_ROOT_DESCRIPTOR_FLAG_DATA_STATIC_WHILE_SET_AT_EXECUTE:
                                              D3D12_ROOT_DESCRIPTOR_FLAG_DATA_VOLATILE};
        }
        p[8].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;
        p[8].DescriptorTable={1,&table};
        for(UINT i=0;i<=24;i++) {
            bool write=i==24;
            auto flags=(write||!stable)?D3D12_DESCRIPTOR_RANGE_FLAG_DATA_VOLATILE:
                                        D3D12_DESCRIPTOR_RANGE_FLAG_DATA_STATIC_WHILE_SET_AT_EXECUTE;
            if(i<=5||i==17||i==18||write)flags|=D3D12_DESCRIPTOR_RANGE_FLAG_DESCRIPTORS_STATIC_KEEPING_BUFFER_BOUNDS_CHECKS;
            views[i]={write?D3D12_DESCRIPTOR_RANGE_TYPE_UAV:D3D12_DESCRIPTOR_RANGE_TYPE_SRV,
                      write?5u:1u,write?0u:i,2,flags,0};
            p[9+i].ParameterType=D3D12_ROOT_PARAMETER_TYPE_DESCRIPTOR_TABLE;
            p[9+i].DescriptorTable={1,views+i};
        }
    }
    D3D12_STATIC_SAMPLER_DESC sam[2]{};
    for(UINT i=0;i<2;i++) {
        auto& s=sam[i];
        s.ShaderRegister=i;
        s.Filter=i?D3D12_FILTER_MIN_MAG_MIP_POINT:D3D12_FILTER_MIN_MAG_MIP_LINEAR;
        s.AddressU=s.AddressV=s.AddressW=i?D3D12_TEXTURE_ADDRESS_MODE_CLAMP:D3D12_TEXTURE_ADDRESS_MODE_WRAP;
        s.MaxAnisotropy=1;
        s.ComparisonFunc=D3D12_COMPARISON_FUNC_NEVER;
        s.MaxLOD=12.f;
    }
    D3D12_VERSIONED_ROOT_SIGNATURE_DESC v{};
    v.Version=D3D_ROOT_SIGNATURE_VERSION_1_1;
    v.Desc_1_1={light?34u:5u,p,2,sam,D3D12_ROOT_SIGNATURE_FLAG_CBV_SRV_UAV_HEAP_DIRECTLY_INDEXED |
                         D3D12_ROOT_SIGNATURE_FLAG_SAMPLER_HEAP_DIRECTLY_INDEXED};
    ComPtr<ID3DBlob> blob,err;
    HRESULT hr=D3D12SerializeVersionedRootSignature(&v,&blob,&err);
    if(FAILED(hr))return hr;
    if(exportLayout) {
        if(blob->GetBufferSize()>8192)return E_FAIL;
        const auto data=static_cast<const unsigned char*>(blob->GetBufferPointer());
        std::printf("{\"stage\":\"layout\",\"serialized\":\"");
        for(size_t i=0;i<blob->GetBufferSize();i++)std::printf("%02x",data[i]);
        std::printf("\"}\n");
        return S_OK;
    }
    return device->CreateRootSignature(0,blob->GetBufferPointer(),blob->GetBufferSize(),IID_PPV_ARGS(result));
}
int wmain(int argc,wchar_t** argv) {
    if(argc!=3||std::wcslen(argv[1])!=16)return fail("arguments");
    for(int i=0;i<16;i++)if(!std::iswxdigit(argv[1][i]))return fail("luid");
    const auto target=std::wcstoull(argv[1],nullptr,16);
    const bool probe=!std::wcscmp(argv[2],L"probe");
    const auto same=[&](const wchar_t* arg){return !std::wcscmp(argv[2],arg);};
    const bool layout=same(L"layout-shadow")||same(L"layout-light")||same(L"layout-light-static")||same(L"layout-shadow-static");
    const bool light=same(L"light")||same(L"layout-light")||same(L"light-static")||same(L"layout-light-static");
    const bool stable=same(L"light-static")||same(L"layout-light-static")||same(L"shadow-static")||same(L"layout-shadow-static");
    if(!target||(!probe&&!layout&&!light&&!same(L"shadow")&&!same(L"shadow-static")))return fail("mode");
    if(GetEnvironmentVariableW(L"AmdVirtualGpuId",nullptr,0))return fail("virtual");
    if(layout) {
        HRESULT hr=root(nullptr,nullptr,light,stable,true);
        return FAILED(hr)?fail("serialize",hr):0;
    }
    std::vector<unsigned char> bytes;
    if(!probe&&!input(bytes))return fail("container");
    ComPtr<IDXGIFactory4> dx;
    HRESULT hr=CreateDXGIFactory2(0,IID_PPV_ARGS(&dx));
    if(FAILED(hr))return fail("factory",hr);
    LUID luid{static_cast<DWORD>(target),static_cast<LONG>(target>>32)};
    ComPtr<IDXGIAdapter1> adapter;
    hr=dx->EnumAdapterByLuid(luid,IID_PPV_ARGS(&adapter));
    if(FAILED(hr))return fail("luid",hr);
    DXGI_ADAPTER_DESC1 d{};
    hr=adapter->GetDesc1(&d);
    if(FAILED(hr))return fail("desc",hr);
    if(d.VendorId!=0x1002||d.DeviceId!=0x7550||(d.Flags&DXGI_ADAPTER_FLAG_SOFTWARE))return fail("card");
    ComPtr<ID3D12Device> device;
    hr=D3D12CreateDevice(adapter.Get(),D3D_FEATURE_LEVEL_12_0,IID_PPV_ARGS(&device));
    if(FAILED(hr))return fail("device",hr);
    HMODULE driver=GetModuleHandleW(L"amdxc64.dll");
    if(!driver)return fail("driver",HRESULT_FROM_WIN32(GetLastError()));
    auto create=reinterpret_cast<PFNAmdExtD3DCreateInterface>(GetProcAddress(driver,"AmdExtD3DCreateInterface"));
    if(!create)return fail("extension",HRESULT_FROM_WIN32(GetLastError()));
    ComPtr<IAmdExtD3DFactory> factory;
    hr=create(device.Get(),IID_PPV_ARGS(&factory));
    if(FAILED(hr)||!factory)return fail("amdFactory",hr);
    ComPtr<IAmdExtD3DShaderAnalyzer3> api;
    hr=factory->CreateInterface(device.Get(),IID_PPV_ARGS(&api));
    if(FAILED(hr)||!api)return fail("analyzer",hr);
    ComPtr<ID3D12RootSignature> sig;
    hr=root(device.Get(),&sig,light,stable,false);
    if(FAILED(hr)||!sig)return fail("root",hr);
    if(probe) {
        std::printf("{\"stage\":\"probe\",\"device\":\"1002:7550\",\"luid\":\"%016llX\",\"sdk\":620,\"interface\":3}\n",target);
        return 0;
    }
    D3D12_COMPUTE_PIPELINE_STATE_DESC desc{};
    desc.CS={bytes.data(),bytes.size()};
    desc.pRootSignature=sig.Get();
    ComPtr<ID3D12PipelineState> pso;
    AmdExtD3DPipelineHandle handle{};
    hr=api->CreateComputePipelineState1(&desc,IID_PPV_ARGS(&pso),&handle);
    if(hr!=S_OK||!pso||!handle)return fail("compute",hr);
    AmdExtD3DComputeShaderStats stats{};
    hr=api->GetComputeShaderStats(handle,&stats);
    if(hr!=S_OK)return fail("stats",hr);
    const auto& u=stats.usageStats;
    std::printf("{\"stage\":\"stats\",\"mask\":%u,\"threads\":[%u,%u,%u],\"vgpr\":%u,\"sgpr\":%u,"
                "\"ldsGroup\":%u,\"ldsBytes\":%zu,\"scratchBytes\":%zu,\"isaReportedBytes\":%zu}\n",
                stats.shaderStageMask,stats.numThreadsPerGroupX,stats.numThreadsPerGroupY,stats.numThreadsPerGroupZ,
                u.numUsedVgprs,u.numUsedSgprs,u.ldsSizePerThreadGroup,u.ldsUsageSizeInBytes,u.scratchMemUsageInBytes,stats.isaSizeInBytes);
    return 0;
}
