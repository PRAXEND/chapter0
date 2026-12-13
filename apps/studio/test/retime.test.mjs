import {test} from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {separateAudio} from '../www/desk.js';
import {analyzeRhythm} from '../src/clip-rhythm.mjs';
import {retimeAudio} from '../src/retime-audio.mjs';
import {deriveClip} from '../src/derived-media.mjs';
import {createStore} from '../src/project.mjs';
import {probeMedia,renderSoundFile,renderProjectFrame,renderProject} from '../src/media.mjs';
import {requiredTool,ffBase} from '../src/media-runtime.mjs';
import {addKnot,compileRamp,eases,presetEase,moveKnot,fitHandle,authoredDistance} from '../www/retime.js';
import {curveEdit,localAtSource,sourceAt,validateTimeMap,timeSection,editableRamp} from '../www/clip-automation.js';

const two=(mode,n,speed)=>[{frame:0,sourceFrame:0,curve:presetEase(mode,speed)},{frame:n,sourceFrame:n*speed}];
test('cubic remapping subdivides without changing its shape and bounds all sampled and trimmed speeds',()=>{
  for(const speed of [.125,.3,1,1.75,3.99,8])for(const mode of Object.keys(eases)){
    const duration=151,knots=two(mode,duration,speed);
    const initial=structuredClone(knots);
    assert.equal(addKnot(knots,51),1);assert.equal(addKnot(knots,132),2);
    for(let t=0;t<=duration;t++){
      const i=knots.findLastIndex(k=>k.frame<t);
      if(i>=0)assert.ok(Math.abs(authoredDistance(...initial,t)-authoredDistance(knots[i],knots[i+1],t))<1e-8);
    }
    moveKnot(knots,1,66,100);
    const a=knots[0],b=knots[1];
    a.curve=fitHandle(a.curve,true,.76,-.4,b.sourceFrame/b.frame);
    const sampled=compileRamp(knots,duration,duration*speed);
    assert.ok(sampled.length<=64);
    const shot={track:'video',start:0,speed,duration,sourceIn:12};
    const c={...shot,...curveEdit(shot,knots)};
    validateTimeMap(c,{kind:'video',duration:200},24);
    for(let t=0;t<=duration;t++)assert.ok(Math.abs(localAtSource(c,sourceAt(c,t))-t)<1e-6);
  }
});
test('time handles survive opening and undo, with sample coverage and aligned draft frames through split points',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-ramp-'));
  const store=createStore(root,{probeMedia});
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
  const tool=await requiredTool('ffmpeg'),ff=(...args)=>execFileSync(tool,[...ffBase,...args],{maxBuffer:8*1024**2});
  const file=path.join(root,'sweep.mkv');
  ff('-f','lavfi','-i','nullsrc=s=160x90:r=24:d=5,geq=lum=16+N*1.75:cb=128:cr=128','-f','lavfi','-i','sine=frequency=502:sample_rate=48000:duration=5','-c:v','ffv1','-c:a','pcm_s16le',file);
  const {id}=store.create({mode:'script',profile:{width:160,height:90,fps:24}});
  const asset=await store.addAsset(id,file),op=(...commands)=>store.apply(id,store.get(id).revision,commands);
  op({op:'add',clip:{id:'a',assetId:asset.id,track:'video',start:0,duration:96,sourceIn:12}});
  const ramp=two('rise',96,1);op({op:'time-map',id:'a',ramp});
  const next=store.get(id),c=next.timeline.clips[0];
  assert.deepEqual(c.timeMap.ramp,ramp);
  assert.throws(()=>op({op:'time-map',id:'a',ramp,points:[]}),/一种变速/);
  assert.throws(()=>op({op:'update',id:'a',changes:{timeMap:{...c.timeMap,ramp:two('fall',96,1)}}}),/变速手柄/);
  const pair=op({op:'split',id:'a',newId:'b',atFrame:35});
  for(const k of pair.timeline.clips)for(let t=0;t<k.duration;t++)assert.ok(Math.abs(sourceAt(k,t)-sourceAt(c,k.start+t))<1e-6);
  for(const part of pair.timeline.clips){
    const controls=editableRamp(part);
    assert.ok(controls.length===2&&controls[0].curve.length===4);
    validateTimeMap({...part,...curveEdit(part,controls)},asset,24);
  }
  const back=store.undo(id,pair.revision);
  assert.deepEqual(back.timeline,next.timeline);
  const output=path.join(root,'test.wav');
  await renderSoundFile(back,{directory:root,output,laneId:'video'});
  const pcm=ff('-i',output,'-ac','1','-ar','48000','-f','s16le','-');
  assert.equal(pcm.length,4*48000*2);
  const separate=op(...separateAudio(c,asset));
  const detached=separate.timeline.clips.find(k=>k.track==='narration');
  assert.deepEqual(detached.timeMap,c.timeMap);
  const isolated=path.join(root,'solo.wav');
  await renderSoundFile(separate,{directory:root,output:isolated,laneId:'narration'});
  assert.ok(pcm.equals(ff('-i',isolated,'-ac','1','-ar','48000','-f','s16le','-')));
  const fall=two('fall',96,1),params={clipId:detached.id,baseRevision:separate.revision,ramp:fall,listen:[[11,63]]};
  const sample=await analyzeRhythm(separate,root,params);
  const sound=op({op:'time-map',id:detached.id,ramp:fall});
  assert.deepEqual(await analyzeRhythm(sound,root,{...params,baseRevision:sound.revision,ramp:undefined}),sample);
  store.undo(id,store.undo(id,sound.revision).revision);
  const comparisons=[[pair,0,96],[pair,30,54],[back,19,40]];
  for(const [snapshot,fromFrame,toFrame] of comparisons){
    const other=path.join(root,'cut-'+fromFrame+'.wav');
    await renderSoundFile(snapshot,{directory:root,output:other,laneId:'video',window:{fromFrame,toFrame}});
    const slice=ff('-i',other,'-ac','1','-ar','48000','-f','s16le','-');
    assert.ok(slice.equals(pcm.subarray(4000*fromFrame,4000*toFrame)),'split audio matches continuous output');
  }
  let quiet=0,longest=0,rises=0,gaps=0,peakStep=0,prev=0;
  for(let i=0;i<pcm.length;i+=2){
    const n=pcm.readInt16LE(i);
    if(n>0&&prev<=0)rises++;
    if(Math.abs(n)<16){quiet++;longest=Math.max(quiet,longest);if(quiet===240)gaps++;}
    else quiet=0;
    peakStep=Math.max(peakStep,Math.abs(n-prev));prev=n;
  }
  t.diagnostic(JSON.stringify({longest,gaps,rises,peakStep}));
  assert.ok(longest<240,'no five millisecond gaps');
  assert.ok(Math.abs(rises/4-502)<15);
  assert.ok(peakStep<800,'no artificial sharp step between rate changes');
  const movie=path.join(root,'movie.mp4'),still=path.join(root,'frame.jpg');
  await renderProject(back,{directory:root,output:movie});
  const value=(f,n)=>ff('-i',f,'-vf','select=eq(n\\,'+n+')','-frames:v','1','-pix_fmt','gray','-f','rawvideo','-')[0];
  for(const n of [0,34,60,95]){
    await renderProjectFrame(back,{directory:root,frame:n,output:still});
    const screen=value(still,0),render=value(movie,n);
    assert.ok(Math.abs(screen-render)<6);
    assert.ok(Math.abs(render-sourceAt(c,n)*1.75*255/219)<10,'decoded source clock at '+n);
  }
  const cut=op({op:'time-map',id:'a',points:[{frame:0,sourceFrame:0},{frame:48,sourceFrame:24},{frame:96,sourceFrame:96}]});
  const base=path.join(root,'source.wav');
  await renderSoundFile(cut,{directory:root,output:base,laneId:'video'});
  const ref=ff('-i',base,'-ac','1','-f','s16le','-');
  const {project}=await deriveClip(store,cut,{clipId:'a',baseRevision:cut.revision,kind:'reverse'});
  const updated=path.join(root,'reversed.wav');
  await renderSoundFile(project,{directory:root,output:updated,laneId:'video'});
  const reversed=ff('-i',updated,'-ac','1','-f','s16le','-');
  assert.equal(reversed.length,ref.length);
  for(let i=0;i<ref.length;i+=2)assert.ok(Math.abs(reversed.readInt16LE(i)-ref.readInt16LE(ref.length-i-2))<=2);

});

test('both stereo channels, short slow tails, nonzero offsets and reverse share one continuous grid',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'stereo-retime-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const ffmpeg=await requiredTool('ffmpeg');
  const file=path.join(root,'chirp.wav');
  execFileSync(ffmpeg,[...ffBase,'-f','lavfi','-i',
    'aevalsrc=0.5*sin(1000*t+400*t*t)|-0.5*sin(1000*t+400*t*t):s=44100:d=6','-c:a','pcm_s24le',file]);
  const fps=30,asset={...await probeMedia(file),path:file};
  const clip={start:43,sourceIn:8,duration:121,track:'music',timeMap:{points:[
    {frame:0,sourceFrame:0},{frame:10,sourceFrame:80},{frame:121,sourceFrame:93.875}]}};
  let i=0;
  const decode=async (c,options={})=>{
    const dest=path.join(root,'pair-'+(++i)+'.pcm');
    await retimeAudio({asset,ffmpeg,fps,clip:c,first:c.start,end:c.start+c.duration,file:dest,...options});
    const data=await readFile(dest);
    assert.equal(data.length,c.duration*1600*8);
    return new Float32Array(data.buffer,data.byteOffset,data.length/4);
  };
  const a=await decode(clip),r=await decode(clip,{reverse:true});
  const from=9,to=121;
  const part=await decode({...clip,...timeSection(clip,from,to),start:clip.start+from,duration:to-from});
  assert.ok(part.every((v,i)=>v===a[from*3200+i]),'last block identical, including its slowest tail');
  let peak=0;
  for(let j=0;j<a.length;j+=2){
    assert.ok(Number.isFinite(a[j])&&Math.abs(a[j]+a[j+1])<.00001);
    assert.ok(r[a.length-j-2]===a[j]&&r[a.length-j-1]===a[j+1]);
    peak=Math.max(peak,Math.abs(a[j]));
  }
  assert.ok(peak>.45&&peak<.55);
  const controller=new AbortController();controller.abort();
  await assert.rejects(decode(clip,{signal:controller.signal}),{name:'AbortError'});
});

test('short non-linear handle intervals in long clips always contribute to the rendered clock',()=>{
  for(const mode of ['rise','fall','rush','ease']){
    const k=[...two(mode,60,1)];
    k[1].curve=presetEase('linear',1);k.push({frame:1800,sourceFrame:1800});
    const points=compileRamp(k,1800,1800);
    assert.ok(points.length>3&&points.length<=64);
    const c={timeMap:{points}};
    let max=0;
    for(let t=0;t<=60;t++)max=Math.max(max,Math.abs(sourceAt(c,t)-authoredDistance(...k.slice(0,2),t)));
    assert.ok(max<.13,mode+' source clock error '+max);
  }
});
