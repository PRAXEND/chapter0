import {defaultMask} from './clip-automation.js';
import {activeClips,lanesOf} from './tracks.js';

export const localEffects={mosaic:'马赛克',blur:'局部模糊'};

// The server reconstructs this exact pair of commands for an unsaved proposal.
// Never accept media paths, extra clip properties or track choices from a draft.
export function layerPlan(p,{start,duration,id,laneId,mode}={}){
  const valid=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(v)&&!['__proto__','prototype','constructor'].includes(v);
  if(!valid(id)||!valid(laneId)||id===laneId||p.timeline.clips.some(k=>k.id===id)||lanesOf(p).some(k=>k.id===laneId)||
    typeof mode!=='string'||!Object.hasOwn(localEffects,mode))throw Error('局部处理的图层或效果无效。');
  const end=start+duration;
  const visible=activeClips(p).filter(c=>c.track==='video'&&!c.hidden&&c.enabled!==false);
  if(!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(duration)||duration<1||end>p.profile.fps*86400||
    !visible.some(c=>c.start<end&&c.start+c.duration>start))throw Error('请在有画面的区间添加局部处理。');
  const lane={id:laneId,role:'graphic',name:localEffects[mode],color:'#aebba0'};
  const clip={id,adjustment:true,track:'graphic',laneId,start,duration,
    mask:{...defaultMask,width:.3,height:.26},pictureAdjust:mode==='mosaic'?{mosaic:36}:{blur:14}};
  return [{op:'lane-add',lane,index:0},{op:'add',clip}];
}

export function layerRange(view,clip,mode){
  const bounded=Number.isInteger(view.inFrame)&&Number.isInteger(view.outFrame)&&view.outFrame>=view.inFrame;
  if(!clip&&!bounded)throw Error('请先选中画面或在时间线上标记入点与出点。');
  const start=bounded?view.inFrame:clip.start,duration=bounded?view.outFrame+1-start:clip.duration;
  return {start,duration,mode,id:crypto.randomUUID(),laneId:crypto.randomUUID()};
}
