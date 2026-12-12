import {openStream,streamSupport} from './media-stream.js';
import {activeClips} from './tracks.js';
// All public positions are integer frames on the project clock, including when a video
// element happens to be playing a six-second local window.
const lengthOf=p=>(p?activeClips(p):[]).reduce((n,c)=>c.hidden||c.enabled===false?n:Math.max(n,c.start+c.duration),0);
const aborted=()=>new DOMException('播放请求已取代','AbortError');
const matches=(d,f)=>d&&d.source!=='frame'&&d.fromFrame<=f&&f<d.toFrame;
function waitFor(element,events,ready,signal,recover){
  signal.throwIfAborted();
  if(ready())return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const finish=err=>{clearTimeout(timer);clearInterval(poll);for(const e of events)element.removeEventListener(e,check);element.removeEventListener('error',failed);signal.removeEventListener('abort',cancel);err?reject(err):resolve();};
    const check=()=>{if(ready())finish();},cancel=()=>finish(signal.reason||aborted());
    const failed=()=>finish(Object.assign(Error('这份预览暂时无法解码。'),{decoder:true}));
    const timer=setTimeout(()=>finish(Error('读取本地预览超时。')),18000);
    // WebKit can coalesce loadeddata and seeked when switching a warm buffer
    // during a scrub. Check the current media state even if no event arrives.
    const poll=setInterval(()=>{
      try{if(ready())finish();else if(!signal.aborted)recover?.();}
      catch(error){finish(error);}
    },200);
    for(const e of events)element.addEventListener(e,check);
    element.addEventListener('error',failed,{once:true});signal.addEventListener('abort',cancel,{once:true});
    if(signal.aborted)cancel();else check();
  });
}
const timeFrame=(seconds,fps)=>Math.floor(seconds*fps+0.00005);
export function createTimelinePlayer({project:initial,jobs=[],video,onFrame=()=>{},onState=()=>{},frame:initialFrame=0,request=fetch,quality='auto',range=()=>null,preload=true}){
  const doc=video.ownerDocument,host=video.parentElement,buffer=doc.createElement('video'),images=[doc.createElement('img'),doc.createElement('img')];
  const videos=[video,buffer],saved=videos.map(v=>({controls:v.controls,display:v.style.display,visibility:v.style.visibility}));
  buffer.className=video.className;
  for(const v of videos){v.playsInline=true;v.preload='auto';v.controls=false;}
  for(const img of images){img.alt='当前工程帧';img.draggable=false;Object.assign(img.style,{width:'100%',height:'100%',objectFit:'contain',display:'none'});}
  buffer.style.display='none';host.append(buffer,...images);
  let p=null,length=0,position=0,playing=false,status='empty',source=null,error=null,dead=false;
  let epoch=0,task=new AbortController(),front=0,timer=0,tick=null,readyNext=null,ended=false,full=null,jobStamp='';
  let slots=[null,null],known=new Map(),lastSeekAt=0,scrubbing=null,displayedFrame=null,visible=null,imageFront=0;
  let streamError=null,idle=null,prefetch=null;
  let output=null,rate=1,baseline=null,counts=null,statsAt=0;
  const qualityOf=v=>{
    const q=v.getVideoPlaybackQuality?.();
    return q?{total:q.totalVideoFrames,dropped:q.droppedVideoFrames}:null;
  };
  function account(v){
    const current=qualityOf(v);
    if(!current||!baseline)return;
    counts??={total:0,dropped:0};
    for(const k of ['total','dropped'])counts[k]+=Math.max(0,current[k]-baseline[k]);
    baseline=current;
  }
  const state=()=>({status,playing,source,error,frame:position,displayedFrame,length,output,rate,counts:counts&&{...counts}});
  function notify(next,origin=source,failure=null){status=next;source=origin;error=failure;onState(state());}
  function mark(next){next=Math.min(Math.max(0,next),Math.max(0,length-1));if(position!==next){position=next;onFrame(position);}}
  function present(index){visible='video';for(const img of images)img.style.display='none';videos.forEach((v,i)=>{v.style.display=i===index?'':'none';v.style.visibility=i===index?'visible':'hidden';});}
  function blank(){visible=null;displayedFrame=null;for(const img of images)img.style.display='none';for(const v of videos)v.style.visibility='hidden';}
  function stopTick(){if(tick!==null){videos[front].cancelVideoFrameCallback?.(tick);tick=null;}}
  // A prepared window can be decoded into the spare video element while
  // we keep the exact paused frame on screen. It owns a separate cancel
  // scope since a seek within that window does not change its media bytes.
  let parked=null;
  function dropPark(){
    const standby=parked;
    if(!standby)return;
    parked=null;
    standby.controller.abort(aborted());
    if(!slots[standby.index]&&standby.index!==front){
      standby.video.removeAttribute('src');standby.video.load();
    }
  }
  function prime(d,f){
    if(!preload||streamError||playing||dead||scrubbing||doc.hidden||!host.isConnected||
       d.source!=='window'||d.toFrame>=length||!streamSupport(videos[0])||parked?.url===d.url)return;
    dropPark();
    const index=1-front,video=videos[index],controller=new AbortController();
    const standby=parked={index,video,controller,url:d.url};
    slots[index]=null;
    // When the next window is already prepared, warm the checked descriptor
    // alongside the decoder. Do not render anything in response to a jump.
    if(!known.has(d.toFrame))describe(d.toFrame,'cached',controller.signal).catch(()=>{});
    const failed=e=>{
      if(standby.fail)standby.fail(e);
      else if(parked===standby)dropPark();
    };
    standby.pending=openStream({video,first:d,at:f,request,describe,signal:controller.signal,failed,
      reserve:begin=>{standby.begin=begin;}}).catch(()=>{if(parked===standby)dropPark();return null;});
  }
  async function adopt(standby,d,f,signal,failed){
    parked=null;
    const {controller,video}=standby;
    const stop=()=>controller.abort(aborted());
    signal.addEventListener('abort',stop,{once:true});
    standby.fail=failed;
    const stream=await standby.pending;
    signal.throwIfAborted();
    if(!stream||controller.signal.aborted){signal.removeEventListener('abort',stop);return;}
    try{
      const at=(f-d.fromFrame)/d.fps;
      if(Math.abs(video.currentTime-at)>.0001)video.currentTime=at;
      await waitFor(video,['seeked','loadeddata','canplay','timeupdate'],
        ()=>!video.seeking&&video.readyState>=2&&Math.abs(video.currentTime-at)<.5/d.fps,signal);
      signal.throwIfAborted();standby.begin();return stream;
    }catch(e){stop();throw e;}
  }
  function warm(){
    if(!preload||!doc.defaultView||!length||dead||playing||scrubbing||full||doc.hidden)return;
    const f=position;
    if(idle)clearTimeout(idle);
    // Render the next two local intervals only while idle. An ordinary seek,
    // revision or playback request cancels the speculative work.
    idle=setTimeout(async()=>{
      idle=null;
      const warmup=prefetch=new AbortController(),{signal}=warmup;
      try{
        for(let next=f,i=0;i<2&&next<length;i++){
          if(signal.aborted||playing||doc.hidden||dead||!host.isConnected)return;
          const d=await describe(next,i?'append':'play',signal);
          if(d.source!=='window')return;
          if(!i&&!signal.aborted&&position===f)prime(d,f);
          next=d.toFrame;
        }
      }catch{ /* An offline item surfaces on actual playback, not on prefetch. */ }
      finally{if(warmup===prefetch)prefetch=null;}
    },650);
  }
  function invalidate(keepWarm=false){
    clearTimeout(idle);idle=null;
    if(!keepWarm){prefetch?.abort(aborted());prefetch=null;}
    scrubbing=null;epoch++;task.abort(aborted());task=new AbortController();clearTimeout(timer);timer=0;
    stopTick();readyNext=null;for(const v of videos)v.pause();
    return epoch;
  }
  const alive=(n)=>!dead&&n===epoch;
  function handle(e,n){if(!alive(n)||task.signal.aborted)return;playing=false;known.clear();full=null;notify('error',source,e?.message||'预览读取失败。');}
  async function describe(f,mode,signal){
    if(matches(full,f))return full;
    const cached=mode==='append'?known.get(f):[...known.values()].find(d=>matches(d,f)&&(mode==='still'||(mode==='reverse'?f-d.fromFrame>=Math.min(2*d.fps,f):d.toFrame-f>=Math.min(2*d.fps,length-f))));if(cached)return cached;
    const fast=mode==='still'&&scrubbing&&['source','auto'].includes(quality);
    const level=fast?(p.profile.width*p.profile.height>=1920*1080?'quarter':'half'):quality;
    const q=new URLSearchParams({revision:String(p.revision),frame:String(f),mode,quality:level});
    const result=await request('/api/projects/'+encodeURIComponent(p.id)+'/playback?'+q,{signal,cache:'no-store'});
    const d=await result.json();signal.throwIfAborted();
    if(!result.ok)throw Error(d.error||'读取时间线预览失败。');
    if(!d&&mode==='cached')return;
    if(d.revision!==p.revision||d.fps!==p.profile.fps||d.length!==length||d.fromFrame>f||f>=d.toFrame)
      throw Error('预览版本或时间码已改变。');
    if(fast)return {...d,interactive:true};
    if(d.source==='cut')full=d;
    else if(d.source==='window'){known.set(d.fromFrame,d);if(known.size>8)known.delete(known.keys().next().value);}
    return d;
  }
  async function loadVideo(index,d,f,paused,signal){
    const v=videos[index],reuse=!v.error&&slots[index]?.url===d.url;
    if(!reuse){
      if(parked?.index===index)dropPark();
      v.pause();slots[index]=d;v.preload='auto';v.src=d.url;v.load();
    }
    await waitFor(v,['loadedmetadata','durationchange','loadeddata'],()=>v.readyState>=1,signal);
    // A paused scrub lands inside the frame, avoiding media time quantization on WebKit.
    // Continuous segments begin on the exact sample boundary so none of their audio is lost.
    const time=(f-d.fromFrame+(paused ? .35 : 0))/d.fps;
    if(Math.abs(v.currentTime-time)>.001)v.currentTime=time;
    const offTarget=()=>Math.abs(v.currentTime-time)>=.5/d.fps;
    let retries=0;
    await waitFor(v,['seeked','loadeddata','canplay','timeupdate'],()=>!v.seeking&&v.readyState>=2&&!offTarget(),signal,()=>{
      // If the decoder reports a settled, wrong position, retry only while we
      // still own the buffer. Never chase a seek that is already in flight.
      if(retries<3&&slots[index]?.url===d.url&&v.readyState>=1&&!v.seeking&&offTarget()){
        retries++;v.currentTime=time;
      }
    });
    return v;
  }
  // During a long editing session the server can evict a prepared window
  // while its descriptor is still known here. Resolve once more on a native
  // load failure. A fresh resolution can be an image, a repaired window or
  // the new matching export. Never retry a cancelled or superseded request.
  async function checkedVideo(index,d,f,mode,signal){
    const paused=mode!=='play';
    try{await loadVideo(index,d,f,paused,signal);return d;}
    catch(error){
      signal.throwIfAborted();
      if(!error.decoder)throw error;
      if(parked?.url===d.url)dropPark();
      if(full?.url===d.url)full=null;
      for(const [frame,item] of known)if(item.url===d.url)known.delete(frame);
      slots[index]=null;
      const fresh=await describe(f,mode,signal);
      signal.throwIfAborted();
      if(fresh.source!=='frame')await loadVideo(index,fresh,f,paused,signal);
      return fresh;
    }
  }
  function mayPresent(f,n){
    if(!alive(n))return false;
    // A same-gesture sample can catch up with the finger. A late sample from the
    // outgoing direction must not replace a frame which is already closer.
    return !scrubbing||position===f||displayedFrame==null||Math.abs(position-f)<Math.abs(position-displayedFrame);
  }
  async function showFrame(f,n){
    const signal=task.signal;lastSeekAt=Date.now();
    try{
      let d=await describe(f,'still',signal),index;
      if(!mayPresent(f,n))return;
      if(d.source!=='frame'){
        // Seek offscreen so WebKit cannot paint a black decoder surface or an old
        // seek while reading a different GOP or moving between windows.
        index=slots[front]?.url===d.url&&!scrubbing?front:visible==='video'?1-front:slots[front]?.url===d.url?front:slots[1-front]?.url===d.url?1-front:front;
        d=await checkedVideo(index,d,f,'still',signal);if(!mayPresent(f,n))return;
      }
      output=d;
      if(d.source==='frame'){
        const next=visible==='image'?1-imageFront:imageFront,img=images[next];
        if(img.getAttribute('src')!==d.url)img.src=d.url;
        await waitFor(img,['load'],()=>img.complete&&img.naturalWidth>0,signal);
        if(!mayPresent(f,n))return;
        for(const v of videos)v.style.display='none';
        imageFront=next;visible='image';
        images.forEach((x,i)=>{x.style.display=i===imageFront?'':'none';});
      }else{
        front=index;present(front);
      }
      displayedFrame=f;notify(scrubbing?'scrubbing':'paused',d.source);prime(d,f);warm();
    }catch(e){if(!scrubbing||position===f)handle(e,n);}
  }
  function pump(gesture){
    if(scrubbing!==gesture||gesture.busy||timer||gesture.latest==null)return;
    timer=setTimeout(async()=>{
      timer=0;if(scrubbing!==gesture)return;
      const f=gesture.latest;gesture.latest=null;gesture.busy=true;
      if(f!==displayedFrame)await showFrame(f,gesture.epoch);
      gesture.busy=false;pump(gesture);
    },Math.max(0,55-(Date.now()-lastSeekAt)));
  }
  function seek(raw,{scrub=false}={}){
    if(dead||!p||!length)return;
    const f=Math.max(0,Math.min(length-1,Math.round(raw)));if(!Number.isFinite(f))return;
    ended=false;
    if(scrub){
      if(!scrubbing){dropPark();const n=invalidate();playing=false;scrubbing={epoch:n,latest:null,busy:false};notify('scrubbing',source);}
      mark(f);scrubbing.latest=f;pump(scrubbing);return;
    }
    const n=invalidate();playing=false;mark(f);
    if(f===displayedFrame&&visible&&!output?.interactive){notify('paused',source);warm();return;}
    notify('loading',source);return showFrame(f,n);
  }
  function loopRange(){
    const pair=range();if(!pair)return null;
    const [a,b=length-1]=pair;
    return a>=0&&a<b&&b<length?[a,b]:null;
  }
  function replay(start){
    playing=false;ended=false;mark(start);return play(rate);
  }
  function updateTime(index,seconds){
    if(!playing||rate<0||status!=='playing'||index!==front)return;
    const d=slots[index];if(!d)return;
    const current=d.fromFrame+timeFrame(seconds,d.fps),loop=loopRange();
    if(loop&&current>loop[1]){replay(loop[0]);return;}
    displayedFrame=Math.min(d.toFrame-1,current);mark(displayedFrame);
    if(performance.now()-statsAt>650){account(videos[index]);statsAt=performance.now();onState(state());}
  }
  function clock(index,n){
    const v=videos[index];if(!v.requestVideoFrameCallback)return;
    tick=v.requestVideoFrameCallback((_now,meta)=>{
      tick=null;if(!alive(n)||!playing||front!==index)return;updateTime(index,meta.mediaTime);if(alive(n))clock(index,n);
    });
  }
  async function prepareNext(d,n){
    if(d.stream||d.toFrame>=length||!alive(n))return null;
    const f=d.toFrame,index=1-front,signal=task.signal;
    const next=await describe(f,'play',signal);
    if(!alive(n))return null;
    return {index,d:await checkedVideo(index,next,f,'play',signal),f};
  }
  async function run(index,d,f,n){
    if(!alive(n)||!playing)return;
    if(front!==index){videos[index].muted=videos[front].muted;videos[index].volume=videos[front].volume;videos[index].playbackRate=videos[front].playbackRate;}
    front=index;present(front);displayedFrame=f;output=d;mark(f);source=d.source;
    videos[front].playbackRate=rate;
    baseline=qualityOf(videos[front]);
    try{await videos[index].play();}
    catch(error){
      if(!alive(n)||!playing)return;
      if(error.name!=='AbortError'||!videos[index].paused)throw error;
      if(d.stream)throw error;
      await loadVideo(index,d,f,false,task.signal);
      if(!alive(n)||!playing)return;
      await videos[index].play();
    }
    if(!alive(n)||!playing)return;
    notify('playing',d.source);clock(front,n);
    readyNext=prepareNext(d,n).then(value=>({value}),failure=>({failure}));
  }
  // WebKit's negative playbackRate is not consistent across containers. Walk
  // a single decoded window at a time, muted, without a render for every frame.
  async function reverse(f,n,previous){
    if(!alive(n)||!playing)return;
    try{
      const signal=task.signal,reuse=matches(previous,f);
      if(!reuse)notify('buffering',source);
      let d=reuse?previous:await describe(f,'reverse',signal);
      if(!alive(n))return;
      const start=performance.now();
      const i=slots[front]?.url===d.url?front:1-front;
      d=await checkedVideo(i,d,f,'reverse',signal);
      if(!alive(n)||!playing)return;
      front=i;present(i);displayedFrame=f;mark(f);output=d;
      if(status!=='playing')notify('playing',d.source);
      const [first,last]=loopRange()||[0,length-1];
      if(f===first&&!loopRange()){playing=false;ended=false;notify('paused',d.source);return;}
      const period=1000/(Math.abs(rate)*d.fps),elapsed=performance.now()-start;
      const step=Math.max(1,Math.ceil(elapsed/period));
      const next=f<=first?last:Math.max(first,f-step);
      timer=setTimeout(()=>{timer=0;reverse(next,n,d);},Math.max(0,period*step-elapsed));
    }catch(error){handle(error,n);}
  }
  function shuttle(key){
    if(key==='k')return pause();
    if(!['j','l'].includes(key)||dead||!length)return;
    const direction=key==='j'?-1:1;
    const next=playing&&Math.sign(rate)===direction?direction*Math.min(4,Math.abs(rate)*2):direction;
    if(playing&&rate>0&&next>0){
      rate=next;videos[front].playbackRate=next;onState(state());return;
    }
    playing=false;
    return play(next);
  }
  async function play(speed=1){
    if(dead||!length||playing)return;
    rate=speed;baseline=null;counts=null;statsAt=0;
    if(rate<0){
      const loop=loopRange();
      if(loop&&(position<=loop[0]||position>loop[1]))mark(loop[1]);
      else if(position===0)mark(length-1);
      const n=invalidate();ended=false;playing=true;
      return reverse(position,n,null);
    }
    const loop=loopRange();
    if(loop&&(ended||position<loop[0]||position>loop[1])){mark(loop[0]);ended=false;}
    else if(ended){mark(0);ended=false;}
    const n=invalidate(true),f=position,signal=task.signal;
    playing=true;notify('loading',source);
    try{
      const d=await describe(f,'play',signal);if(!alive(n))return;
      if(parked?.url!==d.url)dropPark();
      const index=parked?.index??(slots[front]?.url===d.url?front:slots[1-front]?.url===d.url?1-front:visible==='video'?1-front:front);
      if(!streamError&&d.source==='window'&&d.toFrame<length&&streamSupport(videos[index])){
        const failed=e=>{
          if(!alive(n)||!playing)return;
          streamError=e?.message||'连续解码不可用';known.clear();
          playing=false;play(rate);
        };
        slots[index]=null;
        try{
          const staged=parked&&await adopt(parked,d,f,signal,failed);
          const streamed=staged||await openStream({video:videos[index],first:d,at:f,request,describe,signal,failed});
          if(!alive(n)||!playing)return;
          slots[index]=streamed;
          return await run(index,streamed,f,n);
        }catch(e){
          if(!alive(n)||!playing)return;
          streamError=e.message;slots[index]=null;
        }
      }
      const loaded=await checkedVideo(index,d,f,'play',signal);
      await run(index,{...loaded,streamError},f,n);
    }catch(e){handle(e,n);}
  }
  function pause(){
    if(dead||!playing)return;
    const v=videos[front],d=slots[front];
    if(rate>0&&d&&status==='playing'){account(v);updateTime(front,v.currentTime);}
    const n=invalidate();playing=false;notify('loading',source);
    return showFrame(position,n);
  }
  async function advance(index){
    if(dead||!playing||rate<0||index!==front||status!=='playing')return;
    account(videos[index]);
    const n=epoch,d=slots[index];
    stopTick();
    const loop=loopRange();if(loop&&d.toFrame>loop[1])return replay(loop[0]);
    if(d.toFrame>=length){playing=false;ended=true;displayedFrame=length-1;mark(length-1);notify('ended',d.source);return;}
    notify('buffering',d.source);
    try{
      const result=await (readyNext||prepareNext(d,n).then(value=>({value})));
      if(!alive(n)||!playing)return;
      if(result?.failure)throw result.failure;
      const next=result?.value;if(!next)return;
      try{await run(next.index,next.d,next.f,n);}
      catch(e){
        // Some WebKit configurations grant audible playback to the first element only.
        if(e?.name!=='NotAllowedError'||!alive(n))throw e;
        await loadVideo(index,next.d,next.f,false,task.signal);await run(index,next.d,next.f,n);
      }
    }catch(e){handle(e,n);}
  }
  const listeners=videos.map((v,i)=>{
    const end=()=>advance(i),time=()=>{if(!v.requestVideoFrameCallback)updateTime(i,v.currentTime);};
    v.addEventListener('ended',end);v.addEventListener('timeupdate',time);
    return ()=>{v.removeEventListener('ended',end);v.removeEventListener('timeupdate',time);};
  });
  function clearSources(){dropPark();for(const v of videos){v.pause();v.removeAttribute('src');v.load();}slots=[null,null];for(const img of images)img.removeAttribute('src');known.clear();full=null;}
  function setProject(next,nextJobs=[],frame){
    if(dead)return;
    const stamp=nextJobs.filter(j=>j.status==='done'&&(Array.isArray(j.files)?j.files.includes('video'):j.files?.video)).map(j=>j.id).join('/');
    if(p&&next?.id===p.id&&next.revision===p.revision){
      p=next;if(stamp!==jobStamp){dropPark();known.clear();full=null;jobStamp=stamp;}
      return;
    }
    streamError=null;
    const same=next?.id===p?.id,old=position;invalidate();playing=false;ended=false;clearSources();blank();output=null;p=next;jobStamp=stamp;length=lengthOf(p);
    position=Math.min(Math.max(0,Math.round(frame??(same?old:0))),Math.max(0,length-1));onFrame(position);
    if(length){notify('loading',null);showFrame(position,epoch);}else notify('empty',null);
  }
  function destroy(){
    if(dead)return;
    dead=true;invalidate();listeners.forEach(fn=>fn());clearSources();buffer.remove();for(const img of images)img.remove();
    Object.assign(video.style,{display:saved[0].display,visibility:saved[0].visibility});video.controls=saved[0].controls;
  }
  setProject(initial,jobs,initialFrame);
  const currentImage=f=>!dead&&f===displayedFrame?(visible==='image'?images[imageFront]:visible==='video'?videos[front]:null):null;
  return {currentImage,setProject,seek,play,pause,shuttle,toggle:()=>playing?pause():play(),step:delta=>seek(position+delta),destroy,
    get frame(){return position;},get displayedFrame(){return displayedFrame;},get length(){return length;},get playing(){return playing;}};
}
