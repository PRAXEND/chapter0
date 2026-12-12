import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import {createStore} from '../src/project.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import * as media from '../src/media.mjs';

async function fixture(t){
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-manual-'));
  const store=createStore(dir,{probeMedia:media.probeMedia});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  const movie=path.join(dir,'in.mp4'),ffmpeg=await requiredTool('ffmpeg'),ffprobe=await requiredTool('ffprobe');
  const run=(...a)=>execFileSync(ffmpeg,[...ffBase,...a],{maxBuffer:64*1024*1024});
  run('-f','lavfi','-i','testsrc2=size=192x108:rate=24:duration=2','-f','lavfi','-i','sine=sample_rate=48000:frequency=880:duration=2',
    '-c:v','libx264','-c:a','aac',movie);
  const probe=file=>JSON.parse(execFileSync(ffprobe,['-v','error','-of','json','-show_streams',file],{encoding:'utf8'})).streams;
  const {id}=store.create({mode:'script',profile:{width:192,height:108,fps:24}});
  const asset=await store.addAsset(id,movie);
  const p=store.apply(id,store.get(id).revision,[
    {op:'add',clip:{id:'video',assetId:asset.id,track:'video',start:0,duration:48,muted:true}},
    {op:'add',clip:{id:'sound',assetId:asset.id,track:'music',start:12,duration:32}},
    {op:'add',clip:{id:'title',track:'caption',start:8,duration:12,text:'Hi <A> & B',style:{fontSize:18}}},
    {op:'marker',marker:{id:'a',frame:17,label:'片段 / A'}},
  ]);
  return {dir,store,run,probe,p,options:{directory:dir,window:{fromFrame:9,toFrame:25}}};
}
test('alternate video codecs, transparent titles and sound all obey the same range and actual stream formats',async t=>{
  const {dir,p,run,probe,options}=await fixture(t);
  for(const [format,ext,codec] of [['hevc','mp4','hevc'],['prores','mov','prores']]){
    const output=path.join(dir,format+'.'+ext);
    const result=await media.renderProject(p,{...options,format,output});
    const [v,a]=probe(output);
    assert.equal(v.codec_name,codec);assert.equal(+v.nb_frames,16);assert.equal(+a.sample_rate,48000);
    assert.equal(a.codec_name,codec==='hevc'?'aac':'pcm_s24le');
    assert.match(await readFile(result.srtPath,'utf8'),/00:00:00,000 --> 00:00:00,458/);
    run('-xerror','-i',output,'-f','null','-');
  }
  const alpha=path.join(dir,'overlay.mov');
  await media.renderOverlay(p,{...options,output:alpha});
  assert.match(probe(alpha)[0].pix_fmt,/yuva/);
  const pixels=run('-i',alpha,'-vf','alphaextract,format=gray','-pix_fmt','gray','-f','rawvideo','-');
  const area=192*108;assert.ok(pixels.subarray(0,area).some(v=>v>200));
  assert.ok(pixels.subarray(area*12).every(v=>v<6));
  for(const [file,format,laneId] of [['sum.wav','wav',null],['music.wav','wav','music'],['mute.wav','wav','video'],['sum.m4a','aac',null]]){
    const output=path.join(dir,file);
    await media.renderSoundFile(p,{...options,laneId,output,format});
    const [audio]=probe(output);
    assert.equal(audio.codec_name,format==='aac'?'aac':laneId?'pcm_f32le':'pcm_s24le');
    if(format==='aac')continue;
    const samples=run('-i',output,'-ac','1','-f','s16le','-');
    assert.equal(samples.length,64000);assert.ok(samples.subarray(0,10000).every(v=>v===0));
    assert.equal(samples.subarray(14000).some(v=>v!==0),laneId!=='video');
  }
});


import {manualExports} from '../src/manual-export.mjs';
import {exportWindows,exportPlan} from '../www/export-model.js';
import {parseCaptions} from '../www/captions.js';

test('batch export pins a revision, rebases captions, packs OTIO media once and never registers reviewed cuts',async t=>{
  const {p,store}=await fixture(t);
  const {id,revision:baseRevision}=p,ranges=exportWindows(p,'markers');
  assert.deepEqual(ranges.map(r=>[r.fromFrame,r.toFrame]),[[0,17],[17,48]]);
  assert.equal(exportWindows(p,'range',{inFrame:11,outFrame:24})[0].toFrame,25);
  assert.deepEqual(exportWindows(p,'selection',{},['title'])[0],{label:'选段 1',fromFrame:8,toFrame:20});
  const spec={baseRevision,ranges,outputs:['srt','vtt','ass','otio','stems'],stemIds:['music']};
  assert.throws(()=>exportPlan(p,{...spec,outputs:['../../x']}));
  assert.throws(()=>exportPlan(p,{...spec,stemIds:['video']}));
  assert.throws(()=>exportPlan(p,{...spec,ranges:[{fromFrame:0,toFrame:49,label:'无效'}]}));
  const queue=manualExports(store);
  const {id:job}=queue.start(p,spec);assert.equal(queue.start(p,spec).id,job);
  const latest=store.apply(id,p.revision,[{op:'update',id:'title',changes:{text:'Changed'}}]);
  assert.throws(()=>queue.start(p,spec),/更新/);
  await queue.settled();
  const [done]=queue.list(id);
  assert.equal(done.status,'done',done.error);assert.equal(done.completed,10);assert.equal(done.reviewed,false);
  assert.deepEqual(store.get(id),latest);assert.deepEqual(store.listJobs(id),[]);
  const folder=await queue.folder(id,job);
  const manifest=JSON.parse(await readFile(path.join(folder,'export.json')));
  assert.equal(manifest.revision,p.revision);assert.equal(manifest.reviewed,false);
  assert.equal((await readdir(path.join(folder,'media'))).length,1);
  for(const item of manifest.items){
    const file=path.join(folder,item.name);
    assert.equal(await media.fileHash(file),item.sha256);
    if(item.fromFrame!==17||item.key==='stems')continue;
    const text=await readFile(file,'utf8');
    if(item.key==='otio'){
      const timeline=JSON.parse(text);assert.equal(timeline.tracks.children.length,2);
      assert.ok(!text.includes(store.root));
      assert.equal(timeline.tracks.markers[0].marked_range.start_time.value,0);
      assert.equal(timeline.tracks.children[0].children[0].source_range.start_time.rate,24);
      if(process.env.STUDIO_TEST_OTIO)await (await import('node:fs/promises')).writeFile(process.env.STUDIO_TEST_OTIO,text);
    }else{
      const cue=parseCaptions(text,24,item.name)[0].clip;
      assert.equal(cue.start,0);assert.equal(cue.duration,3);assert.match(cue.text,/Hi/);
    }
  }
  await queue.close();
  const restart=manualExports(store);
  assert.equal(await restart.folder(id,job),folder);assert.deepEqual(restart.list(id)[0].items,done.items);
  await restart.close();
});
test('a cancelled or interrupted output cannot be revealed and leaves no partial package',async t=>{
  const {p,store}=await fixture(t);
  const spec={baseRevision:p.revision,ranges:exportWindows(p,'full'),outputs:['h264']};
  const queue=manualExports(store);
  const job=queue.start(p,spec);
  queue.command(p.id,job.id,'cancel');
  await queue.settled();assert.equal(queue.list(p.id)[0].status,'cancelled');
  await assert.rejects(queue.folder(p.id,job.id));
  queue.command(p.id,job.id,'retry');await queue.close();
  assert.equal(queue.list(p.id)[0].status,'interrupted');
  const q=manualExports(store);
  q.command(p.id,job.id,'retry');await q.settled();
  assert.equal(q.list(p.id)[0].status,'done',q.list(p.id)[0].error);
  const dir=await q.folder(p.id,job.id);
  assert.deepEqual(await readdir(path.dirname(dir)),[job.id]);
  await q.close();
});

test('crash recovery verifies the exact manifest and packaged media before declaring success',async t=>{
  const {store,p}=await fixture(t);
  const crash=()=>{
    const row=store.db.prepare('SELECT body FROM manual_exports').get();
    const old=JSON.parse(row.body);old.status='running';delete old.items;
    store.db.prepare("UPDATE manual_exports SET body=?,state='running'").run(JSON.stringify(old));
  };
  let queue=manualExports(store);
  const {id}=queue.start(p,{baseRevision:p.revision,ranges:exportWindows(p,'full'),outputs:['otio','srt']});
  await queue.close();
  queue=manualExports(store);queue.command(p.id,id,'retry');await queue.settled();
  let prior=await queue.folder(p.id,id);
  for(const mode of ['intact','media','sidecar']){
    const receipt=JSON.parse(await readFile(path.join(prior,'export.json')));
    if(mode==='media')await rm(path.join(prior,receipt.media[0].name));
    if(mode==='sidecar')await rm(path.join(prior,receipt.items[1].name));
    await queue.close();crash();
    queue=manualExports(store);queue.command(p.id,id,'retry');await queue.settled();
    const next=await queue.folder(p.id,id);
    assert.equal(next===prior,mode==='intact');
    assert.ok((await readdir(prior)).includes('export.json'));
    assert.ok((await readdir(next)).includes(receipt.items[1].name));
    assert.equal(await media.fileHash(path.join(next,receipt.media[0].name)),receipt.media[0].sha256);
    prior=next;
  }
  await queue.close();
});

test('OTIO serializes a third overlapping shot above the remaining long shot',async t=>{
  const {p,dir}=await fixture(t);
  const base=p.timeline.clips.find(c=>c.id==='video');
  p.timeline.clips=[['A',0,8],['B',5,40],['C',30,12]].map(([id,start,duration])=>({...base,id,start,duration}));
  const {interchange}=await import('../src/interchange.mjs');
  const output=path.join(dir,'stack.otio');
  await interchange(p,{fromFrame:0,toFrame:45},output,new AbortController().signal);
  const data=JSON.parse(await readFile(output));
  assert.deepEqual(data.tracks.children.map(t=>t.children.find(c=>c.OTIO_SCHEMA==='Clip.2').metadata.studio.clip),['A','B','C']);
});

import {measureAudio} from '../src/audio-meter.mjs';
test('measured stereo channel levels follow the actual timeline with silence, dB and gated loudness',async t=>{
  const {p,dir}=await fixture(t);
  const meter=laneId=>measureAudio(p,dir,{baseRevision:p.revision,laneId},new AbortController().signal);
  const bed=await meter('music');
  assert.equal(bed.readings.length,20);assert.deepEqual(bed.readings[0],[null,null]);
  assert.ok(bed.loudness<-14&&bed.loudness>-29,'I '+bed.loudness);
  assert.ok(bed.truePeak<-14&&bed.truePeak>-29,'TP '+bed.truePeak);
  assert.ok(bed.readings[9][0]>-30&&bed.readings[9][1]>-30);
  const silent=await meter('video');assert.equal(silent.truePeak,null);assert.equal(silent.loudness,null);
  const mix=await meter(null);assert.ok(mix.truePeak>-30);
  await assert.rejects(measureAudio(p,dir,{baseRevision:p.revision-1}),/更新/);
});
