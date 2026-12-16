import {variant} from '../goal-cone/variant.mjs';
export const modes=Object.freeze(['road']);
export function modeOf(name){
  if(typeof name==='string'&&/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-4k30-road$/.test(name))return 'road';
  if(typeof name==='string'&&/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-4k60-road$/.test(name))return 'road60';
}
export const treatment=mode=>{
  if(mode!=='road')throw Error('Unknown experiment');
  return {balance:'road',qaDrive:true,giTrace:true,lifetimeProbe:true};
};
export const viewFlags=()=>({skyMips:false,lightView:false,aliasShape:false,aliasRefresh:false});
export function tuningEnvironment(r){
  if(!Object.entries({...treatment('road'),...viewFlags()}).every(([k,v])=>r[k]===v)||
    r.fg!==false||r.fogUInt!==false||r.fogHeap!==true||r.gridProbe!==false||r.trimCopyIdle!==false)
      throw Error('invalid Road treatment');
  return {LARP_SHADER_REPLACE:variant,JJAM_QA_DRIVE:'1',JJAM_GI_TRACE:'1',
    JJAM_ALIAS_EXACT:'probe',JJAM_TEXTURE_LIVE:'1'};
}
