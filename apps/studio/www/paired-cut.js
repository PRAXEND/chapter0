import {activePair} from './tracks.js';
import {sourceAt,timeSection} from './clip-automation.js';
import {sectionAudio} from './adjustments.js';

const update=(c,changes)=>({op:'update',id:c.id,changes});
const looseClock=c=>!c.audioAdjust?.offsetFrames&&(!c.audioAdjust?.totalFrames||c.audioAdjust.totalFrames===c.duration);

export function pairedAt(p,c,edge,kind){
  if(!c)return;
  const pairs=p.timeline.clips.filter(k=>edge==='start'?activePair(k,c,kind):activePair(c,k,kind));
  if(pairs.length===1)return edge==='start'?[pairs[0],c]:[c,pairs[0]];
}
export function soundShape(p,a,b){
  for(const c of [a,b]){
    if(c.muted||c.gain===0||c.speechGroup||!p.assets.find(x=>x.id===c.assetId)?.hasAudio)return null;
  }
  // A continuous source must preserve its level in the overlap. Equal power
  // works for two independent recordings but adds 3 dB to an identical signal.
  const same=a.assetId===b.assetId&&Math.abs(sourceAt(a,a.duration)-sourceAt(b,0))<1e-5&&
    Math.abs(sourceAt(a,a.duration-1)-sourceAt(b,-1))<1e-5;
  return same?'tri':'qsin';
}
// User fades use their original sample clock. Paired fades are derived from
// cutPair only for playback, so removing one cannot erase an authored fade.
function restore(clip){
  if(!clip.audioAdjust||!looseClock(clip))return {};
  const audioAdjust={...clip.audioAdjust};
  delete audioAdjust.offsetFrames;delete audioAdjust.totalFrames;
  return {audioAdjust};
}

export function reopenPair(p,[a,b],planFor){
  const {pre,post,shape,kind}=b.cutPair,n=pre+post,cut=b.start+pre;
  const left=restore(a),right={...restore(b),cutPair:null};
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
  let plan;
  try{plan=planFor({...p,timeline:{...p.timeline,clips}});}
  catch(e){
    // A changed outer edge may preclude adding a fresh transition. The
    // original hard cut can still be restored through the normal validator.
    plan={max:0,reason:e.message,build(){throw e;}};
  }
  const initialType=kind==='transition'?b.transition.type:shape;
  return {...plan,min:0,existing:true,initial:Math.min(plan.max,n),initialType,
    useAudio:!!shape,
    build(delta,type=initialType,audio){
      if(delta===0)return {ops,cut,samples:[[first,sourceAt(first,first.duration-1),'左侧末帧'],[second,sourceAt(second,0),'右侧首帧']]};
      const next=plan.build(delta,type,audio);
      return {...next,ops:[...ops,...next.ops]};
    }};
}
