// Runs inside the actual monitor UI. Read native media state in addition to
// the timeline counter so a synchronous slider change cannot count as a seek.
export async function editorMonitor(quality){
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
  await ready(settled);
  let stream=null;
  const state={
    get output(){return {stream:!!stream};},
    get counts(){
      const q=stream?.getVideoPlaybackQuality();
      if(q)return {total:q.totalVideoFrames,dropped:q.droppedVideoFrames};
    },
    get error(){return !range.isConnected?'预览窗口意外重载':null;}
  };
  const transport={
    get playing(){return play.textContent==='暂停';},
    get displayedFrame(){return range.valueAsNumber;},
    async seek(n){
      range.value=n;
      range.dispatchEvent(new Event('change',{bubbles:true}));
      await ready(()=>settled()&&range.valueAsNumber===n);
      const v=visible();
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
