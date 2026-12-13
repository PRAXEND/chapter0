import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {validateClip,createStore} from '../src/project.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {renderProject,renderPreviewWindow,renderProjectFrame,probeMedia} from '../src/media.mjs';
import {timelineCommands} from '../src/clip-edit.mjs';
import {defaultMask,setTimeMap,sourceAt,speedRamp,rampNames,graphicAnimation,animationNames,validateTimeMap} from '../www/clip-automation.js';
import {deriveClip} from '../src/derived-media.mjs';
import {separateAudio,parseSrt,placeMedia,editRange} from '../www/desk.js';
import {visibleWindows} from '../src/framing.mjs';
import {createAss} from '../src/text-tracks.mjs';

const profile={width:160,height:90,fps:24};
const c={id:'fg',track:'video',assetId:'a',start:0,duration:48};
test('invalid effects cannot reach ffmpeg or a different track',()=>{
  const p={profile,assets:[{id:'a',kind:'video',duration:4,hasAudio:true}]};
  for(const pictureAdjust of [{rotate:33},{mirrorX:1},{keyColor:'#ffffff;movie=hi'},{similarity:0},{opacity:-1},{blur:NaN},{left:65,right:40},{unknown:'x'},[]])
    assert.throws(()=>validateClip({...c,pictureAdjust},p));
  for(const audioAdjust of [{fadeIn:-1},{balance:101},{bass:'0'},{offsetFrames:23,totalFrames:48}])
    assert.throws(()=>validateClip({...c,audioAdjust},p));
  assert.throws(()=>validateClip({...c,track:'music',layer:3},p));
  assert.throws(()=>validateClip({...c,track:'music',pictureAdjust:{brightness:10}},p));
});
test('color key, mask, stacking, opacity and audio envelope survive split, still, playback and MP4',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-grade-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const ffmpeg=await requiredTool('ffmpeg');
  const ff=(...args)=>execFileSync(ffmpeg,[...ffBase,...args],{maxBuffer:8*1024*1024});
  const file=name=>path.join(dir,name),fg=file('fg.mkv'),bg=file('bg.png');
  ff('-f','lavfi','-i','color=blue:s=160x90:r=24','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-vf','drawbox=x=0:y=0:w=80:h=90:c=lime:t=fill','-t','2','-c:v','ffv1','-c:a','pcm_s16le',fg);
  ff('-f','lavfi','-i','color=red:s=160x90','-frames:v','1',bg);
  const assets=[{id:'a',path:fg,...await probeMedia(fg)},{id:'b',path:bg,...await probeMedia(bg)}];
  const top={...c,layer:1,pictureAdjust:{mirrorX:true,keyColor:'#00ff00',opacity:50,brightness:2},
    mask:{...defaultMask,width:.8,height:.9,feather:.02},audioAdjust:{fadeIn:1,fadeOut:1,bass:2,treble:-2,balance:100,lowCut:true}};
  const bottom={...c,id:'bg',assetId:'b'};
  const p={id:'test',revision:1,profile,assets,timeline:{clips:[top,bottom]}};
  const [left,right]=[...timelineCommands([{op:'split',id:top.id,atFrame:14,newId:'right'}],p)];
  p.timeline.clips=[{...top,...left.changes},right.clip,bottom];
  for(const clip of p.timeline.clips)validateClip(clip,p);
  const full=await renderProject(p,{directory:dir,output:file('movie.mp4')});
  const chunk=await renderPreviewWindow(p,{directory:dir,output:file('play.mp4'),window:{fromFrame:16,toFrame:32}});
  const still=await renderProjectFrame(p,{directory:dir,output:file('still.jpg'),frame:20,maxWidth:160});
  const rgb=(source,n)=>ff('-i',source,'-vf','select=eq(n\\,'+n+')','-frames:v','1','-an','-pix_fmt','rgb24','-f','rawvideo','pipe:1');
  for(const data of [rgb(full.videoPath,20),rgb(chunk.videoPath,4),rgb(still,0)]){
    const at=x=>[...data.subarray((45*160+x)*3,(45*160+x)*3+3)];
    const [r,g,b]=at(50);assert.ok(r>90&&r<170&&g<40&&b>90&&b<170,'mixed '+at(50));
    for(const x of [4,110])assert.ok(at(x)[0]>200&&at(x)[2]<35,'mask/key '+at(x));
  }
  const samples=source=>ff('-i',source,'-vn','-ar','48000','-ac','2','-f','f32le','pipe:1');
  const rms=(buf,start,ch=1)=>Math.sqrt(Array.from({length:1200},(_,i)=>buf.readFloatLE(8*(i+start)+ch*4)**2).reduce((a,b)=>a+b)/1200);
  const wave=samples(full.videoPath),mid=rms(wave,46000);
  assert.ok(mid>.02&&rms(wave,1000)<mid*.1&&rms(wave,93000)<mid*.15);
  assert.ok(rms(wave,29000)>mid*.5&&rms(wave,46000,0)<mid*.03);
  assert.ok(Math.abs(rms(samples(chunk.videoPath),8000)-rms(wave,40000))<.005);
  top.pictureAdjust={rotate:180,mirrorY:true,left:10,right:10,top:4,bottom:4,saturation:-100,temperature:3,sharpness:20,hue:5,contrast:5,blur:2};
  delete top.mask;p.timeline.clips=[top];
  const pix=rgb(await renderProjectFrame(p,{directory:dir,output:file('gray.jpg'),frame:1}),0);
  const gray=x=>[...pix.subarray((45*160+x)*3,(45*160+x)*3+3)];
  assert.ok(gray(110)[1]>gray(50)[1]+70&&Math.max(...gray(110))-Math.min(...gray(110))<18);
});

test('SRT validates complete batches and a ramp separates as one phase-continuous sound clip',()=>{
  const rows=parseSrt('\uFEFF1\r\n00:00:00,500 --> 00:00:01,250\r\n你好\r\n世界\r\n\r\n2\r\n00:00:02.000 --> 00:00:03.000\r\n结束',24);
  assert.deepEqual(rows.map(x=>[x.clip.start,x.clip.duration,x.clip.text]),[[12,18,'你好\n世界'],[48,24,'结束']]);
  assert.throws(()=>parseSrt('1\n00:00:03,000 --> 00:00:00,000\nx',24));
  const clip={...c,timeMap:{points:[{frame:0,sourceFrame:0},{frame:24,sourceFrame:12},{frame:48,sourceFrame:48}]},audioAdjust:{fadeIn:2}};
  const [mute,sound,...rest]=separateAudio(clip,{hasAudio:true});
  assert.equal(mute.changes.muted,true);assert.equal(rest.length,0);
  assert.deepEqual(sound.clip.timeMap,clip.timeMap);assert.notEqual(sound.clip.timeMap,clip.timeMap);
  assert.deepEqual(sound.clip.audioAdjust,clip.audioAdjust);
  assert.equal(sound.clip.duration,48);
  assert.throws(()=>separateAudio({...clip,locked:true},{hasAudio:true}));
});

test('derived media keeps its original, reverses PCM and picture across chunks, holds a source frame, rejects stale writes, supports undo',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-derived-'));
  const ffmpeg=await requiredTool('ffmpeg'),file=path.join(dir,'source.mkv');
  const ff=(...args)=>execFileSync(ffmpeg,[...ffBase,...args],{maxBuffer:16*1024*1024});
  ff('-f','lavfi','-i','color=black:s=160x90:r=24','-f','lavfi','-i','sine=frequency=440:sample_rate=48000',
    '-vf',"geq=lum='24+N':cb=128:cr=128",'-af',"volume='if(lt(t,2),0.1,1)':eval=frame",'-t','6','-c:v','ffv1','-c:a','pcm_s16le',file);
  const store=createStore(dir,{probeMedia});t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  let p=store.create({mode:'script',profile});
  const a=await store.addAsset(p.id,file);
  p=store.apply(p.id,store.get(p.id).revision,[{op:'add',clip:{...c,duration:120,sourceIn:5,assetId:a.id,pictureAdjust:{mirrorX:true}}}]);
  const derive=(kind,frame=20)=>deriveClip(store,p,{clipId:c.id,baseRevision:p.revision,kind,frame},new AbortController().signal);
  const first=p;
  const getPixels=f=>ff('-i',f,'-an','-vf','scale=1:1','-f','rawvideo','-pix_fmt','gray','pipe:1');
  const original=getPixels(a.path);
  p=(await derive('reverse')).project;
  const back=p.assets.find(x=>x.id===p.timeline.clips[0].assetId);
  assert.equal(back.source.derivedFrom,a.id);assert.ok(back.hasAudio);assert.equal(p.timeline.clips[0].pictureAdjust.mirrorX,true);
  const pixels=getPixels(back.path);
  assert.equal(pixels.length,120);
  for(let i=0;i<120;i++)assert.ok(Math.abs(original[124-i]-pixels[i])<4,'frame '+i+' got '+pixels[i]+' expected '+original[124-i]);
  const wave=ff('-i',back.path,'-vn','-ac','1','-ar','48000','-f','f32le','pipe:1');
  const energy=i=>Array.from({length:4800},(_,n)=>Math.abs(wave.readFloatLE((i+n)*4))).reduce((a,b)=>a+b);
  assert.ok(energy(10000)>energy(212000)*6);
  p=store.undo(p.id,p.revision);assert.equal(p.timeline.clips[0].assetId,a.id);
  await assert.rejects(()=>store.addAsset(p.id,file,{}, {baseRevision:first.revision}),{status:409});
  const frozen=await derive('freeze');p=frozen.project;
  const hold=p.timeline.clips.find(k=>k.id===frozen.id),image=p.assets.find(x=>x.id===hold.assetId);
  assert.equal(hold.start,20);assert.equal(hold.duration,48);assert.equal(image.kind,'image');
  assert.ok(Math.abs(getPixels(image.path)[0]-original[25])<4);
  p=store.undo(p.id,p.revision);assert.equal(p.timeline.clips.length,1);
  const before=p.revision;
  p=(await derive('freeze')).project;assert.equal(p.revision,before+1,'existing frozen asset is reused');
  p=store.undo(p.id,p.revision);
  p=store.apply(p.id,p.revision,[{op:'update',id:c.id,changes:{envelope:{opacity:[{frame:0,value:20},{frame:40,value:100}]}}},
    {op:'add',clip:{id:'spoken',track:'narration',assetId:a.id,start:0,duration:100,sourceIn:0}}]);
  const insert=async placement=>deriveClip(store,p,{baseRevision:p.revision,clipId:c.id,kind:'freeze',frame:20,length:31,placement});
  await assert.rejects(()=>insert('invalid'),/插入/);
  for(const placement of ['insertAll','insert']){
    const result=await insert(placement);p=result.project;
    const hold=p.timeline.clips.find(x=>x.id===result.id);
    assert.equal(hold.envelope.opacity[0].value,60);assert.equal(hold.duration,31);
    const right=p.timeline.clips.find(x=>x.start===51&&x.track==='video');
    assert.equal(right.sourceIn,25);assert.equal(right.duration,100);
    assert.equal(p.timeline.clips.filter(x=>x.track==='narration').length,placement==='insertAll'?2:1);
    p=store.undo(p.id,p.revision);
    assert.equal(p.timeline.clips.length,2);
  }
  p=store.undo(p.id,p.revision);
  // The first run is longer than the four-second chunk cap. It must normalize only once.
  const curve=setTimeMap(p.timeline.clips[0],[{frame:0,sourceFrame:0},{frame:100,sourceFrame:80},{frame:120,sourceFrame:120}]);
  p=store.apply(p.id,p.revision,[{op:'update',id:c.id,changes:curve}]);
  p=(await derive('reverse')).project;
  const reversed=p.timeline.clips[0];assert.equal(reversed.speed,1);assert.equal(reversed.timeMap,null);
  const arr=getPixels(p.assets.find(x=>x.id===reversed.assetId).path);
  for(const [i,n] of [[0,124],[19,85],[20,84],[22,82],[115,8],[116,7],[119,5]])assert.ok(Math.abs(arr[i]-original[n])<=5,'speed ramp '+i);
  p=store.apply(p.id,p.revision,[{op:'lock',id:c.id,locked:true}]);
  await assert.rejects(()=>derive('reverse'),{status:409});
});

test('three-point placement preserves both original handles, moves one track atomically and respects locks',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-splice-'));
  const store=createStore(dir,{probeMedia:async()=>({...profile,kind:'video',duration:10,hasAudio:true})});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  let p=store.create({mode:'script',profile});
  const file=path.join(dir,'a.mov');await writeFile(file,'offline');
  const a=await store.addAsset(p.id,file);
  const base={...c,assetId:a.id,sourceIn:4},next={...base,id:'next',start:48},title={track:'caption',id:'caption',start:60,duration:5,text:'x'};
  p=store.apply(p.id,store.get(p.id).revision,[base,next,title].map(clip=>({op:'add',clip})));
  const paste=mode=>store.apply(p.id,p.revision,placeMedia(p,{...base,id:'new',start:10,duration:15,sourceIn:70},mode));
  const layout=p=>p.timeline.clips.filter(c=>c.track==='video').map(c=>[c.start,c.duration,c.sourceIn]);
  p=paste('insert');
  assert.deepEqual(layout(p),[[0,10,4],[10,15,70],[25,38,14],[63,48,4]]);
  assert.equal(p.timeline.clips.find(c=>c.id===title.id).start,60);
  p=store.undo(p.id,p.revision);
  p=paste('overwrite');
  assert.deepEqual(layout(p),[[0,10,4],[10,15,70],[25,23,29],[48,48,4]]);
  p=store.undo(p.id,p.revision);
  p=store.apply(p.id,p.revision,[{op:'lock',id:next.id,locked:true}]);
  assert.throws(()=>paste('insert'),/锁定/);
  assert.equal(store.get(p.id).revision,p.revision);
});

test('all-track insertion, lift and extract retain sync on both sides, handle one-frame cuts and reject partial locked edits',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-range-'));
  const store=createStore(dir,{probeMedia:async()=>({...profile,kind:'video',duration:10,hasAudio:true})});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  let p=store.create({mode:'script',profile});
  const file=path.join(dir,'a.mov');await writeFile(file,'offline');
  const a=await store.addAsset(p.id,file);
  const video={...c,assetId:a.id,sourceIn:4};
  const music={...video,id:'m',track:'music',start:12,duration:50,sourceIn:0,audioAdjust:{fadeOut:1}};
  const sub={id:'s',track:'caption',start:16,duration:2,text:'先'};
  const tail={...sub,id:'t',start:36,text:'后'};
  p=store.apply(p.id,store.get(p.id).revision,[video,music,sub,tail].map(clip=>({op:'add',clip})));
  const original=structuredClone(p.timeline.clips),layout=track=>p.timeline.clips.filter(c=>c.track===track).map(c=>[c.start,c.duration,c.sourceIn]);
  const run=cmds=>{p=store.apply(p.id,p.revision,cmds);};
  const undo=()=>{p=store.undo(p.id,p.revision);assert.deepEqual(p.timeline.clips,original);};
  run(placeMedia(p,{...video,id:'v2',start:10,duration:6},'insertAll'));
  assert.deepEqual(layout('video'),[[0,10,4],[10,6,4],[16,38,14]]);
  assert.deepEqual(layout('music'),[[18,50,0]]);
  assert.equal(p.timeline.clips.find(c=>c.id==='s').start,22);
  undo();
  run(editRange(p,10,20,false));
  assert.deepEqual(layout('video'),[[0,10,4],[20,28,24]]);
  assert.deepEqual(layout('music'),[[20,42,8]]);
  assert.deepEqual(layout('caption').map(([start])=>start),[36]);
  undo();
  run(editRange(p,10,20,true));
  assert.deepEqual(layout('video'),[[0,10,4],[10,28,24]]);
  assert.deepEqual(layout('music'),[[10,42,8]]);
  assert.equal(p.timeline.clips.find(c=>c.id==='m').audioAdjust.offsetFrames,8);
  assert.deepEqual(layout('caption').map(([start])=>start),[26]);
  undo();
  run(editRange(p,0,1,true));assert.deepEqual(layout('video'),[[0,47,5]]);undo();
  run([{op:'lock',id:'t',locked:true}]);
  assert.throws(()=>editRange(p,10,20,true),/锁定/);
  assert.throws(()=>placeMedia(p,{...video,id:'v2',start:10,duration:6},'insertAll'),/锁定/);
  assert.deepEqual(store.get(p.id).timeline.clips,p.timeline.clips);
  assert.throws(()=>editRange({timeline:{clips:[{...video,motion:{}}]}},1,3,false),/动效/);
  assert.throws(()=>editRange({timeline:{clips:[{...music,soundBinding:{ownerId:'missing'}}]}},13,16,true),/绑定/);
});

test('4K delivery encodes at the requested frame clock, independent of preview; reject arbitrary bitrate values',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-4k-'));
  const store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  const src=path.join(dir,'colors.png');
  execFileSync(await requiredTool('ffmpeg'),[...ffBase,'-f','lavfi','-i','smptebars=size=3840x2160','-frames:v','1',src]);
  const size={width:3840,height:2160,fps:25};
  let p=store.create({mode:'script',profile:size,settings:{videoMbps:35}});
  assert.throws(()=>store.configure(p.id,p.revision,{settings:{videoMbps:-1}}),/码率/);
  const a=await store.addAsset(p.id,src);
  p=store.apply(p.id,store.get(p.id).revision,[{op:'add',clip:{...c,duration:8,assetId:a.id,transition:{type:'iris',duration:5}}}]);
  const out=await renderProject(p,{directory:dir,output:path.join(dir,'uhd.mp4')});
  const info=await probeMedia(out.videoPath);
  assert.deepEqual([info.width,info.height,info.frameRate,info.frames,info.videoCodec],[3840,2160,25,8,'h264']);
  execFileSync(await requiredTool('ffmpeg'),[...ffBase,'-xerror','-i',out.videoPath,'-f','null','-']);
});

test('review does not count hidden footage or assume which chroma pixels carry evidence',()=>{
  const shown=pictureAdjust=>visibleWindows([{clip:{...c,id:'base'}},{clip:{...c,pictureAdjust}}],profile).map(w=>w.shot.clip.id);
  assert.deepEqual(shown({opacity:0}),['base']);
  assert.deepEqual(shown({opacity:50}),['base','fg']);
  assert.deepEqual(shown({keyColor:'#00ff00'}),[]);
  const text={track:'caption',id:'capt',text:'测试',start:0,duration:10};
  const ass=createAss([{...text,style:{fontFamily:'Songti SC',outlineWidth:4,bold:false,italic:true,letterSpacing:2}}],profile);
  assert.ok(ass.includes('\\fnSongti SC\\b0\\i1\\fsp2')&&ass.includes('\\bord4.00'));
  assert.ok(!createAss([{...text,style:{fontFamily:'\\fnINVALID'}}],profile).includes('INVALID'));
});
test('silent replacement drops obsolete sound and time data, one undo restores both',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-replace-'));
  const store=createStore(dir,{probeMedia:async f=>f.endsWith('.png')?{kind:'image',hasAudio:false}:{...profile,kind:'video',duration:10,hasAudio:!f.endsWith('.mp4')}});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  let p=store.create({mode:'script',profile});
  const add=async name=>{const f=path.join(dir,name);await writeFile(f,name);return store.addAsset(p.id,f);};
  const a=await add('clip.mov'),b=await add('still.png'),silent=await add('silent.mp4');
  const curve=setTimeMap(c,[{frame:0,sourceFrame:0},{frame:24,sourceFrame:12},{frame:48,sourceFrame:48}]);
  p=store.apply(p.id,store.get(p.id).revision,[{op:'add',clip:{...c,...curve,assetId:a.id,audioAdjust:{fadeIn:.5},envelope:{volume:[{frame:0,value:-4}],rotation:[{frame:0,value:23}]}}}]);
  p=store.apply(p.id,p.revision,[{op:'update',id:c.id,changes:{assetId:b.id}}]);
  assert.deepEqual(p.timeline.clips[0].envelope,{rotation:[{frame:0,value:23}]});
  assert.equal(p.timeline.clips[0].audioAdjust,undefined);assert.equal(p.timeline.clips[0].timeMap,undefined);
  p=store.undo(p.id,p.revision);
  assert.equal(p.timeline.clips[0].envelope.volume[0].value,-4);assert.equal(p.timeline.clips[0].audioAdjust.fadeIn,.5);assert.deepEqual(p.timeline.clips[0].timeMap,curve.timeMap);
  p=store.apply(p.id,p.revision,[{op:'split',id:c.id,newId:'tail',atFrame:10}]);
  const tail=()=>p.timeline.clips.find(x=>x.id==='tail'),original=tail();
  assert.equal(original.timeMap.offsetFrames,10);
  p=store.apply(p.id,p.revision,[{op:'update',id:'tail',changes:{assetId:silent.id,sourceIn:0}}]);
  assert.equal(tail().audioAdjust,undefined);
  assert.deepEqual(tail().timeMap,{points:[{frame:0,sourceFrame:0},{frame:14,sourceFrame:7},{frame:38,sourceFrame:43}]});
  p=store.undo(p.id,p.revision);assert.deepEqual(tail(),original);
});

test('smooth speed presets keep time, respect the rate bounds and retain trimmed handles',()=>{
  for(const name of Object.keys(rampNames))for(const speed of [.15,.8,1,3.5,7.9]){
    const c={track:'video',duration:99,sourceIn:40,speed,sampleWindow:{durationFrames:160,offsetFrames:4}};
    const points=speedRamp(c,name,30),after={...c,...setTimeMap(c,points)};
    validateTimeMap(after,{kind:'video',duration:80},30);
    for(const f of [-3,0,99,105])assert.ok(Math.abs(sourceAt(c,f)-sourceAt(after,f))<1e-7);
    assert.ok(points.length>3);
    assert.ok(points.some(k=>Math.abs(k.frame*speed-k.sourceFrame)>.05));
  }
  assert.throws(()=>speedRamp({duration:24,speed:8},'accelerate',30),/速度边界/);
});
test('graphic presets are editable, in bounds and leave the final visible frame as designed',()=>{
  for(const name of Object.keys(animationNames))for(const duration of [6,10,75]){
    const clip={track:'caption',duration,text:'试验',geometry:{x:.2,y:.79}};
    const keys=graphicAnimation(clip,name,24);
    assert.equal(keys.at(-1).frame,duration);
    assert.ok(keys.every((k,i)=>k.x>=0&&k.y<=1&&(!i||k.frame>keys[i-1].frame)));
    assert.equal(keys.find(k=>k.frame===duration-1).opacity,name==='pulse'?1:0);
  }
});
