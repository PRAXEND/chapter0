// Runs inside the actual monitor UI. Read native media state in addition to
// the timeline counter so a synchronous slider change cannot count as a seek.
export async function editorMonitor(quality,cold=false){
  const $=s=>document.querySelector(s),tick=()=>new Promise(r=>requestAnimationFrame(r));
  async function ready(test){
    const start=performance.now();
    while(!test()){
      if(performance.now()-start>15000)throw Error('监视器未就绪 · '+$('#monitor-status')?.textContent);
      await tick();
    }
  }
  await ready(()=>$('#monitor-seek')?.max==='1799');
  const original=$('#monitor-quality');
  if(original.value!==quality){
    original.value=quality;original.dispatchEvent(new Event('change',{bubbles:true}));
    await ready(()=>$('#monitor-quality')!==original&&$('#monitor-quality')?.value===quality&&$('#monitor-seek')?.max==='1799');
  }
  const range=$('#monitor-seek'),play=$('#monitor-play'),status=$('#monitor-status'),panel=$('#player').parentElement;
  const videos=[...panel.querySelectorAll('video')],visible=()=>videos.find(v=>v.style.display!=='none'&&v.style.visibility==='visible');
  const settled=()=>visible()&&!visible().seeking&&visible().readyState>=2&&status.textContent.startsWith('工程预览');
  for(const v of videos)v.muted=true;
  const still=()=>[...panel.querySelectorAll('img')].some(img=>img.style.display!=='none'&&img.complete&&img.naturalWidth);
  await ready(cold?()=>still()&&status.textContent.startsWith('工程预览'):settled);
  let stream=null,current;
  const perSeek=[];
  for(const [i,video] of videos.entries()){
    for(const event of ['loadstart','loadedmetadata','seeked','loadeddata']){
      video.addEventListener(event,()=>{
        if(current)current.events.push([i,event,Math.round(performance.now()-current.at)]);
      });
    }
  }
  const state={
    get output(){return {stream:!!stream};},
    get counts(){
      const q=stream?.getVideoPlaybackQuality();
      if(q)return {total:q.totalVideoFrames,dropped:q.droppedVideoFrames};
    },
    get error(){return !range.isConnected?'预览窗口意外重载':null;}
  };
  const transport={
    perSeek,
    get playing(){return play.textContent==='暂停';},
    get displayedFrame(){return range.valueAsNumber;},
    async seek(n){
      current={frame:n,at:performance.now(),events:[]};
      range.value=n;
      range.dispatchEvent(new Event('change',{bubbles:true}));
      await ready(()=>settled()&&range.valueAsNumber===n);
      const v=visible();
      const {at,events}=current;
      const network=performance.getEntriesByType('resource')
        .filter(r=>r.startTime>=at&&r.name.includes('/playback'))
        .map(r=>[r.initiatorType,Math.round(r.startTime-at),Math.round(r.duration)]);
      perSeek.push({frame:n,visible:videos.indexOf(v),ms:Math.round(performance.now()-at),events,network});
      current=null;
      if(Math.abs(v.currentTime*30-n%180)>.55)throw Error('画面没有停在工程帧 '+n+' · '+v.currentTime);
    },
    async play(){
      play.click();
      await ready(()=>visible()?.src.startsWith('blob:')&&!visible().paused);
      stream=visible();
    },
    destroy(){}
  };
  return {panel,transport,state};
}

// Enabled only for timing investigations. Keep the event loop, media clock
// and visibility readings separate from pass/fail. No change to the player.
export function playbackWitness(panel){
  const events={timers:[],media:[],visibility:[]};
  const now=()=>performance.now(),at=now();
  let nextJS=at,lastVideo=at,shown=0,done=false,watch;
  const visibility=()=>events.visibility.push([Math.round(now()-at),document.visibilityState]);
  visibility();document.addEventListener('visibilitychange',visibility);
  const timerId=setInterval(()=>{
    const t=now();
    if(t-nextJS>=60)events.timers.push([Math.round(t-at),Math.round(t-nextJS)]);
    nextJS=t;
  },20);
  const video=Array.from(panel.querySelectorAll('video')).find(v=>v.src.startsWith('blob:')&&!v.paused);
  function trace(_,meta){
    if(done)return;
    const time=now();
    if(time-lastVideo>=65)events.media.push({at:Math.round(time-at),gap:Math.round(time-lastVideo),
      mediaMs:Math.round(meta.mediaTime*1000),presented:meta.presentedFrames-shown,
      ready:video.readyState,clockDeltaMs:Math.round((video.currentTime-meta.mediaTime)*1000)});
    shown=meta.presentedFrames;lastVideo=time;
    watch=video.requestVideoFrameCallback(trace);
  }
  watch=video?.requestVideoFrameCallback?.(trace);
  return ()=>{
    done=true;
    if(watch!=null)video.cancelVideoFrameCallback?.(watch);
    clearInterval(timerId);
    document.removeEventListener('visibilitychange',visibility);
    return events;
  };
}
