import {lensEffects} from './lens-effects.js';
import {looks,grading} from './color-grade.js';
import {titleLooks,shapeLooks} from './graphic-layer.js';
import {pairedAt} from './paired-cut.js';
import {transitions} from './precision.js';
import {localEffects} from './effect-plans.js';
import {eases,presetEase} from './retime.js';
import {sourceAt,canRemap} from './clip-automation.js';
import {laneOf,isLocked,activeClips} from './tracks.js';

export const effectMime='application/x-studio-effect';
const names={lens:'光效',color:'滤镜',local:'局部',graphic:'图文',transition:'转场',speed:'变速'};
const labels=map=>Object.fromEntries(Object.entries(map).map(([k,[v]])=>[k,v]));
const items={
  lens:lensEffects,color:labels(looks),local:localEffects,graphic:labels({...titleLooks,...shapeLooks}),
  transition:transitions,speed:eases,
};
export const effectIndex=Object.entries(items).flatMap(([family,list])=>
  Object.entries(list).map(([key,label])=>({family,key,label,section:names[family]})));
const hints={
  lens:'叠加镜头特效，拖动滑块查看合成帧。右键片段可继续编辑。',
  color:'预览所选原片的色彩风格，可在调色台细调。',
  local:'有入出点时处理选区，否则按镜头时长添加调节层。',
  graphic:'点击在播放头添加，或拖到时间线指定位置。',
  transition:'选择左右相接的镜头，拖到片头或片尾试播。',
  speed:'按所选片段的全长试用曲线，原片区间不变。',
};
export function effectTarget(p,view,{family,key,id,edge,frame,drop}){
  if(typeof family!=='string'||!Object.hasOwn(items,family)||typeof key!=='string'||!Object.hasOwn(items[family],key))
    throw Error('请选择效果库中的预设。');
  if(family==='graphic'){
    if(!Number.isSafeInteger(frame??view.frame)||(frame??view.frame)<0||(frame??view.frame)>=p.profile.fps*86400)
      throw Error('请将图文放在有效的时间码内。');
    return {frame:frame??view.frame};
  }
  const range=Number.isInteger(view.inFrame)&&Number.isInteger(view.outFrame)&&view.outFrame>=view.inFrame;
  if(!drop&&family==='local'&&range)return {range};
  const clips=activeClips(p).filter(c=>!c.hidden&&c.enabled!==false);
  const fits=c=>family==='speed'?canRemap(c,p.assets.find(a=>a.id===c.assetId)):c.track==='video'||family==='color'&&c.adjustment;
  const match=id?clips.filter(c=>c.id===id):clips.filter(c=>view.frame>=c.start&&view.frame<c.start+c.duration&&fits(c));
  if(match.length!==1||!fits(match[0]))throw Error(family==='speed'?'请选择一段可变速的录像或声音。':'请先选择一个可见的画面片段。');
  const clip=p.timeline.clips.find(c=>c.id===match[0].id);
  if(isLocked(p,clip))throw Error('所选片段或轨道已锁定。');
  if(family==='transition'){
    const adjacent=where=>pairedAt(p,clip,where,'transition')||clips.some(c=>laneOf(c)===laneOf(clip)&&c.id!==clip.id&&
      (where==='start'?c.start+c.duration===clip.start:c.start===clip.start+clip.duration));
    if(drop&&(!['start','end'].includes(edge)||!adjacent(edge)))
      throw Error('这一端没有相接的画面，请将转场拖到两段画面的连接处。');
    if(!drop){
      if(!adjacent('start')&&!adjacent('end'))throw Error('转场需要同轨道上首尾相接的两段画面。');
      edge=pairedAt(p,clip,'start','transition')||!adjacent('end')?'start':'end';
    }
  }
  return {clip,edge};
}

const w=176,h=100,loading=new WeakMap();
function tile(){
  const c=document.createElement('canvas');c.width=w;c.height=h;return c;
}
// Decoded once for the entire shelf. The example when no picture is available
// is drawn locally, not fetched from a catalog or written into a project.
function swatch(second=false){
  const c=tile(),g=c.getContext('2d'),grad=g.createLinearGradient(0,0,w,h);
  const stops=second?['#464359','#d58761','#ffe4aa']:['#233442','#55aea5','#d0efd5'];
  stops.forEach((v,i)=>grad.addColorStop(i/2,v));g.fillStyle=grad;g.fillRect(0,0,w,h);
  g.fillStyle='#fff6dfb8';g.beginPath();g.arc(second?52:128,34,17,0,Math.PI*2);g.fill();
  for(const y of [40,66,77]){
    g.fillStyle='#0d1a2899';g.beginPath();g.moveTo(0,y);
    g.bezierCurveTo(50+2*y,y+45,100,y-35,w,y+22);g.lineTo(w,h);g.lineTo(0,h);g.fill();
  }
  return c;
}
async function plate(p,c,at,second,signal){
  const a=p.assets.find(a=>a.id===c?.assetId);
  if(!a)return swatch(second);
  const offset=Math.max(0,Math.min(c.duration-1,at-c.start));
  const ms=a.kind==='image'?0:Math.max(0,Math.round(1000*sourceAt(c,offset)/p.profile.fps));
  const img=new Image();
  const stop=()=>{img.removeAttribute('src');};
  signal.addEventListener('abort',stop,{once:true});
  img.src='/api/projects/'+encodeURIComponent(p.id)+'/assets/'+encodeURIComponent(a.id)+'/thumb?ms='+ms;
  const canvas=tile(),g=canvas.getContext('2d');
  try{
    await img.decode();
    const r=Math.max(w/img.naturalWidth,h/img.naturalHeight),dw=img.naturalWidth*r,dh=img.naturalHeight*r;
    g.drawImage(img,(w-dw)/2,(h-dh)/2,dw,dh);
    return canvas;
  }catch{return swatch(second);}finally{signal.removeEventListener('abort',stop);}
}
function tint(g,src,key){
  g.drawImage(src,0,0);
  const apply=grading(looks[key][1]),img=g.getImageData(0,0,w,h),d=img.data;
  for(let i=0;i<d.length;i+=4){
    const [red,green,blue]=apply([d[i]/255,d[i+1]/255,d[i+2]/255]);
    d[i]=red*255;d[i+1]=green*255;d[i+2]=blue*255;
  }
  g.putImageData(img,0,0);
}
function graphic(g,src,key){
  g.drawImage(src,0,0);g.fillStyle='#09121c74';g.fillRect(0,0,w,h);
  const title=titleLooks[key];
  if(title){
    const [text,s]=title,size=Math.round(s.size*150)+11;
    g.font=(s.italic?'italic ':'')+(s.bold===false?'500 ':'750 ')+size+'px "'+(s.fontFamily||'PingFang SC')+'"';
    if('letterSpacing' in g)g.letterSpacing=(s.letterSpacing||0)+'px';
    g.textAlign='center';g.textBaseline='middle';
    if(s.backgroundColor){
      const tw=g.measureText(text).width+18;
      g.fillStyle=s.backgroundColor;g.fillRect((w-tw)/2,(h-size)/2-3,tw,size+6);
    }
    g.fillStyle=s.color||'#ffffff';g.fillText(text,w/2,h/2);
    return;
  }
  const [,width,height,points]=shapeLooks[key],r=Math.min(86/width,48/height);
  g.translate((w-width*r)/2,(h-height*r)/2);
  const a=width*r,b=height*r;
  g.strokeStyle=g.fillStyle=key==='tick'?'#85ebbc':'#ffd46f';g.lineWidth=4;
  if(points){g.beginPath();for(const [x,y] of points)g.lineTo(x*a,y*b);g.closePath();g.fill();}
  else if(key==='outline')g.strokeRect(0,0,a,b);else g.fillRect(0,0,a,b);
}
function lens(g,src,key){
  g.save();g.drawImage(src,0,0);
  if(key==='scan'){
    g.fillStyle='#06081c77';
    for(let y=0;y<h;y+=4)g.fillRect(0,y,w,2);
  }else if(key==='dust'){
    for(let i=0;i<34;i++){
      g.beginPath();g.shadowColor=g.fillStyle='#ffe4acde';g.shadowBlur=5;
      g.arc((i*79)%w,(i*i*19)%h,.8+(i%3)*.6,0,Math.PI*2);g.fill();
    }
  }else if(key==='light-sweep'){
    const gradient=g.createLinearGradient(62,40,118,60);
    gradient.addColorStop(0,'#fffc0000');gradient.addColorStop(.5,'#ffffeec2');gradient.addColorStop(1,'#ffffef00');
    g.fillStyle=gradient;g.fillRect(0,0,w,h);
  }else if(key==='color-fringe'){
    const data=g.getImageData(0,0,w,h),buf=new Uint8ClampedArray(data.data);
    for(let i=0;i<buf.length-12;i+=4)data.data[i]=buf[i+12];
    g.putImageData(data,0,0);
  }else{
    if(key==='lens-blur'){g.beginPath();g.rect(0,0,w,h);g.arc(w*.5,h*.5,31,0,2*Math.PI);g.clip('evenodd');}
    if(key==='bloom')g.globalCompositeOperation='screen';
    g.globalAlpha=.2;
    for(let i=0;i<12;i++)g.drawImage(src,key==='motion-blur'?i*2:Math.cos(i)*4,key==='motion-blur'?0:Math.sin(i)*4);
  }
  g.restore();
}
function local(g,src,key){
  g.drawImage(src,0,0);g.beginPath();g.ellipse(w/2,h/2,37,30,0,0,2*Math.PI);g.clip();
  const tiny=tile(),n=key==='blur'?44:19;
  tiny.getContext('2d').drawImage(src,0,0,n,n*.6);
  g.imageSmoothingEnabled=key==='blur';g.drawImage(tiny,0,0,n,n*.6,0,0,w,h);
  g.strokeStyle='#cef8ed';g.lineWidth=3;g.stroke();
}
function speed(g,key){
  const [x,y,a,b]=presetEase(key,1);
  g.fillStyle='#182627';g.fillRect(0,0,w,h);
  g.strokeStyle='#bddfd11a';g.lineWidth=1;
  for(let i=1;i<=5;i++){g.beginPath();g.moveTo(14,i*14+8);g.lineTo(162,i*14+8);g.stroke();}
  g.strokeStyle='#a7efdc';g.lineWidth=3;g.beginPath();g.moveTo(14,86);
  g.bezierCurveTo(14+x*148,86-y*72,14+a*148,86-b*72,162,14);g.stroke();
  g.lineTo(162,86);g.closePath();g.fillStyle='#6acbb527';g.fill();
  for(const [x,y] of [[14,86],[162,14]]){g.beginPath();g.arc(x,y,4,0,Math.PI*2);g.fillStyle='#f4d198';g.fill();}
}
function dissolve(g,src,next,key,t){
  g.save();
  if(key==='whip-pan'){
    g.drawImage(src,-w*t,0);g.drawImage(next,w*(1-t),0);g.restore();return;
  }
  g.drawImage(src,0,0);g.beginPath();
  if(key==='fade')g.globalAlpha=t;
  else{
    if(key==='iris')g.arc(w/2,h/2,Math.hypot(w,h)*.5*t,0,2*Math.PI);
    if(key==='curtain')g.rect(w*(1-t)/2,0,w*t,h);
    if(key==='wipe-right'||key==='wipe-left')g.rect(key==='wipe-left'?w*(1-t):0,0,w*t,h);
    if(key==='wipe-up'||key==='wipe-down')g.rect(0,key==='wipe-up'?h*(1-t):0,w,h*t);
    if(key==='organic-dissolve')for(let y=0;y<h;y+=4)for(let x=0;x<w;x+=4)
      if(Math.abs(Math.sin((x+17*y)*19.21)*104857.251)%1<t)g.rect(x,y,4,4);
    g.clip();
  }
  g.drawImage(next,0,0);g.restore();
}
function animate(button,g,src,next,key){
  const still=()=>dissolve(g,src,next,key,.48);
  still();
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  let frame;
  function start(){
    cancelAnimationFrame(frame);
    const begin=performance.now();
    function paint(now){
      if(!button.isConnected||button.offsetWidth===0)return;
      const t=Math.max(0,Math.min(1,(now-begin)/850));
      dissolve(g,src,next,key,t);
      if(t<1)frame=requestAnimationFrame(paint);
    }
    frame=requestAnimationFrame(paint);
  }
  button.onmouseenter=button.onfocus=start;
  button.onmouseleave=button.onblur=()=>{cancelAnimationFrame(frame);still();};
}


async function previews(p,view,root,selected,family,signal){
  const owner=root.firstElementChild;
  const shots=activeClips(p).filter(k=>k.track==='video'&&!k.hidden&&k.enabled!==false);
  const at=shots.filter(k=>k.start<=view.frame&&k.start+k.duration>view.frame);
  let first=shots.find(k=>k.id===selected)||at.at(-1)||shots[0],next;
  if(family==='transition'&&first){
    const target=first;
    next=pairedAt(p,target,'end','transition')?.[1]||shots.find(k=>k.start===target.start+target.duration&&laneOf(k)===laneOf(target));
    const prior=pairedAt(p,target,'start','transition')?.[0]||shots.find(k=>k.start+k.duration===target.start&&laneOf(k)===laneOf(target));
    if(!next&&prior){next=target;first=prior;}
  }
  const src=family==='speed'?null:await plate(p,first,next?first.start+first.duration-1:view.frame,false,signal);
  if(signal.aborted||!owner?.isConnected)return;
  const second=family==='transition'?await plate(p,next,next?.start,true,signal):null;
  if(signal.aborted||!owner.isConnected)return;
  for(const btn of root.querySelectorAll('[data-effect]')){
    if(family==='color')await new Promise(resolve=>requestAnimationFrame(resolve));
    if(signal.aborted||!btn.isConnected||root.hidden)return;
    const key=btn.dataset.effect,canvas=btn.querySelector('canvas'),g=canvas.getContext('2d');
    if(family==='transition')animate(btn,g,src,second,key);
    else if(family==='graphic')graphic(g,src,key);
    else if(family==='lens')lens(g,src,key);
    else if(family==='local')local(g,src,key);
    else if(family==='color')tint(g,src,key);
    else speed(g,key);
    canvas.classList.add('ready');
  }
}

export function effectShelf(p,view,selected,launch){
  const shelf=document.querySelector('.media-bin'),root=shelf?.querySelector('.effect-shelf');
  if(!root)return;
  const buttons=shelf.querySelectorAll('[data-bin-tab]');
  function paint(){
    const family=view.effectFamily||'color',list=root.querySelector('.fx-cards');
    for(const tab of root.querySelectorAll('[data-fx-tab]'))tab.setAttribute('aria-pressed',tab.dataset.fxTab===family);
    root.querySelector('.fx-hint').textContent=hints[family];
    const key=family+'|'+p.revision+'|'+selected+'|'+(family==='speed'?'':view.frame);
    if(list.dataset.sample===key)return;
    loading.get(root)?.abort();
    const loader=new AbortController();loading.set(root,loader);
    const active=list.contains(document.activeElement)&&document.activeElement.dataset.effect;
    list.dataset.sample=key;
    list.innerHTML=Object.entries(items[family]).map(([key,name])=>`<button type="button" draggable="true" data-effect="${key}"
      aria-label="${names[family]} · ${name}" title="预览${name}，或拖到时间线">
      <canvas aria-hidden="true" width="${w}" height="${h}"></canvas><span>${name}</span></button>`).join('');
    list.scrollTop=view.fxScroll?.[family]||0;
    list.onscroll=()=>{if(!root.hidden)(view.fxScroll??={})[family]=list.scrollTop;};
    list.onclick=e=>{
      const item=e.target.closest('[data-effect]');
      if(item)launch({family,key:item.dataset.effect,id:selected});
    };
    list.ondragstart=e=>{
      const item=e.target.closest('[data-effect]');
      if(!item)return;
      e.dataTransfer.effectAllowed='copy';
      e.dataTransfer.setData(effectMime,JSON.stringify({project:p.id,revision:p.revision,family,key:item.dataset.effect}));
    };
    if(active)list.querySelector('[data-effect="'+active+'"]')?.focus({preventScroll:true});
    previews(p,view,list,selected,family,loader.signal).catch(()=>{});
  }
  function open(active){
    view.shelf=active;
    const on=active==='effects';
    shelf.dataset.shelf=active;root.hidden=!on;
    for(const b of buttons)b.setAttribute('aria-pressed',b.dataset.binTab===active);
    if(!on){loading.get(root)?.abort();root.querySelector('.fx-cards')?.removeAttribute('data-sample');return;}
    if(!root.firstChild){
      root.innerHTML=`<div class="fx-tabs" role="group" aria-label="效果类别">${
        Object.entries(names).map(([key,name])=>`<button type="button" data-fx-tab="${key}">${name}</button>`).join('')}</div>
        <div class="fx-cards"></div><p class="fx-hint"></p>`;
    }
    for(const b of root.querySelectorAll('[data-fx-tab]'))b.onclick=()=>{view.effectFamily=b.dataset.fxTab;paint();};
    paint();
  }
  for(const button of buttons)button.onclick=()=>open(button.dataset.binTab);
  open(view.shelf||'media');
}
