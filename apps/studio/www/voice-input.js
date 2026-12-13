export function waveBlob(chunks,rate){
  const header=new ArrayBuffer(44),data=new DataView(header);
  const ascii=(offset,name)=>[...name].forEach((s,i)=>data.setUint8(offset+i,s.charCodeAt(0)));
  const size=chunks.reduce((n,c)=>n+c.byteLength,0);
  ascii(0,'RIFF');data.setUint32(4,36+size,true);ascii(8,'WAVEfmt ');
  data.setUint32(16,16,true);data.setUint16(20,1,true);data.setUint16(22,1,true);
  data.setUint32(24,rate,true);data.setUint32(28,rate*2,true);
  data.setUint16(32,2,true);data.setUint16(34,16,true);ascii(36,'data');
  data.setUint32(40,size,true);
  return new Blob([header,...chunks],{type:'audio/wav'});
}

export function inputSession({onReady,onLevel,onFinish,onError},runtime=globalThis){
  let ctx,source,device,node,active=false,closed=false,pending=false,flush,watch,limit;
  const buffers=[];
  let frames=0;
  const halt=stream=>{for(const track of stream?.getTracks()||[])track.stop();};
  const close=()=>{
    if(closed)return;
    closed=true;clearTimeout(flush);clearTimeout(watch);clearTimeout(limit);
    if(node)node.port.onmessage=null;
    halt(device);source?.disconnect();node?.disconnect();ctx?.close().catch(()=>{});
  };
  const finish=()=>{
    if(closed)return;
    close();
    if(frames<ctx.sampleRate*.1)onError('录音太短，请再试一次。');
    else onFinish(waveBlob(buffers,ctx.sampleRate),frames/ctx.sampleRate);
  };
  const fail=message=>{if(!closed){close();onError(message);}};
  const stop=()=>{
    if(closed||pending)return;
    if(!active){close();onError('已停止，未保存录音。');return;}
    pending=true;clearTimeout(watch);
    node.port.postMessage({type:'stop'});halt(device);
    flush=setTimeout(finish,240);
  };
  return {
    async open(){
      try{
        if(!runtime.navigator.mediaDevices?.getUserMedia||!runtime.AudioWorkletNode||!runtime.AudioContext)
          throw Error('当前系统未提供麦克风录制，可以改用导入本地录音。');
        ctx=new runtime.AudioContext({sampleRate:48000});
        if(!ctx.audioWorklet||ctx.sampleRate<16000||ctx.sampleRate>96000)throw Error('系统录音格式不受支持。');
        // Both requests originate in the same foreground click. Late permission
        // resolution must not retain a live track after the dialog was closed.
        const stream=runtime.navigator.mediaDevices.getUserMedia({audio:{channelCount:1},video:false}).then(result=>{
          if(closed)return halt(result);
          device=result;
          watch=setTimeout(()=>fail('准备录音超时，已关闭麦克风。请重新打开录音。'),8000);
        });
        await Promise.all([stream,ctx.resume(),ctx.audioWorklet.addModule('/punch-processor.js')]);
        if(closed)return;
        for(const t of device.getTracks())t.onended=stop;
        source=ctx.createMediaStreamSource(device);
        node=new runtime.AudioWorkletNode(ctx,'studio-punch',{channelCount:1,channelCountMode:'explicit'});
        node.onprocessorerror=()=>fail('麦克风数据流中断。');
        node.port.onmessage=({data})=>{
          if(closed)return;
          if(data.done)return finish();
          buffers.push(data.samples);frames+=data.samples.length;onLevel(data.peak,frames/ctx.sampleRate);
          clearTimeout(watch);watch=setTimeout(stop,2200);
        };
        source.connect(node);node.connect(ctx.destination);
        onReady();
      }catch(e){
        fail(e.name==='NotAllowedError'?'麦克风权限未开启，可在系统设置的「隐私与安全性」检查。':e.message||'无法开启麦克风。');
      }
    },
    start(seconds){
      if(closed||!node||active)return;
      clearTimeout(watch);active=true;node.port.postMessage({type:'start',samples:Math.round(Math.min(600,seconds)*ctx.sampleRate)});
      watch=setTimeout(stop,3500);limit=setTimeout(stop,Math.min(600,seconds)*1000+1500);
    },stop,close,
  };
}
