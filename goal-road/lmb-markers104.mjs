// A single diagnostic arm. 'hw' retains the existing page-fault request
// and also lets the host combine barriers and park work when eligible.
export const markerMode=(mode,id)=>mode==='native103'&&id==='lmb-pad-104'?'hw':'1';
export const markerPolicy=(mode,id)=>
  'Jjamppong trial82 DRED requested auto_breadcrumbs=off page_faults=on program_markers='+
  (markerMode(mode,id)==='hw'?'0':'1');
