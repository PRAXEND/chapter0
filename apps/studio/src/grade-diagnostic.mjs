import {outputView} from '../www/tracks.js';
import {compositionOrder,viewportRect} from './viewport.mjs';
import {portraitLayout} from './presentation.mjs';

// Work on a detached, resolved picture. Sample where the secondary LUT
// receives its input, before opacity, subsequent adjustments and titling.
export function gradeDiagnostic(project,id,frame,mode){
  if(!['sample','mask'].includes(mode))throw Error('无效的取色模式。');
  const p=outputView(project);
  const active=p.timeline.clips.filter(c=>!c.hidden&&c.enabled!==false&&frame>=c.start&&frame<c.start+c.duration);
  const c=active.find(k=>k.id===id);
  if(!c||!c.adjustment&&c.track!=='video')throw Error('请在可见画面上取色。');
  const a=c.pictureAdjust||{},pictureAdjust={};
  const basic=['brightness','contrast','saturation','temperature','hue'];
  const transform=['left','top','right','bottom','rotate','mirrorX','mirrorY','perspective'];
  for(const key of [...basic,...transform])if(a[key]!=null)pictureAdjust[key]=a[key];
  if(mode==='mask'){
    if(!a.look?.qualifier)throw Error('请先在画面上取色或设置选区。');
    pictureAdjust.look={qualifier:a.look.qualifier,previewMatte:true};
  }
  const target={...c,pictureAdjust};
  for(const k of ['mask','envelope','transition','pictureEffects'])delete target[k];
  const profile={...p.profile,height:portraitLayout(p)?.contentHeight||p.profile.height};
  let clips;
  if(c.adjustment){
    const below=compositionOrder(active.filter(k=>k.adjustment));
    const previous=new Set(below.slice(0,below.indexOf(c)).map(k=>k.id));
    const input=active.filter(k=>k.track==='video'||previous.has(k.id));
    if(!input.some(k=>k.track==='video'))throw Error('当前取样帧没有底层画面。');
    clips=[...input,target];
  }else{
    const {width,height}=viewportRect(c.viewport,profile);
    // Keep viewport and pixel aspect correction at the same input resolution.
    const scale=Math.min(Math.ceil(16/Math.min(width,height)),Math.floor(8192/Math.max(width,height)));
    profile.width=Math.max(16,width*scale);profile.height=Math.max(16,height*scale);
    if(target.viewport)target.viewport={x:0,y:0,width:1,height:1};
    clips=[target];
  }
  return {...p,style:null,profile,timeline:{...p.timeline,clips}};
}
