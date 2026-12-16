// A trial's data and frames must share the same physical play-lmb directory.
// No redirects or lookups by existence. Historical runs always keep their paths.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {dirname,join,resolve,sep} from 'node:path';

const project=resolve(import.meta.dirname,'..');
const drive='D:\\',qa=join(drive,'Jjamppong-QA');
// Publication copy. Only secondary-volume access requires this local setting.
// Read once so later environment changes cannot switch the trusted volume.
const designatedVolume=process.env.JJAM_STORAGE_VOLUME;
export function storageVolume(){
  assert(typeof designatedVolume==='string'&&/^[1-9][0-9]{0,19}$/.test(designatedVolume),
    'Set JJAM_STORAGE_VOLUME to the designated drive device number in decimal');
  const id=BigInt(designatedVolume);
  assert(id<=0xffffffffffffffffn,'JJAM_STORAGE_VOLUME must fit an unsigned 64-bit integer');
  return id;
}
export const trialRoot=join(qa,'play-lmb');
export const separateArm=arm=>['pad-38','pad-39','pad-40','pad-41','pad-42','pad-43','pad-44','pad-45','pad-46','pad-47','pad-48','pad-49'].includes(arm);
export function pilotRuntime(arm){
  assert(typeof arm==='string'&&/^pad-[1-9]\d?$/.test(arm),'unknown pilot trial');
  return separateArm(arm)?trialRoot:join(project,'play-lmb');
}
function checked(p,dir=true){
  const volume=storageVolume();
  const st=fs.lstatSync(p,{bigint:true});
  assert(st.dev===volume&&!st.isSymbolicLink()&&fs.realpathSync.native(p)===p&&
    (dir?st.isDirectory():st.isFile()&&st.nlink===1n),'invalid pilot storage path');
}
export function prepareVolume(){
  checked(drive);checked(qa);
  const disk=fs.statfsSync(drive,{bigint:true});
  assert(disk.bavail*disk.bsize>=4n*1024n**3n,'insufficient space for trial data and captures');
}
// Restrict the secondary volume exception to designated trials' metadata, QA files
// and recorded frames. SeedStore separately verifies the full save inventory.
export function recordingPath(p,dir){
  assert(p.startsWith(trialRoot+sep)&&resolve(p)===p);
  const [kind,id,...tail]=p.slice(trialRoot.length+1).split(sep);
  assert(kind==='tests'||kind==='logs');
  if(!id){assert(dir);return;}
  if(kind==='tests'){
    assert(separateArm(id)&&(dir?tail.length===0:tail.length===1&&tail[0]==='started.json'));
    return;
  }
  const m=/^(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)-4k(?:30|60)-lmb-(pad-[1-9]\d?)$/.exec(id);
  assert(m&&separateArm(m[2]),'unexpected pilot recording');
  if(m[2]==='pad-48')assert(id.includes('-4k30-'),'trial 48 requires native 4K30');
  if(m[2]==='pad-49')assert(id.includes('-4k60-'),'trial 49 requires FSR Quality 4K60');
  const leaf=tail.join('/');
  const ok=dir?['','frames','frames/bench'].includes(leaf):
    /^(?:request\.json|play\.log(?:\.err)?|frametimes\.us|exit\.json|frames\/frame-[1-9]\d*\.png|frames\/bench\/(?:player\.png|stop|step-\d{3}\.txt))$/.test(leaf);
  assert(ok,'unexpected QA file');
}
export function checkRecording(p,dir=true){
  recordingPath(p,dir);
  for(let file=p;;file=dirname(file)){
    checked(file,file!==p||dir);
    if(file===drive)break;
  }
  return p;
}
