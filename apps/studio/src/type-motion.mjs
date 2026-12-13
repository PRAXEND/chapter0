import {cueSchedule} from '../www/type-design.js';

// Split only on changing units and existing motion keys. Scaling with the
// number of cues, not the duration, keeps long holds and interviews cheap.
export function typeMotion(clip,keys,encode,accent){
  const spec=cueSchedule(clip);
  if(!spec)return {keys};
  const {mode,units,end}=spec;
  const times=new Set([...units.map(u=>u.frame),end].filter(t=>t>0&&t<clip.duration));
  for(const key of keys)times.add(key.frame);
  let i=0;
  const samples=[...times].sort((a,b)=>a-b).map(frame=>{
    while(keys[i].frame<frame)i++;
    const b=keys[i];if(frame===b.frame)return b;
    const a=keys[i-1],p=(frame-a.frame)/(b.frame-a.frame);
    return {frame,...Object.fromEntries(['x','y','scale','rotation','opacity'].map(k=>[k,a[k]+(b[k]-a[k])*p]))};
  });
  function line(frame,normal){
    const index=units.findLastIndex(u=>u.frame<=frame);
    const group=(from,to)=>encode(units.slice(from,to).map(u=>u.text).join(''));
    if(mode==='reveal'){
      // Reserve the advance of unseen letters to keep centre/right anchors fixed.
      return group(0,index+1)+(index===units.length-1?'':'{\\alpha&HFF&}'+group(index+1));
    }
    if(index<0||mode!=='progress'&&frame>=end)return group(0);
    const lo=mode==='progress'?0:index;
    return group(0,lo)+'{\\1c'+accent+'}'+group(lo,index+1)+'{\\1c'+normal+'}'+group(index+1);
  }
  return {keys:samples,line};
}
