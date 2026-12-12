import {activeClips} from './tracks.js';
import {contentStage} from './motion-clock.js';

// Normalized stage coordinates use a top-left origin. Snap adjoining boundaries
// together on the output's 4:2:0 chroma grid so two halves never leave a seam.
export function viewportRect(viewport, profile) {
  if (viewport == null) return { x: 0, y: 0, width: profile.width, height: profile.height };
  const { x, y, width, height } = viewport;
  if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0 ||
      x + width > 1 + Number.EPSILON || y + height > 1 + Number.EPSILON)
    throw Error('分屏窗口需要画布内的归一化左上角和正数宽高。');
  const edge = (position, size) => 2 * Math.round(position * size / 2);
  const left = edge(x, profile.width), top = edge(y, profile.height);
  const w = edge(x + width, profile.width) - left, h = edge(y + height, profile.height) - top;
  if (w < 2 || h < 2) throw Error('分屏窗口在当前画幅中至少需要 2×2 个像素。');
  return { x: left, y: top, width: w, height: h };
}

export const full = {x:0,y:0,width:1,height:1};
export function normalizedViewport(viewport, profile) {
  if (!profile || !viewport) return viewport || full;
  const r = viewportRect(viewport, profile);
  return {x:r.x/profile.width,y:r.y/profile.height,width:r.width/profile.width,height:r.height/profile.height};
}

// Splitting should not raise a previously obscured shot above a later inset.
// The offset lets a subsequent intentional move still change its stacking time.
export function compositionOrder(items, getClip=item=>item) {
  const index=new Map(items.map((item,i)=>[getClip(item).id,i]));
  const key=c=>c.start-(c.stackOrigin?.offsetFrames||0);
  return [...items].sort((a,b)=>{
    const ca=getClip(a), cb=getClip(b), time=key(ca)-key(cb);
    const lane=(ca.laneOrder||0)-(cb.laneOrder||0);
    if(lane)return lane;
    const layer=(ca.layer??0)-(cb.layer??0);
    if(layer)return layer;
    if(time) return time;
    const idA=ca.stackOrigin?.id||ca.id, idB=cb.stackOrigin?.id||cb.id;
    if(index.has(idA)&&index.has(idB))return index.get(idA)-index.get(idB);
    return String(idA).localeCompare(String(idB));
  });
}

export const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
export function canvasLayers(p,frame){
  if(!Number.isSafeInteger(frame)||frame<0||frame>=86400*p.profile.fps)throw Error('请选择画面内的帧。');
  const rows=activeClips(p).filter(c=>c.track==='video'&&!c.hidden&&c.enabled!==false&&c.start<=frame&&frame<c.start+c.duration);
  if(!rows.length)throw Error('这一帧没有可见画面。');
  return compositionOrder(rows).reverse();
}
export function canvasChanges(p,frame,windows){
  const active=new Map(canvasLayers(p,frame).map(c=>[c.id,c])),stage=contentStage(p.profile,p.style);
  if(!Array.isArray(windows)||windows.length>128||new Set(windows.map(n=>n?.id)).size!==windows.length)
    throw Error('请检查分屏图层数量或重复的镜头。');
  return windows.map(({id,viewport,fit})=>{
    const c=active.get(id);
    if(!c||c.locked)throw Error('请先确认该镜头在当前帧可见且已解锁。');
    if(!['contain','cover'].includes(fit)||!viewport)throw Error('请设置有效的窗口和适配方式。');
    const {x,y,width,height}=viewport;
    viewportRect(viewport,stage);
    const fullScreen=x===0&&y===0&&width===1&&height===1;
    return {op:'update',id,changes:{viewport:fullScreen?null:{x,y,width,height},...(!c.framing&&{fit})}};
  });
}
export function overlapBounds(layers){
  const start=Math.max(...layers.map(c=>c.start)),end=Math.min(...layers.map(c=>c.start+c.duration));
  return {start,end,partial:layers.some(c=>c.start!==start||c.start+c.duration!==end)};
}

// Restrict layout to the common visible interval. Split from the tail so
// earlier cuts keep the original ID. Standard clip edits preserve source,
// transition, group membership and the underlying gain/time envelopes.
export function applyCanvas(p,frame,windows,overlapOnly=true){
  const edits=canvasChanges(p,frame,windows);
  if(!overlapOnly)return edits;
  const layers=canvasLayers(p,frame),{start,end,partial}=overlapBounds(layers);
  if(!partial)return edits;
  const plan=[];
  for(const edit of edits){
    const c=layers.find(c=>c.id===edit.id);
    if(c.start<start||c.start+c.duration>end){
      if(p.timeline.clips.some(k=>k.soundBinding?.ownerId===c.id))
        throw Error('镜头带有绑定音效。请改用整段构图，或先将音效分离。');
      if(c.start+c.duration>end)plan.push({op:'split',id:c.id,newId:crypto.randomUUID(),atFrame:end});
      if(c.start<start){
        const mid=crypto.randomUUID();
        plan.push({op:'split',id:c.id,newId:mid,atFrame:start});
        edit.id=mid;
      }
    }
    plan.push(edit);
  }
  return plan;
}
const half=(x,y,width,height)=>({x,y,width,height});
export const positions={
  full:['全屏',full],left:['左半',half(0,0,.5,1)],right:['右半',half(.5,0,.5,1)],
  top:['上半',half(0,0,1,.5)],bottom:['下半',half(0,.5,1,.5)],
  topLeft:['左上',half(.04,.05,.32,.32)],topRight:['右上',half(.64,.05,.32,.32)],
  bottomLeft:['左下',half(.04,.63,.32,.32)],bottomRight:['右下',half(.64,.63,.32,.32)],
};
export function tiling(kind,n){
  if(n<2||n>9||!Number.isInteger(n))throw Error('自动分屏适用于 2 到 9 个同时出现的镜头。');
  if(kind==='inset'){
    if(n>5)throw Error('画中画最多有 4 个小窗。');
    return [...['topRight','bottomRight','topLeft','bottomLeft'].slice(0,n-1).map(key=>({...positions[key][1]})),{...full}];
  }
  if(!['stack','wall','columns'].includes(kind))throw Error('未知分屏方式。');
  const cols=kind==='columns'?n:kind==='stack'?1:Math.ceil(Math.sqrt(n));
  const rows=Math.ceil(n/cols);
  return Array.from({length:n},(_,i)=>{
    const col=i%cols,row=Math.floor(i/cols),size=Math.min(cols,n-cols*row);
    return half(col/size,row/rows,1/size,1/rows);
  });
}
// Calculate on the unchanged drag origin. Snap thresholds stay the same on
// different screen and project resolutions. Shift temporarily toggles aspect.
export function resizeWindow(r,handle,dx,dy,{ratio=false,grid=0,minX=.01,minY=.01,other=[]}={}){
  const {x,y,width:w,height:h}=r;
  const guide=(t,axis,limit)=>{
    let best=limit,target=t;
    const side=axis==='x'?'width':'height';
    for(const n of [0,1,.5,1/3,2/3,...other.flatMap(o=>[o[axis],o[axis]+o[side]])]){
      const d=Math.abs(n-t);
      if(d<best){best=d;target=n;}
    }
    return target;
  };
  const shift=(n,size,d,axis)=>{
    let gap=grid,offset=0;
    for(const v of [n,n+size/2,n+size]){
      const value=v+d,snap=guide(value,axis,grid),diff=snap-value;
      if(!diff&&grid>0&&[0,1,.5,1/3,2/3].includes(value))return clamp(n+d,0,1-size);
      if(diff&&Math.abs(diff)<gap){gap=Math.abs(diff);offset=diff;}
    }
    return clamp(n+d+offset,0,1-size);
  };
  if(handle==='move')return {...r,x:shift(x,w,dx,'x'),y:shift(y,h,dy,'y')};
  const l=handle.includes('w'),u=handle.includes('n'),horizontal=l||handle.includes('e'),vertical=u||handle.includes('s');
  const cx=l?x+w:horizontal?x:x+w/2,cy=u?y+h:vertical?y:y+h/2;
  const maxW=horizontal?(l?cx:1-cx):Math.min(cx,1-cx)*2;
  const maxH=vertical?(u?cy:1-cy):Math.min(cy,1-cy)*2;
  let width=horizontal?clamp((guide((l?x:x+w)+dx,'x',grid)-cx)*(l?-1:1),minX,maxW):w;
  let height=vertical?clamp((guide((u?y:y+h)+dy,'y',grid)-cy)*(u?-1:1),minY,maxH):h;
  if(ratio){
    const f=!vertical||horizontal&&Math.abs(width/w-1)>Math.abs(height/h-1)?width/w:height/h;
    const scale=clamp(f,Math.max(minX/w,minY/h),Math.min(maxW/w,maxH/h));
    width=w*scale;height=h*scale;
  }
  width=Math.min(1,width);height=Math.min(1,height);
  return half(clamp(cx-(horizontal?(l?width:0):width/2),0,1-width),
    clamp(cy-(vertical?(u?height:0):height/2),0,1-height),width,height);
}
