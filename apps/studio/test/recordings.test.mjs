import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {mkdtemp,writeFile,readdir,rm,stat} from 'node:fs/promises';
import {waveBlob,inputSession} from '../www/voice-input.js';
import {createStore} from '../src/project.mjs';
import {probeMedia,renderSoundFile} from '../src/media.mjs';

test('a staged recording is validated, revision-bound, idempotent and undoable in one edit',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'voice-')),store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{force:true,recursive:true});});
  const {id,revision}=store.create({mode:'script',profile:{fps:24,width:320,height:180}});
  const file=path.join(dir,'voice.wav');
  const raw=new Int16Array(48000).map((_,i)=>10000*Math.sin(i*.14));
  const data=Buffer.from(await waveBlob([raw.subarray(0,47500),raw.subarray(47500)],48000).arrayBuffer());
  const opts={requestId:'1234-abcd',start:20,baseRevision:revision},record=(patch={})=>store.placeRecording(id,file,{...opts,...patch});
  const entries=await readdir(store.paths(id).assets);
  await writeFile(file,data.subarray(0,-1));
  await assert.rejects(record(),/WAV/);
  await writeFile(file,data);
  await assert.rejects(record({baseRevision:revision+1}),{status:409});
  await assert.rejects(record({start:86400*24}),/超出/);
  assert.deepEqual(await readdir(store.paths(id).assets),entries);
  const after=await record();
  assert.equal(after.revision,revision+1);
  const clip=after.timeline.clips[0];
  assert.equal(clip.start,20);assert.equal(clip.duration,24);assert.equal(clip.assetId,after.assets[0].id);
  assert.equal((await probeMedia(after.assets[0].path)).duration,1);
  assert.equal((await record()).revision,after.revision);
  assert.equal(store.get(id).assets.length,1);
  await assert.rejects(record({start:18}),{status:409});
  const back=store.undo(id,after.revision);
  assert.equal(back.timeline.clips.length,0);
  await assert.rejects(record({baseRevision:back.revision}),/没有重复插入/);
  assert.equal(store.get(id).revision,back.revision);
  assert.equal((await stat(back.assets[0].path)).size,data.length);
  const replay=store.redo(id,back.revision);
  assert.equal(replay.timeline.clips[0].id,clip.id);
  await rm(after.assets[0].path);
  const repair=await store.addAsset(id,file,{},{relink:clip.assetId,baseRevision:replay.revision});
  assert.equal(repair.asset.id,clip.assetId);
  const output=path.join(dir,'recovered.wav');
  await renderSoundFile(store.get(id),{directory:store.paths(id).cache,output});
  assert.ok(Math.abs((await probeMedia(output)).duration-44/24)<.001);
});
test('closing before microphone permission resolves immediately releases late tracks',async()=>{
  let release,stopped=0;
  const api={navigator:{mediaDevices:{getUserMedia:()=>new Promise(r=>release=r)}},AudioWorkletNode:class{},
    AudioContext:class{
      sampleRate=48000;audioWorklet={addModule:async()=>{}};async resume(){}async close(){}
    }};
  const input=inputSession({onReady:()=>assert.fail(),onError:()=>assert.fail()},api);
  const pending=input.open();
  input.close();release({getTracks:()=>[{stop:()=>stopped++}]});await pending;
  assert.equal(stopped,1);
});
test('a stalled worklet cannot leave the capture device on',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let unblock,notice,stopped=0;
  const runtime={
    navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop:()=>stopped++}]})}},
    AudioWorkletNode:class{},
    AudioContext:class{
      sampleRate=48000;audioWorklet={addModule:()=>new Promise(r=>unblock=r)};
      async resume(){} async close(){}
    }
  };
  const input=inputSession({onReady:()=>assert.fail(),onError:message=>{notice=message;}},runtime);
  const pending=input.open();
  await new Promise(r=>setImmediate(r));t.mock.timers.tick(8100);
  assert.equal(stopped,1);assert.match(notice,/关闭麦克风/);
  unblock();await pending;
  assert.equal(stopped,1);
});
