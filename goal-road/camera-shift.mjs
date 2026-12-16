// Visual evidence independent of the command acknowledgement.
// Background patches at 1/8 scale for 10-frame pans. Use 1/2 for the
// much smaller 5-frame tilt. Both need at least 3 pixels of coherent motion.
import {sharpModule} from './water-grid.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename} from 'node:path';
import assert from 'node:assert/strict';
const median=v=>v.length?v.toSorted((a,b)=>a-b)[Math.floor(v.length/2)]:null;
export function shift(a,b,axis='x',factor=1){
 assert(['x','y'].includes(axis)&&[1,2,4].includes(factor));
 const W=480*factor,H=270*factor;
 const vertical=axis==='y';
 assert(a.length===W*H&&a.length===b.length);
 const hits=[];
 let textured=0;
 const grid=[];
 for(let y=-6;y<=6;y+=2)for(let x=-9;x<=9;x+=2)grid.push(y*W+x);
 const count=grid.length;
 for(let y=38*factor;y<218*factor;y+=22*factor)for(let x=32*factor;x<455*factor;x+=30*factor){
   if(x>=155*factor&&x<=307*factor&&y>84*factor)continue;
   const origin=y*W+x;
   const v=grid.map(r=>a[origin+r]),mean=v.reduce((s,n)=>s+n,0)/count;
   const d=v.map(n=>n-mean),e=d.reduce((s,n)=>s+n*n,0);
   if(e/count<64)continue;
   textured++;
   const cand=[];
   const center=vertical?y:x,limit=vertical?H:W;
   for(let dx=Math.max(12-center,-162);dx<=Math.min(limit-13-center,162);dx++){
     let best=-1;
     for(let dy=-9;dy<=9;dy++){
       const off=vertical?origin+dx*W+dy:origin+dy*W+dx;
       let s=0,ss=0,c=0;
       for(let i=0;i<count;i++){const n=b[off+grid[i]];s+=n;ss+=n*n;c+=d[i]*n}
       const variance=ss-s*s/count;
       if(variance>count*36)best=Math.max(best,c/Math.sqrt(e*variance));
     }
     cand.push({dx,best});
   }
   const top=cand.reduce((u,v)=>u.best>=v.best?u:v);
   if(top.best<0.78||cand.some(t=>Math.abs(t.dx-top.dx)>6&&t.best>top.best-0.04))continue;
   hits.push({x,y,dx:top.dx});
 }
 const offsets=hits.map(h=>h.dx),m=median(offsets);
 const agree=m===null?[]:hits.filter(h=>Math.abs(h.dx-m)<=Math.max(3,0.32*Math.abs(m)));
 const zones=new Set(agree.map(h=>Math.floor(h.x/(120*factor)))).size;
 const enough=agree.length>=9&&agree.length>=hits.length*0.55&&zones>=2;
 const direction=!enough?'uncertain':m<=-3?(vertical?'up':'left'):m>=3?(vertical?'down':'right'):'still';
 return {textured,matches:hits.length,agree:agree.length,zones,direction,
   [vertical?'medianY4kPx':'medianX4kPx']:m===null?null:m*8/factor,
   [({1:'offsetsAtEighthScale',2:'offsetsAtQuarterScale',4:'offsetsAtHalfScale'})[factor]]:offsets};
}
async function load(file,factor){
 const bytes=readFileSync(file),sha256=createHash('sha256').update(bytes).digest('hex');
 const input=sharpModule()(bytes,{limitInputPixels:3840*2160,ignoreIcc:true,failOn:'warning'});
 const info=await input.metadata();
 assert(info.format==='png'&&info.width===3840&&info.height===2160);
 const gray=await input.removeAlpha().greyscale().resize(480*factor,270*factor).raw().toBuffer();
 return {file:basename(file),sha256,gray};
}
export async function compareFrames(files,axis='x',factor=axis==='y'?4:1){
 assert(files.length===3,'two pre-action frames and one post-action PNG');
 assert([1,2,4].includes(factor));
 const [a,b,c]=await Promise.all(files.map(f=>load(f,factor)));
 return {files:[a,b,c].map(({file,sha256})=>({file,sha256})),
   idle:shift(a.gray,b.gray,axis,factor),action:shift(b.gray,c.gray,axis,factor),
   scope:'Matched texture offsets in image space. No world pose, exact angle or speed inferred.'};
}
if(import.meta.main){
 const vertical=process.argv[2]==='--vertical';
 console.log(JSON.stringify(await compareFrames(process.argv.slice(vertical?3:2),vertical?'y':'x'),null,2));
}
