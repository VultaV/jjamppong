// Standalone D3D12 test of a bounded subset of the LMB C56 idea.
// Six non-aliased default buffers. No textures, submissions or other commands
// between copies within a chain. Never links to a game or modifies a driver.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <d3d12.h>
#include <dxgi1_6.h>
#include <wrl/client.h>
#include <algorithm>
#include <array>
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <charconv>
#include <stdexcept>
#include <vector>
using Microsoft::WRL::ComPtr;
using Buffer=ComPtr<ID3D12Resource>;
using U=UINT;
using Q=UINT64;
extern "C" {
__declspec(dllexport) extern const UINT D3D12SDKVersion=620;
__declspec(dllexport) extern const char* D3D12SDKPath;
const char* D3D12SDKPath=".\\D3D12\\";
}
static void check(HRESULT hr,const char *what) {
    if(FAILED(hr)){std::fprintf(stderr,"%s failed %08lx\n",what,(unsigned long)hr);throw std::runtime_error(what);}
}
static void need(bool ok,const char *what){if(!ok)throw std::runtime_error(what);}
constexpr U slots=128,stride=8192,sizeBytes=slots*stride,buffers=6,total=buffers*sizeBytes;
static Buffer alloc(ID3D12Device *d,D3D12_HEAP_TYPE type,Q n) {
    D3D12_HEAP_PROPERTIES heap{}; heap.Type=type;heap.CreationNodeMask=heap.VisibleNodeMask=1;
    D3D12_RESOURCE_DESC desc{}; desc.Dimension=D3D12_RESOURCE_DIMENSION_BUFFER;
    desc.Width=n;desc.Height=desc.DepthOrArraySize=desc.MipLevels=1;
    desc.SampleDesc.Count=1;desc.Layout=D3D12_TEXTURE_LAYOUT_ROW_MAJOR;
    const auto state=type==D3D12_HEAP_TYPE_DEFAULT?D3D12_RESOURCE_STATE_COMMON:
         type==D3D12_HEAP_TYPE_UPLOAD?D3D12_RESOURCE_STATE_GENERIC_READ:D3D12_RESOURCE_STATE_COPY_DEST;
    Buffer b;
    check(d->CreateCommittedResource(&heap,D3D12_HEAP_FLAG_NONE,&desc,state,nullptr,IID_PPV_ARGS(&b)),"resource");
    return b;
}
enum Edge { Before, Between, After };
static void edge(ID3D12GraphicsCommandList7 *l,Edge k) {
    constexpr auto copy=D3D12_BARRIER_SYNC_COPY,all=D3D12_BARRIER_SYNC_ALL;
    constexpr auto common=D3D12_BARRIER_ACCESS_COMMON;
    const auto both=D3D12_BARRIER_ACCESS_COPY_SOURCE|D3D12_BARRIER_ACCESS_COPY_DEST;
    D3D12_GLOBAL_BARRIER b{copy,copy,both,both};
    if(k==Before)b={all,copy,common,common};
    if(k==After)b={copy,all,both,common};
    D3D12_BARRIER_GROUP group{};group.Type=D3D12_BARRIER_TYPE_GLOBAL;
    group.NumBarriers=1;group.pGlobalBarriers=&b;
    l->Barrier(1,&group);
}
struct Op {U from,to,at,into,bytes;};
constexpr U steps=6;
static std::array<Op,steps> chain(U i) {
    constexpr U lens[]={4,28,64,244,512,1024,2048,4096};
    U n=lens[i%8],x=i*stride+32+4*(i%13),y=x+128,z=x+256;
    // A->B->C (RAW), D->B (WAR), E->B (overlapping WAW),
    // B->F (RAW, including D's untouched tail), D->A (WAR).
    return {{{0,1,x,y,n},{1,2,y,z,n},{3,1,z,y,n},
             {4,1,x,y,std::max<U>(4,n/8*4)},{1,5,y,x,n},{3,0,z,x,n}}};
}
struct Event {
    HANDLE h=CreateEventW(nullptr,FALSE,FALSE,nullptr);
    ~Event(){if(h)CloseHandle(h);}
};
static void exercise(ID3D12Device *d,D3D12_COMMAND_LIST_TYPE type) {
    const char *tag=type==D3D12_COMMAND_LIST_TYPE_DIRECT?"direct":"compute";
    D3D12_COMMAND_QUEUE_DESC qd{};qd.Type=type;
    ComPtr<ID3D12CommandQueue> q;
    check(d->CreateCommandQueue(&qd,IID_PPV_ARGS(&q)),"queue");
    Q frequency=0;check(q->GetTimestampFrequency(&frequency),"timestamp frequency");need(frequency!=0,"zero frequency");
    ComPtr<ID3D12Fence> fence;
    check(d->CreateFence(0,D3D12_FENCE_FLAG_NONE,IID_PPV_ARGS(&fence)),"fence");
    Event done;need(done.h!=nullptr,"event");
    ComPtr<ID3D12QueryHeap> heap;
    D3D12_QUERY_HEAP_DESC hd{D3D12_QUERY_HEAP_TYPE_TIMESTAMP,2,0};
    check(d->CreateQueryHeap(&hd,IID_PPV_ARGS(&heap)),"timestamps");
    auto upload=alloc(d,D3D12_HEAP_TYPE_UPLOAD,total);
    auto readback=alloc(d,D3D12_HEAP_TYPE_READBACK,total+16);
    std::array<Buffer,buffers> b;
    for(auto &v:b)v=alloc(d,D3D12_HEAP_TYPE_DEFAULT,sizeBytes);
    std::vector<unsigned char> cpu(total);
    constexpr char order[]="ABABBAABBAABBAABBA";
    for(U r=0;r<sizeof(order)-1;++r) {
        const bool combine=order[r]=='B';
        // Change every upload between submissions. A stale readback cannot pass.
        U random=0xb21e41a3u+r*0x17e25b39u;
        for(auto &v:cpu){random^=random<<13;random^=random>>17;random^=random<<5;v=static_cast<unsigned char>(random);}
        D3D12_RANGE none{0,0},input{0,total},output{0,total+16};
        void *p=nullptr;check(upload->Map(0,&none,&p),"map upload");
        std::memcpy(p,cpu.data(),total);upload->Unmap(0,&input);
        ComPtr<ID3D12CommandAllocator> a;
        check(d->CreateCommandAllocator(type,IID_PPV_ARGS(&a)),"allocator");
        ComPtr<ID3D12GraphicsCommandList> l;
        check(d->CreateCommandList(0,type,a.Get(),nullptr,IID_PPV_ARGS(&l)),"list");
        ComPtr<ID3D12GraphicsCommandList7> c;check(l.As(&c),"list7");
        edge(c.Get(),Before);
        for(U i=0;i<buffers;++i)c->CopyBufferRegion(b[i].Get(),0,upload.Get(),i*sizeBytes,sizeBytes);
        edge(c.Get(),After);
        c->EndQuery(heap.Get(),D3D12_QUERY_TYPE_TIMESTAMP,0);
        U barriers=0;
        for(U i=0;i<slots;++i) {
            auto ops=chain(i);
            for(U j=0;j<steps;++j) {
                auto op=ops[j];
                need(op.from!=op.to && op.at/stride==i && op.into/stride==i &&
                    op.at+op.bytes<=(i+1)*stride && op.into+op.bytes<=(i+1)*stride,"range");
                edge(c.Get(),combine&&j?Between:Before);++barriers;
                c->CopyBufferRegion(b[op.to].Get(),op.into,b[op.from].Get(),op.at,op.bytes);
                if(!combine||j+1==steps){edge(c.Get(),After);++barriers;}
                std::memcpy(cpu.data()+op.to*sizeBytes+op.into,cpu.data()+op.from*sizeBytes+op.at,op.bytes);
            }
        }
        c->EndQuery(heap.Get(),D3D12_QUERY_TYPE_TIMESTAMP,1);
        edge(c.Get(),Before);
        for(U i=0;i<buffers;++i)c->CopyBufferRegion(readback.Get(),i*sizeBytes,b[i].Get(),0,sizeBytes);
        edge(c.Get(),After);
        c->ResolveQueryData(heap.Get(),D3D12_QUERY_TYPE_TIMESTAMP,0,2,readback.Get(),total);
        check(c->Close(),"close");
        ID3D12CommandList *batch[]={l.Get()}; q->ExecuteCommandLists(1,batch);
        const Q ticket=r+1;
        check(q->Signal(fence.Get(),ticket),"signal");
        check(fence->SetEventOnCompletion(ticket,done.h),"completion");
        need(WaitForSingleObject(done.h,10000)==WAIT_OBJECT_0,"timeout");
        check(d->GetDeviceRemovedReason(),"device");
        need(fence->GetCompletedValue()==ticket,"fence");
        check(readback->Map(0,&output,&p),"map readback");
        Q ticks[2];
        std::memcpy(ticks,static_cast<unsigned char*>(p)+total,16);
        const bool match=std::memcmp(cpu.data(),p,total)==0;
        readback->Unmap(0,&none);
        need(match,"CPU and GPU results differ");
        need(ticks[1]>ticks[0],"timestamp order");
        std::printf("{\"queue\":\"%s\",\"round\":%u,\"batched\":%s,\"chains\":%u,\"copies\":%u,"
                    "\"barriers\":%u,\"bytesVerified\":%u,\"ticks\":%llu,\"frequency\":%llu}\n",
            tag,r,combine?"true":"false",slots,steps*slots,barriers,total,ticks[1]-ticks[0],frequency);
    }
}
int main(int argc,char** argv) {
    try {
        need(argc==2 && std::strlen(argv[1])==16,"pass the 16 digit hex LUID from game telemetry");
        Q expected=0;
        auto result=std::from_chars(argv[1],argv[1]+16,expected,16);
        need(result.ec==std::errc{} && result.ptr==argv[1]+16 && expected!=0,"invalid adapter LUID");
        ComPtr<IDXGIFactory4> f;check(CreateDXGIFactory2(0,IID_PPV_ARGS(&f)),"factory");
        ComPtr<IDXGIAdapter1> selected;
        LUID id{};
        for(U i=0;;++i){
            ComPtr<IDXGIAdapter1> a;auto hr=f->EnumAdapters1(i,&a);
            if(hr==DXGI_ERROR_NOT_FOUND)break;
            check(hr,"adapter");DXGI_ADAPTER_DESC1 info{};check(a->GetDesc1(&info),"description");
            if(info.VendorId!=0x1002 || info.DeviceId!=0x7550 || info.Flags&DXGI_ADAPTER_FLAG_SOFTWARE)continue;
            if(selected || info.AdapterLuid.LowPart!=U(expected) || U(info.AdapterLuid.HighPart)!=U(expected>>32))continue;
            selected=a; id=info.AdapterLuid;
        }
        need(selected!=nullptr,"RX 9070 adapter unavailable");
        std::printf("{\"amd\":\"1002:7550\",\"luid\":\"%08x%08x\"}\n",
             static_cast<U>(id.HighPart),static_cast<U>(id.LowPart));
        ComPtr<ID3D12Device> d;
        check(D3D12CreateDevice(selected.Get(),D3D_FEATURE_LEVEL_12_0,IID_PPV_ARGS(&d)),"device");
        D3D12_FEATURE_DATA_D3D12_OPTIONS12 feat{};
        check(d->CheckFeatureSupport(D3D12_FEATURE_D3D12_OPTIONS12,&feat,sizeof(feat)),"options");
        need(feat.EnhancedBarriersSupported,"no enhanced barriers");
        exercise(d.Get(),D3D12_COMMAND_LIST_TYPE_DIRECT);
        exercise(d.Get(),D3D12_COMMAND_LIST_TYPE_COMPUTE);
        return 0;
    }catch(const std::exception &e){std::fprintf(stderr,"%s\n",e.what());return 1;}
}
