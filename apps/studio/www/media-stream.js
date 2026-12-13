// One media element, one presentation clock. Keep only a few seconds of
// compressed media in WebKit. A revision change aborts the current append
// as well as any outstanding local fetch or wait for buffer space.
const mime='video/mp4; codecs="avc1.42E01F, mp4a.40.2"';

export function streamSupport(v){
  const env=v.ownerDocument?.defaultView;
  return [env?.MediaSource,env?.ManagedMediaSource].find(Source=>Source?.isTypeSupported?.(mime));
}

function wait(target,event,signal,action,timeout=5800){
  signal.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const finish=err=>{
      clearTimeout(timer);
      target.removeEventListener(event,ok);
      target.removeEventListener('error',bad);
      signal.removeEventListener('abort',abort);
      if(err)reject(err);else resolve();
    };
    const ok=()=>finish(),bad=()=>finish(Error('连续预览解码失败。')),abort=()=>finish(signal.reason);
    const timer=setTimeout(action?bad:ok,timeout);
    target.addEventListener(event,ok);
    target.addEventListener('error',bad);
    signal.addEventListener('abort',abort,{once:true});
    try{action?.();}catch(error){finish(error);}
  });
}

export async function openStream({video,first,at,request,describe,signal,failed,reserve}){
  signal.throwIfAborted();
  const Source=streamSupport(video),source=new Source(),url=URL.createObjectURL(source);
  const scope=new AbortController(),stop=()=>scope.abort();
  const cancel=scope.signal;
  signal.throwIfAborted();
  signal.addEventListener('abort',stop,{once:true});
  const cleanup=()=>{
    URL.revokeObjectURL(url);
    signal.removeEventListener('abort',stop);
    video.removeEventListener('error',bail);
  };
  const bail=error=>{
    if(cancel.aborted)return;
    stop();
    failed(error);
  };
  cancel.addEventListener('abort',cleanup,{once:true});
  const {fromFrame,fps,length}=first;
  const relative=frame=>(frame-fromFrame)/fps;
  let buffer,last,ready=false;
  async function append(d){
    if(d.source!=='window'||d.fromFrame!==(last?.toFrame??fromFrame)||d.toFrame<=d.fromFrame)throw Error('播放片段不连续。');
    const response=await request(d.url+'&fragment=1',{signal:cancel,cache:'no-store'});
    if(!response.ok)throw Error('连续片段暂不可用。');
    const data=await response.arrayBuffer();
    cancel.throwIfAborted();
    // Every window starts on an IDR and its own audio edit list. Absolute
    // offsets avoid accumulating hundredths of a second on NTSC projects.
    buffer.timestampOffset=relative(d.fromFrame);
    buffer.appendWindowStart=Math.max(0,relative(d.fromFrame)-.00001);
    await wait(buffer,'updateend',cancel,()=>buffer.appendBuffer(data));
    last=d;
    if(d.toFrame>=length){
      source.duration=relative(length);
      source.endOfStream();
    }
  }
  async function feed(){
    while(!cancel.aborted&&last.toFrame<length){
      while(relative(last.toFrame)-video.currentTime>12)await wait(video,'timeupdate',cancel,null,500);
      const d=await describe(last.toFrame,'append',cancel);
      cancel.throwIfAborted();
      const prune=video.currentTime-7;
      if(prune>0&&buffer.buffered.length&&buffer.buffered.start(0)<prune-1)
        await wait(buffer,'updateend',cancel,()=>buffer.remove(0,prune));
      await append(d);
    }
  }
  try{
    video.pause();
    video.disableRemotePlayback=true;
    await wait(source,'sourceopen',cancel,()=>{video.src=url;video.load();});
    buffer=source.addSourceBuffer(mime);
    source.duration=relative(length);
    await append(first);
    cancel.throwIfAborted();
    const start=relative(at);
    if(start>0)video.currentTime=start;
    if(video.readyState<2||video.seeking)await wait(video,video.seeking?'seeked':'loadeddata',cancel,()=>{});
    cancel.throwIfAborted();
    if(video.error)throw Error('连续播放不可用。');
    video.addEventListener('error',bail);
    ready=true;
    // A standby decoder only holds the first interval. Do not request the
    // rest of the timeline until the user actually presses play.
    const startFeed=()=>feed().catch(bail);
    if(reserve)reserve(startFeed);else startFeed();
    return {...first,stream:true,url,toFrame:length};
  }finally{
    if(!ready)stop();
  }
}
