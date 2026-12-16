// Native-only instrumented test. A new arm gets its own independent input and exactly one start.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,dirname,relative} from 'node:path';
import {spawnSync} from 'node:child_process';
import {base,runtime,receipt,engine,read,pathCheck,fresh,snapshot,integrity} from './vram-package.mjs';
import {nativeEnv,ini} from './native-check.mjs';
import {configure} from './diagnostic.mjs';
import {sha} from './shadow-local.mjs';
import {variants} from './vram-plan.mjs';
import {verifyRuntime} from './launch.mjs';
import {SeedStore,stopped} from './seed.mjs';

export function makeRun(arm,paths,parent={}){
 const modes=variants('native');
 assert(Object.hasOwn(modes,arm));
 const env=nativeEnv(parent,paths,engine);
 Object.assign(env,modes[arm]);
 for(const [key,val] of Object.entries({LARP_DATA_DIR:paths.data,LARP_CACHE_DIR:paths.cache,
   LARP_MNK_BINDINGS:join(dirname(paths.data),'bindings.ini'),LARP_ULTRAWIDE:'1',
   LARP_CAPTURE:paths.frames,LARP_FRAMETIMES:paths.trace,LARP_SHADER_REPLACE:join(base,'variants','cone'),
   LARP_RESOLUTION:'3840x2160',LARP_FRAME_RATE:'30',LARP_FRAME_GENERATION:'off',LARP_RT:'hardware',
   LARP_CARD_TIMES:'0',LARP_UPSCALER:'off',LARP_ONE_QUEUE:'1',LARP_NO_MODS:'1',LARP_SEND_AS_PREPARED:'0'}))
   assert.equal(env[key],val,key);
 assert(!Object.keys(env).some(k=>/^(?:VICTORY_|JJAM_QA_|LARP_(?:SHADER_PROFILES|GPU_TIMING|UPSCALER_SCALE|FSR_PATH|SUBMIT_AHEAD))/i.test(k)));
 return env;
}
function main(action,arm){
 assert(['check','play'].includes(action));
 const scan=read(join(receipt,'deployed-scan.log')).toString();
 assert(scan.includes('Game SHA256 '+engine)&&scan.includes('play-vram2\\Jjamppong.exe found no threats.')&&scan.trimEnd().endsWith('ExitCode 0'));
 const record=snapshot(arm);
 const {work,data,cache}=record,title=verifyRuntime();
 const titleConfig=sha(fs.readFileSync(join(dirname(title),'MicrosoftGame.Config')));
 assert.equal(titleConfig,'d0d5e4777460045916046619cd0fd433aa251d4a74f4d91e83987588f907f80c');
 const req={...configure('taau',engine),balance:record.mode,cardTimes:false,guardProfile:true,
   requiredPages:32768,requiredExtent:'3840x2160',inputSha256:record.derived,iniSha256:record.iniSha256,
   nativeIniSha256:sha(ini),titleConfig,memory:variants('native')[arm]};
 assert.equal(req.cap,30); assert.equal(req.mode,'off'); assert(req.fg===false&&req.rt==='hardware');
 const run=join(runtime,'logs',new Date().toISOString().replace(/[:.]/g,'-')+'-4k30-'+record.mode);
 const frames=join(run,'frames');
 const env=makeRun(arm,{data,cache,frames,trace:join(run,'frametimes.us')},process.env);
 if(action==='check'){console.log(JSON.stringify({req,launch:false}));return}
 for(const d of [run,frames]){fs.mkdirSync(d);pathCheck(d)}
 assert.deepEqual(new SeedStore(base).vramTrial(arm),Object.fromEntries(Object.entries(record).filter(([k])=>k!=='cache')));
 assert.equal(sha(fs.readFileSync(title)).toUpperCase(),integrity());
 assert.deepEqual(fs.readdirSync(work).sort(),['cache','data']);
 stopped();
 fresh(join(run,'request.json'),JSON.stringify(req,null,2)+'\n');
 const out=fs.openSync(join(run,'play.log'),'wx'),err=fs.openSync(join(run,'play.log.err'),'wx');
 try{
   stopped();
   fresh(join(work,'started.json'),JSON.stringify({run:relative(runtime,run),mode:record.mode,sha256:engine})+'\n');
   console.log('Starting native trial',run);
   const result=spawnSync(join(runtime,'Jjamppong.exe'),['run',title,'--execute','--console','series-x','--','-skipToIIS'],
     {cwd:runtime,env,shell:false,stdio:['ignore',out,err]});
   fresh(join(run,'exit.json'),JSON.stringify({code:result.status,signal:result.signal,at:new Date().toISOString()})+'\n');
   if(result.error)throw result.error;
   assert.equal(sha(fs.readFileSync(title)).toUpperCase(),integrity());
   assert.equal(sha(fs.readFileSync(join(dirname(title),'MicrosoftGame.Config'))),titleConfig);
   process.exitCode=result.status??1;
 }finally{fs.closeSync(out);fs.closeSync(err)}
}
if(import.meta.main){assert.equal(process.argv.length,4);main(...process.argv.slice(2))}
