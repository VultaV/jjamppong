// Compile-only resource audit. Named inputs use prior sealed evidence. No blob
// from the game cache is passed to D3D12. Never open a game process or a queue.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {blake3,parseVsh5} from './remat-cache.mjs';
import {sha,pins} from './shadow-local.mjs';
import {card,remat,probe} from './native-modes.mjs';
const root=resolve(import.meta.dirname,'..'),lab=join(root,'reports/atlas/rdna'),native=join(root,'reports',remat);
const exe=join(lab,'rdna-B.exe');
// Publication copy. Never select an unverified adapter by default.
const adapter=process.env.JJAM_ADAPTER_LUID;
const luid=typeof adapter==='string'&&/^[0-9a-f]{16}$/i.test(adapter)&&!/^0{16}$/.test(adapter)
  ? adapter.toUpperCase() : null;
const hashes={
 'rdna-B.exe':'14e0c44c0300859d5c8547af0dfefa60b571b2608a1dd1caa3aae599082b5788',
 'include/AmdExtD3D.h':'46c8e8c2c561b62c21f830840d967e4c6bab0cd313075589270361eeb410abe9',
 'include/AmdExtD3DShaderAnalyzerApi.h':'422b8bd196a1230b2f50d362cb9c69a5663052c823ce87ae642ec708dd195228',
 'D3D12/D3D12Core.dll':'70a6d47d335b4a15180544c01a35b84474522a369dc582d85fe057313a3aeaa0',
};
const source='2005ae8ed04918fe67c66a4fb7ce6055143849fdd1288c371ec47e29f80723cc';
const cache=mode=>join(root,'play-off/tests/c8e5b03b2452caf7c343',mode,'cache');
function file(p,hash=null,max=32<<20) {
 const st=fs.lstatSync(p);
 assert(st.isFile()&&fs.realpathSync.native(p)===p&&st.size>0&&st.size<=max,p);
 const bytes=fs.readFileSync(p);
 assert.equal(st.size,bytes.length);
 if(hash)assert.equal(sha(bytes),hash,p);
 return bytes;
}
export function key(rs,code){
 assert(Buffer.isBuffer(rs)&&rs.length>32&&rs.length<=8192);
 assert(Buffer.isBuffer(code)&&code.length>32&&code.length<=1<<20);
 const encoded=[Buffer.from('compute'),rs,code,Buffer.alloc(0)].flatMap(part=>{
    const length=Buffer.alloc(8);length.writeBigUInt64LE(BigInt(part.length));return [length,part];
 });
 return blake3(Buffer.concat(encoded)).toString('hex').slice(0,32);
}
export function validateBlob(b) {
 assert(Buffer.isBuffer(b)&&b.length>32&&b.length<=32<<20);
 assert.equal(b.toString('latin1',0,8),'VICBLOB1');
 assert.equal(b.readBigUInt64LE(8),BigInt(b.length-32));
 assert(blake3(b.subarray(32)).subarray(0,16).equals(b.subarray(16,32)));
 return {size:b.length,sha256:sha(b)};
}
function checkCache(mode,k) {
 const path=join(cache(mode),'pipelines/blobs',k.slice(0,2),k.slice(2));
 return {mode,...validateBlob(file(path))};
}
export function validateStats(t) {
 assert.equal(t.stage,'stats');
 for(const k of ['mask','vgpr','sgpr','ldsGroup','ldsBytes','scratchBytes','isaReportedBytes']){
    assert(Number.isSafeInteger(t[k])&&t[k]>=0&&t[k]<=0xffffffff,k);
 }
 assert(t.vgpr>0&&t.sgpr>0&&t.mask>0);
 assert(Array.isArray(t.threads)&&t.threads.length===3&&t.threads.every(n=>Number.isInteger(n)&&n>0&&n<=1024));
 assert(t.threads.reduce((n,v)=>v*n,1)<=1024&&t.threads[2]<=64);
 return t;
}
export function delta(ref,variant) {
 validateStats(ref);validateStats(variant);
 assert.deepEqual(variant.threads,ref.threads);assert.equal(ref.mask,variant.mask);
 return Object.fromEntries(['vgpr','sgpr','ldsBytes','scratchBytes'].map(k=>[k,variant[k]-ref[k]]));
}
function request(mode,code){
 assert(luid,'Set JJAM_ADAPTER_LUID to the confirmed adapter LUID as 16 hexadecimal digits');
 file(exe,hashes['rdna-B.exe']);
 let input=Buffer.alloc(0);
 if(code){const n=Buffer.alloc(4);n.writeUInt32LE(code.length);input=Buffer.concat([n,code]);}
 return JSON.parse(execFileSync(exe,[luid,mode],{cwd:lab,windowsHide:true,timeout:30000,input,maxBuffer:1<<16}));
}
function inputs(){
 const result=[];
 for(const [name,folder,pin,modes] of [
    ['native',join(native,'shadow-local'),'932c7f108524b69cc16fbb084be15bc7cedda11c18cc9fa3da49471fceb224a5',[card,remat]],
    ['fsr',join(root,'reports/atlas/shadow-fsr'),'cfd846d5cd2ee9ac31d784b3b83ebe91bd8fe1a87e8eb3beaa9cd029192b5bf1',['atlas-visibility','atlas-calibration']]]){
    const {rows}=JSON.parse(file(join(folder,'study.json'),pin));
    for(const {id,mode,sha256,bytes} of rows){
        assert(Object.hasOwn(pins,id)&&['control','slot','owner','address'].includes(mode));
        const code=file(join(folder,id,mode,id+'.compute.dxil'),sha256);
        assert.equal(code.length,bytes);
        result.push({group:name+'-'+id.slice(0,4),id,mode,kind:'shadow',code,matchedRuns:mode==='control'?modes:[]});
    }
 }
 const proof=JSON.parse(file(join(native,'proof.json'),'5c16890cb83fbfa2ed22b50ea36bc96e06d944db6d3b956a509bab9898dc17e1'));
 for(const [i,mode] of [card,remat].entries()){
    const e=proof.runs[i].entries[probe],k=e.key;
    assert.match(k,/^[a-f0-9]{64}$/);
    const b=file(join(cache(mode),'shaders',k.slice(0,2),k.slice(2)));
    const meta=parseVsh5(k,b);
    assert.equal(meta.stage,7);assert.equal(meta.dxilBytes,e.bytes);
    const code=b.subarray(12,12+e.bytes);
    assert.equal(blake3(code).toString('hex'),e.dxil);
    result.push({group:'light-39f0',id:probe,mode:i?'remat':'control',kind:'light',code,matchedRuns:[mode]});
 }
 assert.equal(result.length,14);
 return result;
}
function checkedDevice(){
 file(join(import.meta.dirname,'rdna-analyze.cpp'),source);
 for(const [p,digest] of Object.entries(hashes))file(join(lab,p),digest);
 const scan=file(exe+'.scan.txt').toString();
 assert(scan.includes('Source SHA256 '+source.toUpperCase())&&scan.includes('Test SHA256 '+hashes['rdna-B.exe'].toUpperCase()));
 assert(scan.includes(exe+' found no threats.')&&scan.trimEnd().endsWith('ExitCode 0'));
 const device=request('probe');
 assert.deepEqual(device,{stage:'probe',device:'1002:7550',luid,sdk:620,interface:3});
 return device;
}
// Input must be a locally built pair of reviewed shadow programs. The
// probe has no device queue and never accepts a cached pipeline payload.
export function shadowPairStats(programs){
 assert.equal(programs.length,4);
 const approved=['29a9b3b7e9771f6f13161212b82cc83ec6afad7132f9e17a9f675b0e4d6799e3',
  '46c9aa71ee5977afa45f616dc4272b19f55957c6ba862e15fe36b415a9f7692a',
  'd7c036663398cc2d890d7d87cb618006ae2762d3f50148b7dd0c4cc923721ba0',
  '554746480e8d605af1a415225ef9c715ca251fb9a98f4471cd38c3104708e0c9'];
 assert.deepEqual(programs.map(b=>sha(b)),approved);
 const device=checkedDevice(),layout=request('layout-shadow');
 const rs=Buffer.from(layout.serialized,'hex');
 assert.equal(sha(rs),'81b9f51b340f0c0e2a14ddabe1e242a5ea6ab5158ae0b88170c2f0063ee57bc7');
 const rows=programs.map(code=>({dxil:sha(code),key:key(rs,code),stats:validateStats(request('shadow',code))}));
 for(const i of [3,2,1,0])assert.deepEqual(validateStats(request('shadow',programs[i])),rows[i].stats);
 return {device,root:sha(rs),rows};
}
export function audit(){
 const device=checkedDevice(),data=inputs();
 const layouts={}, signatures={};
 for(const kind of ['shadow','light']){
    const r=request('layout-'+kind);
    assert.equal(r.stage,'layout');assert.match(r.serialized,/^(?:[0-9a-f]{2})+$/);
    const bytes=Buffer.from(r.serialized,'hex');
    assert.equal(bytes.length,kind==='shadow'?312:1508);
    layouts[kind]=bytes;signatures[kind]={bytes:bytes.length,sha256:sha(bytes)};
 }
 const rows=data.map(({group,id,mode,kind,code,matchedRuns})=>{
    const k=key(layouts[kind],code);
    return {group,id,mode,kind,dxil:sha(code),pso:k,witnesses:matchedRuns.map(m=>checkCache(m,k))};
 });
 const distinct=new Map();
 const live=rows.filter(r=>r.witnesses.length);
 assert.equal(live.length,6);assert.equal(new Set(live.map(r=>r.pso)).size,6);
 for(const order of [data,[...data].reverse()]){
    const seen=new Set();
    for(const {kind,code} of order){
       const digest=sha(code);
       if(seen.has(digest))continue;
       seen.add(digest);
       const t=validateStats(request(kind,code));
       if(distinct.has(digest))assert.deepEqual(t,distinct.get(digest),'driver resource counters changed');
       else distinct.set(digest,t);
    }
 }
 assert.equal(distinct.size,12);
 for(const row of rows){
    row.stats=distinct.get(row.dxil);
    const ref=rows.find(r=>r.mode==='control'&&r.group===row.group);
    row.change=delta(distinct.get(ref.dxil),row.stats);
 }
 return {device,hashes,source,signatures,passes:2,unique:distinct.size,rows,
    limits:['Cache keys and valid blobs corroborate the input layout. They cannot prove a dispatch.',
       'Compiler counters are not elapsed GPU time, frame rate, occupancy, image quality or visual correctness.',
       'isaReportedBytes=0 means unavailable. No queue, game session or graphics work was submitted by this tool.']};
}
if(import.meta.main){
 assert.equal(process.argv.length,3);assert(['record','verify'].includes(process.argv[2]));
 const out=join(lab,'driver.json'),save=process.argv[2]==='record';
 if(save)assert(!fs.existsSync(out));
 const report=audit();
 if(save)fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 assert.deepEqual(JSON.parse(file(out)),report);
 console.table(report.rows.map(({group,mode,witnesses,stats:t})=>({group,mode,cache:witnesses.length,vgpr:t.vgpr,sgpr:t.sgpr,lds:t.ldsBytes,scratch:t.scratchBytes,isa:t.isaReportedBytes})));
}
