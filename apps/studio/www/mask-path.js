// Path keys use clip-local frames; a trim shifts only the origin. Keep the
// original knots so trimming back out restores all of the artist's work.
export const hasPath=m=>!!m?.path?.length;
export function atPath(m,frame){
  if(!hasPath(m))return m.points;
  const t=frame+(m.pathOffset??0);
  const b=m.path.findIndex(k=>k.frame>t);
  if(b<1)return structuredClone((b===0?m.path[0]:m.path.at(-1)).points);
  const l=m.path[b-1],r=m.path[b];
  let f=(t-l.frame)/(r.frame-l.frame);
  if(l.ease==='smooth')f=f*f*(3-2*f);
  if(l.ease==='hold')f=0;
  return l.points.map((p,i)=>p.map((v,j)=>v+f*(r.points[i][j]-v)));
}

export function polygonAt(m,frame){
  const poly=atPath(m,frame);
  if(!poly||!m.smooth)return poly;
  const n=poly.length;
  return poly.flatMap((p,i)=>{
    const a=poly[(i+n-1)%n],b=poly[(i+1)%n],c=poly[(i+2)%n];
    return Array.from({length:8},(_,k)=>{
      const t=k/8,u=1-t;
      return p.map((v,j)=>Math.min(1,Math.max(0,
        u*u*u*v+3*u*u*t*(v+(b[j]-a[j])*m.smooth/6)+
        3*u*t*t*(b[j]-(c[j]-v)*m.smooth/6)+t*t*t*b[j])));
    });
  });
}

export function pathPoint(m,frame,remove=false){
  const time=frame+(m.pathOffset||0),found=m.path?.find(k=>k.frame===time);
  if(remove){
    if(found){
      m.path=m.path.filter(k=>k!==found);
      if(!m.path.length){m.points=found.points;delete m.path;delete m.pathOffset;}
    }
    return;
  }
  if(found)return found.points;
  if((m.path?.length||0)>=120)throw Error('钢笔蒙版每层最多保留 120 个形状关键帧。');
  const points=structuredClone(atPath(m,frame));
  m.path=[...m.path||[],{frame:time,points}].sort((a,b)=>a.frame-b.frame);
  return points;
}
export function checkPath(m){
  const fraction=x=>Number.isFinite(x)&&x>=0&&x<=1;
  const points=items=>Array.isArray(items)&&items.length===m.points.length&&items.every(p=>Array.isArray(p)&&p.length===2&&p.every(fraction));
  if(m.shape!=='polygon'){
    if(m.path!=null||m.pathOffset!=null||m.smooth!=null)throw Error('请在钢笔蒙版上使用形状关键帧。');
    return;
  }
  if(!fraction(m.smooth??0))throw Error('钢笔平滑度应在 0 到 1 之间。');
  if(m.path==null&&m.pathOffset==null)return;
  if(!Number.isSafeInteger(m.pathOffset??0)||Math.abs(m.pathOffset??0)>86400*60||
    !Array.isArray(m.path)||!m.path.length||m.path.length>120||
    m.path.some((k,i)=>!k||Object.keys(k).some(key=>!['frame','points','ease'].includes(key))||
      !Number.isSafeInteger(k.frame)||Math.abs(k.frame)>86400*60||i&&k.frame<=m.path[i-1].frame||
      !['linear','smooth','hold'].includes(k.ease??'linear')||!points(k.points)))
    throw Error('请按时间排列 1–120 个钢笔关键帧，保持顶点数量一致。');
}
export function pathClock(mask,offset,rate=1){
  const change=m=>{
    if(!hasPath(m))return m;
    if(rate===1)return {...m,pathOffset:(m.pathOffset||0)+offset};
    const keys=new Map();
    for(const k of m.path){
      const frame=Math.round((k.frame-(m.pathOffset||0))*rate);
      keys.set(frame,{...k,frame});
    }
    return {...m,path:[...keys.values()],pathOffset:0};
  };
  if(!hasPath(mask)&&!mask?.layers?.some(hasPath))return;
  const first=change(mask);
  return mask.layers?{...first,layers:mask.layers.map(change)}:first;
}
export function planePoints(m,frame=0){
  const poly=m.shape==='polygon'?atPath(m,frame):[[0,0],[1,0],[1,1],[0,1]];
  return poly.map(([x,y])=>[m.x+(x-.5)*m.width,m.y+(y-.5)*m.height]);
}
