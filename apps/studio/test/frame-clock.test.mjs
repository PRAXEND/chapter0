import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {createStore} from '../src/project.mjs';
import {frameSample,rateText,clockRate,timecodeAt,parseTimecode} from '../www/frame-clock.js';
import {renderProject,probeMedia,renderSoundFile} from '../src/media.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';

test('drop frame, broadcast aliases and unambiguous positions through 24 hours',()=>{
  const fps=30000/1001;
  assert.equal(timecodeAt(1800,fps),'00:01:00;02');
  assert.equal(timecodeAt(17982,fps),'00:10:00;00');
  assert.equal(timecodeAt(107892,fps),'01:00:00;00');
  assert.equal(timecodeAt(3600,2*fps),'00:01:00;04');
  assert.equal(parseTimecode('00:01:00;01',fps),null);
  assert.equal(parseTimecode('00:01:00;01',30),null);
  for(const [alias,n] of [[23.976,24000],[29.97,30000],[59.94,60000]]){
    const rate=n/1001;
    assert.equal(clockRate(alias).fps,rate);assert.equal(rateText(rate),n+'/1001');
    for(let f=0;f<86400*rate;f+=731){
      assert.equal(parseTimecode(timecodeAt(f,rate),rate),f);
      assert.equal(frameSample(f,rate),Math.round(f*1001*48000/n));
    }
  }
  assert.throws(()=>clockRate(29.975));
});
for(const n of [24000,30000,60000]){
  test('broadcast '+n+' clock survives reopen, split, overlay, SRT, mix and export',async t=>{
    const dir=await mkdtemp(path.join(os.tmpdir(),'studio-clock-')),fps=n/1001;
    let store=createStore(dir,{probeMedia});
    t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
    const ff=await requiredTool('ffmpeg'),source=path.join(dir,'source.mp4');
    execFileSync(ff,[...ffBase,'-f','lavfi','-i','testsrc2=s=320x180:r='+rateText(fps)+':d=3','-f','lavfi','-i','sine=r=48000:d=3',
      '-c:v','libx264','-pix_fmt','yuv420p','-timecode','01:00:00:00','-c:a','aac',source]);
    const {id}=store.create({mode:'script',profile:{width:320,height:180,fps:n+'/1001'}}),a=await store.addAsset(id,source);
    assert.equal(a.sourceTimecode,'01:00:00:00');
    const duration=Math.round(2*fps)+1;
    store.apply(id,store.get(id).revision,[
      {op:'add',clip:{id:'v',track:'video',assetId:a.id,start:0,duration:13}},
      {op:'add',clip:{id:'b',track:'video',assetId:a.id,start:13,sourceIn:13,duration:duration-13}},
      {op:'add',clip:{id:'s',track:'caption',start:7,duration:25,text:'字幕 · 测试'}}]);
    store.close();store=createStore(dir,{probeMedia});
    const p=store.get(id);assert.equal(p.profile.fps,fps);
    const file=path.join(dir,'final.mp4');
    await renderProject(p,{directory:dir,output:file});
    const info=await probeMedia(file);
    assert.equal(info.frames,duration);assert.equal(info.frameRate,fps);assert.ok(info.hasAudio);
    const output=path.join(dir,'range.wav'),window={fromFrame:13,toFrame:duration};
    await renderSoundFile(p,{directory:dir,output,window});
    assert.equal(Math.round((await probeMedia(output)).duration*48000),frameSample(duration,fps)-frameSample(13,fps));
  });
}

test('the 29.97 drop-frame hour mark keeps an actual white flash, tone and SRT on the same edit',async t=>{
  const fps=30000/1001,hour=parseTimecode('01:00:00;00',fps),start=hour-46;
  const dir=await mkdtemp(path.join(os.tmpdir(),'studio-hour-clock-'));
  const store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  const ff=await requiredTool('ffmpeg'),source=path.join(dir,'cue.mov');
  // A sparse timeline tests the hour boundary without having to encode an
  // hour of filler. Source time and timeline time have different origins.
  const head=frameSample(46,fps),tail=frameSample(55,fps);
  execFileSync(ff,[...ffBase,'-f','lavfi','-i',
    "color=black:s=320x180:r=30000/1001:d=4,drawbox=c=white:t=fill:enable='between(n,46,54)'",
    '-f','lavfi','-i',"aevalsrc='0.55*sin(2*PI*483*t)*between(n,"+head+","+tail+")':s=48000:d=4",
    '-c:v','libx264','-pix_fmt','yuv420p','-c:a','pcm_s16le',source]);
  const {id}=store.create({mode:'script',profile:{width:320,height:180,fps:'30000/1001'}}),a=await store.addAsset(id,source);
  const p=store.apply(id,store.get(id).revision,[
    {op:'add',clip:{id:'media',start,duration:110,assetId:a.id,track:'video'}},
    {op:'add',clip:{id:'mark',start:hour,duration:9,text:'同步',track:'caption'}}
  ]);
  const output=path.join(dir,'clip.mp4'),window={fromFrame:hour-35,toFrame:hour+31};
  const result=await renderProject(p,{directory:dir,output,window});
  assert.equal(result.frames,66);
  assert.match(await readFile(result.srtPath,'utf8'),/00:00:01,168 --> 00:00:01,468/);
  const pixels=execFileSync(ff,[...ffBase,'-i',output,'-vf','crop=4:4:2:2,format=gray','-an','-f','rawvideo','-']);
  const flash=Array.from({length:66},(_,i)=>pixels[16*i]).flatMap((v,i)=>v>200?[i]:[]);
  assert.deepEqual(flash,[35,36,37,38,39,40,41,42,43]);
  const raw=execFileSync(ff,[...ffBase,'-i',output,'-vn','-ac','1','-ar','48000','-f','s16le','-']);
  let at=0;
  while(at<raw.length/2&&Math.abs(raw.readInt16LE(2*at))<2048)at++;
  assert.ok(Math.abs(at-(frameSample(hour,fps)-frameSample(window.fromFrame,fps)))<96,'tone starts at '+at);
});

test('interview transcripts translate from extracted audio samples to video-relative time just once',async()=>{
  const {transcriptFor}=await import('../src/storyboard.mjs');
  const {sourceTimestamp}=await import('../www/frame-clock.js');
  const p={id:'project'};
  const deps={store:{paths:()=>({}),get:()=>p,setMeta:(_,patch)=>Object.assign(p,patch)},
    audio:{transcribe:async()=>[{text:'片前',start:.1,end:.2},{text:'动作',start:1,end:2.25},{text:'末句',start:3,end:3.5}]}};
  const lead={id:'earlier',kind:'video',videoStart:.5,audioStart:-.5,duration:3};
  const rows=await transcriptFor(deps,p,lead);
  assert.deepEqual(rows.map(u=>[u.id,u.start,u.end]),[['earlier-s1',.5,1.75],['earlier-s2',2.5,3]]);
  assert.equal(sourceTimestamp(lead,rows[0].start),1);
  assert.deepEqual(await transcriptFor(deps,p,lead),rows);
  const lag={id:'later',kind:'video',audioStart:.25,duration:3};
  const later=await transcriptFor(deps,p,lag);
  assert.deepEqual(later.map(u=>[u.start,u.end]),[[.35,.45],[1.25,2.5]]);
});
