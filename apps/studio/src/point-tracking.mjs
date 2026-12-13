import {setImmediate as nextTick} from 'node:timers/promises';
import {planeFit,transformPoint} from '../www/plane-track.js';
import {fault} from './project.mjs';

const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const position=(row,w,h)=>({frame:row.frame,x:row.x/w,y:row.y/h});

// Normalized cross correlation. A changing exposure should not move a target.
// No image leaves the workstation and no pretrained model is involved.
function template(pixels,w,x,y,r){
  const values=[],offsets=[];
  let total=0;
  const step=Math.max(1,Math.ceil(r/11));
  for(let j=-r;j<=r;j+=step)for(let i=-r;i<=r;i+=step){
    const v=pixels[(y+j)*w+x+i];values.push(v);offsets.push(j*w+i);total+=v;
  }
  const n=values.length,mean=total/n;
  const centered=Float32Array.from(values,k=>k-mean);
  const energy=centered.reduce((sum,v)=>sum+v*v,0);
  if(energy<36*n)return;
  return (data,at)=>{
    let sum=0,ss=0,co=0;
    for(let i=0;i<n;i++){
      const v=data[at+offsets[i]];
      sum+=v;ss+=v*v;co+=centered[i]*v;
    }
    const diff=ss-sum*sum/n;
    return diff<25*n?-1:co/Math.sqrt(energy*diff);
  };
}

function locate(pixels,w,h,point,velocity,original,previous,r){
  const candidates=[],radius=Math.min(44,Math.max(14,Math.round(1.5*r)));
  const cx=point.x+velocity.x,cy=point.y+velocity.y;
  let best;
  function search(x,y,size,step){
    for(let j=clamp(y-size,r,h-r-1);j<=Math.min(y+size,h-r-1);j+=step){
      for(let i=clamp(x-size,r,w-r-1);i<=Math.min(x+size,w-r-1);i+=step){
        const at=j*w+i,initial=original(pixels,at);
        if(initial<.3)continue;
        const update=previous(pixels,at),score=.6*initial+.4*update;
        const candidate={x:i,y:j,score};
        if(!best||score>best.score)best=candidate;
        candidates.push(candidate);
      }
    }
  }
  search(cx,cy,radius,2);
  if(!best)return;
  search(best.x,best.y,2,1);
  if(best.score<.66)return;
  if(candidates.some(c=>best.score-c.score<.045&&Math.hypot(c.x-best.x,c.y-best.y)>Math.max(4,.65*r)))return;
  return best;
}

// Use output time rather than arc length so acceleration survives reduction.
// The editable framing contract accepts two endpoints and 30 inner keys.
function simplify(rows,w,h,anchor){
  const indices=new Set([0,rows.length-1,anchor]);
  while(indices.size<Math.min(30,rows.length)){
    const ordered=[...indices].sort((a,b)=>a-b);
    let error=.9,next;
    for(let i=1;i<ordered.length;i++){
      const a=rows[ordered[i-1]],b=rows[ordered[i]];
      for(let j=ordered[i-1]+1;j<ordered[i];j++){
        const p=rows[j],t=(p.frame-a.frame)/(b.frame-a.frame);
        const delta=Math.hypot(p.x-a.x-(b.x-a.x)*t,p.y-a.y-(b.y-a.y)*t);
        if(delta>error){error=delta;next=j;}
      }
    }
    if(next==null)break;
    indices.add(next);
  }
  return [...indices].sort((a,b)=>a-b).map(i=>position(rows[i],w,h));
}

export async function trackedPath(frames,{width:w,height:h,frame,x,y,size,recover=false,dense=false},signal){
  const anchor=frames.findIndex(f=>f.frame===frame),short=Math.min(w,h);
  if(anchor<0||![x,y].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||!Number.isFinite(size)||size<.06||size>.4||short<32)
    throw fault('请在画面中框选一个有明显纹理的目标。',422);
  const r=Math.max(1,Math.round(size*short/2));
  const first={frame,x:Math.round(x*w),y:Math.round(y*h),score:1};
  if(first.x<r||first.y<r||first.x>=w-r||first.y>=h-r)
    throw fault('跟踪区域超出画面，请向内移动或缩小区域。',422);
  const original=template(frames[anchor].data,w,first.x,first.y,r);
  if(!original)throw fault('选区纹理太少，请选择有细节的边缘或图案。',422);
  const rows=[first],stops=[],recoveries=[];
  for(const d of [-1,1]){
    let point=first,velocity={x:0,y:0},previous=original,missed=[];
    for(let i=anchor+d;i>=0&&i<frames.length;i+=d){
      signal?.throwIfAborted();
      const f=frames[i],elapsed=missed.length+1;
      const advance={x:Math.round(velocity.x*elapsed),y:Math.round(velocity.y*elapsed)};
      let candidate=locate(f.data,w,h,point,advance,original,missed.length?original:previous,r);
      if(!candidate&&missed.length&&Math.hypot(advance.x,advance.y)>r)
        candidate=locate(f.data,w,h,point,{x:0,y:0},original,original,r);
      const reliable=candidate&&(!missed.length||candidate.score>=.81);
      const next=reliable&&template(f.data,w,candidate.x,candidate.y,r);
      if(!next){
        if(recover&&missed.length<8){missed.push(f.frame);await nextTick();continue;}
        stops.push(missed[0]??f.frame);missed=[];break;
      }
      if(missed.length){
        recoveries.push({fromFrame:Math.min(...missed),toFrame:Math.max(...missed)+1,resumed:f.frame});
        missed=[];
      }
      previous=next;
      velocity={x:(candidate.x-point.x)/elapsed,y:(candidate.y-point.y)/elapsed};
      point={...candidate,frame:f.frame};
      if(d===1)rows.push(point);else rows.unshift(point);
      if(i%3===0)await nextTick();
    }
    if(missed.length)stops.push(missed[0]);
  }
  if(rows.length<2)throw fault('无法可靠匹配相邻帧。请换一处细节、增大选区或手动打点。',422);
  return {points:dense?rows.map(r=>position(r,w,h)):simplify(rows,w,h,rows.indexOf(first)),samples:rows.length,stops,recoveries,
    minCorrelation:Math.round(100*Math.min(...rows.map(p=>p.score)))/100};
}

// One decode for all anchors. Keep the unmeasured samples explicit so that a
// director can inspect them instead of mistaking interpolation for evidence.
export async function trackPlane(frames,options,signal){
  const {anchors,width,height,frame}=options;
  if(!Array.isArray(anchors)||anchors.length<2||anchors.length>4||anchors.some(p=>
      !Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||v<0||v>1)))
    throw fault('平面跟踪需要 2–4 组归一化纹理坐标。',422);
  const sources=anchors.map(([x,y])=>[Math.round(x*width)/width,Math.round(y*height)/height]);
  if(sources.some((p,i)=>sources.slice(0,i).some(q=>Math.hypot(p[0]-q[0],p[1]-q[1])<.035)))
    throw fault('请分开选择不同纹理。',422);
  planeFit(sources.map(from=>({from,to:from})));
  const series=[];
  for(const [x,y] of sources)series.push(await trackedPath(frames,{...options,x,y,dense:true},signal));
  const byFrame=series.map(s=>new Map(s.points.map(p=>[p.frame,[p.x,p.y]])));
  const uncertain=[],rows=[],stops=[...new Set(series.flatMap(s=>s.stops))];
  for(const {frame:n} of frames){
    const pairs=sources.map((from,i)=>({from,to:byFrame[i].get(n)})).filter(p=>p.to);
    if(pairs.length<sources.length)uncertain.push(n);
    if(pairs.length<2)continue;
    try{
      const matrix=planeFit(pairs);
      const corners=sources.map(p=>transformPoint(matrix,p));
      if(corners.some(pair=>pair.some(v=>!Number.isFinite(v)||Math.abs(v-.5)>1)))throw Error();
      const [[x,y],[u,v],[z,w]]=[[.5,.5],[.51,.5],[.5,.51]].map(p=>transformPoint(matrix,p));
      const scale=((u-x)*(w-y)-(v-y)*(z-x))*1e4;
      if(scale<.018||scale>45)throw Error();
      rows.push({frame:n,matrix,corners,count:pairs.length});
    }catch{stops.push(n);}
  }
  if(rows.length<2)throw fault('没有获得可重复匹配的平面，请重新选择纹理。',422);
  const indices=new Set([0,rows.findIndex(r=>r.frame===frame),rows.length-1]);
  if(indices.has(-1))throw fault('未找到所选的跟踪帧。',422);
  while(indices.size<Math.min(120,rows.length)){
    const ordered=[...indices].sort((a,b)=>a-b);
    let max=.85,chosen;
    for(let k=1;k<ordered.length;k++){
      const a=rows[ordered[k-1]],b=rows[ordered[k]];
      for(let i=ordered[k-1]+1;i<ordered[k];i++){
        const p=rows[i],t=(p.frame-a.frame)/(b.frame-a.frame);
        for(let j=0;j<sources.length;j++){
          const [x,y]=a.corners[j],[u,v]=b.corners[j],[q,r]=p.corners[j];
          const e=Math.hypot(width*(q-x-(u-x)*t),height*(r-y-(v-y)*t));
          if(e>max){max=e;chosen=i;}
        }
      }
    }
    if(chosen==null)break;
    indices.add(chosen);
  }
  const plane=[...indices].sort((a,b)=>a-b).map(i=>{
    const {frame,matrix,count}=rows[i];return {frame,matrix:matrix.map(n=>Number(n.toFixed(8))),count};
  });
  return {width,height,plane,anchors,samples:rows.length,stops,uncertain,
    recoveries:series.flatMap((s,anchor)=>s.recoveries.map(item=>({anchor,...item}))),
    minCorrelation:Math.min(...series.map(s=>s.minCorrelation))};
}
