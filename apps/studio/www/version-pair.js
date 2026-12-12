import {draftSurface} from './frame-tools.js';

// The same frame is inspected in both revisions. Videos are generated on
// demand and kept only until the playhead moves or the sheet closes.
export function versionPair(host,p,{before,first,last,frame,signal}){
  const at=frame>=first&&frame<last?frame:Math.floor((last+first-1)/2);
  const takes=[{revision:before,title:'修改前'},{revision:p.revision,title:'当前'}];
  host.innerHTML=takes.map(({title})=>`<div><button type="button" data-pair-zoom aria-label="放大或收起${title}的画面" aria-expanded="false">
    <img alt="${title}"></button><small></small></div>`).join('')+
    `<input aria-label="对照帧" data-pair-at type="range" min="${first}" max="${last-1}" value="${at}">
     <section><div class="kit-line"><button type="button" data-audition>前后连播</button>
       <small role="status">同一时间 · 各约 4 秒</small></div>
       <video controls hidden playsinline preload="auto" aria-label="前后对照片段"></video></section>`;
  const $=s=>host.querySelector(s),slider=$('input'),video=$('video'),status=$('[role=status]'),btn=$('[data-audition]');
  let controller,index;
  const samples=Array.from(host.querySelectorAll(':scope > div'),(n,i)=>{
    const {revision,title}=takes[i],note=n.querySelector('small');
    const surface=draftSurface({p,route:'version-frame',image:n.querySelector('img'),status:note,signal,
      loaded:()=>{note.textContent=title+' · '+slider.value+'f';}});
    n.querySelector('button').onclick=()=>{
      const big=host.classList.toggle('expanded');
      for(const b of host.querySelectorAll('[data-pair-zoom]'))b.setAttribute('aria-expanded',String(big));
    };
    return ()=>surface.show({revision,frame:Number(slider.value)},80);
  });
  function stop(message='同一时间 · 各约 4 秒'){
    controller?.abort();controller=null;video.onended=null;
    video.pause();video.removeAttribute('src');video.load();video.hidden=true;
    for(const take of takes){if(take.url)URL.revokeObjectURL(take.url);delete take.url;}
    status.textContent=message;btn.textContent='前后连播';
  }
  async function play(i,owner){
    if(owner.signal.aborted)return;
    index=i;
    const take=takes[i];
    status.textContent=take.title+' · '+take.range;
    video.src=take.url;video.hidden=false;
    video.onended=()=>{
      if(owner.signal.aborted)return;
      if(!i)play(1,owner);
      else{status.textContent='已播完 · '+take.range;btn.textContent='重新连播';}
    };
    try{await video.play();}
    catch(e){
      if(owner.signal.aborted||i!==index)return;
      if(e.name==='NotAllowedError')status.textContent=take.title+' · 点播放开始';
      else stop('无法播放，请重新加载。');
    }
  }
  btn.onclick=async()=>{
    if(controller){
      if(index===1&&video.ended){btn.textContent='停止';return play(0,controller);}
      return stop();
    }
    const owner=controller=new AbortController();
    btn.textContent='取消';
    try{
      for(const take of takes){
        status.textContent='正在准备'+take.title+'…';
        const r=await fetch('/api/projects/'+encodeURIComponent(p.id)+'/version-clip',{
          method:'POST',headers:{'Content-Type':'application/json'},signal:owner.signal,
          body:JSON.stringify({baseRevision:p.revision,previous:before,revision:take.revision,frame:Number(slider.value)})});
        if(!r.ok)throw Error((await r.json()).error||'生成预览失败。');
        const blob=await r.blob();
        if(owner.signal.aborted)return;
        take.range=r.headers.get('X-From-Frame')+'–'+(Number(r.headers.get('X-To-Frame'))-1)+' 帧';
        take.url=URL.createObjectURL(blob);
      }
      btn.textContent='停止';await play(0,owner);
    }catch(e){if(!owner.signal.aborted)stop(e.message);}
  };
  slider.oninput=()=>{if(controller)stop();samples.forEach(fn=>fn());};
  slider.oninput();
  signal.addEventListener('abort',()=>stop(),{once:true});
}
