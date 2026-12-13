import {laneFor,lanesOf,laneOf} from './tracks.js';
import {editRange} from './splice.js';

// Treat only interior, bounded runs as pauses. Round cuts inward on the
// engineering clock to preserve the requested room on both sides.
export function pauses({levels,stepMs},fps,{threshold=-40,minMs=550,margin=130}={}){
  let first=-1;
  const found=[];
  for(let i=0;i<levels.length;i++){
    if(levels[i][0]<=threshold){
      if(first===-1)first=i;
    }else{
      if(first>0&&(i-first)*stepMs>=minMs){
        const a=Math.ceil((first*stepMs+margin)*fps/1000);
        const b=Math.floor((i*stepMs-margin)*fps/1000);
        if(a>0&&a<b)found.push({a,b});
      }
      first=-1;
    }
  }
  return found;
}

// Detect local transients, not an assumed BPM grid. Suppress weaker neighbours
// while retaining the earliest attack frame in a burst.
export function attacks({levels,stepMs},fps,{contrast=9,spacing=270}={}){
  if(!levels.length)return [];
  const [base,edge]=levels[0];
  const found=[];
  let rms=base,hf=edge;
  for(let i=1;i<levels.length;i++){
    const [x,y]=levels[i];
    const score=Math.max(x-Math.max(-60,rms),y-Math.max(-60,hf)-2);
    const ms=i*stepMs,prev=found.at(-1),frame=Math.round(ms*fps/1000);
    if(x>-48&&score>=contrast){
      const point={a:frame,b:frame,score,ms};
      if(!prev||ms-prev.ms>=spacing)found.push(point);
      else if(ms-prev.ms>65&&score>prev.score+3)found[found.length-1]=point;
    }
    rms+=(x-rms)*(x>rms?.52:.13);
    hf+=(y-hf)*(y>hf?.52:.13);
  }
  return found;
}

export function conflicts(p,c,{a,b}){
  const from=c.start+a,to=c.start+b,hit=new Set(),music=new Set();
  const lanes=new Map(lanesOf(p).map(l=>[l.id,l]));
  for(const x of p.timeline.clips){
    if(x.id===c.id||x.start>=to||x.start+x.duration<=from)continue;
    const lane=lanes.get(laneOf(x));
    if(!lane||lane.sync===false)continue;
    (x.track==='music'&&x.role!=='sfx'&&!x.soundBinding?music:hit).add(lane.name);
  }
  return {risk:hit.size>0,names:[...hit,...music]};
}

export function rhythmMarkers(p,c,items,label='节拍'){
  const taken=new Set(p.timeline.markers?.map(m=>m.frame)),out=[];
  for(const {a} of items){
    const frame=c.start+a;
    if(!Number.isSafeInteger(a)||a<0||a>=c.duration||taken.has(frame))continue;
    taken.add(frame);
    out.push({op:'marker',marker:{id:crypto.randomUUID(),frame,label:label+' '+(out.length+1),color:'#77cebb'}});
  }
  if(!out.length)throw Error('所选位置已有标记。');
  if(taken.size>10000||out.length>1000)throw Error('请减少节拍点，单次最多添加 1,000 个。');
  return out;
}

export function pauseMarkers(p,c,items,merge=false){
  const spans=items.toSorted((x,y)=>x.a-y.a);
  const bins=new Map(),commands=[];
  let index=0,cut=0;
  for(const m of (p.timeline.markers||[]).toSorted((a,b)=>a.frame-b.frame)){
    while(index<spans.length&&m.frame>=c.start+spans[index].b){
      const {a,b}=spans[index++];cut+=b-a;
    }
    const frame=(index===spans.length?m.frame:Math.min(m.frame,c.start+spans[index].a))-cut;
    const bin=bins.get(frame)||[];
    bin.push(m);bins.set(frame,bin);
  }
  let collisions=0,long=false;
  for(const [frame,[m,...more]] of bins){
    collisions+=more.length;
    const marker={...m,frame};
    if(more.length){
      marker.label=[m,...more].map(k=>k.label||'标记').join(' · ');
      if(marker.label.length>90)long=true;
      for(const k of more)commands.push({op:'marker-remove',id:k.id});
    }
    if(m.frame!==frame||more.length)commands.push({op:'marker',marker});
  }
  const problem=!collisions?'':long?'合并后的标签过长，请取消前移标记或调整选区。':
    !merge?'有 '+collisions+' 个标记会重叠，请选择合并或取消前移标记。':'';
  return {commands,problem,collisions,long};
}

// Simulate only geometry between descending cuts. Each right piece created by
// a split must take part in every earlier ripple. All real trims and splits
// still go through timelineCommands with the original source clocks and locks.
export function ripplePauses(p,c,items,moveMarkers=true,merge=false){
  if(laneFor(p,c)?.sync===false)throw Error('这条轨未开启联动，请先在轨道设置开启。');
  if(!items.length||items.length>150)throw Error('每次可以收拢 1–150 处停顿。');
  const work={timeline:{...p.timeline,clips:p.timeline.clips.map(x=>({...x}))}};
  const clips=new Map(work.timeline.clips.map(x=>[x.id,x]));
  const out=[],moves=new Map();
  let limit=c.duration;
  for(const {a,b} of items.toSorted((x,y)=>y.a-x.a)){
    if(![a,b].every(Number.isSafeInteger)||a<1||b<=a||b>=limit)throw Error('停顿区间无效、重叠或触及片段边缘。');
    limit=a;
    const start=c.start+a,stop=c.start+b;
    for(const cmd of editRange(work,start,stop,true)){
      const {id,atFrame}=cmd,x=clips.get(id);
      if(cmd.op==='move'){
        x.start=cmd.start;
        // Defer moves until the end. A moved piece lies strictly to the
        // right of all remaining cuts and will never need another trim.
        moves.set(id,cmd);
        continue;
      }
      if(cmd.op==='split'){
        const right={...x,id:cmd.newId,start:atFrame,duration:x.start+x.duration-atFrame};
        clips.set(right.id,right);
        x.duration=atFrame-x.start;
      }else if(cmd.op==='trim'){
        if(cmd.edge==='start'){x.duration-=atFrame-x.start;x.start=atFrame;}
        else x.duration=atFrame-x.start;
      }else if(cmd.op==='remove')clips.delete(id);
      else throw Error('无法处理这类剪点。');
      out.push(cmd);
    }
    if(out.length+moves.size>10000)throw Error('改动过多，请减少选区。');
    work.timeline.clips=[...clips.values()];
  }
  out.push(...moves.values());
  if(moveMarkers){
    const {commands,problem}=pauseMarkers(p,c,items,merge);
    if(problem)throw Error(problem);
    out.push(...commands);
  }
  if(out.length>10000)throw Error('改动过多，请减少选区。');
  return out;
}
