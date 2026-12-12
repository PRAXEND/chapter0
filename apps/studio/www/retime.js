// A section is a cubic time-remapping curve. Its horizontal axis is the
// project clock, its vertical axis is source distance. Every control polygon
// has legal slopes, so neither the curve nor a sampled secant can reverse.
const low=.125,high=8,eps=1e-7;
export const straight=[1/3,1/3,2/3,2/3];
export const eases={linear:'匀速',rise:'加速',fall:'减速',rush:'中段冲刺',ease:'中段放慢'};
const target={
  linear:straight,rise:[.34,.09,.72,.39],fall:[.28,.61,.66,.91],
  rush:[.44,.09,.56,.91],ease:[.16,.42,.84,.58],
};
export const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
function require(value,message){if(!value)throw Object.assign(Error(message),{status:422});}
const rate=(a,b)=>(b.sourceFrame-a.sourceFrame)/(b.frame-a.frame);
const lerp=(a,b,t)=>a+(b-a)*t;
function validSlope(speed){return speed>=low-eps&&speed<=high+eps;}
export function fitHandle(knob,right,x,y,speed){
  const [x1,y1,x2,y2]=knob;
  const a=right?x1:0,b=right?1:x2,c=right?y1:0,d=right?1:y2;
  const margin=Math.min(.015,(b-a)/3);
  x=clamp(x,a+margin,b-margin);
  const min=Math.max(c+(x-a)*low/speed,d-(b-x)*high/speed);
  const max=Math.min(c+(x-a)*high/speed,d-(b-x)*low/speed);
  y=clamp(y,min,max);
  return right?[x1,y1,x,y]:[x,y,x2,y2];
}
export function presetEase(kind,speed){
  require(Object.hasOwn(eases,kind)&&validSlope(speed),'速度预设无效。');
  const [x1,y1,x2,y2]=target[kind];
  // Blend the desired shape towards the straight line just far enough
  // to cover very slow or very fast source material.
  const limit=[y1/x1,(y2-y1)/(x2-x1),(1-y2)/(1-x2)].reduce((n,r)=>
    r>1?Math.min(n,(high/speed-1)/(r-1)):r<1?Math.min(n,(1-low/speed)/(1-r)):n,1);
  return [x1,lerp(x1,y1,clamp(limit,0,1)),x2,lerp(x2,y2,clamp(limit,0,1))];
}
function cubic(t,p,q){
  return 3*t*(1-t)*((1-t)*p+t*q)+t**3;
}
export function remap(knob,x){
  if(x<=0||x>=1)return clamp(x,0,1);
  const [x1,y1,x2,y2]=knob;
  if(Math.abs(x1-y1)<1e-12&&Math.abs(x2-y2)<1e-12)return x;
  let a=0,b=1;
  for(let i=0;i<44;i++){
    const t=(a+b)/2;
    if(cubic(t,x1,x2)<x)a=t;else b=t;
  }
  return cubic((a+b)/2,y1,y2);
}
export function authoredDistance(a,b,frame){
  return lerp(a.sourceFrame,b.sourceFrame,remap(a.curve,(frame-a.frame)/(b.frame-a.frame)));
}
export function compileRamp(knots,duration,span){
  require(Number.isSafeInteger(duration)&&duration>=1&&duration<=86400*120&&Number.isFinite(span)&&span>0&&Array.isArray(knots)&&knots.length>=2&&knots.length<=10&&knots[0]?.frame===0&&knots[0]?.sourceFrame===0&&
    knots.at(-1)?.frame===duration&&Math.abs(knots.at(-1)?.sourceFrame-span)<eps*Math.max(1,span),'请保留原片范围、片长和 2–10 个控制点。');
  const sampled=[];
  for(const [i,k] of knots.entries()){
    const next=knots[i+1];
    require(k&&Object.keys(k).every(v=>['frame','sourceFrame','curve'].includes(v))&&Number.isSafeInteger(k.frame)&&
      k.frame>=0&&Number.isFinite(k.sourceFrame)&&k.sourceFrame>=0,'时间曲线控制点无效。');
    sampled.push({frame:k.frame,sourceFrame:k.sourceFrame});
    if(!next){require(i===knots.length-1&&k.curve===undefined,'末帧不能继续加速。');continue;}
    const d=next.frame-k.frame,v=rate(k,next),shape=k.curve;
    require(Number.isSafeInteger(next.frame)&&next.frame<=duration&&d>0&&validSlope(v)&&Array.isArray(shape)&&shape.length===4&&shape.every(t=>Number.isFinite(t)&&t>=0&&t<=1),'请按顺序设置可用的变速手柄。');
    const [a,b,c,e]=shape;
    require(a>0&&c<1&&c>a&&[b/a,(e-b)/(c-a),(1-e)/(1-c)].every(r=>validSlope(r*v)),'曲线速度范围为 0.125–8 倍。');
    if(Math.abs(a-b)<1e-11&&Math.abs(c-e)<1e-11)continue;
    // Minimum duration limits the number of short audio time-stretch starts.
    // 32 evenly distributed samples plus up to nine mandatory intervals.
    const count=Math.max(1,Math.min(Math.floor(d/3),Math.round(32*d/duration)));
    for(let j=1;j<count;j++){
      const frame=k.frame+Math.round(j*d/count);
      sampled.push({frame,sourceFrame:authoredDistance(k,next,frame)});
    }
  }
  return sampled;
}
export function moveKnot(knots,index,x,y){
  const a=knots[index-1],k=knots[index],b=knots[index+1];
  if(!a||!k||!b)return;
  const f=clamp(Math.round(x),a.frame+1,b.frame-1);
  k.frame=f;
  k.sourceFrame=clamp(y,Math.max(a.sourceFrame+(f-a.frame)*low,b.sourceFrame-(b.frame-f)*high),
    Math.min(a.sourceFrame+(f-a.frame)*high,b.sourceFrame-(b.frame-f)*low));
  for(const [left,right] of [[a,k],[k,b]]){
    // Moving a knot may invalidate both old tangents at once.
    // Scale only their deviation from the line (keeping their time positions).
    const [x1,y1,x2,y2]=left.curve,v=rate(left,right);
    let f=1;
    for(const s of [y1/x1,(y2-y1)/(x2-x1),(1-y2)/(1-x2)]){
      if(s>1)f=Math.min(f,(high/v-1)/(s-1));
      if(s<1)f=Math.min(f,(1-low/v)/(1-s));
    }
    left.curve=[x1,lerp(x1,y1,clamp(f,0,1)),x2,lerp(x2,y2,clamp(f,0,1))];
  }
}
export function addKnot(knots,frame){
  if(knots.length>=10||!Number.isInteger(frame)||frame<=0||frame>=knots.at(-1).frame||knots.some(k=>k.frame===frame))return -1;
  const i=knots.findIndex(k=>k.frame>frame);
  const a=knots[i-1],b=knots[i],x=(frame-a.frame)/(b.frame-a.frame);
  const [x1,y1,x2,y2]=a.curve;
  let lo=0,hi=1;
  for(let j=0;j<48;j++){
    const t=(lo+hi)/2;
    if(cubic(t,x1,x2)<x)lo=t;else hi=t;
  }
  // de Casteljau subdivision preserves the shape when inserting a knot.
  const t=(lo+hi)/2;
  const split=(u,v)=>{
    const l=lerp(0,u,t),r=lerp(v,1,t),m=lerp(u,v,t),p=lerp(l,m,t),q=lerp(m,r,t);
    const s=lerp(p,q,t);
    return [l/s,p/s,s,(q-s)/(1-s),(r-s)/(1-s)];
  };
  const h=split(x1,x2),k=split(y1,y2);
  a.curve=[h[0],k[0],h[1],k[1]];
  knots.splice(i,0,{frame,sourceFrame:lerp(a.sourceFrame,b.sourceFrame,k[2]),curve:[h[3],k[3],h[4],k[4]]});
  return i;
}
