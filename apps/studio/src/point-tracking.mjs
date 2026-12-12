import {setImmediate as nextTick} from 'node:timers/promises';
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

export async function trackedPath(frames,{width:w,height:h,frame,x,y,size},signal){
  const anchor=frames.findIndex(f=>f.frame===frame),short=Math.min(w,h);
  if(anchor<0||![x,y].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||!Number.isFinite(size)||size<.06||size>.4||short<32)
    throw fault('请在画面中框选一个有明显纹理的目标。',422);
  const r=Math.max(1,Math.round(size*short/2));
  const first={frame,x:Math.round(x*w),y:Math.round(y*h),score:1};
  if(first.x<r||first.y<r||first.x>=w-r||first.y>=h-r)
    throw fault('跟踪区域超出画面，请向内移动或缩小区域。',422);
  const original=template(frames[anchor].data,w,first.x,first.y,r);
  if(!original)throw fault('选区纹理太少，请选择有细节的边缘或图案。',422);
  const rows=[first],stops=[];
  for(const d of [-1,1]){
    let point=first,velocity={x:0,y:0},previous=original;
    for(let i=anchor+d;i>=0&&i<frames.length;i+=d){
      signal?.throwIfAborted();
      const f=frames[i],candidate=locate(f.data,w,h,point,velocity,original,previous,r);
      if(!candidate){stops.push(f.frame);break;}
      const next=template(f.data,w,candidate.x,candidate.y,r);
      if(!next){stops.push(f.frame);break;}
      previous=next;
      velocity={x:candidate.x-point.x,y:candidate.y-point.y};
      point={...candidate,frame:f.frame};
      if(d===1)rows.push(point);else rows.unshift(point);
      if(i%3===0)await nextTick();
    }
  }
  if(rows.length<2)throw fault('无法可靠匹配相邻帧。请换一处细节、增大选区或手动打点。',422);
  return {points:simplify(rows,w,h,rows.indexOf(first)),samples:rows.length,stops,
    minCorrelation:Math.round(100*Math.min(...rows.map(p=>p.score)))/100};
}
