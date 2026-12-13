// Actual WebKit append offsets + an independent decode of the exact payloads.
// A silent WebView plays synthetic material. No device audio capture. This
// checks media time and gapless payloads, not the listener's output device.
import {createHash} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {startStudio} from '../src/server.mjs';
import {requiredTool,ffBase} from '../src/media-runtime.mjs';
import {frameSample,clockRate} from '../www/frame-clock.js';

const exec=promisify(execFile);
const root=await mkdtemp(path.join(os.tmpdir(),'studio-audio-clock-'));
const service=await startStudio({root:path.join(root,'data'),owner:false,
  dependencies:{director:{account:async()=>({available:true,connected:false}),close(){}}}});
try{
  const helper=path.join(root,'probe'),ff=await requiredTool('ffmpeg');
  const image=path.join(root,'screen.png'),sound=path.join(root,'pulses.wav'),body=path.join(root,'clock.js');
  const fps=clockRate(Number(process.argv[2]||30)).fps,step=Math.round(fps),duration=step*20;
  const raw=Buffer.alloc((frameSample(duration,fps)+4800)*2);
  for(let i=0;i<raw.length/2;i++){
    const pos=i/48000*fps%step;
    raw.writeInt16LE(Math.round((pos>=step*.3&&pos<step*.5?16500:3300)*Math.sin(i*2*Math.PI*487/48000)),2*i);
  }
  await Promise.all([
    exec('/usr/bin/xcrun',['swiftc',fileURLToPath(new URL('../test/timeline-player-webkit.swift',import.meta.url)),'-framework','AVKit','-o',helper]),
    exec(ff,[...ffBase,'-f','lavfi','-i','testsrc2=s=320x180','-frames:v','1',image]),
    writeFile(path.join(root,'tone.raw'),raw).then(()=>exec(ff,[...ffBase,'-f','s16le','-ar','48000','-ac','1','-i',path.join(root,'tone.raw'),sound]))
  ]);
  const {store}=service,{id}=store.create({mode:'script',profile:{fps,width:320,height:180}});
  const a=await store.addAsset(id,image),b=await store.addAsset(id,sound);
  const p=store.apply(id,store.get(id).revision,[
    {id:'screen',track:'video',assetId:a.id,duration,start:0},
    {id:'voice',track:'narration',assetId:b.id,duration,start:0}
  ].map(clip=>({op:'add',clip})));
  const project={id,revision:p.revision,profile:p.profile,timeline:p.timeline,assets:p.assets.map(({path,...a})=>a)};
  await writeFile(body,`
    const send=x=>window.webkit.messageHandlers.transport.postMessage(x);
    const tick=()=>new Promise(r=>requestAnimationFrame(r));
    try{
      const {createTimelinePlayer}=await import('/timeline-player.js');
      const p=${JSON.stringify(project)},host=document.createElement('section'),video=document.createElement('video');
      host.style.cssText='position:fixed;inset:0;background:#232426;z-index:99999;';
      video.muted=true;host.append(video);document.body.append(host);
      const n=${duration},step=Math.round(6*p.profile.fps);
      for(let f=0;f<n;f+=step){
        const r=await fetch('/api/projects/'+p.id+'/playback?quality=auto&mode=append&revision='+p.revision+'&frame='+f);
        if(!r.ok)throw Error(await r.text());
      }
      // Hash bytes passed to the native decoder. Measure its actual timebase
      // rather than reconstructing the intended offsets from request URLs.
      const receipts=[],hashing=[],ranges=[];
      const source=window.MediaSource||window.ManagedMediaSource;
      const add=source.prototype.addSourceBuffer;
      source.prototype.addSourceBuffer=function(...args){
        const buffer=add.apply(this,args),append=buffer.appendBuffer;
        buffer.appendBuffer=function(data){
          const row={offset:this.timestampOffset,min:this.appendWindowStart};
          receipts.push(row);
          hashing.push(crypto.subtle.digest('SHA-256',data).then(bytes=>{
            row.sha=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
          }));
          this.addEventListener('updateend',()=>{
            const b=this.buffered;
            ranges.push(Array.from({length:b.length},(_,i)=>[b.start(i),b.end(i)]));
          },{once:true});
          return append.call(this,data);
        };
        return buffer;
      };
      let state;
      const player=createTimelinePlayer({project:p,video,onState:value=>state=value});
      async function wait(ok){
        const until=performance.now()+33000;
        while(!ok()){
          if(state?.error||performance.now()>until)throw Error(state?.error||'等待预览超时');
          await tick();
        }
      }
      await wait(()=>player.displayedFrame===0);
      await player.play();
      await wait(()=>player.displayedFrame>0);
      const stream=state.output.stream;
      await wait(()=>!player.playing);
      await Promise.all(hashing);
      const last=player.displayedFrame;
      player.destroy();
      send({stream,last,receipts,ranges});
    }catch(e){send({error:String(e),stack:e.stack?.slice(0,300)});}
  `);
  const output=JSON.parse((await exec(helper,[service.url,body],{timeout:92000})).stdout);
  const {stream,last,receipts,ranges}=output;
  const folder=path.join(store.paths(id).cache,'drafts'),byHash=new Map();
  for(const f of await readdir(folder)){
    if(!f.endsWith('.mp4.m4s'))continue;
    const file=path.join(folder,f);
    byHash.set(createHash('sha256').update(await readFile(file)).digest('hex'),file);
  }
  assert.equal(stream,true);
  assert.equal(last,duration-1);
  assert.equal(receipts.length,4);
  const parts=[],offsets=[];
  for(const [index,{offset,min,sha}] of receipts.entries()){
    const file=byHash.get(sha);
    assert.ok(file,'unknown payload');
    const start=step*6*index,end=Math.min(duration,start+step*6);
    const firstSample=Math.round(offset*48000);
    offsets.push(firstSample-frameSample(start,fps));
    assert.ok(Math.abs(min-offset)<.0001);
    const {stdout}=await exec(ff,[...ffBase,'-xerror','-i',file,'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','pipe:1'],
      {encoding:'buffer',maxBuffer:3000000});
    // A complete AAC packet may contain padding past the next edit.
    const count=frameSample(end,fps)-firstSample;
    assert.ok(stdout.length/2>=count&&stdout.length/2<count+1025,'unexpected AAC padding');
    parts.push(stdout.subarray(0,count*2));
  }
  const pcm=Buffer.concat(parts),pulses=[],gaps=[];
  let lastHot=-1,quiet=null;
  for(let i=0;i+128<=pcm.length/2;i+=128){
    let energy=0;
    for(let j=i;j<i+128;j++)energy+=(pcm.readInt16LE(j*2)/32768)**2;
    const rms=Math.sqrt(energy/128),at=i/48000;
    if(rms>.17){
      if(at-lastHot>.35)pulses.push(at);
      lastHot=at;
    }
    if(rms<.008)quiet??=at;
    else if(quiet!=null){
      if(at-quiet>.004)gaps.push([Math.round(quiet*1000),Math.round((at-quiet)*1000)]);
      quiet=null;
    }
  }
  const errorMs=pulses.map((f,i)=>Math.round((f-(i+.3)*step/fps)*1000));
  console.log(JSON.stringify({fps,stream,last,ranges,offsets,errorMs,gaps:gaps.slice(0,15)}));
  assert.ok(offsets.every(n=>Math.abs(n)<=1));
  assert.equal(ranges.length,receipts.length);
  for(const [i,b] of ranges.entries()){
    assert.equal(b.length,1,'WebKit split a buffered interval');
    assert.ok(Math.abs(b[0][1]-Math.min(duration,(i+1)*6*step)/fps)<1/fps);
  }
  assert.equal(errorMs.length,20);
  assert.ok(errorMs.every(e=>Math.abs(e)<1000/fps),'an audio marker missed its frame');
  assert.deepEqual(gaps,[]);
}catch(e){
  if(e.stdout)process.stderr.write(e.stdout);
  throw e;
}finally{
  await service.close();await rm(root,{recursive:true,force:true});
}
