import {escapeText as esc} from './track-panel.js';
import {draftSurface} from './frame-tools.js';
import {contentStage} from './motion-clock.js';
import {graphicAnimation,animationNames} from './clip-automation.js';
import {appendLayer,slotsFor,pointOf,placeLayer,previewBox,removeLayer,setSlot,resizeLayer} from './kit-layout.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
const num=(key,value,label,min=0,max=10368000)=>`<label>${label}<input type="number" min="${min}" max="${max}" step="1" data-unit="${key}" value="${value}"></label>`;
const press=(key,label)=>`<button type="button" data-draw="${key}">${label}</button>`;
function slotField(s,i){
  const id=`data-slot="${i}"`,value=esc(s.value);
  if(s.type==='boolean')return `<label class="desk-toggle"><input type="checkbox" ${id} ${s.value?'checked':''}>${esc(s.label)}</label>`;
  const ink=s.type==='color'&&value.length===7;
  return `<label>${esc(s.label)}<input ${id} type="${ink?'color':s.type==='number'?'number':'text'}" value="${value}"
    ${s.type==='number'?'step="any"':'maxlength="4000"'}></label>`;
}

export function templateCanvas(host,{p,view,components,signal,ref,spec,omit=[],origin,report}){
  const edit=!ref,values={},source=structuredClone(spec),stage=contentStage(p.profile,p.style);
  const initial=Math.max(1,Math.round(source.duration*p.profile.fps/source.stage.fps));
  let duration=initial,which=0,start=origin??view.frame;
  const cue=()=>clamp(Math.round(spec.cue*duration/spec.duration),0,duration-1);
  let cursor=clamp(Math.max(cue(),Math.round(duration*.38)),0,duration-1);
  const aspect=p.profile.width/p.profile.height;
  let crop=stage.height<p.profile.height;
  const sorted=components.slice().sort((a,b)=>Number(b.styleId===p.style.id)-Number(a.styleId===p.style.id));
  const label=(row,i)=>String(i+1).padStart(2,'0')+'  '+(components.find(k=>k.id===row.motion?.componentId)?.name||
    row.text?.slice(0,16)||(row.shape==='outline'?'指示框':'图形'));
  const row=()=>spec.layers[which];
  host.innerHTML=`<div class="kit-canvas">
    <div class="kit-preview" style="--ratio:${aspect}">
      <div class="kit-board"><img alt="本工程中的真实合成帧" draggable="false">
        ${edit?'<i aria-hidden="true"></i>':''}</div>
    </div>
    <div class="kit-line"><input type="range" aria-label="预览位置" min="0" max="${duration-1}" value="${cursor}" step="1" data-scrub>
      <output></output></div>
    <div class="kit-line"><small role="status"></small>${crop?press('crop','查看竖屏'):''}${edit?press('cue','设为动作帧'):press('anchor','对齐播放头')}</div>
    <div class="kit-fields" data-timing>${edit?
      num('total',spec.duration,'总长 · 原始帧',1)+num('cue',spec.cue,'动作落点',0,spec.duration-1):
      num('start',start,'起点 · 工程帧')+num('length',duration,'持续帧数',1)}</div>
    <div class="kit-line"><label class="kit-choose">图层<select data-layer></select></label>
      ${edit?press('delete','移除'):''}</div>
    ${edit?`<div class="kit-line"><select data-add aria-label="新图层类型"><option value="title">标题</option><option value="outline">指示框</option>
      <optgroup label="内置 JSX">${sorted.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</optgroup></select>${press('add','＋ 添加层')}</div>`:''}
    <div class="kit-fields" data-props></div>
  </div>`;
  const $=s=>host.querySelector(s),board=$('.kit-board'),marker=$('i'),props=$('[data-props]'),scrub=$('[data-scrub]');
  const unit=k=>$('[data-unit="'+k+'"]'),message=$('small'),drop=$('[data-layer]');
  const getParams=()=>({start,duration,values:{...values}});
  const surface=draftSurface({p,signal,image:$('img'),status:message,route:'creative'});
  let slots=[];
  const viewBox=()=>crop&&row().track!=='caption'?{height:1,top:0}:previewBox(p.profile,stage,row());
  function pointer(){
    const cropped=crop&&row().track!=='caption';
    board.classList.toggle('kit-cropped',cropped);
    board.style.setProperty('--ratio',cropped?stage.width/stage.height:aspect);
    board.style.setProperty('--full',p.profile.height/stage.height);
    const switcher=$('[data-draw="crop"]');
    if(switcher){switcher.hidden=row().track==='caption';switcher.textContent=crop?'查看竖屏':'放大画心';}
    if(!marker)return;
    const pt=pointOf(row()),box=viewBox();
    marker.style.left=pt.x*100+'%';
    marker.style.top=(box.top+pt.y*box.height)*100+'%';
    marker.hidden=cursor<Math.round(row().at*duration/spec.duration)||cursor>=Math.round((row().at+row().duration)*duration/spec.duration);
  }
  function paint(delay=170){
    pointer();
    $('output').textContent=(cursor+1)+' / '+duration+'  ·  ◆ '+(start+cue());
    surface.show({part:'preview',frame:start+cursor,...getParams(),...(edit?{kind:'template',spec,omit}:{ref})},delay);
  }
  function limit(){
    cursor=clamp(cursor,0,duration-1);scrub.max=String(duration-1);scrub.value=String(cursor);
    if(edit){
      unit('cue').max=String(spec.duration-1);
      unit('cue').value=String(spec.cue);
      unit('total').value=String(spec.duration);
    }else{unit('start').value=String(start);unit('length').value=String(duration);}
  }
  function controls(){
    const r=row();
    slots=slotsFor(spec,components).filter(s=>s.layer===which);
    drop.innerHTML=spec.layers.map((r,i)=>`<option value="${i}">${esc(label(r,i))}</option>`).join('');
    drop.value=String(which);
    if(edit)$('[data-draw="delete"]').disabled=spec.layers.length===1;
    const timing=edit?num('offset',r.at,'出场帧')+num('span',r.duration,'图层帧数',1):'';
    const style=edit?`<label>父层<select data-parent><option value="">独立</option>${spec.layers.map((k,i)=>
      i===which?'':`<option value="${i}" ${r.parent===i?'selected':''}>${esc(label(k,i))}</option>`).join('')}</select></label>
      ${r.motion?'':`<label>层动画<select data-anim><option value="keep">保留</option><option value="idle">静止</option>${Object.entries(animationNames).map(([k,v])=>
        `<option value="${esc(k)}">${esc(v)}</option>`).join('')}</select></label>`}
      ${r.text?num('size',Math.round(r.style?.fontSize??spec.stage.height*.08),'字号',1,8192):''}
      ${r.geometry?.width?`<label>宽度 %<input type="number" data-unit="width" min="0.1" max="200" step=".1" value="${Math.round(r.geometry.width*1000)/10}"></label>`:''}`:'';
    props.innerHTML=timing+slots.map(slotField).join('')+style;
    if(edit)unit('offset').max=String(10368000-r.duration);
    if(edit)unit('span').max=String(10368000-r.at);
    pointer();
  }
  function focusLayer(){
    const r=row(),ratio=duration/spec.duration;
    cursor=clamp(cursor,Math.round(r.at*ratio),Math.max(0,Math.round((r.at+r.duration)*ratio)-1));
    limit();controls();paint();
  }
  function updateTotal(){
    spec.duration=Math.max(spec.duration,...spec.layers.map(r=>r.duration+r.at));
    spec.cue=Math.min(spec.cue,spec.duration-1);
    duration=Math.max(1,Math.round(spec.duration*p.profile.fps/spec.stage.fps));
    limit();
  }
  function attempt(fn){
    report('');
    try{fn();}catch(e){report(e.message);limit();controls();}
  }
  scrub.oninput=()=>{cursor=Number(scrub.value);paint(65);};
  drop.onchange=()=>{which=Number(drop.value);focusLayer();};
  host.oninput=e=>{
    const field=e.target;
    if(field.dataset.slot===undefined)return;
    const slot=slots[Number(field.dataset.slot)];
    const v=field.type==='checkbox'?field.checked:field.type==='number'?field.valueAsNumber:field.value;
    setSlot(spec,slot,v);
    drop.selectedOptions[0].textContent=label(row(),which);
    if(!edit)values[slot.name]=v;
    paint();
  };
  host.onchange=e=>{
    const field=e.target,key=field.dataset.unit;
    if(!key&&!field.matches('[data-parent],[data-anim]'))return;
    attempt(()=>{
      if(!field.checkValidity()||key&&!Number.isFinite(field.valueAsNumber))throw Error('数值不在可用范围内。');
      const r=row(),v=field.valueAsNumber;
      if(field.hasAttribute('data-parent')){
        if(field.value==='')delete r.parent;
        else {
          const id=Number(field.value),seen=new Set([which]);
          for(let n=id;n!=null;n=spec.layers[n].parent){
            if(seen.has(n))throw Error('父子关系不能构成循环。');
            seen.add(n);
          }
          r.parent=id;
        }
      }
      if(field.hasAttribute('data-anim')){
        if(field.value==='idle')delete r.keyframes;
        else if(field.value!=='keep')r.keyframes=graphicAnimation(r,field.value,spec.stage.fps);
      }
      if(key==='start')start=v;
      if(key==='length')duration=v;
      if(key==='cue')spec.cue=v;
      if(key==='total'){
        if(v<Math.max(...spec.layers.map(c=>c.at+c.duration)))throw Error('请先缩短超出范围的图层。');
        spec.duration=v;
      }
      if(key==='offset')r.at=v;
      if(key==='span')resizeLayer(r,v);
      if(key==='size')(r.style??={}).fontSize=v;
      if(key==='width'){
        const ratio=v/(100*r.geometry.width);
        r.geometry.width=v/100;
        if(r.geometry.height)r.geometry.height=Math.min(2,r.geometry.height*ratio);
      }
      if(edit)updateTotal();else limit();
      if(key==='span'||key==='offset')focusLayer();else paint();
    });
  };
  host.onclick=e=>{
    const key=e.target.closest('[data-draw]')?.dataset.draw;
    if(!key)return;
    attempt(()=>{
      if(key==='crop')crop=!crop;
      if(key==='cue')spec.cue=Math.min(spec.duration-1,Math.round(cursor*spec.duration/duration));
      if(key==='anchor'){
        if(view.frame<cue())throw Error('播放头前没有足够的动画时间，请向后移动播放头或调整模板起点。');
        start=view.frame-cue();
      }
      if(key==='add'){
        const id=$('[data-add]').value;
        appendLayer(spec,id,components.find(k=>k.id===id));which=spec.layers.length-1;
      }
      if(key==='delete'){removeLayer(spec,which);which=Math.max(0,which-1);}
      focusLayer();
    });
  };
  if(edit){
    board.classList.add('can-drag');
    const move=e=>{
      const bounds=board.getBoundingClientRect(),box=viewBox();
      const fraction=v=>Math.round(clamp(v,0,1)*10000)/10000;
      placeLayer(row(),{x:fraction((e.clientX-bounds.left)/bounds.width),y:fraction(((e.clientY-bounds.top)/bounds.height-box.top)/box.height)});
      pointer();
    };
    board.onpointerdown=e=>{
      if(e.button!==0)return;
      e.preventDefault();board.setPointerCapture(e.pointerId);move(e);
    };
    board.onpointermove=e=>{if(board.hasPointerCapture(e.pointerId))move(e);};
    board.onlostpointercapture=()=>paint(10);
  }
  controls();paint(15);
  return {getParams,spec};
}
