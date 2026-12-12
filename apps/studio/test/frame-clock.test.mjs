import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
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
