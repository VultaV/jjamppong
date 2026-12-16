import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {base,read} from './vram-package.mjs';

// Only execute a chart just emitted by our own source. The saved file is comparison data.
function check(ids){
 const html=execFileSync(process.execPath,[join(import.meta.dirname,'lmb-frames-view.mjs'),...ids],{encoding:'utf8',windowsHide:true,timeout:60000});
 const file=read(join(base,'reports/vram/lmb-profile/frames-'+ids.join('-')+'.html')).toString('utf8');
 assert.equal(html.trim(),file.replaceAll('\r\n','\n').trim());
 assert.equal(html.match(/<script>/g).length,1);
 const script=html.match(/<script>([\s\S]+)<\/script>/)[1];
 const coords=[];
 const ctx=new Proxy({}, {get:(o,k)=>o[k]??((...args)=>{
   if(['arc','lineTo','moveTo'].includes(k)){assert(args.every(Number.isFinite));coords.push(args)}
 })});
 const elements=Object.fromEntries(Array.from(html.matchAll(/ id="([\w-]+)"/g),m=>[m[1],{}]));
 const buttons=Array.from(html.matchAll(/<button value="(\d+|all)">/g),m=>({value:m[1],setAttribute(k,v){this[k]=v}}));
 assert.equal(buttons.length,7);
 const canvas=elements.graph;
 Object.assign(canvas,{getContext:()=>ctx,getBoundingClientRect:()=>({left:0}),clientWidth:1080,clientHeight:300});
 elements.tails.checked=true;
 const win={devicePixelRatio:1,addEventListener(k,fn){this[k]=fn}};
 const document={getElementById:id=>elements[id],querySelectorAll:selector=>{assert.equal(selector,'#ranges button');return buttons}};
 runInNewContext(script,{window:win,document},{timeout:8000});
 for(const width of [328,1080]){
   canvas.clientWidth=width;win.resize();assert.equal(canvas.width,width);
   for(const button of buttons){
     button.onclick();
     assert.equal(button['aria-pressed'],'true');
     assert.equal(buttons.filter(b=>b['aria-pressed']==='true').length,1);
     for(const key of ['tails','fit']){elements[key].checked=!elements[key].checked;elements[key].onchange()}
     canvas.onpointermove({clientX:width*.6});
     elements.cursor.value=elements.cursor.max;elements.cursor.oninput();
     assert.match(elements.stamp.textContent,/^\d+\.\d{3}초$/);
     for(const id of ids)assert.match(elements['read'+id].textContent,new RegExp('^'+id+'차 · [0-9]+번 · [0-9.]+ ms'));
   }
 }
 assert(coords.length>4000);
}
for(const control of ['21','29'])test('Interactive 28 paired with '+control+' | controls and two sizes',
 {skip:process.env.JJAM_VALIDATE_SCATTER_HTML!=='1'},()=>check([control,'28']));
test('Interactive triple buffer timing vs 29 | controls and two sizes',
 {skip:process.env.JJAM_VALIDATE_SCATTER_HTML!=='1'},()=>check(['29','42']));
