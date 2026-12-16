// Pure gate for the QA controller. A positive result allows a *request*.
// The game still enforces isolation, manual input, focus and the stop flag.
const watches = new Set(['pad-102','pad-103','pad-104']);
export function wakeFloor(arm,steps){
  return watches.has(arm)&&steps.length===1&&steps[0]==='player'?17000:22000;
}
const focusLine=/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z) +INFO +larp_hle::modules::gameinput::bench: Jjamppong minute focus v1 frame=([1-9]\d*) focused=true stable_ms=(0|[1-9]\d*)$/;
export function focusReady(log,now=Date.now()){
  if(!Number.isFinite(now))return false;
  const lines=log.split(/\r?\n/);
  const last=lines.findLastIndex(l=>l.includes('Jjamppong QA '));
  const released=/^(\S+Z) +INFO +larp_hle::modules::gameinput::bench: Jjamppong QA released seq=6 frame=([1-9]\d*) interrupted=false$/.exec(lines[last]);
  if(!released)return false;
  const both=lines.slice(last+1).filter(l=>l.includes('Jjamppong minute focus')).slice(-2);
  if(both.length!==2||!log.endsWith('\n')&&lines.at(-1).includes('Jjamppong minute focus'))return false;
  const [a,b]=both.map(l=>focusLine.exec(l));
  if(!a||!b)return false;
  const t=Date.parse(released[1]),x=Date.parse(a[1]),y=Date.parse(b[1]);
  return [released[2],a[2],b[2],a[3],b[3]].every(s=>Number.isSafeInteger(+s))&&
    +released[2]<=+a[2]&&+a[2]<+b[2]&&t<=x&&x<y&&y<=now&&
    now-y<=900&&y-x<=900&&+a[3]<+b[3]&&+b[3]>=1500&&
    +b[3]<=y-t+120&&Math.abs(+b[3]-a[3]-(y-x))<=100;
}
