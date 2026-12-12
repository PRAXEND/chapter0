import {laneOf} from './tracks.js';
import {sourceAt,timeSection} from './clip-automation.js';
import {sectionAudio} from './adjustments.js';

const end=c=>c.start+c.duration;
const update=(c,changes)=>({op:'update',id:c.id,changes});
const looseClock=c=>!c.audioAdjust?.offsetFrames&&(!c.audioAdjust?.totalFrames||c.audioAdjust.totalFrames===c.duration);

// Bind the edit to the geometry, not to a stored copy of the sources. Edits on
// other tracks, moves of the entire pair and changes to gain or color survive.
export function activePair(a,b,kind=b?.cutPair?.kind){
  const link=b?.cutPair;
  if(!link||!a||a===b||!['transition','crossfade'].includes(kind)||link.kind!==kind||
    a.id!==link.left||a.track!==b.track||laneOf(a)!==laneOf(b))return false;
  const {pre,post}=link,n=pre+post;
  if(!Number.isSafeInteger(pre)||!Number.isSafeInteger(post)||pre<0||post<0||n<1||
    end(a)!==b.start+n||a.duration<=n||b.duration<=n)return false;
  if(kind==='transition')return b.track==='video'&&b.transition?.duration===n&&!b.transition.offsetFrames;
  return ['music','narration'].includes(b.track)&&['tri','qsin'].includes(link.shape);
}
export function pairedAt(p,c,edge,kind){
  if(!c)return;
  const pairs=p.timeline.clips.filter(k=>edge==='start'?activePair(k,c,kind):activePair(c,k,kind));
  if(pairs.length===1)return edge==='start'?[pairs[0],c]:[c,pairs[0]];
}
export function soundShape(p,a,b){
  for(const c of [a,b]){
    if(c.muted||c.gain===0||c.speechGroup||!looseClock(c)||!p.assets.find(x=>x.id===c.assetId)?.hasAudio)return null;
  }
  if(a.audioAdjust?.fadeOut||b.audioAdjust?.fadeIn)return null;
  // A continuous source must preserve its level in the overlap. Equal power
  // works for two independent recordings but adds 3 dB to an identical signal.
  const same=a.assetId===b.assetId&&Math.abs(sourceAt(a,a.duration)-sourceAt(b,0))<1e-5&&
    Math.abs(sourceAt(a,a.duration-1)-sourceAt(b,-1))<1e-5;
  return same?'tri':'qsin';
}
export function fadeCommands(a,b,n,fps,shape){
  return [[a,'fadeOut'],[b,'fadeIn']].map(([c,key])=>{
    const audioAdjust={...c.audioAdjust,[key]:n/fps,[key+'Shape']:shape};
    delete audioAdjust.totalFrames;delete audioAdjust.offsetFrames;
    return update(c,{audioAdjust});
  });
}
function restore(c,key,shape,seconds){
  const a=c.audioAdjust;
  // If the user subsequently authored a different fade it belongs to the
  // clip. Do not erase it when removing the transition.
  if(!a||!looseClock(c))return {};
  const audioAdjust={...a};
  if(shape&&a[key]===seconds&&a[key+'Shape']===shape){
    delete audioAdjust[key];delete audioAdjust[key+'Shape'];
  }
  delete audioAdjust.offsetFrames;delete audioAdjust.totalFrames;
  return {audioAdjust};
}

export function reopenPair(p,[a,b],planFor){
  const {pre,post,shape,kind}=b.cutPair,n=pre+post,cut=b.start+pre,secs=n/p.profile.fps;
  const left=restore(a,'fadeOut',shape,secs),right={...restore(b,'fadeIn',shape,secs),cutPair:null};
  if(kind==='transition')right.transition=null;
  const ops=[];
  if(post)ops.push({op:'trim',id:a.id,edge:'end',atFrame:cut});
  if(pre)ops.push({op:'trim',id:b.id,edge:'start',atFrame:cut});
  if(left.audioAdjust)ops.push(update(a,left));
  ops.push(update(b,right));
  const restoreClock=(clip,changes,from,to)=>{
    const c={...clip,...changes,start:clip.start+from,duration:to-from};
    if(clip.timeMap)Object.assign(c,timeSection(clip,from,to));
    else if(p.assets.find(x=>x.id===clip.assetId)?.kind!=='image')c.sourceIn=sourceAt(clip,from);
    if(c.audioAdjust&&!changes.audioAdjust)c.audioAdjust=sectionAudio({...clip,...changes},from,c.duration);
    return c;
  };
  const first=restoreClock(a,left,0,a.duration-post),second=restoreClock(b,right,pre,b.duration);
  const clips=p.timeline.clips.map(c=>c===a?first:c===b?second:c);
  const plan=planFor({...p,timeline:{...p.timeline,clips}});
  const initialType=kind==='transition'?b.transition.type:shape;
  return {...plan,min:0,existing:true,initial:Math.min(plan.max,n),initialType,
    useAudio:!!(shape&&left.audioAdjust&&right.audioAdjust),
    build(delta,type=initialType,audio){
      if(delta===0)return {ops,cut,samples:[[first,sourceAt(first,first.duration-1),'左侧末帧'],[second,sourceAt(second,0),'右侧首帧']]};
      const next=plan.build(delta,type,audio);
      return {...next,ops:[...ops,...next.ops]};
    }};
}
