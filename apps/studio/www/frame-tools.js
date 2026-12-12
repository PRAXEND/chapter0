// Request the exact paused composite through the same renderer as playback.
// A replacement aborts stale work, and temporary frame URLs never enter a project.
export function draftSurface({p,clip,frame,image,status,signal,loaded,route='adjust-frame'}){
  let timer,controller,url;
  function dispose(){
    clearTimeout(timer);controller?.abort();if(url)URL.revokeObjectURL(url);url=null;
    signal.removeEventListener('abort',dispose);
  }
  function show(changes={},delay=180){
    clearTimeout(timer);controller?.abort();
    status.textContent='正在更新…';
    timer=setTimeout(async()=>{
      if(!image.isConnected)return;
      const req=controller=new AbortController();
      try{
        const response=await fetch('/api/projects/'+encodeURIComponent(p.id)+'/'+route,{
          method:'POST',headers:{'Content-Type':'application/json'},signal:req.signal,
          body:JSON.stringify({baseRevision:p.revision,clipId:clip?.id,pictureAdjust:clip?.pictureAdjust,layer:clip?.layer,frame,...changes})});
        if(!response.ok)throw Error((await response.json()).error||'预览失败');
        const blob=await response.blob();
        if(controller!==req||!image.isConnected||req.signal.aborted)return;
        if(url)URL.revokeObjectURL(url);
        image.src=url=URL.createObjectURL(blob);await image.decode();
        if(controller!==req||!image.isConnected||req.signal.aborted)return;
        status.textContent='合成帧 · '+(changes.frame??frame);loaded?.(image);
      }catch(e){if(!req.signal.aborted)status.textContent=e.message;}
    },delay);
  }
  signal.addEventListener('abort',dispose,{once:true});
  return {show,dispose};
}
