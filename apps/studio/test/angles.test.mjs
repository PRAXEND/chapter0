import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {syncOffset,alignAngles} from '../src/angle-sync.mjs';
import {cameraPlan,switchAngle,commonRange} from '../www/angles.js';
import {createStore} from '../src/project.mjs';
import {renderProject,probeMedia} from '../src/media.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';

function signal(){
  let state=687;
  return Float32Array.from({length:24000},(_,i)=>{
    state=state*16807%2147483647;
    return (i>1400&&i<5400||i>7700&&i<8300||i>10214&&i<13722||i>14700&&i<21043 ? .36 : .008)*(state/2147483647-.5);
  });
}
test('alignment detects earlier and later cameras, rejects silence and ambiguous repeats',async()=>{
  const first=signal(),second=new Float32Array(first.length+1520);
  second.set(first.map(v=>v*.35),1520);
  assert.equal((await syncOffset(first,second,25)).offset,10);
  assert.equal((await syncOffset(second,first,25)).offset,-10);
  assert.equal((await syncOffset(first,new Float32Array(first.length),25)).matched,false);
  const periodic=first.map((_,i)=>Math.sin(i*.4));
  assert.equal((await syncOffset(periodic,periodic,30)).matched,false);
});
test('two recordings sync to the project frame, picture changes while one continuous audio track survives and angle changes undo',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-cams-')),store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{force:true,recursive:true});});
  const raw=path.join(dir,'reference.f32le'),ffmpeg=await requiredTool('ffmpeg'),{id}=store.create({mode:'script',profile:{width:160,height:90,fps:24}});
  await writeFile(raw,Buffer.from(signal().buffer));
  const media=[];
  for(const color of ['red','blue']){
    const file=path.join(dir,color+'.mov');
    execFileSync(ffmpeg,[...ffBase,'-f','lavfi','-i','color='+color+':r=24:s=160x90:d=6','-f','f32le','-ar','4000','-ac','1','-i',raw,
      '-af',color==='blue'?'adelay=500:all=1,atrim=duration=6,volume=.55':'anull','-ar','48000','-c:a','pcm_s16le','-c:v','libx264',file]);
    media.push(await store.addAsset(id,file));
  }
  const [a,b]=media.map(m=>m.id),p=store.get(id),{angles:[result]}=await alignAngles(p,dir,{baseRevision:p.revision,ids:[a,b]},new AbortController().signal);
  assert.equal(result.offset,12,JSON.stringify(result));
  const angles=[{id:a,offset:0},{id:b,offset:result.offset}];
  assert.deepEqual(commonRange(p,angles),{start:0,stop:132});
  const spec={angles,at:0,start:5,stop:77,audio:a,cuts:[{id:a,frame:5},{id:b,frame:29},{id:a,frame:53}]};
  const next=store.apply(id,p.revision,cameraPlan(p,spec));
  const picture=next.timeline.clips.filter(c=>c.track==='video').sort((x,y)=>x.start-y.start),audio=next.timeline.clips.filter(c=>!c.muted);
  assert.equal(audio.length,1);assert.equal(audio[0].duration,72);
  assert.deepEqual(picture.map(c=>c.sourceIn),[5,41,53]);assert.ok(picture.every(c=>c.muted));
  const output=path.join(dir,'angles.mp4');
  await renderProject(next,{directory:dir,output});
  const data=execFileSync(ffmpeg,[...ffBase,'-i',output,'-vf','scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-']);
  assert.equal(data.length,72*3);assert.ok(data[23*3]>205&&data[24*3+2]>205&&data[48*3]>205);
  const changed=store.apply(id,next.revision,[switchAngle(picture[1],a)]);
  assert.equal(changed.timeline.clips.find(c=>c.id===picture[1].id).sourceIn,29);
  assert.deepEqual(store.undo(id,changed.revision).timeline,next.timeline);
  assert.throws(()=>cameraPlan(p,{...spec,stop:135}));
});

test('a camera with late or short audio cannot leave the selected master silent',()=>{
  const p={profile:{fps:25},assets:['a','b'].map(id=>({id,duration:10,kind:'video',hasAudio:true}))};
  p.assets[0].audioStart=1;p.assets[0].audioDuration=2;
  const plan={angles:[{id:'a',offset:0},{id:'b',offset:0}],cuts:[{id:'b',frame:25}],at:0,start:25,stop:75,audio:'a'};
  assert.equal(cameraPlan(p,plan).at(-1).clip.duration,50);
  assert.throws(()=>cameraPlan(p,{...plan,stop:76}),/主录音/);
  assert.throws(()=>cameraPlan(p,{...plan,start:24,cuts:[{id:'a',frame:24}]}),/主录音/);
});

test('early and late microphone streams stay on the video clock in exported audio',async t=>{
  const {renderSoundFile}=await import('../src/media.mjs');
  const ff=await requiredTool('ffmpeg'),run=(...args)=>execFileSync(ff,[...ffBase,...args],{stdio:['ignore','pipe','pipe']});
  const dir=await mkdtemp(path.join(os.tmpdir(),'cam-offset-')),store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  for(const early of [true,false]){
    const {id}=store.create({mode:'script',profile:{width:160,height:90,fps:24}});
    const file=path.join(dir,'input-'+early+'.mov');
    run('-f','lavfi','-i','testsrc2=s=160x90:r=24:d=2','-f','lavfi','-i','sine=frequency=400:sample_rate=48000:duration=3',
      '-vf',early?'setpts=PTS+1/TB':'null','-fps_mode','passthrough','-af',early?"volume='if(lt(t,0.94),0,1)':eval=frame":'asetpts=PTS+1/TB',
      '-c:a','pcm_s16le','-c:v','libx264',file);
    const asset=await store.addAsset(id,file),output=path.join(dir,early+'.wav');
    assert.equal(asset.audioStart,early?-1:1);assert.equal(asset.videoStart||0,early?1:0);
    const p=store.apply(id,store.get(id).revision,[{op:'add',clip:{id:'a',track:'video',assetId:asset.id,start:0,duration:48}}]);
    await renderSoundFile(p,{directory:dir,output});
    const buf=run('-i',output,'-ac','1','-f','s16le','-');
    const level=offset=>Array.from({length:4096},(_,i)=>Math.abs(buf.readInt16LE((i+offset)*2))).reduce((a,b)=>a+b)/4096;
    assert.ok(early?level(5000)>800:level(5000)<1,JSON.stringify({early,level:level(5000)}));
    assert.ok(level(58000)>800);
  }
});
