// Diagnostic only. No command queues or GPU work, no title data.
// Exercise the Agility SDK 620 runtime used by the player with a single 64 KiB buffer.
#include <windows.h>
#include <dxgi1_6.h>
#include <d3d12.h>
#include <wrl/client.h>
#include <cstdio>
using Microsoft::WRL::ComPtr;
extern "C" {
  __declspec(dllexport) extern const UINT D3D12SDKVersion=620;
  __declspec(dllexport) extern const char* D3D12SDKPath=".\\D3D12\\";
}
int main() {
    ComPtr<IDXGIFactory6> factory;
    if (FAILED(CreateDXGIFactory1(IID_PPV_ARGS(&factory)))) return 1;
    for (UINT i=0; ; ++i) {
        ComPtr<IDXGIAdapter1> adapter;
        HRESULT hr=factory->EnumAdapterByGpuPreference(i,DXGI_GPU_PREFERENCE_HIGH_PERFORMANCE,IID_PPV_ARGS(&adapter));
        if (hr==DXGI_ERROR_NOT_FOUND) break;
        if (FAILED(hr)) return 2;
        DXGI_ADAPTER_DESC1 d{};
        if (FAILED(adapter->GetDesc1(&d))) return 3;
        if(d.VendorId!=0x1002 || (d.Flags&DXGI_ADAPTER_FLAG_SOFTWARE) || !wcsstr(d.Description,L"9070 XT")) continue;
        ComPtr<ID3D12Device> device;
        hr=D3D12CreateDevice(adapter.Get(),D3D_FEATURE_LEVEL_12_0,IID_PPV_ARGS(&device));
        if(FAILED(hr)) return 4;
        D3D12_FEATURE_DATA_D3D12_OPTIONS16 caps{};
        hr=device->CheckFeatureSupport(D3D12_FEATURE_D3D12_OPTIONS16,&caps,sizeof(caps));
        std::printf("Adapter %ls vendor=%04x device=%04x luid=%08lx:%08lx feature=%08lx gpu_upload=%d\n",
            d.Description,d.VendorId,d.DeviceId,(DWORD)d.AdapterLuid.HighPart,d.AdapterLuid.LowPart,(DWORD)hr,(int)caps.GPUUploadHeapSupported);
        if (FAILED(hr)) return 5;
        if (!caps.GPUUploadHeapSupported) return 0;
        D3D12_HEAP_DESC desc{};
        desc.SizeInBytes=65536;
        desc.Properties.Type=D3D12_HEAP_TYPE_GPU_UPLOAD;
        desc.Flags=D3D12_HEAP_FLAG_ALLOW_ONLY_BUFFERS;
        ComPtr<ID3D12Heap> heap;
        hr=device->CreateHeap(&desc,IID_PPV_ARGS(&heap));
        std::printf("heap=%08lx\n",(DWORD)hr);
        if (FAILED(hr)) return 6;
        D3D12_RESOURCE_DESC b{};
        b.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER;
        b.Width=desc.SizeInBytes;
        b.Height=b.DepthOrArraySize=b.MipLevels=b.SampleDesc.Count=1;
        b.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR;
        b.Flags=D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
        ComPtr<ID3D12Resource> buffer;
        hr=device->CreatePlacedResource(heap.Get(),0,&b,D3D12_RESOURCE_STATE_COMMON,nullptr,IID_PPV_ARGS(&buffer));
        std::printf("uav=%08lx\n",(DWORD)hr);
        if (FAILED(hr)) return 7;
        D3D12_RANGE empty{};
        void* p=nullptr;
        hr=buffer->Map(0,&empty,&p);
        std::printf("map=%08lx valid=%d\n",(DWORD)hr,(int)(p!=nullptr));
        if (FAILED(hr)||!p) return 8;
        buffer->Unmap(0,&empty);
        return 0;
    }
    return 9;
}
