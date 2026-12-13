import {compileRamp,cutKnots} from './retime.js';
// All positions are relative output frames. Source distances use the project's frame unit.
const epsilon=1e-7;
const check=(ok,message)=>{if(!ok)throw Object.assign(Error(message),{status:422});};
const slope=(a,b)=>(b.sourceFrame-a.sourceFrame)/(b.frame-a.frame);
const clean=n=>Math.abs(n)<epsilon?0:n;

function segmentAt(points,frame,key='frame'){
  let index=1;
  while(index<points.length-1&&frame>=points[index][key])index++;
  return [points[index-1],points[index]];
}
function sourceDistance(points,frame){
  const [a,b]=segmentAt(points,frame);
  return a.sourceFrame+(frame-a.frame)*slope(a,b);
}
export function sourceAt(clip,localFrame){
  const curve=clip.timeMap,base=clip.sourceIn??0;
  if(!curve)return base+localFrame*(clip.speed??1);
  const offset=curve.offsetFrames??0;
  return base+sourceDistance(curve.points,offset+localFrame)-sourceDistance(curve.points,offset);
}
// Storyboard source intervals are in seconds. The inspector and timeline use project frames.
export function storyboardSourceRange(shot,fps){
  if(!Number.isFinite(shot?.sourceStart))return {};
  return {fromFrame:Math.round(shot.sourceStart*fps),...(Number.isFinite(shot.sourceEnd)&&{toFrame:Math.round(shot.sourceEnd*fps)})};
}
export function localAtSource(clip,sourceFrame){
  const curve=clip.timeMap,base=clip.sourceIn??0;
  if(!curve)return (sourceFrame-base)/(clip.speed??1);
  const offset=curve.offsetFrames??0,target=sourceDistance(curve.points,offset)+sourceFrame-base;
  const [a,b]=segmentAt(curve.points,target,'sourceFrame');
  return a.frame+(target-a.sourceFrame)/slope(a,b)-offset;
}
export function timeKeys(clip){
  if(!clip.timeMap)return [{frame:0,sourceFrame:0},{frame:clip.duration,sourceFrame:clip.duration*(clip.speed??1)}];
  const offset=clip.timeMap.offsetFrames??0,base=clip.sourceIn??0;
  const frames=[0,...clip.timeMap.points.map(p=>p.frame-offset).filter(f=>f>0&&f<clip.duration),clip.duration];
  return frames.map(frame=>({frame,sourceFrame:clean(sourceAt(clip,frame)-base)}));
}
export function canRemap(clip,asset){
  if(!clip||clip.soundBinding)return false;
  if(clip.track==='video')return asset?.kind==='video';
  return ['music','narration'].includes(clip.track)&&!!asset?.hasAudio&&asset.kind!=='image';
}
export function validateTimeMap(clip,asset,fps){
  if(clip.timeMap==null)return;
  const {points,offsetFrames=0}=clip.timeMap;
  check(Object.keys(clip.timeMap).every(k=>['points','offsetFrames','ramp','rampOffset'].includes(k))&&canRemap(clip,asset)&&!clip.sampleWindow,'时间曲线适用于录像或声音，使用独立的原片采样时钟。');
  check(Array.isArray(points)&&points.length>=2&&points.length<=256,'曲线保存的源区间无效或超出 256 个历史锚点。');
  check(points.filter(p=>p?.frame>offsetFrames&&p.frame<offsetFrames+clip.duration).length<=62,'可见曲线最多有 64 个锚点。');
  for(const [i,p] of points.entries()){
    check(p&&Object.keys(p).every(k=>['frame','sourceFrame'].includes(k))&&Number.isSafeInteger(p.frame)&&p.frame>=0&&p.frame<=fps*86400&&Number.isFinite(p.sourceFrame)&&p.sourceFrame>=0,
      '曲线横轴是整数工程帧，纵轴是非负原片帧。');
    if(!i){check(p.frame===0&&p.sourceFrame===0,'时间曲线须从零点开始。');continue;}
    const rate=slope(points[i-1],p);
    check(p.frame>points[i-1].frame&&rate>=.125-epsilon&&rate<=8+epsilon,'曲线锚点须依次向前，每段速度为 0.125–8 倍。');
  }
  check(Number.isSafeInteger(offsetFrames)&&offsetFrames>=0&&offsetFrames+clip.duration<=points.at(-1).frame,'片段超出时间曲线的可见区间。');
  if(clip.timeMap.ramp!==undefined){
    const {ramp,rampOffset=offsetFrames}=clip.timeMap;
    const length=Array.isArray(ramp)?ramp.at(-1)?.frame:0;
    check(Number.isSafeInteger(rampOffset)&&rampOffset>=0&&rampOffset<=offsetFrames&&Number.isSafeInteger(length)&&
      rampOffset+length>=offsetFrames+clip.duration&&rampOffset+length<=points.at(-1).frame,'变速手柄时钟越界。');
    const active=points.filter(pt=>pt.frame>=rampOffset&&pt.frame<=rampOffset+length);
    const span=active.length?active.at(-1).sourceFrame-active[0].sourceFrame:0;
    const projected=compileRamp(ramp,length,span);
    check(projected.length===active.length&&projected.every((pt,i)=>pt.frame+rampOffset===active[i].frame&&
      Math.abs(pt.sourceFrame+active[0].sourceFrame-active[i].sourceFrame)<epsilon*Math.max(1,span)),'变速手柄与实际采样时钟不一致。');
  }else check(clip.timeMap.rampOffset===undefined,'变速手柄缺失。');
  const available=Math.ceil(asset.duration*fps)+1;
  const start=(clip.sourceIn??0)-sourceDistance(points,offsetFrames);
  check(start>=-epsilon&&start+points.at(-1).sourceFrame<=available+epsilon,'曲线超出原片的可用窗口。');
  check(Math.abs(sourceAt(clip,clip.duration)-sourceAt(clip,0)-clip.duration*(clip.speed??1))<epsilon*Math.max(1,clip.duration),
    '曲线的首尾与片段原片窗口不一致，请通过时间曲线操作重设。');
}
export function setTimeMap(clip,points){
  const span=sourceAt(clip,clip.duration)-(clip.sourceIn??0);
  if(points==null){
    const runs=curveRuns(clip),clock=runs.length===1?runs[0].sampleWindow:null;
    return {timeMap:null,sampleWindow:clock&&(clock.offsetFrames||clock.durationFrames!==clip.duration)?clock:null,speed:span/clip.duration};
  }
  check(Array.isArray(points)&&points.length>=2&&points.length<=64&&points.every(p=>p&&typeof p==='object')&&points.at(-1)?.frame===clip.duration&&Math.abs(points.at(-1).sourceFrame-span)<epsilon*Math.max(1,span),
    '时间曲线须保留片段时长和原片首尾。');
  const old=clip.timeMap??(clip.sampleWindow&&{offsetFrames:clip.sampleWindow.offsetFrames,
    points:[{frame:0,sourceFrame:0},{frame:clip.sampleWindow.durationFrames,sourceFrame:clip.sampleWindow.durationFrames*(clip.speed??1)}]});
  const offset=old?.offsetFrames??0,end=offset+clip.duration;
  const distance=old?sourceDistance(old.points,offset):0;
  const visible=points.map(p=>({frame:p.frame+offset,sourceFrame:p.sourceFrame+distance}));
  // Preserve trimmed handles, including the exact source picture/audio sampling phase
  // before the visible window. A later extension can recover those original key points.
  const full=old?[...old.points.filter(p=>p.frame<offset),...visible,...old.points.filter(p=>p.frame>end)]:visible;
  return {timeMap:{points:full,...(offset&&{offsetFrames:offset})},speed:span/clip.duration,sampleWindow:null};
}
export function curveEdit(clip,ramp){
  const span=sourceAt(clip,clip.duration)-(clip.sourceIn??0);
  const change=setTimeMap(clip,compileRamp(ramp,clip.duration,span));
  change.timeMap.ramp=structuredClone(ramp);
  return change;
}
export function editableRamp(c){
  const {ramp,offsetFrames=0,rampOffset=offsetFrames}=c.timeMap;
  const first=offsetFrames-rampOffset;
  if(!first&&ramp.at(-1).frame===c.duration)return structuredClone(ramp);
  return cutKnots(ramp,first,c.duration,t=>sourceAt(c,t)-(c.sourceIn||0));
}
export function timeSection(clip,from,to){
  const curve=clip.timeMap,oldOffset=curve.offsetFrames??0;
  const first=oldOffset+from,last=oldOffset+to;
  let points=curve.points,offsetFrames=first;
  if(first<0){
    const head=sourceDistance(points,first);
    points=[{frame:0,sourceFrame:0},...points.map(p=>({frame:p.frame-first,sourceFrame:p.sourceFrame-head}))];
    // The extrapolated lead has the same slope as the former first segment.
    points.splice(1,1);
    offsetFrames=0;
  }
  const lastFrame=offsetFrames+to-from;
  if(lastFrame>points.at(-1).frame)points=[...points.slice(0,-1),{frame:lastFrame,sourceFrame:sourceDistance(points,lastFrame)}];
  // Retain the original editable handles. Cutting changes only the
  // visible portion of the sampled clock, never its audible phase.
  const {ramp,rampOffset=oldOffset}=curve;
  const control=ramp&&first>=rampOffset&&last<=rampOffset+ramp.at(-1).frame?{ramp,rampOffset}:{};
  return {sourceIn:clean(sourceAt(clip,from)),speed:(sourceDistance(curve.points,last)-sourceDistance(curve.points,first))/(to-from),
    timeMap:{points,...(offsetFrames&&{offsetFrames}),...control},sampleWindow:null};
}

// Each visible strip retains its whole authored segment as the fps/atempo decoding anchor.
export function curveRuns(clip){
  const curve=clip.timeMap;
  if(!curve)return [clip];
  const offset=curve.offsetFrames??0,base=clip.start-offset,source=(clip.sourceIn??0)-sourceDistance(curve.points,offset);
  const points=[];
  for(const p of curve.points){
    const a=points.at(-2),b=points.at(-1);
    // A collinear editable marker changes no timing; restarting fps/atempo there
    // would alter fractional-rate pictures and make an audible seam.
    if(a){
      const expected=a.sourceFrame+(p.sourceFrame-a.sourceFrame)*(b.frame-a.frame)/(p.frame-a.frame);
      if(Math.abs(expected-b.sourceFrame)<=Number.EPSILON*8*Math.max(1,p.sourceFrame))points.pop();
    }
    points.push(p);
  }
  const runs=[];
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],start=Math.max(clip.start,base+a.frame),end=Math.min(clip.start+clip.duration,base+b.frame);
    if(end<=start)continue;
    const skip=start-base-a.frame,speed=slope(a,b);
    runs.push({...clip,timeMap:null,start,duration:end-start,speed,sourceIn:clean(source+a.sourceFrame+skip*speed),
      sampleWindow:{offsetFrames:skip,durationFrames:b.frame-a.frame}});
  }
  return runs;
}
import {checkPath} from './mask-path.js';
export const defaultMask={shape:'ellipse',x:.5,y:.5,width:.6,height:.65,feather:0,invert:false};
export const maskOperations={add:'相加',subtract:'相减',intersect:'交集',exclude:'排除'};
export function maskLayers(mask){
  if(!mask)return [];
  const {layers,...first}=mask;
  return [first,...(layers||[])];
}
export function combineMasks(items){
  if(!items.length)return null;
  const [{op,...first},...layers]=items;
  return layers.length?{...first,layers}:first;
}
export function validateMask(mask){
  if(mask==null)return;
  check(typeof mask==='object'&&(!Object.hasOwn(mask,'layers')||Array.isArray(mask.layers)&&mask.layers.length<=7),'最多可使用八层蒙版。');
  const fraction=v=>Number.isFinite(v)&&v>=0&&v<=1;
  for(const [i,m] of maskLayers(mask).entries()){
    check(m&&typeof m==='object'&&Object.keys(m).every(k=>['shape','x','y','width','height','feather','invert','angle','points','op','path','pathOffset','smooth'].includes(k))&&
      ['ellipse','rectangle','polygon'].includes(m.shape)&&[m.x,m.y].every(fraction)&&
      [m.width,m.height].every(n=>Number.isFinite(n)&&n>0&&n<=2)&&Number.isFinite(m.feather??0)&&(m.feather??0)>=0&&(m.feather??0)<=.5&&
      (m.invert==null||typeof m.invert==='boolean')&&Number.isFinite(m.angle??0)&&Math.abs(m.angle??0)<=360&&
      (i?Object.hasOwn(maskOperations,m.op):m.op===undefined),'蒙版需要有效形状、中心、宽高及 0–0.5 的羽化比例。');
    if(m.shape==='polygon'){
      check(Array.isArray(m.points)&&m.points.length>=3&&m.points.length<=32&&
        m.points.every(x=>Array.isArray(x)&&x.length===2&&x.every(fraction)),'钢笔蒙版需要 3–32 个有效顶点。');
      const area=m.points.reduce((sum,[x,y],i)=>{
        const [xx,yy]=m.points[(i+1)%m.points.length];return sum+x*yy-y*xx;
      },0);
      check(Math.abs(area)>1e-6,'蒙版顶点不能都在同一直线上。');
    }else check(m.points===undefined,'矩形及椭圆蒙版不能包含钢笔顶点。');
    checkPath(m);
  }
}

export const defaultFocus={x:.5,y:.5,zoom:1};
export function focusKeys(clip){
  const f=clip.framing,last=clip.duration-1,from=f?.from??defaultFocus,to=f?.to??from;
  return [{frame:0,...from},...(f?.keys??[]),...(last>0?[{frame:last,...to}]:[])];
}
export function blendKeys(keys,frame){
  const next=keys.findIndex(k=>k.frame>=frame);
  if(next<0)return {...keys.at(-1),frame};
  if(next===0||keys[next].frame===frame)return {...keys[next],frame};
  const a=keys[next-1],b=keys[next],f=(frame-a.frame)/(b.frame-a.frame),out={frame};
  for(const key of Object.keys(a))if(key!=='frame')out[key]=a[key]+(b[key]-a[key])*f;
  return out;
}
export function framingFor(keys,duration){
  const coords=p=>({x:p.x,y:p.y,zoom:p.zoom});
  return {from:coords(keys[0]),to:coords(keys.at(-1)),keys:keys.filter(k=>k.frame>0&&k.frame<duration-1).map(k=>({frame:k.frame,...coords(k)}))};
}
export function remapFocus(clip,from,to){
  const keys=focusKeys(clip),at=f=>({...blendKeys(keys,f),frame:f-from});
  return framingFor([at(from),...keys.filter(k=>k.frame>from&&k.frame<to-1).map(k=>({...k,frame:k.frame-from})),at(to-1)],to-from);
}

const value = (n, previous) => Number.isFinite(n) ? n : previous;
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

export function graphicKeys(clip) {
  let current = {
    frame: 0, x: value(clip.geometry?.x, .5),
    y: value(clip.geometry?.y, clip.track === 'caption' ? .86 : .28),
    scale: 1, opacity: 1, rotation: 0,
  };
  const points = new Map([[0, current]]);
  for (const key of [...(clip.keyframes ?? [])].sort((a, b) => a.frame - b.frame)) {
    if (!Number.isInteger(key.frame) || key.frame < 0 || key.frame > clip.duration) continue;
    current = {
      frame: key.frame, x: value(key.x, current.x), y: value(key.y, current.y),
      scale: clamp(value(key.scale, current.scale), .01, 10), opacity: clamp(value(key.opacity, current.opacity), 0, 1),
      rotation: value(key.rotation, current.rotation),
    };
    points.set(key.frame, current);
  }
  if (!points.has(clip.duration)) points.set(clip.duration, { ...current, frame: clip.duration });
  return [...points.values()];
}


// Integrate a cosine-shaped speed profile over each integer frame interval.
// Editing and rendering use the resulting points, with no hidden second clock.
export const rampNames={accelerate:'缓起',brake:'缓停',impact:'慢动作落点',burst:'中段冲刺',waves:'双峰'};
export function speedRamp(clip,name,fps,strength=.84){
  check(Object.hasOwn(rampNames,name)&&Number.isFinite(strength)&&strength>0&&strength<=1,'请选择变速曲线。');
  const length=clip.duration,span=sourceAt(clip,length)-sourceAt(clip,0),rate=span/length;
  const cycles={accelerate:1,brake:1,impact:2,burst:2,waves:4}[name];
  const amount=Math.min(rate-.125,8-rate,strength*rate)*(['accelerate','burst','waves'].includes(name)?-1:1);
  const pieces=Math.min(length,16,Math.max(cycles*2+1,Math.round(length*5/fps)));
  check(pieces>cycles,'片段太短，无法形成所选曲线。');
  check(Math.abs(amount)>epsilon&&rate>.125&&rate<8,'原片窗口已到速度边界，请先更改片段速度。');
  const omega=Math.PI*cycles/length;
  return Array.from({length:pieces+1},(_,i)=>{
    const frame=Math.round(length*i/pieces);
    return {frame,sourceFrame:i===pieces?span:rate*frame+amount*Math.sin(frame*omega)/omega};
  });
}

export const animationNames={fade:'渐显渐隐',lift:'向上浮现',bounce:'弹性放大',swipe:'横向移入',pulse:'中段强调'};
export function graphicAnimation(clip,name,fps){
  check(['caption','graphic'].includes(clip.track)&&!clip.motion&&Object.hasOwn(animationNames,name),'请选择普通文字或图形图层。');
  const end=clip.duration-1;
  check(end>=5,'动画至少需要 6 帧。');
  const base=graphicKeys({...clip,keyframes:[]})[0];
  const span=Math.min(Math.floor(end/2),Math.max(3,Math.round(fps*.34))),mid=Math.round(end/2);
  const keys=new Map(),put=(frame,patch={})=>keys.set(frame,{...base,...patch,frame});
  put(0);put(end);put(end+1);
  if(name==='pulse'){
    put(mid-span);put(mid,{scale:1.16});put(mid+span);
  }else{
    const start={fade:{},lift:{y:Math.min(1,base.y+.08)},swipe:{x:Math.max(0,base.x-.18)},bounce:{scale:.56}}[name];
    put(0,{opacity:0,...start});
    if(name==='bounce')put(Math.round(span*.56),{scale:1.12});
    if(name==='swipe')put(Math.round(span*.6),{x:Math.max(0,base.x-.03),opacity:.92});
    put(span);put(end-span);put(end,{opacity:0});put(end+1,{opacity:0});
  }
  return [...keys.values()].sort((a,b)=>a.frame-b.frame);
}
