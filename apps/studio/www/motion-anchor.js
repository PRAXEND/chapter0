import {activeClips,isLocked,groupOf} from './tracks.js';
import {localKeys,sample} from './envelopes.js';
import {contentStage} from './motion-clock.js';
import {sourceAt} from './clip-automation.js';

export function validateFollow(c){
  const path=c.followPath;
  if(path==null)return;
  if(!['caption','graphic'].includes(c.track)||c.adjustment||!Array.isArray(path)||!path.length||path.length>128||
    !path.every((k,i)=>Number.isInteger(k?.frame)&&Math.abs(k.frame)<=86400*120&&(!i||k.frame>path[i-1].frame)&&
      [k.x,k.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=4)&&Object.keys(k).every(x=>['frame','x','y'].includes(x))))
    throw Error('图文跟随需要按时间排列的位移点。');
}
function projected(p,c,k){
  const {width,height}=contentStage(p.profile,p.style);
  const viewport=c.viewport||{x:0,y:0,width:1,height:1};
  const at=(key,d=0)=>sample(localKeys(c,key),k.frame,d);
  const angle=at('rotation')*Math.PI/180,zoom=at('scale',100)/100;
  const dx=width*viewport.width*(k.x-.5)*zoom,dy=height*viewport.height*(k.y-.5)*zoom;
  return {
    x:viewport.x+viewport.width*.5+(dx*Math.cos(angle)-dy*Math.sin(angle))/width+at('offsetX')/100,
    y:viewport.y+viewport.height*.5+(dx*Math.sin(angle)+dy*Math.cos(angle))/height+at('offsetY')/100
  };
}
export function followLayer(p,source,layer,info,frame){
  const view=activeClips(p).find(c=>c.id===source.id&&!c.hidden&&c.enabled!==false);
  const origin=info.points.find(k=>k.frame===frame-source.start);
  if(!view||view.track!=='video'||!origin||!['caption','graphic'].includes(layer?.track)||layer.adjustment||isLocked(p,layer)||
    frame<layer.start||frame>=layer.start+layer.duration)throw Error('请在可见录像与未锁定图文重叠的帧上定位。');
  const from=projected(p,view,origin);
  const scale=layer.track==='caption'?contentStage(p.profile,p.style).height/p.profile.height:1;
  const followPath=info.points.map(k=>{
    const pt=projected(p,view,k);
    return {frame:k.frame+source.start-layer.start,x:pt.x-from.x,y:(pt.y-from.y)*scale};
  });
  validateFollow({...layer,followPath});
  return {op:'update',id:layer.id,changes:{followPath,...layer.track==='caption'&&{portraitPlacement:'free'}}};
}
// Translate a confirmed moment in source seconds through the current speed
// curve. The timeline stores sourceIn in project-frame units, not native fps.
export function alignAction(p,c,seconds,targets){
  const fps=p.profile.fps,position=seconds*fps;
  if(c.track!=='video'||!Number.isFinite(seconds)||position<sourceAt(c,0)-1e-5||position>=sourceAt(c,c.duration))
    throw Error('动作落点不在当前镜头的原片区间内。');
  let lo=0,hi=c.duration-1;
  while(lo<hi){const mid=(lo+hi)>>1;if(sourceAt(c,mid)<position)lo=mid+1;else hi=mid;}
  if(lo&&Math.abs(sourceAt(c,lo-1)-position)<Math.abs(sourceAt(c,lo)-position))lo--;
  const frame=c.start+lo;
  if(!Array.isArray(targets)||!targets.length||targets.length>40||new Set(targets.map(k=>k?.id)).size!==targets.length)
    throw Error('请指定不同的图文与声音图层。');
  const ops=targets.map(({id,offset=0,local=0})=>{
    const layer=p.timeline.clips.find(k=>k.id===id);
    if(!layer||!['graphic','caption','narration','music'].includes(layer.track)||layer.adjustment||layer.soundBinding||
      groupOf(p,id)||isLocked(p,layer)||![offset,local].every(Number.isSafeInteger)||local<0||local>=layer.duration||
      frame+offset-local<0)throw Error('请指定独立且未锁定的图文或声音，可设置相对动作的偏移帧和层内落点。');
    return {op:'move',id,start:frame+offset-local};
  });
  return {ops,info:{frame,seconds,projectedSeconds:sourceAt(c,lo)/fps,targets:ops.map(({id,start})=>({id,start}))}};
}
