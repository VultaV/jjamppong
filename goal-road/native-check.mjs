// Read-only validation of the existing in-tree settings option. No copy, launch,
// target-image edits, process access, new dependencies, or game-folder writes.
import {readFileSync,readdirSync,lstatSync,realpathSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {verifyRuntime} from './launch.mjs';
import {environment} from './diagnostic.mjs';
import {offResolution} from './off-resolution.mjs';

const root=resolve(import.meta.dirname,'..');
const sha=b=>createHash('sha256').update(b).digest('hex').toUpperCase();
const source={
  'options.rs':'12F89CDCE5C2B7108D365D0D7198E61C6CFA40992AFF26B280D2DC353DB25E1B',
  'lib.rs':'14EEC934969B2DC462D3471DEC813BE90B2B3C016A11A82F233C297504CD1986',
  'patches.rs':'A5B669F01BBD0864289D211F2C7EB1118ACA4BA603A55B1419BA57A398C8BA7F',
  'sys.rs':'709CB7C3121ED337001E4FD31D6EBC748A29C0E7250D1C6CE202189CCBB77FA6'
};
const exe='DF7879A346F20448751CDCE8549ADF4EC9C8F076D8DCEBC23609E75B5FF83B38';
const titleHash='E95020B2FA4A721DB3DF59FDECF75621730AC559D8835252F6C3B658D5A08993';
export const ini=['auto_res = false','res_x = 3840','res_y = 2160','borderless_fullscreen = off',
  'scale_to_fit = false','stretch_to_fit = false','fov_scale =','hud_scale =','loading_art = fit','disable_upscaling = game','ignore_gamever = false',''].join('\r\n');
export function nativeEnv(parent,paths,engine=exe){
  const clean=Object.fromEntries(Object.entries(parent).filter(([k])=>!/^VICTORY_/i.test(k)));
  const env=environment(clean,'taau',engine,paths);
  assert.equal(env.LARP_ULTRAWIDE,'0');
  env.LARP_ULTRAWIDE='1';
  assert(!Object.keys(env).some(k=>/^VICTORY_/i.test(k)));
  assert.equal(env.JJAM_OFF_DIAG,'1');
  assert.equal(env.LARP_UPSCALER_SCALE,undefined);
  assert.equal(env.LARP_FSR_PATH,undefined);
  for(const [key,value] of Object.entries({UPSCALER:'off',FRAME_GENERATION:'off',RT:'hardware',FRAME_RATE:'30',
    NO_MODS:'1',RESOLUTION:'3840x2160',DISPLAY_MODE:'borderless'}))assert.equal(env['LARP_'+key],value);
  return env;
}
export function inspectBuild(data,config){
  assert(Buffer.isBuffer(data)&&data.length>=128&&data.readUInt16LE(0)===0x5a4d);
  const pos=data.readUInt32LE(60);
  assert(pos>=64&&pos<=65536&&pos+84<=data.length&&data.readUInt32LE(pos)===0x4550,'Unexpected executable header');
  assert(data.readUInt32LE(pos+8)===0x6AF783D4&&data.readUInt32LE(pos+80)===0xB06D000,'Unrecognized title version');
  const id=[...config.matchAll(/<Identity\b[^>]*\bVersion="([\d.]+)"/g)];
  assert(id.length===1&&id[0][1]==='1.0.2.1','Title config mismatch');
  return id[0][1];
}
export function checkSandbox(cwd,engine=exe,variant='play-native'){
  const safeDir=d=>{
    assert(lstatSync(d).isDirectory()&&realpathSync.native(d)===d,'Unexpected linked folder');
    const files=readdirSync(d);
    assert(!files.some(s=>/^victory\.toml[. ]*$/i.test(s)),'Legacy selection could modify the title folder');
    return files;
  };
  assert(['play-native','play-native2'].includes(variant));
  assert.equal(cwd,resolve(root,variant));
  safeDir(cwd);
  const folder=join(cwd,'ultrawide');
  assert.deepEqual(safeDir(folder),['uw-options.ini']);
  const target=join(folder,'uw-options.ini'),s=lstatSync(target);
  assert(s.isFile()&&s.nlink===1&&readFileSync(target,'utf8')===ini);
  assert.equal(sha(readFileSync(join(cwd,'Jjamppong.exe'))),engine);
}
export function assessNative(err,range,pages=25560){
  assert([25560,32768].includes(pages));
  const record=offResolution(err,range);
  const signals={
    version:/uw: game version 1\.0\.2\.1(?:\s|$)/.test(err),
    memory:err.includes('uw: patched the game in memory'),
    ownsBudget:err.includes('hook: VI-Ultrawide owns the render pools and back-buffer budget'),
    verifiedPages:err.split(/\r?\n/).filter(s=>s.startsWith('uw: native guard verified pages=')).length===1&&err.split(/\r?\n/).some(s=>s==='uw: native guard verified pages='+pages+' references=4 scale=1.0'),
    verifiedHeap:err.split(/\r?\n/).filter(s=>s==='native guard: capacities verified before title start').length===1,
    noFailure:record.controls.gpuFault===false&&!/no memory near|patches left out|host went on without|invalid game version|no ultrawide patches|game code differs|patching anyway|restored the original|cannot restore|native guard: (?!capacities verified before title start)|panicked at|unhandled exception/i.test(err),
    samples:record.status==='repeated_matched_extent'&&record.candidate==='3840x2160'
  };
  return {signals,eligibleForReview:Object.values(signals).every(Boolean),record,native4kConfirmed:null};
}
export function inspect(){
  const title=verifyRuntime(),config=join(dirname(title),'MicrosoftGame.Config');
  const bytes=readFileSync(title);
  assert.equal(sha(bytes),titleHash);
  const version=inspectBuild(bytes,readFileSync(config,'utf8'));
  for(const pkg of ['bench-off','bench-atlas'])for(const [name,digest] of Object.entries(source))
    assert.equal(sha(readFileSync(join(root,pkg,'crates/larp-ultrawide/src',name))),digest);
  assert.equal(sha(readFileSync(join(root,'play-off/Jjamppong.exe'))),exe);
  const env=nativeEnv(process.env,{data:'placeholder/data',cache:'placeholder/cache',frames:'placeholder/frames',trace:'placeholder/frametimes.us'});
  const visible=['LARP_RESOLUTION','LARP_UPSCALER','LARP_ULTRAWIDE','LARP_FRAME_RATE','LARP_FRAME_GENERATION','LARP_RT','LARP_NO_MODS','LARP_DISPLAY_MODE'];
  return {version,titleHash,source,exe,ini,settings:Object.fromEntries(visible.map(k=>[k,env[k]])),
    launch:false,staged:false,verifiedRuntimeAllocation:false,priorDataCopied:false,
    limitations:['Only the version and intended settings have been checked. Never point a running profile at this INI.',
     'Standalone native rendering changes memory budgets. Enforce full page-pool preparation or decline the run. Check for legacy recovery config before enabling this built-in option.',
     'An output swap size and successful module load cannot establish internal 4K. Require in-world MRT evidence and independent visual comparison.']};
}
if(import.meta.main){assert.equal(process.argv.length,2);console.log(JSON.stringify(inspect(),null,2))}
