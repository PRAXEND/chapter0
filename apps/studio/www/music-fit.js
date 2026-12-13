import {attacks} from './clip-rhythm.js';
import {groupOf,isLocked,laneOf} from './tracks.js';
import {sectionEnvelope} from './envelopes.js';
import {route} from './mix-routing.js';

export function tempo(beats){
  // Fold pairs of adjacent onsets into a 65–180 BPM octave. Score consistency
  // against actual attacks, not a synthetic grid. Report uncertainty explicitly.
  const votes=new Map();
  for(let i=1;i<beats.length;i++){
    const interval=beats[i].ms-beats[i-1].ms;
    if(interval<140||interval>2200)continue;
    let bpm=60000/interval;
    while(bpm<65)bpm*=2;
    while(bpm>180)bpm/=2;
    for(let k=Math.round(bpm)-2;k<=Math.round(bpm)+2;k++)votes.set(k,(votes.get(k)||0)+3-Math.abs(k-bpm));
  }
  const [bpm,score]=[...votes].sort((a,b)=>b[1]-a[1])[0]||[];
  const confidence=Math.min(1,Number(((score||0)/(3*Math.max(4,beats.length-1))).toFixed(2)));
  return {bpm:confidence>=.25?bpm:null,confidence};
}
const valid=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;
export function musicFit(p,c,analysis,{duration,fadeFrames,tailFrames}={}){
  const {fps}=p.profile,D=c.duration;
  const asset=p.assets.find(a=>a.id===c.assetId);
  if(!asset?.hasAudio||c.track!=='music'||route(c,asset)!=='music'||c.timeMap||c.soundBinding||c.cutPair||c.syncTake||groupOf(p,c.id)||isLocked(p,c))
    throw Error('请选择未锁定、未关联且为恒速的配乐片段。');
  fadeFrames??=Math.max(2,Math.round(.12*fps));
  tailFrames??=Math.min(Math.floor(duration/3),Math.max(2,Math.round(.75*fps)));
  if(!valid(duration,4,Math.floor(fps*1800))||!valid(fadeFrames,1,Math.ceil(2*fps))||
     !valid(tailFrames,0,Math.min(Math.ceil(fps*30),duration-1)))throw Error('检查目标帧数、过渡和尾音时长。');
  if(D<6||Math.min(D,duration)<fadeFrames*2+2)throw Error('片段太短，请缩短过渡。');
  if(c.start+duration>c.start+D&&p.timeline.clips.some(k=>k.id!==c.id&&laneOf(k)===laneOf(c)&&k.start>=c.start+D&&k.start<c.start+duration))
    throw Error('延长后将覆盖同轨后续片段，请先留出空间。');
  const beats=attacks(analysis,fps,{contrast:6,spacing:190}),pulse=tempo(beats);
  const {levels,stepMs}=analysis;
  const at=f=>levels[Math.max(0,Math.min(levels.length-1,Math.round(f*1000/fps/stepMs)))]||[-100,-100];
  const strength=new Map(beats.map(b=>[b.a,b.score]));
  const onset=f=>Math.min(30,Math.max(0,...[-1,0,1].map(d=>(strength.get(f+d)||0)-Math.abs(d)*4)));
  function seam(delta){
    // delta is the skipped (negative when looping) source duration.
    const low=fadeFrames+Math.max(0,-delta),high=D-Math.max(0,delta)-fadeFrames;
    if(high<low)throw Error('请缩短过渡或扩大配乐区间。');
    let best;
    const candidates=new Set([low,high]);
    for(const beat of beats)for(const n of [beat.a,beat.a-delta])if(n>=low&&n<=high)candidates.add(n);
    for(let n=low;n<=high;n+=Math.max(1,Math.ceil((high-low)/1200)))candidates.add(n);
    for(const a of candidates){
      const b=a+delta;
      let mismatch=0;
      for(const k of [-.16,-.075,-.02,.02,.075,.16]){
        const x=at(a+k*fps),y=at(b+k*fps);mismatch+=Math.abs(x[0]-y[0])+.35*Math.abs(x[1]-y[1]);
      }
      const impact=Math.min(onset(a),onset(b));
      const cost=mismatch/6+(at(a)[0]+at(b)[0])*.065-impact*.9-(onset(a)+onset(b))*.1+
        Math.abs((a-low)/Math.max(1,high-low)-.57)*9;
      if(!best||cost<best.cost)best={a,b,cost,matched:impact>=5};
    }
    return best;
  }
  const count=duration<=D?Number(duration!==D):Math.ceil((duration-D)/Math.max(1,Math.floor((D-2*fadeFrames)*.8)));
  if(count>64)throw Error('音乐太短，需循环超过 64 次。请换更长的配乐。');
  const parts=[],joins=[],plan=new Map();
  const before=Math.floor(fadeFrames/2),after=fadeFrames-before;
  let pos=0,src=0,shift=0;
  for(let i=0;i<count;i++){
    const total=Math.round((D-duration)*(i+1)/count),delta=total-shift;
    if(!plan.has(delta))plan.set(delta,seam(delta));
    let {a,b,matched}=plan.get(delta);
    // Adjacent loop lengths may differ by one frame. Reuse the previous
    // phase so that very short residual loops do not cross their own seams.
    if(i&&a<src+fadeFrames){a=src+fadeFrames;b=a+delta;matched=false;}
    if(a+after>D||a<=src||b<before||b+after>=D)throw Error('音乐窗口不足以完成交叉淡化，请缩短过渡。');
    const at=pos+a-src;
    parts.push([pos,src,a+after-src]);
    joins.push({frame:c.start+at,out:a,in:b,matched});
    pos=at-before;src=b-before;shift=total;
  }
  parts.push([pos,src,D-src]);
  const ops=parts.map(([offset,from,length],i)=>{
    const last=i===parts.length-1;
    const audioAdjust={...c.audioAdjust};
    delete audioAdjust.offsetFrames;delete audioAdjust.totalFrames;
    if(i){audioAdjust.fadeIn=fadeFrames/fps;audioAdjust.fadeInShape='qsin';}
    if(!last){audioAdjust.fadeOut=fadeFrames/fps;audioAdjust.fadeOutShape='qsin';}
    else{audioAdjust.fadeOut=Math.min(length-1,tailFrames)/fps;audioAdjust.fadeOutShape='qsin';}
    const changes={start:c.start+offset,duration:length,sourceIn:(c.sourceIn||0)+from*(c.speed||1),audioAdjust,
      sampleWindow:{offsetFrames:from+(c.sampleWindow?.offsetFrames||0),durationFrames:c.sampleWindow?.durationFrames??D},
      ...(c.envelope?{envelope:sectionEnvelope(c,from)}:{})};
    return i?{op:'add',clip:{...c,...changes,id:crypto.randomUUID()}}:{op:'update',id:c.id,changes};
  });
  return {ops,info:{...pulse,joins,duration,fadeFrames,tailFrames:Math.min(tailFrames,parts.at(-1)[2]-1),
    sourceEndKept:true,beats:beats.length}};
}
