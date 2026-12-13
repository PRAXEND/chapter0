// Monitoring overlays live in WKWebView only. A frozen reference is owned by
// the open editor, never serialized, measured, exported or sent to Codex.
export function guideControls(){
  return `<button type="button" id="viewer-tools" popovertarget="viewer-menu" title="监看工具与画面对比" aria-label="监看工具">
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M3 9V5h5m8 0h5v4m0 6v4h-5m-8 0H3v-4M8 12h8m-4 4V8"/></svg></button>
    <section id="viewer-menu" popover="auto" aria-label="监看工具">
      <div class="tool-heading"><b>监看</b><small>仅本机预览</small></div>
      <div class="viewer-choices"></div>
      <div class="viewer-guides"><button type="button" data-composition-guide="thirds">三分线</button>
        <button type="button" data-composition-guide="safe">安全框</button><button type="button" data-composition-guide="center">中心线</button></div>
      <div class="viewer-compare"><button type="button" data-compare="take">定为参考帧</button><button type="button" data-compare="toggle">分屏对比</button>
        <button type="button" data-compare="discard">清除</button></div>
      <small class="viewer-hint" role="status"></small>
    </section>`;
}
const frameLabel=(f,fps)=>Math.floor(f/fps)+' 秒 '+f%fps+' 帧';
export function bindGuides({monitor,screen,view,player,p,quality,zoom}){
  const button=monitor.querySelector('#viewer-tools'),menu=monitor.querySelector('#viewer-menu');
  const form=menu.querySelector('.viewer-choices');
  const state=view.guides??={mode:'',wipe:50};
  if(state.reference&&state.aspect!==p.profile.width/p.profile.height){
    state.reference=null;state.visible=false;
  }
  const overlay=document.createElement('div');
  overlay.className='viewer-overlays';
  overlay.innerHTML=`<div class="ref-picture"></div>
    <div class="ref-split" role="slider" tabindex="0" aria-label="参考帧分隔线" aria-valuemin="0" aria-valuemax="100"><span></span></div>
    <svg class="composition-guide" viewBox="0 0 300 300" preserveAspectRatio="none" aria-hidden="true">
      <path class="thirds" d="M0 100H300M0 200H300M100 0V300M200 0V300"/>
      <g class="safe"><rect x="15" y="15" width="270" height="270"/><rect x="30" y="30" width="240" height="240" stroke-dasharray="5,4"/></g>
      <path class="center" d="M0 150H300 M150 0V300"/></svg>`;
  screen.append(overlay);
  const split=overlay.querySelector('.ref-split'),picture=overlay.querySelector('.ref-picture');
  const hint=menu.querySelector('.viewer-hint');
  const controls=[...menu.querySelectorAll('button[data-compare]')];
  for(const [el,title] of [[quality,'播放精度'],[zoom,'预览缩放']]){
    const field=document.createElement('label'),select=el.cloneNode(true);
    select.id=el.id+'-choice';select.value=el.value;
    select.onchange=()=>{el.value=select.value;el.dispatchEvent(new Event('change',{bubbles:true}));};
    field.append(title,select);form.append(field);
  }
  const wipe=value=>{
    state.wipe=Math.round(Math.min(100,Math.max(0,value)));
    overlay.style.setProperty('--wipe',state.wipe+'%');
    split.setAttribute('aria-valuenow',state.wipe);
  };
  const update=()=>{
    const open=!!(state.visible&&state.reference);
    for(const el of menu.querySelectorAll('[data-composition-guide]'))el.setAttribute('aria-pressed',String(state.mode===el.dataset.compositionGuide));
    overlay.dataset.compositionGuide=state.mode;
    split.hidden=picture.hidden=!open;
    if(open)picture.replaceChildren(state.reference);
    else picture.replaceChildren();
    controls[1].disabled=controls[2].disabled=!state.reference;
    controls[1].setAttribute('aria-pressed',String(open));
    controls[0].textContent=state.reference?'更新参考帧':'定为参考帧';
    const guide=state.mode==='safe'?'外框 5%，内框 10%。':'';
    hint.textContent=guide+(state.reference?'参考 · v'+state.revision+' · '+frameLabel(state.frame,p.profile.fps)+(open?'　左侧参考，右侧实时。拖动分隔线比较。':''):'暂停后可保存当前预览作为对比。');
    button.classList.toggle('on',!!state.mode||open);wipe(state.wipe);
  };
  const place=()=>{
    if(!menu.matches(':popover-open'))return;
    const rect=button.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;
    menu.style.left=Math.max(8,Math.min(innerWidth-w-8,rect.right-w))+'px';
    menu.style.top=Math.max(8,Math.min(innerHeight-h-8,rect.top-h-9))+'px';
  };
  menu.ontoggle=()=>{
    if(!menu.matches(':popover-open'))return;
    const choices=form.querySelectorAll('select');
    choices[0].value=quality.value;choices[1].value=zoom.value;
    update();place();
  };
  menu.onclick=e=>{
    const {compositionGuide:guide,compare}=e.target.closest('button')?.dataset||{};
    if(guide)state.mode=state.mode===guide?'':guide;
    if(compare==='take'){
      const t=player(),frame=t?.displayedFrame,trial=screen.querySelector('#trial-frame');
      const image=trial||t?.currentImage(frame);
      if(!t||t.playing||frame==null||!image||frame!==t.frame){
        hint.textContent='请先暂停，等选中帧显示后再试。';return;
      }
      const width=image.videoWidth||image.naturalWidth,height=image.videoHeight||image.naturalHeight;
      if(!width||!height){hint.textContent='还没有可用的画面。';return;}
      const ratio=Math.min(1,1920/Math.max(width,height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      Object.assign(state,{reference:canvas,visible:true,aspect:p.profile.width/p.profile.height,revision:p.revision,frame,wipe:50});
    }
    if(compare==='toggle')state.visible=!state.visible;
    if(compare==='discard'){state.reference=null;state.visible=false;}
    update();place();
  };
  const move=e=>{
    const r=overlay.getBoundingClientRect();if(r.width)wipe((e.clientX-r.left)*100/r.width);
  };
  split.onpointerdown=e=>{if(e.button===0){e.stopPropagation();split.setPointerCapture(e.pointerId);move(e);}};
  split.onpointermove=e=>{if(split.hasPointerCapture(e.pointerId))move(e);};
  split.ondblclick=e=>{e.stopPropagation();wipe(50);};
  split.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.stopPropagation();e.preventDefault();
    wipe(e.key==='Home'?0:e.key==='End'?100:state.wipe+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?10:1));
  };
  update();
  window.addEventListener('resize',place);
  return ()=>{
    window.removeEventListener('resize',place);overlay.remove();form.replaceChildren();menu.onclick=menu.ontoggle=null;
  };
}
