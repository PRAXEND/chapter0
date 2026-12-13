// Values live on the project frame clock. A trim slides the local window, so
// cutting in the middle of a cubic segment preserves its complete trajectory.
import {remap} from './retime.js';
export const channels={
  volume:['音量',-60,12,0,'dB'],
  opacity:['透明度',0,100,100,'%'],
  scale:['缩放',5,300,100,'%'],
  rotation:['旋转',-360,360,0,'°'],
  offsetX:['水平位移',-100,100,0,'%'],
  offsetY:['垂直位移',-100,100,0,'%'],
  maskX:['蒙版水平位移',-100,100,0,'%'],
  maskY:['蒙版垂直位移',-100,100,0,'%']
};
export const easing={linear:'线性',smooth:'缓入缓出',in:'缓入',out:'缓出',hold:'保持',custom:'自定义曲线'};
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o);
const pair=v=>Array.isArray(v)&&(v.length===2||v.length===4&&v[0]<=v[2])&&v.every(n=>Number.isFinite(n)&&n>=0&&n<=1);
const clamp=(x,min,max)=>Math.max(min,Math.min(x,max));
export function validateEnvelopes(c,asset){
  const a=c.envelope;if(a==null)return;
  if(!plain(a)||!Object.keys(a).every(key=>key==='offset'||Object.hasOwn(channels,key))||
    !Number.isSafeInteger(a.offset??0)||Math.abs(a.offset??0)>86400*60)throw Error('无效的自动化时钟或属性。');
  for(const [key,[name,min,max]] of Object.entries(channels)){
    const points=a[key];if(points===undefined)continue;
    const eligible=key.startsWith('mask')?c.mask&&(c.adjustment||c.track==='video'):
      key==='volume'?asset?.hasAudio&&['video','narration','music'].includes(c.track):c.track==='video';
    if(!eligible)
      throw Error('当前片段不能调节'+name+'。');
    if(!Array.isArray(points)||!points.length||points.length>48)
      throw Error(name+'需要 1–48 个关键帧。');
    let last=-Infinity;
    for(const k of points){
      if(!plain(k)||!Object.keys(k).every(f=>['frame','value','ease','handles'].includes(f))||
         !Number.isInteger(k.frame)||k.frame<=last||Math.abs(k.frame)>86400*60||
         !Number.isFinite(k.value)||k.value<min||k.value>max||
         !Object.hasOwn(easing,k.ease??'linear')||k.ease==='custom'&&!pair(k.handles)||
         k.handles!==undefined&&!pair(k.handles))throw Error(name+'关键帧的时间、范围或缓动无效。');
      last=k.frame;
    }
  }
}
export const hasMotion=c=>!!(c.envelope&&Object.keys(c.envelope).some(k=>k!=='volume'&&k!=='offset'));
export function sectionEnvelope(c,from){
  return c.envelope?{...c.envelope,offset:(c.envelope.offset??0)+from}:undefined;
}
export function rateEnvelope(c,duration){
  const factor=(duration-1)/Math.max(1,c.duration-1),a=c.envelope,out={};
  for(const key of Object.keys(channels)){
    if(!a?.[key])continue;
    const points=a[key].map(k=>({...k,frame:Math.round((k.frame-(a.offset||0))*factor)}));
    out[key]=[...new Map(points.map(k=>[k.frame,k])).values()];
  }
  return out;
}
export const localKeys=(c,key)=>(c.envelope?.[key]||[]).map(k=>({...k,frame:k.frame-(c.envelope.offset||0)}));
export function handles(k){
  return k.ease==='custom'?k.handles:k.ease==='in'?[0,1/3]:k.ease==='out'?[2/3,1]:k.ease==='smooth'?[0,1]:[1/3,2/3];
}
export function bezierHandles(k){
  const h=handles(k);
  return h.length===4?h:[1/3,h[0],2/3,h[1]];
}
export function sample(points,frame,neutral=0){
  if(!points?.length)return neutral;
  let a=points[0];
  if(frame<a.frame)return a.value;
  for(const b of points.slice(1)){
    if(frame<b.frame){
      if(a.ease==='hold')return a.value;
      const t=(frame-a.frame)/(b.frame-a.frame),u=1-t;
      if(a.ease==='custom'&&a.handles.length===4)return a.value+(b.value-a.value)*remap(a.handles,t);
      const [y1,y2]=handles(a);
      return a.value+(b.value-a.value)*(3*t*u*u*y1+3*t*t*u*y2+t*t*t);
    }
    a=b;
  }
  return a.value;
}
export function moveAnchor(rows,index,frame,value,min,max,duration){
  rows[index]={...rows[index],frame:clamp(Math.round(frame),Math.max(0,(rows[index-1]?.frame??-1)+1),
    Math.min(duration-1,(rows[index+1]?.frame??duration)-1)),value:Math.round(clamp(value,min,max)*100)/100};
}
export function editEnvelope(c,key,points){
  const envelope={...c.envelope};
  if(points.length)envelope[key]=points.map(k=>({...k,frame:k.frame+(envelope.offset||0)}));
  else delete envelope[key];
  return Object.keys(channels).some(k=>envelope[k])?envelope:null;
}
