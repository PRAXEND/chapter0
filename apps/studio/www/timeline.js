import {channels,localKeys,editEnvelope,moveAnchor} from './envelopes.js';
import {creativePanel} from './kit-lab.js';
import {libraryRoom,presetRoom} from './library-room.js';
import {copyAttributes} from './library-tools.js';
import {planeEditor} from './plane-editor.js';
import {followPanel} from './follow-panel.js';
import {musicPanel} from './music-panel.js';
import {rhythmRoom} from './rhythm-room.js';
import {cameraRoom} from './camera-room.js';
import {captionRoom} from './caption-room.js';
import {effectTarget,effectMime} from './effect-gallery.js';
import {layerPlan,layerRange} from './effect-plans.js';
import {colorRoom} from './color-room.js';
import {mixConsole} from './mix-console.js';
import {lensEditor} from './lens-editor.js';
import {maskEditor} from './mask-editor.js';
import {envelopeEditor} from './envelope-editor.js';
import {pairedAt} from './paired-cut.js';
import {precisionEditor,transitions} from './precision.js';
import {displayOptions} from './workspace.js';
import {speedRoom} from './speed-room.js';
import {canvasRoom} from './canvas-room.js';
import {graphicRoom} from './graphic-room.js';
import {activePair,lanesOf,laneOf,groupsOf,activeClips,isLocked,targetLane,linkedIds,groupSelection,timelineRows,dropLane} from './tracks.js';
import {movableLayer,parentPlan,instancePlan,cloneLayers} from './layer-links.js';
import {laneHead,laneEditor,markerEditor,groupEditor,sheet} from './track-panel.js';
import {icon,assetMime,editRange,wavePainter} from './desk.js';
import {sourceAt,localAtSource} from './clip-automation.js';
// Project frames are the only timeline unit. Pixel geometry is local to the current gesture.
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const escape=s=>String(s??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const rail=151;
import {timecodeAt,parseTimecode as readClock} from './frame-clock.js';
export const timecode=(frame,fps)=>timecodeAt(Math.round(frame),fps);
export function parseTimecode(text,fps) {
  const value=text.trim();
  return /^\d+$/.test(value)?Number(value):readClock(value,fps);
}
export function snapPosition(position, offsets, targets, threshold, min, max, held=null) {
  if(held?.guide!=null&&targets.includes(held.guide)&&held.value>=min&&held.value<=max&&Math.abs(position-held.value)<=threshold*1.4)return held;
  let value=clamp(Math.round(position),min,max),guide=null,distance=Infinity;
  for(const offset of offsets)for(const target of targets){
    const next=target-offset,delta=Math.abs(next-position);
    if(next>=min&&next<=max&&delta<=threshold&&delta<distance){value=next;guide=target;distance=delta;}
  }
  return {value,guide};
}
export function trackRows(clips) {
  const ends=[],rows=new Map();
  for(const clip of [...clips].sort((a,b)=>a.start-b.start||b.duration-a.duration)){
    let lane=ends.findIndex(end=>end<=clip.start);
    if(lane<0)lane=ends.length;
    ends[lane]=clip.start+clip.duration;rows.set(clip.id,lane);
  }
  return {rows,count:Math.max(1,ends.length)};
}
const control=(id,name,sign,extra='')=>'<button type="button" data-tl="'+id+'" title="'+name+'" aria-label="'+name+'" '+extra+'>'+icon(id)+(icon(id)?'<span class="tool-title">'+sign+'</span>':sign)+'</button>';
export function timelineView({record,root,p,view,title,seek,select,commit,action,player,report,history,rangeChanged}) {
  const fps=p.profile.fps,clips=p.timeline.clips,byId=new Map(clips.map(c=>[c.id,c])),assets=new Map(p.assets.map(a=>[a.id,a]));
  const lanes=lanesOf(p),density=displayOptions().density;
  const locked=c=>isLocked(p,c),outputs=new Map(activeClips(p).map(c=>[c.id,c]));
  const {display,linked,members}=timelineRows(p,view.isolated);
  const rows=new Map(lanes.map(l=>[l.id,[]]));
  for(const c of display.values())rows.get(laneOf(c)).push(c);
  root.style.setProperty('--tl-rail',rail+'px');
  const end=[...outputs.values()].filter(c=>!c.hidden&&c.enabled!==false).reduce((n,c)=>Math.max(n,c.start+c.duration),0);
  // Keep hidden clips selectable even when the playable picture ends earlier.
  const extent=clips.reduce((n,c)=>Math.max(n,c.start+c.duration),Math.max(end,Math.round(fps*4)));
  const total=Math.min(Math.floor(86400*fps),extent+Math.max(Math.round(fps),Math.ceil(extent*.04)));
  let canvasEnd=total,scale=1,viewportWidth=0,gesture=null,raf=0,selected=view.selected,dead=false,playing=false;
  const playable=clips.filter(c=>!outputs.get(c.id).hidden&&c.enabled!==false);
  const cuts=[...new Set(playable.flatMap(c=>[c.start,c.start+c.duration]).filter(n=>n<end))].sort((a,b)=>a-b);
  const markers=new Map((p.timeline.markers||[]).map(m=>[m.frame,m]));
  view.markers=[...markers.keys()].sort((a,b)=>a-b);
  if(view.outFrame>=end||view.inFrame>=end){delete view.inFrame;delete view.outFrame;view.loop=false;}
  const marks=()=>view.markers.filter(n=>n<end);
  const limits=()=>[view.inFrame??0,view.outFrame??Math.max(0,end-1)];
  let ids=new Set((view.ids||[]).filter(id=>byId.has(id)));
  if(!ids.has(selected))ids=new Set(selected&&byId.has(selected)?[selected]:[]);
  const expand=keys=>linkedIds(p,keys,view.isolated);
  const selectedClips=()=>[...ids].map(id=>byId.get(id));
  const events=new AbortController(), listen=(node,type,fn,options={})=>node.addEventListener(type,fn,{...options,signal:events.signal});
  const guard=fn=>(...args)=>Promise.resolve().then(()=>fn(...args)).catch(report);
  const context={p,view,commit,select,signal:events.signal};
  const canAnimate=c=>!!(c&&!locked(c)&&!c.folded&&!c.motion&&!c.soundBinding&&(c.adjustment&&c.mask||c.track==='video'||assets.get(c.assetId)?.hasAudio));
  function seamHandle(c){
    const link=c.cutPair;
    if(!link||c.folded||!activePair(byId.get(link.left),c))return '';
    const title=link.kind==='transition'?transitions[c.transition.type]:'声音交叉淡化';
    return '<span class="tl-seam" data-seam="'+link.kind+'" title="编辑'+escape(title)+' · '+(link.pre+link.post)+' 帧">'+
      '<svg viewBox="0 0 18 12" aria-hidden="true"><path d="M1 1L17 11H1ZM17 1L1 11V1Z"/></svg></span>';
  }
  function keypoints(c){
    if(!c.envelope||!canAnimate(c))return '';
    const chosen=view.channel?.[c.id];
    const key=chosen&&c.envelope[chosen]?chosen:Object.keys(channels).find(k=>c.envelope[k]);
    if(!key)return '';
    return localKeys(c,key).map((k,i)=>k.frame<0||k.frame>=c.duration?'':`<span class="tl-anchor" data-key="${key}" data-index="${i}"
      title="${channels[key][0]} ${k.value} ${channels[key][4]} · 拖动位置，双击编辑" style="left:${(k.frame+.5)/c.duration*100}%"></span>`).join('');
  }
  const format=n=>timecode(n,fps);
  root.innerHTML='<div class="timeline-header"><div class="tl-heading"><h2>时间线</h2><small>v'+p.revision+'</small><span class="tl-count" hidden></span></div><div class="tl-transport">'+
    control('cutBack','上一剪点（↑）','')+control('step-back','上一帧（←）','❮')+control('play','播放 / 暂停（空格）','▶')+control('step-next','下一帧（→）','❯')+control('cutNext','下一剪点（↓）','')+
    '<input class="tl-time" aria-label="定位到时间码或帧号" title="输入帧号或 时:分:秒:帧，回车定位" spellcheck="false"><span class="tl-duration"> / '+timecode(end,fps)+'</span></div><div class="tl-range">'+
    control('marker','添加或移除工程标记（M），右键编辑，按 [ 或 ] 跳转','标记')+
    control('markIn','设置循环入点（I）','入点')+control('markOut','设置循环出点（O，含此帧）','出点')+
    control('loop','循环播放所标区间（Shift L）','循环')+control('clearRange','清除入出点（Option X）','清除')+'</div></div>'+
    '<div class="tl-tools"><div>'+control('undo','撤销（⌘Z）','','disabled')+control('redo','重做（⇧⌘Z）','','disabled')+'<i></i>'+
    control('split','分割所选片段（S），支持多选','分割')+control('splitAll','分割穿过播放头的所有可剪片段（⇧S）','全部分割')+control('remove','删除所选片段','删除')+control('ripple','同轨波纹删除（⇧删除）','波纹删除')+
    control('copy','复制片段（⌘C）','复制')+control('paste','粘贴到播放头（⌘V）','粘贴')+control('detach','将所选画面的原声分离到旁白轨','分离音频')+control('keyframes','音量、透明度、位移和旋转关键帧（Shift K）','关键帧')+control('precision','精剪 · 滚动、滑移、滑动与双镜头转场','精剪 ▾')+control('link','关联所选片段（⌘G），解除关联（⇧⌘G）','关联')+control('compound','创建复合片段或展开、折叠选中组（⌥G）','复合')+control('rangeEdit','对入出点内的所有轨道进行操作','全轨区间 ▾','hidden')+'</div><div>'+
    control('snap','吸附片段边缘与播放头（N，按住 Option 暂停吸附）','吸附','aria-pressed="'+view.snap+'"')+'<i></i>'+
    control('out','缩小','−')+control('fit','缩放至全片','全片')+control('in','放大','＋')+'</div></div>'+
    '<div class="tl-scroll" tabindex="0" aria-label="剪辑时间线"><div class="tl-sheet"><div class="tl-row tl-scale"><span class="tl-label tl-label-tools"><button type="button" data-track-op="add" title="新建轨道">'+icon('plus')+'轨道</button><button type="button" data-track-op="markers" title="标记列表">'+icon('marker')+'标记</button></span><div class="tl-ruler" tabindex="0" role="slider" aria-label="播放头" aria-valuemin="0" aria-valuemax="'+Math.max(0,end-1)+'"></div></div>'+
    lanes.map(lane=>{
      const {role:track,id}=lane,choice=targetLane(p,track,view.targets?.[track]);
      const list=rows.get(id),layout=trackRows(list);
      const unit=track==='video'?45:['music','narration'].includes(track)?34:26;
      const height=density==='large'?Math.round(unit*1.6):density==='compact'?Math.max(22,Math.round(unit*.72)):unit;
      const tint=lane.color?' style="--track-fg:'+lane.color+';--track:color-mix(in srgb,'+lane.color+' 38%,#13171a)"':'';
      return '<div class="tl-row kind-'+track+'"'+tint+'>'+laneHead(lane,id===choice)+
        '<div class="tl-lane" data-track="'+track+'" data-lane="'+escape(id)+'" style="height:'+(4+height*layout.count)+'px">'+
        list.map(c=>{
          const locked=isLocked(p,c)||c.folded?.members.some(k=>isLocked(p,byId.get(k)));
          const final=outputs.get(c.id),group=linked.get(c.id);
          const label=escape(c.folded?c.folded.name+' · '+c.folded.members.length:title(c));
          return '<button type="button" class="tl-clip '+(locked?'lock ':'')+(final.muted||final.hidden||final.enabled===false?'quiet ':'')+
            (c.folded?'folded ':'')+'" '+(c.motion||c.folded?'data-component ':'')+'data-clip="'+escape(c.id)+'" title="'+label+
            '" style="top:'+(2+layout.rows.get(c.id)*height)+'px;height:'+(height-3)+'px">'+
            '<span class="tl-art"></span><span class="tl-caption">'+(locked?icon('locked'):'')+(group?icon(c.folded?'layers':'link'):'')+label+
            '</span>'+seamHandle(c)+keypoints(c)+'<span class="tl-handle left" data-edge="start" title="修剪入点"></span><span class="tl-handle right" data-edge="end" title="修剪出点"></span></button>';
        }).join('')+'</div></div>';
    }).join('')+'<div class="tl-cursor" aria-hidden="true"><i></i></div><div class="tl-guide" hidden></div></div></div>';
  const scroll=root.querySelector('.tl-scroll'),sheet=root.querySelector('.tl-sheet'),ruler=root.querySelector('.tl-ruler'),cursor=root.querySelector('.tl-cursor'),guide=root.querySelector('.tl-guide');
  const nodes=[...root.querySelectorAll('[data-clip]')],buttons=Object.fromEntries([...root.querySelectorAll('[data-tl]')].map(b=>[b.dataset.tl,b]));
  const time=root.querySelector('.tl-time'),nodeById=new Map(nodes.map(n=>[n.dataset.clip,n]));
  const crosses=c=>c.start<view.frame&&view.frame<c.start+c.duration;
  const canSplit=c=>crosses(c)&&!c.motion&&!c.soundBinding&&!locked(c);
  // A continuous pass only changes tool availability on these edges. The
  // timeline is rebuilt on a new revision, including any marker or lock edit.
  const buttonEdges=new Set([0,1,end-1]);
  for(const c of clips){buttonEdges.add(c.start+1);buttonEdges.add(c.start+c.duration);}
  for(const n of markers.keys()){buttonEdges.add(n);buttonEdges.add(n+1);}
  let previousHead;
  const pressed=(id,on)=>{
    if(buttons[id].getAttribute('aria-pressed')!==String(on))buttons[id].setAttribute('aria-pressed',String(on));
  };
  function canPasteStyle(c){
    if(!c||locked(c)||c.motion||!view.attributes)return false;
    const {kind}=view.attributes;
    if(c.adjustment||kind==='adjustment')return c.adjustment&&kind==='adjustment';
    return kind==='video'?c.track==='video':kind==='sound'?assets.get(c.assetId)?.hasAudio:
      ['caption','graphic'].includes(c.track)&&!c.shape;
  }
  function controls() {
    const c=byId.get(selected);
    const current=linked.get(selected),chosen=selectedClips(),blocked=chosen.some(locked);
    buttons.keyframes.disabled=!canAnimate(c)||!!members.get(selected);
    buttons.precision.disabled=!c||ids.size!==1||blocked||!!current||!!(c.motion||c.soundBinding);
    buttons.link.disabled=!!(blocked||!current&&ids.size<2);
    buttons.compound.disabled=!!(ids.size<2&&!current||blocked&&!current);
    pressed('link',!!current);pressed('compound',current?.kind==='compound');
    buttons.split.disabled=!c||blocked||!chosen.some(canSplit)||chosen.some(k=>crosses(k)&&!canSplit(k));
    buttons.splitAll.disabled=!playable.some(canSplit);
    buttons.detach.disabled=ids.size!==1||c?.track!=='video'||locked(c)||c.muted||!assets.get(c.assetId)?.hasAudio;
    buttons.cutBack.disabled=!end||view.frame<=0;
    buttons.cutNext.disabled=!end||view.frame>=end-1;
    for(const id of ['marker','markIn','markOut','loop'])buttons[id].disabled=!end;
    buttons.rangeEdit.hidden=view.inFrame==null||view.outFrame==null;
    buttons.clearRange.disabled=view.inFrame==null&&view.outFrame==null&&!view.loop;
    const [a,b]=limits();buttons.loop.disabled=!end||b<=a;
    pressed('loop',!!view.loop);pressed('marker',view.markers.includes(view.frame));
    pressed('markIn',view.inFrame!=null);pressed('markOut',view.outFrame!=null);
    buttons.remove.disabled=!c||blocked;
    buttons.ripple.disabled=buttons.remove.disabled||ids.size!==1;
    buttons.copy.disabled=!c;buttons.paste.disabled=!view.clipboard;
    buttons.play.disabled=!end;buttons['step-back'].disabled=!end||view.frame<=0;buttons['step-next'].disabled=!end||view.frame>=end-1;
  }
  function frame(n,follow=false) {
    view.frame=clamp(Math.round(n)||0,0,Math.max(0,end-1));
    const x=view.frame*scale,stamp=timecode(view.frame,fps);
    // The monitor already changed several controls in this frame. Reading
    // layout here used to flush the entire editor on each video callback.
    // ResizeObserver and the scroll handler own these measurements.
    const left=view.scroll||0;
    const scrollTo=follow&&playing&&!gesture&&view.zoom>1&&viewportWidth>0&&
      (x<left||x>left+viewportWidth-12);
    cursor.style.transform='translateX('+x+'px)';if(document.activeElement!==time)time.value=stamp;
    ruler.setAttribute('aria-valuenow',view.frame);ruler.setAttribute('aria-valuetext',stamp);
    if(scrollTo)scroll.scrollLeft=Math.max(0,x-40);
    const steady=playing&&follow&&Math.abs(view.frame-previousHead)===1;
    if(!steady||buttonEdges.has(Math.max(view.frame,previousHead)))controls();
    previousHead=view.frame;
  }
  listen(time,'focus',()=>{player()?.pause();time.select();});
  listen(time,'blur',()=>{time.value=timecode(view.frame,fps);});
  listen(time,'keydown',e=>{
    if(e.key==='Escape'){time.blur();return;}
    if(e.key!=='Enter')return;
    e.preventDefault();const n=parseTimecode(time.value,fps);
    if(n===null||!Number.isSafeInteger(n)||n<0||n>=Math.max(1,end)){report(Error('请输入片内帧号或有效的 时:分:秒:帧。'));return;}
    time.blur();scroll.focus({preventScroll:true});seek(n,false);frame(n);
    const x=n*scale;if(x<scroll.scrollLeft||x>scroll.scrollLeft+scroll.clientWidth-rail)scroll.scrollLeft=Math.max(0,x-32);
  });
  function choose(id,single=false) {
    if(single||!ids.has(id))ids=new Set(id&&byId.has(id)?[id]:[]);
    ids=expand(ids);selected=view.selected=id;view.ids=[...ids];
    const status=root.querySelector('.tl-count');
    status.hidden=ids.size<2;status.textContent=ids.size+' 项';
    for(const n of nodes){const active=ids.has(n.dataset.clip);n.classList.toggle('focus',active);n.setAttribute('aria-pressed',active);}
    controls();
  }
  function artwork(n,c,width) {
    const asset=assets.get(c.assetId),box=n.firstElementChild;if(!asset||c.folded)return;
    const endpoint='/api/projects/'+encodeURIComponent(p.id)+'/assets/'+encodeURIComponent(asset.id);
    if(c.track==='video'){
      const count=Math.max(1,Math.min(10,Math.ceil(width/66)));
      if(box.childElementCount===count)return;
      box.replaceChildren();
      for(let i=0;i<count;i++){
        const img=document.createElement('img');
        const ms=Math.round(sourceAt(c,(i+.5)/count*c.duration)/fps*1000);
        img.loading='lazy';img.draggable=false;img.alt='';img.src=endpoint+'/thumb?ms='+(asset.kind==='image'?0:ms);box.append(img);
      }
    }else if(asset.hasAudio&&['music','narration'].includes(c.track)){
      if(box.firstChild)return;
      const pic=document.createElement('canvas');
      pic.width=Math.min(2400,Math.max(160,Math.ceil(width*2)));pic.height=64;
      pic.className='tl-wave';box.append(pic);
      wavePainter(pic,endpoint+'/waveform',asset,fps)(c);
    }
  }
  function geometry(n,start,duration) {
    n.style.left=start*scale+'px';n.style.width=Math.max(2,duration*scale)+'px';
    n.classList.toggle('tl-tiny',duration*scale<24);
  }
  function ticks(){
    const steps=[1,2,5,10,...[1,2,5,10,15,30,60,120,300,600,1800,3600].map(v=>v*fps)].sort((a,b)=>a-b);
    const step=steps.find(v=>v*scale>=70)||3600*fps;
    ruler.replaceChildren();
    // Only visible ticks need DOM nodes, even when an hour-long edit is zoomed to frames.
    const first=Math.max(0,Math.floor(scroll.scrollLeft/(step*scale))-1)*step;
    const last=Math.min(canvasEnd,first+Math.ceil((scroll.clientWidth+step*scale*3)/scale));
    for(let n=first;n<=last;n+=step){
      const t=document.createElement('span'); t.style.left=n*scale+'px';
      t.textContent=step<fps?timecode(n,fps).slice(3):timecode(n,fps).slice(n>=3600*fps?0:3,8);
      ruler.append(t);
    }
    if(view.inFrame!=null||view.outFrame!=null){
      const [a,b]=limits(),bar=document.createElement('i');bar.className='work-area';
      bar.style.left=a*scale+'px';bar.style.width=(b-a+1)*scale+'px';bar.title=timecode(a,fps)+' – '+timecode(b,fps);
      ruler.append(bar);
    }
    for(const n of marks()){
      const flag=document.createElement('i');flag.className='tl-flag';flag.style.left=n*scale+'px';
      const marker=markers.get(n);flag.title=(marker.label||'工程标记')+' · '+format(n)+' · 右键编辑';
      if(marker.color)flag.style.backgroundColor=marker.color;flag.dataset.marker=String(n);ruler.append(flag);
    }
    ruler.style.setProperty('--tick',(step*scale/5)+'px');sheet.style.setProperty('--grid',step*scale+'px');
  }
  function layout(){
    if(dead||!scroll.clientWidth)return;
    viewportWidth=scroll.clientWidth-rail;
    scale=Math.max(1,viewportWidth-2)/total*view.zoom;
    canvasEnd=total;sheet.style.width=(rail+total*scale)+'px';ticks();
    for(const n of nodes){const c=display.get(n.dataset.clip);geometry(n,c.start,c.duration);artwork(n,c,c.duration*scale);}
    frame(view.frame);
  }
  function zoom(value,clientX){
    const anchor=clamp(Number.isFinite(clientX)?clientX-scroll.getBoundingClientRect().left-rail:
      view.frame*scale-scroll.scrollLeft,0,scroll.clientWidth-rail);
    const around=Number.isFinite(clientX)?(anchor+scroll.scrollLeft)/scale:view.frame;
    view.zoom=clamp(value,1,Math.max(16,Math.min(65536,total*18/Math.max(1,scroll.clientWidth-rail))));
    layout();scroll.scrollLeft=view.zoom===1?0:around*scale-anchor;
    view.scroll=scroll.scrollLeft;
  }
  let wheelFrame,wheelX,wheelScale,pinch;
  function zoomAround(x,v){
    wheelX=x;wheelScale=v;
    if(wheelFrame)return;
    wheelFrame=requestAnimationFrame(()=>{
      wheelFrame=0;
      if(!gesture&&!dead)zoom(wheelScale,wheelX);
      wheelScale=undefined;
    });
  }
  listen(scroll,'wheel',e=>{
    if(!e.metaKey&&!e.ctrlKey)return;
    e.preventDefault();
    if(gesture||pinch)return;
    const delta=e.deltaY*(e.deltaMode===1?14:e.deltaMode===2?120:1);
    zoomAround(e.clientX,(wheelScale??view.zoom)*Math.exp(clamp(-delta*.009,-.65,.65)));
  },{passive:false});
  listen(scroll,'gesturestart',e=>{if(!gesture){e.preventDefault();pinch={zoom:view.zoom,x:e.clientX};}});
  listen(scroll,'gesturechange',e=>{
    if(pinch&&Number.isFinite(e.scale)){e.preventDefault();zoomAround(pinch.x,pinch.zoom*e.scale);}
  });
  listen(scroll,'gestureend',()=>{pinch=null;});
  // Ignore locked groups and generated sounds as independent drag targets.
  const eligible=new Set(clips.filter(c=>!c.soundBinding&&!locked(c)&&!outputs.get(c.id).hidden&&c.enabled!==false).map(c=>c.id));
  for(const g of groupsOf(p))if(g.id!==view.isolated&&g.members.some(id=>!eligible.has(id)))for(const id of g.members)eligible.delete(id);
  function selectBatch(next){
    ids=next;
    const lead=ids.has(selected)?selected:ids.values().next().value??null;
    choose(lead);select(lead,false);
  }
  function newBox(e){
    const rect=sheet.getBoundingClientRect(),box=document.createElement('div');
    const entries=[];
    for(const node of nodes){
      const id=node.dataset.clip;
      if(!eligible.has(id))continue;
      const r=node.getBoundingClientRect();
      entries.push({id,x:r.x-rect.x,y:r.y-rect.y,right:r.right-rect.x,bottom:r.bottom-rect.y});
    }
    box.className='tl-box';box.hidden=true;sheet.append(box);
    return {entries,box,x:e.clientX-rect.left,y:e.clientY-rect.top,add:e.shiftKey||e.metaKey};
  }
  function dragBox(g,bounds){
    const overY=g.lastY<bounds.top+24?g.lastY-bounds.top-24:g.lastY>bounds.bottom-18?g.lastY-bounds.bottom+18:0;
    if(overY)scroll.scrollTop+=clamp(overY,-20,20);
    const b=g.multi,rect=sheet.getBoundingClientRect();
    const x=clamp(g.lastX-rect.left,rail,rect.width),y=clamp(g.lastY-rect.top,0,rect.height);
    const left=Math.min(b.x,x),top=Math.min(b.y,y),right=Math.max(b.x,x),bottom=Math.max(b.y,y);
    b.box.hidden=false;
    Object.assign(b.box.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'});
    const hit=new Set(b.add?ids:[]);
    for(const r of b.entries)if(r.right>left&&r.x<right&&r.y<bottom&&r.bottom>top)hit.add(r.id);
    const next=expand(hit);
    for(const node of nodes){
      const id=node.dataset.clip;
      if((b.selected||ids).has(id)!==next.has(id))node.classList.toggle('focus',next.has(id));
    }
    b.selected=next;
    if(overY&&scroll.scrollHeight>scroll.clientHeight&&!raf)raf=requestAnimationFrame(drag);
  }
  function coordinate(x){return Math.round((x-scroll.getBoundingClientRect().left-rail+scroll.scrollLeft)/scale);}
  function scrub(x,live){const n=clamp(coordinate(x),0,Math.max(0,end-1));frame(n);seek(n,live);}
  function begin(e){
    if(gesture)return;
    if(e.button===1){
      e.preventDefault();gesture={pan:true,pointer:e.pointerId,x:e.clientX,initialScroll:scroll.scrollLeft};
      try{scroll.setPointerCapture(e.pointerId);}catch{}return;
    }
    if(e.button!==0)return;
    if(e.target.dataset.marker!=null){e.preventDefault();jump(Number(e.target.dataset.marker));return;}
    const n=e.target.closest('[data-clip]'),head=e.target.closest('.tl-ruler,.tl-cursor,.tl-lane');
    if(!n&&!head)return;
    e.preventDefault();scroll.focus({preventScroll:true});
    const c=n&&byId.get(n.dataset.clip),edge=!c?.motion&&!display.get(c?.id)?.folded&&e.target.dataset.edge;
    const seam=e.target.closest('[data-seam]');
    if(seam&&c){
      player()?.pause();choose(c.id,true);select(c.id,false);
      guard(command)(seam.dataset.seam);return;
    }
    gesture={pointer:e.pointerId,node:n,c,edge,x:e.clientX,lastX:e.clientX,y:e.clientY,lastY:e.clientY,initialScroll:scroll.scrollLeft,changed:false,alt:e.altKey};
    try{scroll.setPointerCapture(e.pointerId);}catch{/* Synthetic input has no native capture. */}
    if(!c){
      player()?.pause();
      if(head.matches('.tl-lane')&&!e.altKey)gesture.multi=newBox(e);
      else scrub(e.clientX,true);
      return;
    }
    const anchor=e.target.closest('.tl-anchor');
    if(anchor&&canAnimate(c)){
      const key=anchor.dataset.key;
      gesture.anchor={node:anchor,index:Number(anchor.dataset.index),key,rows:localKeys(c,key)};
      player()?.pause();return;
    }
    if(e.shiftKey||e.metaKey){
      const unit=expand([c.id]);
      if(ids.has(c.id)&&ids.size>unit.size)for(const k of unit)ids.delete(k);else for(const k of unit)ids.add(k);
      const primary=ids.has(c.id)?c.id:[...ids].at(-1);choose(primary);select(primary,false);gesture.toggle=true;return;
    }
    choose(c.id,Boolean(edge));select(c.id,false);
    gesture.group=selectedClips();gesture.locked=gesture.group.some(locked);
    gesture.box=display.get(c.id);
    gesture.visual=[...new Set(gesture.group.map(k=>display.get(members.get(k.id)||k.id)))];
    gesture.targets=[...new Set([0,view.frame,...marks(),...clips.filter(k=>!ids.has(k.id)).flatMap(k=>[k.start,k.start+k.duration])])];
    gesture.result=null;
  }
  function drag(){
    raf=0;const g=gesture;if(!g||!g.changed)return;
    const bounds=scroll.getBoundingClientRect();
    const over=g.lastX<bounds.left+rail?g.lastX-bounds.left-rail:g.lastX>bounds.right-18?g.lastX-bounds.right+18:0;
    if(over>0&&g.c&&!g.locked&&!g.toggle&&g.edge!=='start'&&scroll.scrollLeft+scroll.clientWidth>=scroll.scrollWidth-2){
      canvasEnd=Math.min(Math.floor(86400*fps),canvasEnd+Math.max(1,Math.ceil(90/scale)));
      sheet.style.width=(rail+canvasEnd*scale)+'px';ticks();
    }
    if(over)scroll.scrollLeft+=clamp(over,-24,24);
    if(g.multi)dragBox(g,bounds);
    else if(g.anchor){
      const {node,rows,index,key}=g.anchor,f=coordinate(g.lastX)-g.c.start;
      const k=rows[index];moveAnchor(rows,index,f,k.value,channels[key][1],channels[key][2],g.c.duration);
      node.style.left=(k.frame+.5)/g.c.duration*100+'%';guide.hidden=false;
      guide.style.transform='translateX('+(g.c.start+k.frame)*scale+'px)';
    }
    else if(!g.c)scrub(g.lastX,true);
    else if(!g.locked&&!g.toggle){
      const c=g.c,stop=c.start+c.duration,asset=assets.get(c.assetId);
      const delta=(g.lastX-g.x+scroll.scrollLeft-g.initialScroll)/scale;
      let origin=c.start,min=c.start-Math.min(...g.group.map(k=>k.start)),max=Math.floor(86400*fps)-Math.max(...g.group.map(k=>k.start+k.duration-c.start));
      let offsets=g.group.flatMap(k=>[k.start-c.start,k.start+k.duration-c.start]);
      if(g.edge){
        offsets=[0];const media=asset&&asset.kind!=='image';
        if(g.edge==='start'){min=media?Math.max(0,c.start+Math.ceil(localAtSource(c,0)-1e-8)):0;max=stop-1;}
        else{origin=stop;min=c.start+1;max=media?c.start+Math.floor(localAtSource(c,Math.ceil(asset.duration*fps))+1e-8):Math.floor(86400*fps);}
      }
      const result=snapPosition(origin+delta,offsets,view.snap&&!g.alt?g.targets:[],8/scale,min,max,g.snap);g.snap=result;g.result=result.value;
      if(g.edge){
        const start=g.edge==='end'?c.start:result.value;
        geometry(g.node,start,(g.edge==='end'?result.value:stop)-start);
      }else{
        for(const k of g.visual)geometry(nodeById.get(k.id),k.start+result.value-c.start,k.duration);
        if(!g.box.folded&&g.group.filter(k=>laneOf(k)===laneOf(c)).length===1){
          const dest=[...sheet.querySelectorAll('.tl-lane')].find(n=>{
            const rect=n.getBoundingClientRect();return rect.top<=g.lastY&&rect.bottom>g.lastY;
          });
          g.change=dropLane(p,c,lanes.find(l=>l.id===dest?.dataset.lane));
          if(g.lane!==dest)g.lane?.classList.remove('drop-hover');
          if(g.change){
            g.lane=dest;dest.classList.add('drop-hover');
            const d=dest.getBoundingClientRect(),parent=g.node.parentElement.getBoundingClientRect();
            g.node.style.transform='translateY('+(d.top-parent.top-g.node.offsetTop+2)+'px)';
          }else{g.node.style.transform='';g.lane=null;}
        }
      }
      g.node.classList.add('dragging');
      guide.hidden=result.guide===null;if(!guide.hidden)guide.style.transform='translateX('+result.guide*scale+'px)';
    }
    if(over&&!raf&&scroll.scrollWidth>scroll.clientWidth)raf=requestAnimationFrame(drag);
  }
  function move(e){
    if(!gesture||e.pointerId!==gesture.pointer)return;
    if(gesture.pan){scroll.scrollLeft=gesture.initialScroll+gesture.x-e.clientX;return;}
    gesture.lastX=e.clientX;gesture.lastY=e.clientY;gesture.alt=e.altKey;
    if(Math.abs(e.clientX-gesture.x)>=3||(gesture.c||gesture.multi)&&!gesture.edge&&Math.abs(e.clientY-gesture.y)>=4)gesture.changed=true;
    if(gesture.changed&&!raf)raf=requestAnimationFrame(drag);
  }
  function finish(e,cancel=false){
    const g=gesture;if(!g||e.pointerId!==g.pointer)return;
    if(g.pan){gesture=null;return;}
    if(raf)cancelAnimationFrame(raf);raf=0;
    if(!cancel){g.lastX=e.clientX;g.lastY=e.clientY;if(Math.abs(e.clientX-g.x)>=3||(g.c||g.multi)&&!g.edge&&Math.abs(e.clientY-g.y)>=4)g.changed=true;drag();}
    if(raf)cancelAnimationFrame(raf);raf=0;gesture=null;guide.hidden=true;
    if(g.multi){
      g.multi.box.remove();
      if(!cancel&&g.changed&&g.multi.selected)selectBatch(g.multi.selected);
      else{
        for(const n of nodes)n.classList.toggle('focus',ids.has(n.dataset.clip));
        if(!cancel&&!g.changed)scrub(e.clientX,false);
      }
      return;
    }
    if(!g.c){if(!cancel)scrub(e.clientX,false);return;}
    g.node.classList.remove('dragging');g.node.style.transform='';g.lane?.classList.remove('drop-hover');
    if(g.anchor){
      const {node,key,rows,index}=g.anchor;
      const reset=()=>{node.style.left=(localKeys(g.c,key)[index].frame+.5)/g.c.duration*100+'%';};
      if(!cancel&&g.changed)Promise.resolve(commit([{op:'update',id:g.c.id,changes:{envelope:editEnvelope(g.c,key,rows)}}],p.revision))
        .catch(e=>{reset();report(e);});
      else if(!cancel){choose(g.c.id,true);select(g.c.id,false);jump(g.c.start+rows[index].frame);}
      else reset();
      return;
    }
    if(g.toggle)return;
    const restore=()=>{for(const k of g.visual)geometry(nodeById.get(k.id),k.start,k.duration);};
    if(cancel||g.locked||!g.changed||g.result===null){
      restore();
      if(cancel)layout();
      if(!cancel&&!g.changed)choose(g.c.id,true);
      if(!cancel&&!g.changed)seek(clamp(coordinate(e.clientX),g.box.start,g.box.start+g.box.duration-1),false);
      return;
    }
    const original=g.edge==='end'?g.c.start+g.c.duration:g.c.start;
    if(g.result===original&&!g.change)return;
    const commands=g.edge?[{op:'trim',id:g.c.id,edge:g.edge,atFrame:g.result}]:
      g.group.filter(k=>!ids.has(k.soundBinding?.ownerId)).map(k=>({op:'move',id:k.id,start:k.start+g.result-g.c.start,individual:linked.get(k.id)?.id===view.isolated&&!!view.isolated}));
    if(g.change)commands.push(g.change);
    Promise.resolve(commit(commands,p.revision)).catch(error=>{if(!dead)restore();report(error);});
  }
  function jump(n){
    if(n==null)return;
    const x=n*scale;
    if(x<scroll.scrollLeft||x>scroll.scrollLeft+scroll.clientWidth-rail-14)scroll.scrollLeft=Math.max(0,x-scroll.clientWidth*.28);
    return seek(n,false);
  }
  function toggleGroup(group){
    view.isolated=view.isolated===group.id?null:group.id;
    view.ids=view.isolated?[selected]:group.members;
    return action('expand',selected);
  }
  function command(id,detail){
    if(buttons[id]?.disabled||dead)return;
    if(id==='effect'){
      const {clip,edge,frame}=effectTarget(p,view,detail);
      const {family,key,drop}=detail;
      player()?.pause();
      if(family==='graphic')return graphicRoom({...context,view:{...view,frame}},null,format,select,key);
      if(clip&&clip.id!==selected){choose(clip.id,true);select(clip.id,false);}
      if(family==='lens')return lensEditor(context,clip,key);
      if(family==='color')return colorRoom(context,clip,key);
      if(family==='speed')return speedRoom(context,clip,format,key);
      if(family==='transition')return precisionEditor(context,clip.id,'transition',format,{edge,type:key});
      if(family==='local'){
        const spec=layerRange(drop?{}:view,clip,key);
        const ops=layerPlan(p,spec);
        return maskEditor(context,ops[1].clip,format,spec);
      }
    }
    if(id==='bus-mixer'){player()?.pause();return mixConsole(context,selectedClips());}
    if(id==='lens'){
      const c=byId.get(selected);
      if(!c||c.track!=='video'||locked(c))throw Error('请选择未锁定的画面。');
      player()?.pause();return lensEditor(context,c);
    }
    if(id==='speed-graph'){
      const c=byId.get(selected);
      if(!c||locked(c))throw Error('请选择未锁定的录像或声音。');
      player()?.pause();return speedRoom(context,c,format);
    }
    if(id==='canvas'){
      const c=byId.get(selected);player()?.pause();
      return canvasRoom(context,c?.track==='video'?c:null,format);
    }
    if(id==='graphics'||id==='editGraphic'){
      const layer=byId.get(selected);
      if(id==='editGraphic'&&(!layer||layer.track!=='graphic'||layer.adjustment||layer.motion))return;
      player()?.pause();
      return graphicRoom(context,id==='graphics'?null:layer,format,select);
    }
    if(id==='voice')return record?.(events.signal);
    if(id==='fit-music'){
      const c=byId.get(selected);
      if(!c||locked(c)||c.track!=='music')throw Error('请选择未锁定的配乐片段。');
      player()?.pause();return musicPanel(context,c,format);
    }
    if(id==='rhythm'){
      const c=byId.get(selected);
      if(c&&!c.soundBinding&&assets.get(c.assetId)?.hasAudio){player()?.pause();return rhythmRoom(context,c,format);}
      return;
    }
    if(id==='cameras'){
      player()?.pause();return cameraRoom(context,format);
    }
    if(id==='creative'){
      player()?.pause();return creativePanel(context,selectedClips(),detail);
    }
    if(id==='library'){
      player()?.pause();return libraryRoom(context,detail?.id,detail?.reload);
    }
    if(id==='presets'){
      player()?.pause();return presetRoom(context,byId.get(selected),selectedClips());
    }
    if(id==='captions'){
      player()?.pause();return captionRoom(context,byId.get(selected),format,parseTimecode,jump);
    }
    if(['perspective','chroma','follow'].includes(id)){
      const c=byId.get(selected);
      if(c?.track==='video'&&!locked(c)){player()?.pause();return planeEditor(context,c,id);}
      return;
    }
    if(id==='mask'||id==='grade'){
      const c=byId.get(selected);
      if((c?.track==='video'||c?.adjustment)&&!locked(c)){player()?.pause();return id==='mask'?maskEditor(context,c,format):colorRoom(context,c);}
      return;
    }
    if(id==='instance'){
      player()?.pause();
      return commit(instancePlan(p,{groupId:linked.get(selected)?.id,start:view.frame}),p.revision);
    }
    if(id==='follow-layer'){player()?.pause();return followPanel(context,byId.get(selected),format);}
    if(id==='parent'){
      player()?.pause();
      const c=byId.get(selected);
      if(!movableLayer(c)||locked(c))return;
      const options=clips.filter(k=>{
        if(k===c||!movableLayer(k))return false;
        try{parentPlan(p,c.id,k.id);return true;}catch{return false;}
      });
      return sheet({signal:events.signal,title:'跟随父图层',content:`<label>父图层<select name="parent"><option value="">独立运动</option>${options.map(k=>
        '<option value="'+escape(k.id)+'" '+(k.id===c.parentId?'selected':'')+'>'+escape(format(k.start)+' · '+(k.text||assets.get(k.assetId)?.name||k.motion?.componentId||k.id).slice(0,36))+'</option>').join('')}</select></label>
        <p class="help">子层保留自己的锚点和时长，叠加父层的位移、旋转、缩放和透明度。选择独立运动可解除。</p>`,
        submit:f=>commit(parentPlan(p,c.id,f.elements.parent.value||null),p.revision)});
    }
    if(id==='keyframes'){
      player()?.pause();return envelopeEditor(context,byId.get(selected),format);
    }
    if(['roll','slip','slide','transition','crossfade','splitAudio'].includes(id)){
      if(!buttons.precision.disabled){player()?.pause();return precisionEditor(context,selected,id,format);}
      return;
    }
    if(id==='precision'){
      closeMenu();player()?.pause();
      const rect=buttons.precision.getBoundingClientRect();
      menu=document.createElement('div');menu.className='clip-menu glass';
      appendPrecision();openMenu(rect.left,rect.top);return;
    }
    if(['link','unlink','compound','group-settings','isolate'].includes(id)){
      const g=linked.get(selected),all=g&&g.members.length===ids.size&&g.members.every(k=>ids.has(k));
      if(id==='group-settings')return g&&groupEditor(context,g,format);
      if(id==='isolate'||id==='compound'&&g?.kind==='compound'&&(all||view.isolated===g.id))return g&&toggleGroup(g);
      if(id==='unlink'||id==='link'&&g&&(all||view.isolated===g.id)){
        if(g)return commit([{op:'ungroup',id:g.id}],p.revision);
        return;
      }
      return commit(groupSelection(p,ids,id),p.revision);
    }
    if(id==='rangeEdit'&&!buttons.rangeEdit.hidden){
      closeMenu();player()?.pause();
      const [a,b]=limits(),stop=b+1;
      const rect=buttons.rangeEdit.getBoundingClientRect();
      menu=document.createElement('div');menu.className='clip-menu glass';menu.setAttribute('role','group');
      menu.setAttribute('aria-label','全轨区间剪辑');
      const title=document.createElement('small');title.textContent='所有轨道 · '+(stop-a)+' 帧';menu.append(title);
      for(const [key,label] of [['lift','删除区间，保留空隙'],['extract','删除区间，收拢全轨']]){
        const item=document.createElement('button');item.type='button';item.textContent=label;item.dataset.range=key;
        item.onclick=guard(()=>{
          closeMenu();
          if(dead||view.inFrame!==a||view.outFrame!==b)return;
          return commit(editRange(p,a,stop,key==='extract'),p.revision,()=>{
            delete view.inFrame;delete view.outFrame;view.loop=false;view.frame=a;
          });
        });
        menu.append(item);
      }
      return openMenu(rect.left,rect.bottom);
    }
    if(id==='styleCopy'){
      const c=byId.get(selected);if(!c||c.motion||c.shape)return;
      view.attributes=c.adjustment?{kind:'adjustment',changes:{pictureAdjust:structuredClone(c.pictureAdjust||null)}}:copyAttributes(c);
      return;
    }
    if(id==='stylePaste'){
      const target=selectedClips();
      if(!target.length||!target.every(canPasteStyle))throw Error('请先复制属性，再选择类型匹配且未锁定的片段。');
      return commit(target.map(c=>({op:'update',id:c.id,changes:{...structuredClone(view.attributes.changes),
        ...(c.track==='caption'&&{portraitPlacement:'free'})}})),p.revision);
    }
    if(id==='cutBack')return jump(cuts.findLast(n=>n<view.frame)??0);
    if(id==='cutNext')return jump(cuts.find(n=>n>view.frame)??end-1);
    if(id==='markerBack')return jump(marks().findLast(n=>n<view.frame));
    if(id==='markerNext')return jump(marks().find(n=>n>view.frame));
    if(['marker','markIn','markOut','clearRange','loop'].includes(id)){
      const n=view.frame;
      if(id==='marker'){
        const m=markers.get(n);
        return commit([m?{op:'marker-remove',id:m.id}:{op:'marker',marker:{id:crypto.randomUUID(),frame:n,label:''}}],p.revision);
      }
      if(id==='markIn'){view.inFrame=n;if(view.outFrame<n)delete view.outFrame;}
      if(id==='markOut'){view.outFrame=n;if(view.inFrame>n)delete view.inFrame;}
      if(id==='clearRange'){delete view.inFrame;delete view.outFrame;view.loop=false;}
      const [a,b]=limits();
      if(b<=a)view.loop=false;
      if(id==='loop')view.loop=!view.loop;
      ticks();controls();
      if(id!=='loop')rangeChanged?.(view.inFrame!=null&&view.outFrame!=null);
      if(view.loop&&id==='loop'&&!player()?.playing)return player()?.play();
      return;
    }
    if(id==='splitAll'||id==='split'&&ids.size>1){
      const items=id==='splitAll'?playable.filter(canSplit):selectedClips().filter(canSplit);
      if(items.length)return commit(items.map(c=>({op:'split',id:c.id,atFrame:view.frame,newId:crypto.randomUUID()})),p.revision);
      return;
    }
    if(id==='snap'){view.snap=!view.snap;buttons.snap.setAttribute('aria-pressed',view.snap);return;}
    if(id==='fit'||id==='out'||id==='in')return zoom(id==='fit'?1:view.zoom*(id==='in'?2:.5));
    if(id==='play')return player()?.toggle();
    if(id==='step-back'||id==='step-next')return seek(clamp(view.frame+(id==='step-back'?-1:1),0,Math.max(0,end-1)),false);
    if(id==='remove'&&ids.size>1)return commit(selectedClips().filter(k=>!ids.has(k.soundBinding?.ownerId)).map(k=>({op:'remove',id:k.id,...view.isolated&&linked.get(k.id)?.id===view.isolated&&{individual:true}})),p.revision);
    if(id==='copy'){
      view.clipboardGroups=structuredClone(groupsOf(p).filter(g=>g.members.every(k=>ids.has(k))));
      view.clipboard=structuredClone(selectedClips().filter(k=>!ids.has(k.soundBinding?.ownerId)));controls();return;}
    if(id==='paste'){
      return action('paste',cloneLayers(view.clipboard,view.clipboardGroups||[],view.frame));
    }
    return action(id,selected);
  }
  let hovered;
  function clearDrop(){hovered?.classList.remove('drop-hover');hovered=null;if(!gesture)guide.hidden=true;}
  function dropTarget(e){
    const lane=e.target.closest('.tl-lane');
    if(!lane||gesture)return;
    const types=Array.from(e.dataTransfer?.types||[]);
    if(types.includes(effectMime)){
      const node=e.target.closest('[data-clip]'),clip=byId.get(node?.dataset.clip);
      if(clip&&(locked(clip)||display.get(clip.id)?.folded))return;
      e.preventDefault();e.dataTransfer.dropEffect='copy';
      if(hovered!==(node||lane)){clearDrop();hovered=node||lane;hovered.classList.add('drop-hover');}
      const frame=clamp(coordinate(e.clientX),0,Math.floor(86400*fps)-1);
      guide.hidden=false;guide.style.transform='translateX('+frame*scale+'px)';
      return {fx:true,id:clip?.id,edge:clip&&frame<clip.start+clip.duration/2?'start':'end',frame};
    }
    if(lanes.find(l=>l.id===lane.dataset.lane)?.locked||!types.includes(assetMime))return;
    const position=clamp(coordinate(e.clientX),0,Math.floor(86400*fps)-1);
    const targets=view.snap&&!e.altKey?[0,view.frame,...marks(),...cuts,end]:[];
    const {value}=snapPosition(position,[0],targets,8/scale,0,Math.floor(86400*fps)-1);
    e.preventDefault();e.dataTransfer.dropEffect='copy';
    if(hovered!==lane){clearDrop();hovered=lane;lane.classList.add('drop-hover');}
    guide.hidden=false;guide.style.transform='translateX('+value*scale+'px)';
    return {track:lane.dataset.track,laneId:lane.dataset.lane,frame:value};
  }
  listen(scroll,'dragover',e=>{if(!dropTarget(e))clearDrop();});
  listen(scroll,'dragleave',e=>{if(!scroll.contains(e.relatedTarget))clearDrop();});
  listen(scroll,'drop',e=>{
    const target=dropTarget(e);clearDrop();if(!target)return;
    if(target.fx){
      const raw=e.dataTransfer.getData(effectMime);
      guard(()=>{
        let spec;try{spec=JSON.parse(raw);}catch{}
        if(!spec||spec.project!==p.id||spec.revision!==p.revision)throw Error('工程已改变，请重新拖入效果。');
        if(!target.id&&spec.family!=='graphic')throw Error('请把效果拖到具体的片段上。');
        return command('effect',{...target,family:spec.family,key:spec.key,drop:true});
      })();
      return;
    }
    const raw=e.dataTransfer.getData(assetMime);
    guard(async()=>{
      const {project,id}=JSON.parse(raw);if(project!==p.id||!assets.has(id))throw Error('请拖入本工程素材。');
      return action('drop',{id,...target});
    })();
  });
  listen(document,'dragend',clearDrop);
  let menu;
  const closeMenu=()=>{menu?.remove();menu=null;};
  function appendPrecision(){
    const c=byId.get(selected);
    for(const [key,label] of [['roll','滚动剪辑'],['splitAudio','J / L 错位剪辑'],['slip','滑移原片'],['slide','滑动片段'],['transition','双镜头转场'],['crossfade','声音交叉淡化']]){
      const n=document.createElement('button');const existing=['transition','crossfade'].includes(key)&&(pairedAt(p,c,'start',key)||pairedAt(p,c,'end',key));
      n.textContent=(existing?'修改':'')+label+'…';n.type='button';n.dataset.precision=key;
      n.disabled=buttons.precision.disabled||key==='crossfade'&&!['music','narration'].includes(c.track)||['transition','splitAudio'].includes(key)&&c.track!=='video'||key==='slip'&&(!c.assetId||assets.get(c.assetId)?.kind==='image');
      n.onclick=guard(()=>{closeMenu();return command(key);});menu.append(n);
    }
  }
  listen(scroll,'dblclick',e=>{
    const n=e.target.closest('[data-clip]'),group=linked.get(n?.dataset.clip);
    if(e.target.closest('.tl-anchor')){e.preventDefault();guard(command)('keyframes');}
    else if(group?.kind==='compound'){e.preventDefault();guard(toggleGroup)(group);}
  });
  listen(scroll,'contextmenu',e=>{
    const lane=e.target.closest('[data-track-op]'),marker=markers.get(Number(e.target.dataset.marker));
    if(lane||marker){
      e.preventDefault();closeMenu();player()?.pause();
      if(marker)markerEditor(context,marker,format,jump);else laneEditor(context,lane.dataset.id);
      return;
    }
    const n=e.target.closest('[data-clip]');if(!n)return;
    e.preventDefault();closeMenu();player()?.pause();
    const id=n.dataset.clip;choose(id);select(id,false);
    menu=document.createElement('div');menu.className='clip-menu glass';menu.setAttribute('role','group');menu.setAttribute('aria-label','片段操作');
    const group=linked.get(id);
    const groupItems=group&&group.members.every(k=>ids.has(k))||group&&view.isolated===group.id?
      [['isolate',view.isolated===group.id?'完成组内编辑':'展开编辑成员'],['group-settings','组属性…'],['unlink','解除关联']]:
      ids.size>1?[['link','关联片段'],['compound','创建复合片段']]:[];
    for(const [key,label] of [...groupItems,...(group?.kind==='compound'?[['instance','在播放头复用复合片段']]:[]),...(['caption','graphic'].includes(byId.get(id).track)&&!byId.get(id).adjustment?[['follow-layer','图文跟随主体…']]:[]),...(movableLayer(byId.get(id))?[['parent',byId.get(id).parentId?'修改父图层…':'跟随父图层…']]:[]),...(byId.get(id).track==='music'&&byId.get(id).role!=='sfx'?[['fit-music','配乐自动裁切…']]:[]),...(byId.get(id).track==='video'?[['canvas','构图与分屏…'],['lens','镜头特效…']]:[]),['split','在播放头分割'],['copy','复制'],['paste','粘贴到播放头'],['keyframes','编辑关键帧…'],['styleCopy','复制片段属性'],['stylePaste','粘贴属性到所选'],['detach','分离音频'],['ripple','同轨波纹删除'],['remove','删除']]){
      const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=key==='styleCopy'?!!(byId.get(id).motion||byId.get(id).shape):key==='stylePaste'?!selectedClips().every(canPasteStyle):buttons[key]?.disabled??(key!=='isolate'&&selectedClips().some(locked));
      b.onclick=guard(()=>{closeMenu();return command(key);});menu.append(b);
    }
    if(!buttons.precision.disabled)appendPrecision();
    openMenu(e.clientX,e.clientY);
  });
  function openMenu(x,y){
    root.append(menu);
    menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-8))+'px';
    menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-8))+'px';
    menu.querySelector('button:enabled')?.focus({preventScroll:true});
  }
  listen(document,'pointerdown',e=>{if(!menu?.contains(e.target))closeMenu();},true);
  listen(document,'focusin',e=>{if(menu&&!menu.contains(e.target))closeMenu();});
  listen(scroll,'pointerdown',begin);listen(scroll,'pointermove',move);listen(scroll,'pointerup',e=>finish(e));
  listen(scroll,'pointercancel',e=>finish(e,true));listen(scroll,'lostpointercapture',e=>{if(gesture)finish(e,true);});
  listen(scroll,'scroll',()=>{view.scroll=scroll.scrollLeft;view.top=scroll.scrollTop;ticks();},{passive:true});
  listen(root,'click',guard(e=>{const b=e.target.closest('[data-tl]');if(b)return command(b.dataset.tl);
    const t=e.target.closest('[data-track-op]');if(!t)return;
    const {id,trackOp:op}=t.dataset;
    player()?.pause();
    if(op==='add'||op==='settings')return laneEditor(context,id);
    if(op==='markers'){
      const marker=markers.get(view.frame)||markers.values().next().value;
      if(!marker)throw Error('请先在播放头按 M 添加标记。');
      return markerEditor(context,marker,format,jump);
    }
    const l=lanes.find(k=>k.id===id);if(!l)return;
    if(op==='target'){
      view.targets??={};view.targets[l.role]=id;
      for(const n of root.querySelectorAll('[data-track-op=target]')){
        if(lanes.find(k=>k.id===n.dataset.id)?.role===l.role)n.setAttribute('aria-pressed',String(n.dataset.id===id));
      }
      return;
    }
    const key=op==='lock'?'locked':op==='solo'?'solo':['narration','music'].includes(l.role)?'muted':'hidden';
    return commit([{op:'lane-update',id,changes:{[key]:!l[key]}}],p.revision);
  }));
  listen(document,'keydown',e=>{
    if(menu){
      if(e.key==='Escape'){e.preventDefault();closeMenu();scroll.focus({preventScroll:true});}
      return;
    }
    if(e.defaultPrevented||document.documentElement.classList.contains('preview-expanded')||e.isComposing||document.querySelector('dialog[open]')||e.target.closest('input,textarea,select,[contenteditable="true"]'))return;
    if(e.target.closest('button,a')&&e.key===' '&&!e.target.closest('[data-clip],.tl-scroll'))return;
    if(e.key==='Enter'&&e.target.dataset.clip){e.preventDefault();choose(e.target.dataset.clip);select(selected,true);return;}
    const cmd=e.metaKey||e.ctrlKey,key=e.key.toLowerCase();
    if(gesture){
      if(key==='escape'){e.preventDefault();finish({pointerId:gesture.pointer},true);}
      return;
    }
    if(cmd&&!e.altKey&&key==='a'&&(root.contains(e.target)||e.target===document.body)){
      e.preventDefault();selectBatch(new Set(eligible));return;
    }
    if(!cmd&&!e.altKey&&!e.shiftKey&&['j','k','l'].includes(key)){
      e.preventDefault();if(!e.repeat)guard(()=>player()?.shuttle(key))();return;
    }
    if(!cmd&&!e.altKey&&['r','y','u'].includes(key)){
      e.preventDefault();guard(command)({r:'roll',y:'slip',u:'slide'}[key]);return;
    }
    if(key==='g'&&(cmd||e.altKey)){
      e.preventDefault();guard(command)(cmd?e.shiftKey?'unlink':'link':'compound');return;
    }
    if(e.altKey&&!cmd&&['arrowleft','arrowright'].includes(key)&&selected){
      e.preventDefault();const group=selectedClips(),delta=(key==='arrowleft'?-1:1)*(e.shiftKey?Math.round(fps):1);
      if(group.some(c=>locked(c)||c.start+delta<0))return;
      guard(commit)(group.filter(c=>!ids.has(c.soundBinding?.ownerId)).map(c=>({op:'move',id:c.id,start:c.start+delta,individual:!!view.isolated&&linked.get(c.id)?.id===view.isolated})),p.revision);return;
    }
    if(e.altKey&&key==='x'&&!cmd){e.preventDefault();command('clearRange');return;}
    const id=cmd?({z:e.shiftKey?'redo':'undo',y:'redo',c:e.shiftKey?'styleCopy':'copy',v:e.shiftKey?'stylePaste':'paste'}[key]):({' ':'play',arrowleft:'step-back',arrowright:'step-next',s:e.shiftKey?'splitAll':'split',n:'snap',k:e.shiftKey?'keyframes':null,arrowup:'cutBack',arrowdown:'cutNext',m:'marker',i:'markIn',o:'markOut',l:e.shiftKey?'loop':null,'[':'markerBack',']':'markerNext',delete:e.shiftKey?'ripple':'remove',backspace:e.shiftKey?'ripple':'remove','+':'in','=':'in','-':'out'}[key]);
    if(id){if(cmd&&['c','v'].includes(key)&&(!selected&&!view.clipboard||String(window.getSelection())))return;e.preventDefault();guard(command)(id);}
    else if(!cmd&&['home','end'].includes(key)){e.preventDefault();seek(key==='home'?0:Math.max(0,end-1),false);}
  });
  listen(root,'click',e=>{const n=e.target.closest('[data-clip]');if(n&&e.detail===0){choose(n.dataset.clip);select(n.dataset.clip,true);}});
  const resize=new ResizeObserver(()=>{if(!gesture)layout();});resize.observe(scroll);
  layout();scroll.scrollLeft=view.scroll||0;scroll.scrollTop=view.top||0;choose(selected);
  history().then(h=>{if(!dead&&h.revision===p.revision){buttons.undo.disabled=!h.canUndo;buttons.redo.disabled=!h.canRedo;
      buttons.undo.title=h.undoReason||h.undoLabel||'撤销（⌘Z）';buttons.redo.title=h.redoReason||h.redoLabel||'重做（⇧⌘Z）';}}).catch(report);
  return {frame,choose,jump:guard(jump),command:guard(command),setPlaying(active){if(playing!==active){playing=active;buttons.play.textContent=active?'Ⅱ':'▶';}},
    destroy(){dead=true;closeMenu();resize.disconnect();events.abort();cancelAnimationFrame(raf);cancelAnimationFrame(wheelFrame);},
    get dragging(){return !!gesture;}};
}
