// Differential test for the b1eb shadow mask. Offline synthetic inputs only.
// Pass a game-verified AMD adapter LUID, original DXIL and candidate DXIL.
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

#include <fstream>
#include <bit>
#include <string>
using Bytes=std::vector<unsigned char>;
using Words=std::vector<U>;
constexpr U N=32,P=N*8,W=P+16,H=P+4,F=16,guard=0x3f400000;
constexpr auto fmt=DXGI_FORMAT_R32G32B32A32_FLOAT;
constexpr auto srcState=D3D12_RESOURCE_STATE_NON_PIXEL_SHADER_RESOURCE;
constexpr auto uavState=D3D12_RESOURCE_STATE_UNORDERED_ACCESS;
constexpr auto dstState=D3D12_RESOURCE_STATE_COPY_DEST;
constexpr auto readState=D3D12_RESOURCE_STATE_COPY_SOURCE;
static U bits(float x){return std::bit_cast<U>(x);}
static void transition(ID3D12GraphicsCommandList *c,ID3D12Resource *b,D3D12_RESOURCE_STATES from,D3D12_RESOURCE_STATES to){
    D3D12_RESOURCE_BARRIER r{};r.Type=D3D12_RESOURCE_BARRIER_TYPE_TRANSITION;
    r.Transition={b,D3D12_RESOURCE_BARRIER_ALL_SUBRESOURCES,from,to};c->ResourceBarrier(1,&r);
}
static Buffer upload(ID3D12Device *d,const Words &v) {
    auto n=v.size()*4;auto r=alloc(d,D3D12_HEAP_TYPE_UPLOAD,n);
    D3D12_RANGE none{0,0};void *p=nullptr;check(r->Map(0,&none,&p),"upload");
    std::memcpy(p,v.data(),n);r->Unmap(0,nullptr);return r;
}
static D3D12_TEXTURE_COPY_LOCATION footprint(ID3D12Resource *b,U width,U height){
    need((width*F)%256==0,"unaligned row");
    D3D12_TEXTURE_COPY_LOCATION r{};r.pResource=b;r.Type=D3D12_TEXTURE_COPY_TYPE_PLACED_FOOTPRINT;
    r.PlacedFootprint={0,{fmt,width,height,1,width*F}};return r;
}
static D3D12_TEXTURE_COPY_LOCATION subresource(ID3D12Resource *b) {
    D3D12_TEXTURE_COPY_LOCATION t{};t.pResource=b;t.Type=D3D12_TEXTURE_COPY_TYPE_SUBRESOURCE_INDEX;
    t.SubresourceIndex=0;return t;
}
static Bytes load(const char* path) {
    std::ifstream file(path,std::ios::binary|std::ios::ate);
    auto size=file.tellg();need(size>0&&size<1024*1024,"size");
    Bytes result(static_cast<size_t>(size));file.seekg(0);file.read(reinterpret_cast<char*>(result.data()),size);
    need(file.good()&&!std::memcmp(result.data(),"DXBC",4),"dxil");return result;
}
struct Session {
    ID3D12Device *d;
    ComPtr<ID3D12CommandQueue> q;ComPtr<ID3D12Fence> fence;
    ComPtr<ID3D12CommandAllocator> allocator;ComPtr<ID3D12GraphicsCommandList> c;
    ComPtr<ID3D12QueryHeap> queries;ComPtr<ID3D12DescriptorHeap> heap;ComPtr<ID3D12RootSignature> root;
    ComPtr<ID3D12PipelineState> programs[2];
    std::vector<Buffer> keep;
    HANDLE event=nullptr; Q signal=0,hz=0;
    explicit Session(ID3D12Device *device):d(device) {
        D3D12_COMMAND_QUEUE_DESC desc{};desc.Type=D3D12_COMMAND_LIST_TYPE_DIRECT;
        check(d->CreateCommandQueue(&desc,IID_PPV_ARGS(&q)),"queue");
        check(q->GetTimestampFrequency(&hz),"frequency");need(hz>0,"frequency");
        check(d->CreateFence(0,D3D12_FENCE_FLAG_NONE,IID_PPV_ARGS(&fence)),"fence");
        check(d->CreateCommandAllocator(desc.Type,IID_PPV_ARGS(&allocator)),"allocator");
        check(d->CreateCommandList(0,desc.Type,allocator.Get(),nullptr,IID_PPV_ARGS(&c)),"list");
        D3D12_QUERY_HEAP_DESC query{D3D12_QUERY_HEAP_TYPE_TIMESTAMP,2,0};
        check(d->CreateQueryHeap(&query,IID_PPV_ARGS(&queries)),"queries");
        D3D12_DESCRIPTOR_HEAP_DESC hd{D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV,32,D3D12_DESCRIPTOR_HEAP_FLAG_SHADER_VISIBLE,0};
        check(d->CreateDescriptorHeap(&hd,IID_PPV_ARGS(&heap)),"heap");
        D3D12_ROOT_PARAMETER params[3]{};
        params[0].ParameterType=D3D12_ROOT_PARAMETER_TYPE_32BIT_CONSTANTS;params[0].Constants={0,0,8};
        for(U i=1;i<3;++i){params[i].ParameterType=D3D12_ROOT_PARAMETER_TYPE_SRV;params[i].Descriptor={251+i,1};}
        D3D12_ROOT_SIGNATURE_DESC rd{3,params,0,nullptr,D3D12_ROOT_SIGNATURE_FLAG_CBV_SRV_UAV_HEAP_DIRECTLY_INDEXED};
        ComPtr<ID3DBlob> serialized,fail;
        check(D3D12SerializeRootSignature(&rd,D3D_ROOT_SIGNATURE_VERSION_1,&serialized,&fail),"serialize");
        check(d->CreateRootSignature(0,serialized->GetBufferPointer(),serialized->GetBufferSize(),IID_PPV_ARGS(&root)),"root");
        event=CreateEventW(nullptr,FALSE,FALSE,nullptr);need(event!=nullptr,"event");
    }
    ~Session(){if(event)CloseHandle(event);}
    void execute() {
        check(c->Close(),"close");ID3D12CommandList* batch[]={c.Get()};q->ExecuteCommandLists(1,batch);
        check(q->Signal(fence.Get(),++signal),"signal");
        check(fence->SetEventOnCompletion(signal,event),"completion");
        need(WaitForSingleObject(event,10000)==WAIT_OBJECT_0,"timeout");
        check(d->GetDeviceRemovedReason(),"device");need(fence->GetCompletedValue()==signal,"ticket");
        check(allocator->Reset(),"reset allocator");check(c->Reset(allocator.Get(),nullptr),"reset");
    }
    D3D12_CPU_DESCRIPTOR_HANDLE handle(U i) const {
        need(i<32,"heap index");auto h=heap->GetCPUDescriptorHandleForHeapStart();
        h.ptr+=SIZE_T(i)*d->GetDescriptorHandleIncrementSize(D3D12_DESCRIPTOR_HEAP_TYPE_CBV_SRV_UAV);return h;
    }
    void pipeline(U index,const char* path){
        auto b=load(path);D3D12_COMPUTE_PIPELINE_STATE_DESC desc{};desc.pRootSignature=root.Get();
        desc.CS={b.data(),b.size()};check(d->CreateComputePipelineState(&desc,IID_PPV_ARGS(&programs[index])),"pso");
    }
    void raw(U index,const Words &values,bool uav=false) {
        auto data=upload(d,values);auto view=data;
        if(uav) {
            D3D12_HEAP_PROPERTIES hp{};hp.Type=D3D12_HEAP_TYPE_DEFAULT;hp.CreationNodeMask=hp.VisibleNodeMask=1;
            auto desc=data->GetDesc();desc.Flags=D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
            view.Reset();check(d->CreateCommittedResource(&hp,D3D12_HEAP_FLAG_NONE,&desc,dstState,nullptr,IID_PPV_ARGS(&view)),"uav");
            c->CopyResource(view.Get(),data.Get());transition(c.Get(),view.Get(),dstState,uavState);
            D3D12_UNORDERED_ACCESS_VIEW_DESC u{};u.Format=DXGI_FORMAT_R32_TYPELESS;
            u.ViewDimension=D3D12_UAV_DIMENSION_BUFFER;u.Buffer.NumElements=U(values.size());u.Buffer.Flags=D3D12_BUFFER_UAV_FLAG_RAW;
            d->CreateUnorderedAccessView(view.Get(),nullptr,&u,handle(index));keep.push_back(view);
        }else{
            D3D12_SHADER_RESOURCE_VIEW_DESC r{};r.Format=DXGI_FORMAT_R32_TYPELESS;r.Shader4ComponentMapping=D3D12_DEFAULT_SHADER_4_COMPONENT_MAPPING;
            r.ViewDimension=D3D12_SRV_DIMENSION_BUFFER;r.Buffer.NumElements=U(values.size());r.Buffer.Flags=D3D12_BUFFER_SRV_FLAG_RAW;
            d->CreateShaderResourceView(data.Get(),&r,handle(index));
        }
        keep.push_back(data);
    }
    Buffer texture(U index,U w,U h,const Words &words,bool output=false){
        D3D12_HEAP_PROPERTIES props{};props.Type=D3D12_HEAP_TYPE_DEFAULT;props.CreationNodeMask=props.VisibleNodeMask=1;
        D3D12_RESOURCE_DESC desc{};desc.Dimension=D3D12_RESOURCE_DIMENSION_TEXTURE2D;
        desc.Width=w;desc.Height=h;desc.DepthOrArraySize=desc.MipLevels=1;desc.Format=fmt;desc.SampleDesc.Count=1;
        if(output)desc.Flags=D3D12_RESOURCE_FLAG_ALLOW_UNORDERED_ACCESS;
        Buffer tex;check(d->CreateCommittedResource(&props,D3D12_HEAP_FLAG_NONE,&desc,dstState,nullptr,IID_PPV_ARGS(&tex)),"texture");
        if(!output){
            need(words.size()==4*w*h,"size");auto tmp=upload(d,words);
            auto src=footprint(tmp.Get(),w,h);auto dst=subresource(tex.Get());
            c->CopyTextureRegion(&dst,0,0,0,&src,nullptr);transition(c.Get(),tex.Get(),dstState,srcState);
            keep.push_back(tmp);d->CreateShaderResourceView(tex.Get(),nullptr,handle(index));
        }else d->CreateUnorderedAccessView(tex.Get(),nullptr,nullptr,handle(index));
        keep.push_back(tex);return tex;
    }
};

static Words image(U w,U h,U slot,U mode){
    Words v(w*h*4);
    for(U y=0;y<h;y++)for(U x=0;x<w;x++){
        const U p=x+y*w,r=(x*37+y*71+(p+7)*17)^(x*191+y*223);
        U value=0;
        switch(slot){
            case 1:value=bits(0.45f+float(r%29)/1000.f);break;
            case 2:value=(p%3==0)?4:0;break;
            case 3:value=80+(r%144);break;
            case 4:value=((1+(r%63))<<2)|(p%4);break;
            case 5:value=mode==0?0:mode==1?1:mode==2?11:(p%3==0?0:p%3==1?1:11);break;
            case 6:value=256+p;break;
            case 7:value=(p/3)%4;break;
            case 11:value=bits(.5f);break;
            case 12:value=bits(0.5f+float(r%31)/1000.f);break;
            default:throw std::runtime_error("image slot");
        }
        v[4*p]=value;
        if(slot==12){v[4*p+1]=bits(.35f);v[4*p+2]=bits(.55f);v[4*p+3]=bits(1.f);}
    }
    return v;
}
static void exercise(Session &s,U mode){
    // table0 starts at 0, table1 at 8192. One independent record per 8x8 tile.
    Words table(512,0),zeros(1024,0),constant(1024,0),packed(3*N*N,0);
    for(U j=0;j<=10;j++)table[256+j]=j;
    table[768/32]=13;table[3520/32]=11;table[4672/32]=12;table[5696/32]=14;
    constant[2]=bits(0.75f);constant[3]=bits(2.f);s.raw(0,constant);
    for(U j=1;j<=7;j++){
        U n=j==4?P:N;
        s.texture(j,n,n,image(n,n,j,mode));
    }
    for(U i=0;i<N*N;i++){
        packed[3*i]=(i%N)|((i/N)<<14);
        packed[3*i+1]=(i%N)|((i/N)<<16);
    }
    s.raw(8,packed,true);
    auto out=s.texture(9,W,H,{},true);
    constant=zeros;constant[32]=bits(1.f);constant[33]=bits(1.f);constant[34]=bits(.25f);
    constant[36]=bits(.75f);constant[37]=bits(.5f);constant[38]=bits(.75f);s.raw(10,constant);
    s.texture(11,P,P,image(P,P,11,mode));s.texture(12,P,P,image(P,P,12,mode));
    constant=zeros;constant[383]=7;constant[384]=11;s.raw(13,constant);
    constant=zeros;constant[20]=N;constant[34]=0;s.raw(14,constant);
    auto descriptors=upload(s.d,table),shifts=upload(s.d,zeros);
    auto fill=upload(s.d,Words(W*H*4,guard));auto clear=footprint(fill.Get(),W,H);
    auto dst=subresource(out.Get());
    auto data=alloc(s.d,D3D12_HEAP_TYPE_READBACK,Q(W)*H*F+16);auto target=footprint(data.Get(),W,H);
    s.execute();
    const U ud[8]={0,0,0,0,0,8192,0,0};
    constexpr char order[]="ABABBAABBAABBAABBA";
    Words reference;
    for(U n=0;n<sizeof(order)-1;++n){
        U index=order[n]=='B'?1u:0u;auto c=s.c.Get();
        c->CopyTextureRegion(&dst,0,0,0,&clear,nullptr);
        transition(c,out.Get(),dstState,uavState);
        ID3D12DescriptorHeap *heaps[]={s.heap.Get()};
        c->SetDescriptorHeaps(1,heaps);c->SetComputeRootSignature(s.root.Get());c->SetPipelineState(s.programs[index].Get());
        c->SetComputeRoot32BitConstants(0,8,ud,0);
        c->SetComputeRootShaderResourceView(1,descriptors->GetGPUVirtualAddress());
        c->SetComputeRootShaderResourceView(2,shifts->GetGPUVirtualAddress());
        c->EndQuery(s.queries.Get(),D3D12_QUERY_TYPE_TIMESTAMP,0);
        c->Dispatch(N*N,1,1);
        c->EndQuery(s.queries.Get(),D3D12_QUERY_TYPE_TIMESTAMP,1);
        transition(c,out.Get(),uavState,readState);
        c->CopyTextureRegion(&target,0,0,0,&dst,nullptr);
        transition(c,out.Get(),readState,dstState);
        c->ResolveQueryData(s.queries.Get(),D3D12_QUERY_TYPE_TIMESTAMP,0,2,data.Get(),Q(W)*H*F);
        s.execute();
        void *bytes=nullptr;D3D12_RANGE none{0,0};check(data->Map(0,nullptr,&bytes),"map");
        Words pixels(W*H*4);
        std::memcpy(pixels.data(),bytes,pixels.size()*4);
        Q t[2];std::memcpy(t,static_cast<unsigned char*>(bytes)+pixels.size()*4,16);
        data->Unmap(0,&none);need(t[1]>t[0],"ticks");
        U changed=0,missing=0,overrun=0,variations=0,crc=2166136261u;
        if(n==0)reference=pixels;
        for(U y=0;y<H;y++)for(U x=0;x<W;x++){
            const auto i=(y*W+x)*4;
            bool diff=false;
            for(U k=0;k<4;k++){
                U word=pixels[i+k];
                crc=(crc^word)*16777619u;
                if(x>=P||y>=P)overrun+=word!=guard;
                else missing+=word==guard;
                diff|=word!=reference[i+k];
            }
            if(x<P&&y<P)variations+=pixels[i]!=pixels[0];
            changed+=diff;
        }
        std::printf("{\"case\":%u,\"n\":%u,\"candidate\":%u,\"ticks\":%llu,\"hz\":%llu,"
          "\"missing\":%u,\"overrun\":%u,\"changed\":%u,\"variation\":%u,\"hash\":\"%08x\"}\n",
          mode,n,index,t[1]-t[0],s.hz,missing,overrun,changed,variations,crc);
        need(!overrun&&!missing&&variations,"incomplete coverage or constant output");
        need(changed==0,"different pixels");
    }
    s.keep.clear();
}
int main(int argc,char** argv) {
    try {
        need(argc==4 && std::strlen(argv[1])==16,"pass the 16 digit hex LUID from game telemetry");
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

        Session s(d.Get());
        s.pipeline(0,argv[2]);s.pipeline(1,argv[3]);
        for(U i=0;i<4;i++)exercise(s,i);
        return 0;
    }catch(const std::exception &e){std::fprintf(stderr,"%s\n",e.what());return 1;}
}
