// Offline smoke test. Only opens this project's comparison page and its local captures.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const url=pathToFileURL(resolve(__dirname,'../reports/vram/lmb-material/camera.html')).href;
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true,
   args:['--disable-gpu','--disable-background-networking','--no-first-run']});
 try{
   const ctx=await browser.newContext({viewport:{width:1366,height:960},locale:'ko-KR',offline:true,serviceWorkers:'block'});
   const page=await ctx.newPage(),errors=[],seen=new Set();
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',req=>{if(!req.url().startsWith('file:///'))errors.push(req.url());});
   page.on('requestfailed',req=>errors.push(req.url()));
   await page.goto(url);
   await page.check('#grid');
   async function ready(){
     await page.waitForFunction(()=>!document.querySelector('#box').classList.contains('loading'),null,{timeout:10000});
     const pair=await page.evaluate(async()=>{
       const el=id=>document.getElementById(id);
       const imgs=[el('base'),el('alt')];
       await Promise.all(imgs.map(i=>i.decode()));
       return {src:imgs.map(i=>i.currentSrc),size:imgs.map(i=>[i.naturalWidth,i.naturalHeight]),
         links:[el('left').href,el('right').href],zones:[...el('zones').children].map(z=>z.title),
         matched:el('value').textContent,shift:el('shift').textContent};
     });
     assert.deepEqual(pair.size,[[3840,2160],[3840,2160]]);
     assert.deepEqual(pair.src,pair.links);
     assert.notEqual(pair.src[0],pair.src[1]);
     assert.equal(pair.zones.length,12);
     assert(pair.zones.every(Boolean));
     pair.src.forEach(s=>seen.add(s));
     return pair;
   }
   let count=0;
   for(const run of ['38','37','32','31']){
     await page.selectOption('#run',run);
     await ready();
     for(let s=0;s<6;s++){
       await page.selectOption('#stage',String(s));
       const row=await ready();
       assert(row.src[0].includes('lmb-pad-29/')&&row.src[1].includes('lmb-pad-'+run+'/'));
       if(run==='38'){
         assert.equal(row.matched,[11,11,1,0,1,0][s]+' / 12');
         if(s===0)assert.equal(row.shift,'1');
         if(s===5)assert.equal(row.shift,'11');
       }
       count++;
     }
   }
   assert.equal(seen.size,30);
   for(const width of [1366,390,320]){
     await page.setViewportSize({width,height:900});
     assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
     const box=await page.locator('#box').boundingBox();
     await page.mouse.move(box.x+box.width*.2,box.y+box.height*.5);
     await page.mouse.down();
     await page.mouse.move(box.x+box.width*.7,box.y+box.height*.5,{steps:4});
     await page.mouse.up();
     assert.equal(await page.inputValue('#slice'),'70');
     await page.press('#slice','Home');
     assert.equal(await page.textContent('#pc'),'0%');
     await page.press('#slice','End');
     assert.equal(await page.textContent('#pc'),'100%');
   }
   await page.uncheck('#grid');
   assert(!(await page.isVisible('#zones')));
   assert.deepEqual(errors,[]);
   console.log(count+' verified pairs, '+seen.size+' decoded originals, three viewport sizes, no network');
   await ctx.close();
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
