// macOS. Usage: node scripts/verify-continuous-playback.mjs 1080 10 auto
// Use 'uhd-single 1 auto editor' to exercise automatic proxies, full-resolution
// export and the complete editor instead of the isolated playback component.
// '1080 1 auto editor cold' starts from the first still with no rendered
// windows. Report cold start separately, keep the same streaming limits.
// v8-portrait and v8-landscape add real news or explainer JSX across
// a boundary and in the final window. Both use widescreen HD sources.
// Generated sources only. Measures presented frame callbacks, not physical display or speaker latency.
import {componentClip} from '../src/motion-components.mjs';
import {contentStage} from '../www/motion-clock.js';
import {editorMonitor,playbackWitness} from '../test/editor-playback-webkit.js';
import {execFile,execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import {mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import os from 'node:os';
import * as media from '../src/media.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {fileURLToPath} from 'node:url';
import {createProxyStore,previewProject} from '../src/proxies.mjs';
import {draftPreviews} from '../src/draft-preview.mjs';
import {timelinePlayback} from '../src/timeline-playback.mjs';
import {startStudio} from '../src/server.mjs';
import {promisify} from 'node:util';
const dir=await mkdtemp(path.join(os.tmpdir(),'studio-web-perf-'));
const launch=()=>startStudio({root:dir,dependencies:{director:{account:async()=>({available:true,connected:false}),close(){}}},owner:false});
let server=await launch();
const store=server.store;
const proxies=createProxyStore(store,media),drafts=draftPreviews(store,media),player=timelinePlayback(store,media,drafts,proxies);
const {signal}=new AbortController();
const spec=process.argv[2]||'1080',uhd=spec.startsWith('uhd'),n=spec.endsWith('single')?1:2;
const vertical=spec==='v8-portrait',styled=spec.startsWith('v8-');
assert.ok(['1080','single','uhd','uhd-single','v8-portrait','v8-landscape'].includes(spec));
const width=uhd?3840:1920,height=uhd?2160:1080;
process.env.VIDEO_STUDIO_MOTION_CACHE=path.join(dir,'motion-cache');
const ff=await requiredTool('ffmpeg');
const log=(type,details)=>{console.log(JSON.stringify({type,...details}));};
const run=async(type,f)=>{let start=performance.now();let v=await f();log(type,{ms:Math.round(performance.now()-start)});return v;};
try{
 const profile={width:vertical?height:width,height:vertical?width:height,fps:30};
 const style=styled?{id:vertical?'henry-hot-news':'henry-technical-explainer',version:8}:undefined;
 const {id}=store.create({mode:'script',profile,...(styled?{style,title:'运动和颜色',settings:{sceneSound:false}}:{})});
 const assets=[];
 for(let k=0;k<n;k++){
  const file=path.join(dir,'input'+k+'.mp4');
  await run('source-'+k,async()=>execFileSync(ff,[...ffBase,'-f','lavfi','-i','testsrc2=s='+width+'x'+height+':r=30:d=10'+(k?',hflip,hue=h=90':''),'-f','lavfi','-i','sine=f='+(k?440:330)+':r=48000:d=10','-c:v','libx264','-threads','3','-g','60','-crf','20','-preset','veryfast','-c:a','aac',file]));
  assets.push(await store.addAsset(id,file));
 }
 const commands=n===2?[{op:'lane-add',lane:{id:'b',name:'额外画面',role:'video'},index:0}]:[];
 for(let i=0;i<10;i++){
  const clips=[{id:'v'+i,track:'video',assetId:assets[0].id,sourceIn:i*10,muted:true,pictureAdjust:{brightness:8,contrast:11}},
   {id:'text'+i,track:'caption',text:'画面 '+(i+1),style:{fontSize:uhd?110:55}},
   {id:'a'+i,track:'narration',assetId:assets[0].id,sourceIn:i*10,gain:.8}];
  if(n===2)clips.push({id:'b'+i,track:'video',laneId:'b',assetId:assets[1].id,sourceIn:i*12,muted:true,viewport:{x:.5,y:.5,width:.5,height:.5},pictureAdjust:{saturation:-40}},
    {id:'m'+i,track:'music',assetId:assets[1].id,gain:.13});
  for(const c of clips)commands.push({op:'add',clip:{...c,start:i*180,duration:180}});
 }
 if(styled){
   for(const start of [162,1670]){
     commands.push({op:'add',clip:componentClip({
       id:'jsx'+start,componentId:vertical?'hot-reaction-text':'impact-title',start,duration:54,
       props:vertical?{text:'开始转向'}:{title:'运动与颜色',label:'校准'}
     },contentStage(profile,style))});
   }
 }
 let p=store.apply(id,store.get(id).revision,commands);
 const rounds=Number(process.argv[3]||1);
 if(!Number.isInteger(rounds)||rounds<1||rounds>30)throw Error('测试轮数须为 1 到 30。');
 const quality=process.argv[4]||'auto',editor=process.argv[5]==='editor',cold=process.argv[6]==='cold';
 if(cold)assert.ok(rounds===1&&editor&&!uhd,'cold requires a single HD editor run');
 log('sequence',{layers:n,input:p.profile,preview:previewProject(p,quality).profile,quality,editor,cold,...(styled?{style}:{})});
 if(quality==='proxy')for(const a of assets)assert.ok((await proxies.apply(p,{id:a.id,op:'prepare'},signal)).ready);
 if(uhd&&quality==='auto'){
   await run('background-proxies',async()=>{
     // Exercise the same on-demand path as opening the monitor. Do not
     // manufacture a proxy with the manual prepare command for this case.
     const head=await player.describe(p,{revision:p.revision,frame:2,mode:'still',quality,signal});
     assert.equal(head.proxyCount,0);
     const limit=Date.now()+120000;
     while((await proxies.list(p,signal)).filter(a=>a.ready).length<n){
       assert.ok(Date.now()<limit,'automatic UHD proxy not ready');
       await new Promise(r=>setTimeout(r,250));
     }
     const used=await proxies.sources(p,quality,signal);
     assert.equal(used.size,n);
     for(const a of used.values())assert.equal(a.width,960);
   });
   await run('uhd-export-30-frames',async()=>{
     const output=path.join(dir,'master.mp4');
     await media.renderProject(p,{directory:dir,output,window:{fromFrame:170,toFrame:200},signal});
     const m=await media.probeMedia(output,{signal});
     assert.deepEqual([m.width,m.height,m.frames,m.hasAudio],[width,height,30,true]);
     execFileSync(ff,[...ffBase,'-xerror','-i',output,'-f','null','-']);
     assert.equal(store.get(id).revision,p.revision);
   });
 }
 let firstWindow,lastWindow;
 if(!cold)for(let frame=0;frame<1800;frame+=180){
   const d=await run('prepare-'+frame,()=>player.describe(p,{revision:p.revision,frame,mode:'append',quality,signal}));
   if(uhd&&quality==='auto')assert.equal(d.proxyCount,n);
   assert.deepEqual([d.fromFrame,d.toFrame],[frame,frame+180]);
   firstWindow??=d;
   lastWindow=d;
 }
 if(!cold&&!uhd){
   // A tail-only subtitle edit used to rebuild the entire head. Test the
   // actual file identity and payload, not just the descriptor name.
   const file=d=>path.join(store.paths(p.id).cache,'drafts',d.name);
   const receipt=async d=>{
     const s=await stat(file(d),{bigint:true});
     return [s.dev,s.ino,s.mtimeNs,await media.fileHash(file(d))];
   };
   const before=await receipt(firstWindow);
   p=store.apply(id,p.revision,[{op:'update',id:'text9',changes:{text:'片尾字幕换字'}}]);
   const again=await run('reopen-head-after-54s-edit',()=>player.describe(p,{revision:p.revision,frame:0,mode:'play',quality,signal}));
   assert.equal(again.name,firstWindow.name);
   assert.notEqual(again.url,firstWindow.url);
   assert.deepEqual(await receipt(again),before);
   const tail=await run('update-tail-only',()=>player.describe(p,{revision:p.revision,frame:1620,mode:'append',quality,signal}));
   assert.notEqual(tail.name,lastWindow.name);
 }
 const json=JSON.stringify({id:p.id,timeline:p.timeline,profile:p.profile,revision:p.revision,assets:p.assets.map(({path,...a})=>a)});
 const scriptFile=path.join(dir,'check.js'),helper=path.join(dir,'probe');
 await promisify(execFile)('/usr/bin/xcrun',['swiftc',fileURLToPath(new URL('../test/timeline-player-webkit.swift',import.meta.url)),'-framework','AVKit','-o',helper]);
 await writeFile(scriptFile,`
   const send=x=>window.webkit.messageHandlers.transport.postMessage(x);
   try{
     const {createTimelinePlayer}=await import('/timeline-player.js');
     const p=${json},quality=${JSON.stringify(quality)};
     let panel,transport,st;
     const cold=${cold};
     if(${editor}){
       ({panel,transport,state:st}=await (${editorMonitor.toString()})(quality,cold));
     }else{
       panel=document.createElement('div');
       const video=document.createElement('video');
       panel.style.cssText='position:fixed;inset:0;z-index:99999;background:black;display:grid;place-items:center';
       video.muted=true;video.playsInline=true;
       panel.append(video);document.body.append(panel);
       transport=createTimelinePlayer({project:p,video,quality,onState:s=>st=s});
     }
     for(const v of panel.querySelectorAll('video'))v.muted=true;
     const tick=()=>new Promise(r=>requestAnimationFrame(r));
     const now=()=>performance.now();
     const wait=async read=>{
       const start=now();
       while(!read()){
         if(st?.error||now()-start>12000)throw Error(st?.error||'定位超时');
         await tick();
       }
     };
     await wait(()=>transport.displayedFrame===0);
     const seeks=[],seekStart=now();
     if(!cold)for(const f of [126,40,94,8,93,165,182,240,220,184,232,198,360,451,12,5,146,35,162,0]){
       const start=now();await transport.seek(f);await wait(()=>transport.displayedFrame===f);await tick();
       seeks.push(now()-start);
     }
     const start=now();
     await transport.play();
     await wait(()=>transport.displayedFrame>0);
     let last=now(),frame=transport.displayedFrame,max=0,over=[],seams=[],paints=[],waiting=[];
     // Distinguish an event-loop stall from an actual decoder underrun.
     // Both count toward the gap threshold. The native frame counters are
     // reported independently and checked even when callbacks are coalesced.
     let paint=last;
     const witness=${process.env.VIDEO_STUDIO_PROBE_CLOCK==='1'?'('+playbackWitness.toString()+')(panel)':'null'};
     for(const v of panel.querySelectorAll('video')){
       for(const event of ['stalled','waiting'])v.addEventListener(event,()=>{
         if(transport.playing)waiting.push([event,transport.displayedFrame,v.currentTime,v.readyState]);
       });
     }
     const first=last-start,stream=!!st.output?.stream;
     while(transport.playing){
       await tick();
       if(st?.error||now()-start>86000)throw Error(st?.error||'播放超时 '+transport.displayedFrame);
       const stamp=now();
       if(stamp-paint>=65)paints.push([transport.displayedFrame,stamp-paint]);
       paint=stamp;
       const f=transport.displayedFrame;
       if(frame===f)continue;
       const current=stamp,gap=current-last;
       if(gap>100)over.push([frame,f,gap]);
       if(Math.floor(f/180)!==Math.floor(frame/180))seams.push(gap);
       max=Math.max(gap,max);
       last=current;frame=f;
     }
     const result={quality,cold,stream,first,frame,elapsed:now()-start-first,max,over,seams,paints,waiting,seeks:seeks.map(Math.round),slow:transport.perSeek?.filter((_,i)=>seeks[i]>=100),seekP95:cold?null:seeks.sort((a,b)=>a-b)[18],counts:st.counts};
     if(witness){
       result.events=witness();
       // Native callbacks are measured relative to playback. Align them
       // with jumps as well, without changing any acceptance threshold.
       result.seekingMs=start-seekStart;
     }
     transport.destroy();send(result);
   }catch(error){send({error:String(error),stack:error.stack});}
 `);
 let ok=true;
 for(let i=0;i<rounds;i++){
   // Each fresh WebView needs its own single-use service launch token.
   if(i){await server.close();server=await launch();}
   const result=JSON.parse((await promisify(execFile)(helper,[server.url,scriptFile,...(editor?['1360','860']:[])],{timeout:105000})).stdout);
   log('playback-'+(i+1),result);
   assert.ifError(result.error);
   assert.equal(result.stream,true);
   assert.equal(result.frame,1799);
   assert.equal(result.seams.length,9);
   assert.deepEqual([result.cold,result.seeks.length],[cold,cold?0:20]);
   if(!cold&&(result.first>=500||result.seekP95>=100))ok=false;
   if(result.over.length||result.counts?.dropped)ok=false;
 }
 if(!ok)process.exitCode=2;
} catch(e){console.error(e.stdout||e,e.stderr||'');process.exitCode=1;}
finally{await Promise.all([drafts.close(),proxies.close()]);await server.close();await rm(dir,{recursive:true,force:true});}
