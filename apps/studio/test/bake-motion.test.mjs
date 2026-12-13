import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {mkdtemp,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createStore} from '../src/project.mjs';
import {deriveClip} from '../src/derived-media.mjs';
import {probeMedia} from '../src/media.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';

test('stabilization and motion interpolation bake timed copies and restore the editable original',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'bake-')),store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  const ff=await requiredTool('ffmpeg'),run=(...args)=>execFileSync(ff,[...ffBase,...args],{stdio:['ignore','pipe','pipe']});
  const tools=run('-filters').toString();
  const file=path.join(dir,'input.mov');
  run('-f','lavfi','-i','testsrc2=s=320x192:r=24','-f','lavfi','-i','sine=frequency=500:sample_rate=48000',
    '-t','3','-vf',"crop=256:144:x='32+10*sin(n*1.96)':y='20+8*sin(n)'",'-c:v','libx264','-c:a','pcm_s16le',file);
  const {id}=store.create({mode:'script',profile:{width:256,height:144,fps:24}});
  const a=await store.addAsset(id,file);
  let p=store.apply(id,store.get(id).revision,[{op:'add',clip:{id:'s',assetId:a.id,track:'video',start:4,duration:48,
    sourceIn:2,pictureAdjust:{brightness:12}}}]);
  const derive=(kind,smoothing)=>deriveClip(store,p,{baseRevision:p.revision,clipId:'s',kind,smoothing});
  await assert.rejects(derive('stabilize',555),/防抖强度/);
  for(const type of ['stabilize','ramp','blend','flow']){
    if(type==='ramp'){
      p=store.apply(id,p.revision,[{op:'time-map',id:'s',points:[{frame:0,sourceFrame:0},{frame:24,sourceFrame:12},{frame:48,sourceFrame:48}]}]);
    }
    const kind=type==='ramp'?'stabilize':type;
    if(!tools.includes(kind==='stabilize'?'vidstabdetect':'minterpolate')){
      await assert.rejects(derive(kind),/滤镜/);continue;
    }
    const before=p;
    p=(await derive(kind)).project;
    const shot=p.timeline.clips[0],result=p.assets.find(a=>a.id===shot.assetId);
    assert.notEqual(result.id,a.id);
    assert.equal(result.source.kind,kind);
    assert.equal(shot.duration,48);
    assert.equal(shot.pictureAdjust.brightness,12);
    const raw=run('-i',result.path,'-vn','-ac','1','-f','s16le','-');
    assert.equal(raw.length,48000*2*2);
    p=store.undo(id,p.revision);
    assert.deepEqual(p.timeline,before.timeline);
  }
});


test('on a static textured target with alternating camera motion the stabilized center flickers less',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'shake-')),store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  const ff=await requiredTool('ffmpeg'),run=(...args)=>execFileSync(ff,[...ffBase,...args],{maxBuffer:8*1024**2,stdio:['ignore','pipe','pipe']});
  if(!run('-filters').toString().includes('vidstabdetect'))return t.skip('vidstab unavailable');
  const file=path.join(dir,'shaky.mov');
  run('-f','lavfi','-i','nullsrc=s=384x256:r=24,geq=lum=130+60*sin(X*.12+Y*.22)+45*cos(X*.29-Y*.11)+11*sin(X*Y*.01):cb=128:cr=128',
    '-vf',"crop=320:192:x='30+6*sin(n*1.63)':y='26+5*cos(n*1.15)'",'-t','2','-c:v','libx264',file);
  const {id}=store.create({mode:'script',profile:{width:320,height:192,fps:24}});
  const a=await store.addAsset(id,file);
  const p=store.apply(id,store.get(id).revision,[{op:'add',clip:{id:'s',track:'video',assetId:a.id,start:0,duration:48}}]);
  const {project}=await deriveClip(store,p,{baseRevision:p.revision,clipId:'s',kind:'stabilize'});
  const measure=path=>{
    const raw=run('-i',path,'-filter_threads','1','-vf','crop=200:120,format=gray','-f','rawvideo','-');
    const stride=200*120;let sum=0;
    assert.equal(raw.length,48*stride);
    for(let i=4*stride;i<44*stride;i++)sum+=Math.abs(raw[i]-raw[i-stride]);
    return sum/(40*stride);
  };
  const before=measure(file),after=measure(project.assets.find(a=>a.id===project.timeline.clips[0].assetId).path);
  t.diagnostic('luma delta '+before.toFixed(2)+' -> '+after.toFixed(2));
  assert.ok(after<before*.6,JSON.stringify({before,after}));
});
