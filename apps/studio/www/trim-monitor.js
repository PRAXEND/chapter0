import {timecodeAt,parseTimecode,sourceTimestamp} from './frame-clock.js';

const clamp=(value,min,max)=>Math.max(min,Math.min(value,max));

// Reuse two decoders for the gesture. Each has at most one seek in flight
// plus the most recent target. Unsupported codecs use an exact still.
export function trimMonitor(host,p,format){
  const slots=[];
  function make(k,asset){
    const figure=document.createElement('figure'),caption=document.createElement('figcaption');
    const source='/api/projects/'+encodeURIComponent(p.id)+'/assets/'+encodeURIComponent(k.assetId);
    const poster=document.createElement('img'),text=document.createElement('div');
    text.textContent=k.text||asset?.name||'片段';
    let video=null,target=null,at=0,fallback=false,timer;
    function still(){
      clearTimeout(timer);
      timer=setTimeout(()=>{
        if(figure.isConnected)poster.src=source+'/thumb?ms='+Math.round(at*1000);
      },asset.kind==='image'?0:45);
    }
    function seek(){
      if(!video||!video.readyState||video.seeking||target==null||fallback)return;
      const time=target;target=null;
      if(Math.abs(video.currentTime-time)>.0001)video.currentTime=time;
    }
    if(['video','image'].includes(asset?.kind)){
      if(asset.kind==='video'){
        video=document.createElement('video');
        video.playsInline=true;video.muted=true;video.preload='auto';
        video.onloadedmetadata=video.onloadeddata=video.onseeked=seek;
        video.onerror=()=>{
          if(!figure.isConnected)return;
          fallback=true;video.replaceWith(poster);still();
        };
        video.src=source;figure.append(video);
      }else figure.append(poster);
    }else figure.append(text);
    figure.append(caption);
    return {id:k.id,figure,close(){
      clearTimeout(timer);
      if(video){video.onerror=video.onseeked=video.onloadedmetadata=video.onloadeddata=null;video.pause();video.removeAttribute('src');video.load();}
      figure.remove();
    },show(n,label){
      n=Math.max(0,n);
      const fps=p.profile.fps,sourceRate=asset?.frameRate;
      const tc=sourceRate&&asset.sourceTimecode&&parseTimecode(asset.sourceTimecode,sourceRate);
      const clock=Number.isSafeInteger(tc)?timecodeAt(tc+Math.floor(n*sourceRate/fps+.00001),sourceRate,asset.sourceTimecode.includes(';')):format(Math.round(n));
      caption.textContent=label+' · '+clock;poster.alt=label;
      if(video)video.setAttribute('aria-label',caption.textContent);
      at=asset?.kind==='image'?0:clamp(n/fps,0,Math.max(0,(asset?.duration||0)-.001));
      if(video&&!fallback){
        target=sourceTimestamp(asset,Math.min(asset.duration-.0001,at+.1/(sourceRate||fps)));seek();
      }else if(fallback||asset?.kind==='image')still();
    }};
  }
  const clear=()=>{for(const s of slots)s.close();slots.length=0;};
  return {clear,show(samples){
    if(samples.length!==slots.length||samples.some(([k],i)=>slots[i].id!==k.id)){
      clear();
      for(const [k] of samples){
        const slot=make(k,p.assets.find(a=>a.id===k.assetId));
        host.append(slot.figure);slots.push(slot);
      }
    }
    samples.forEach(([,n,label],i)=>slots[i].show(n,label));
  }};
}

export function liveTrim(form,fps,move){
  let tick=0,rate=0;
  const keys=form.querySelector('.trim-keys');
  const stop=()=>{
    cancelAnimationFrame(tick);rate=0;
    keys.querySelectorAll('[aria-pressed]').forEach(b=>b.setAttribute('aria-pressed','false'));
  };
  const play=sign=>{
    const speed=Math.sign(rate)===sign?Math.min(Math.abs(rate)*2,4):1;
    stop();
    if(!sign)return;
    let last=performance.now();rate=sign*speed;
    keys.querySelector('[data-dir="'+sign+'"]').setAttribute('aria-pressed','true');
    function step(now){
      const n=Math.floor((now-last)*fps*speed/1000);
      if(n>0){
        last+=n*1000/(fps*speed);
        if(!move(n*sign))return stop();
      }
      tick=requestAnimationFrame(step);
    }
    tick=requestAnimationFrame(step);
  };
  const act=key=>{
    if(key==='j'||key==='l')play(key==='j'?-1:1);
    else stop();
  };
  keys.onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.dataset.dir!=null)play(Number(b.dataset.dir));
    else {stop();move(Number(b.dataset.step));}
  };
  form.addEventListener('keydown',e=>{
    if(e.metaKey||e.altKey||e.ctrlKey||e.target.closest('select,textarea,[type=number]'))return;
    const key=e.key.toLowerCase();
    if(!['j','k','l','arrowleft','arrowright'].includes(key))return;
    e.stopPropagation();e.preventDefault();
    if(key.startsWith('arrow')){stop();move((e.shiftKey?5:1)*(key==='arrowleft'?-1:1));}
    else if(!e.repeat)act(key);
  });
  form.addEventListener('input',stop);
  form.addEventListener('submit',stop);
  return stop;
}
