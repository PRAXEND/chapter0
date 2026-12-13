import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import {createStore} from '../src/project.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {fileHash,probeMedia,renderSoundFile} from '../src/media.mjs';
import {listeningDeck} from '../src/mix-listen.mjs';
import {busPlan,busKeys,scorePlan,route} from '../www/mix-routing.js';
import {windowIdentity} from '../src/playback-identity.mjs';

async function setup(t){
  const dir=await mkdtemp(path.join(os.tmpdir(),'studio-console-'));
  const store=createStore(dir,{probeMedia}),deck=listeningDeck(store);
  t.after(async()=>{await deck.close();store.close();await rm(dir,{recursive:true,force:true});});
  const ff=await requiredTool('ffmpeg'),run=(...args)=>execFileSync(ff,[...ffBase,...args],{maxBuffer:4<<20});
  const read=file=>run('-i',file,'-ac','1','-ar','48000','-f','f32le','-');
  const {id}=store.create({mode:'script',profile:{width:320,height:180,fps:30}});
  const ops=[];
  for(const [i,bus] of busKeys.entries()){
    const file=path.join(dir,bus+'.wav');
    run('-f','lavfi','-i','sine=sample_rate=48000:frequency='+(i+1)*220+':duration=3','-ac','2',file);
    const asset=await store.addAsset(id,file);
    const clip={id:bus,track:i?'music':'narration',start:i?0:30,duration:i?90:30,assetId:asset.id};
    if(i===2)clip.mixBus=bus;if(i===3)clip.role='sfx';
    assert.equal(route(clip,asset),bus);ops.push({op:'add',clip});
  }
  const p=store.apply(id,store.get(id).revision,ops);
  const audio=async(proj,busId=null,window)=>{
    const file=path.join(dir,Math.random()+'.wav');
    const result=await renderSoundFile(proj,{directory:dir,output:file,busId,window});
    assert.equal(result.samples,window?(window.toFrame-window.fromFrame)*1600:144000);
    return read(file);
  };
  return {p,store,dir,audio,deck,read};
}
const rms=(buf,start)=>{
  let power=0;
  for(let i=start;i<start+4800;i++)power+=buf.readFloatLE(i*4)**2;
  return Math.sqrt(power/4800);
};
test('separate taps, automatic ducking, clip routing, held faders and real speech processing',async t=>{
  const {p,audio,store}=await setup(t);
  const music=await audio(p,'music'),effects=await audio(p,'effects');
  assert.ok(rms(music,72000)<.74*rms(music,12000));
  assert.ok(Math.abs(rms(effects,72000)-rms(effects,12000))<.001);
  const q=store.apply(p.id,p.revision,busPlan(p,{bus:'voice',changes:{compression:32,denoise:10,deess:45,gate:15,
    mid:1,presence:3,bass:-1,lowMid:-2,treble:2,pan:-10,lowCut:true,solo:true}}));
  const voice=await audio(q);
  assert.equal(rms(voice,12000),0);assert.ok(rms(voice,72000)>.005);
  assert.equal(rms(await audio(q,'effects'),72000),0);
  const mix=store.apply(p.id,q.revision,busPlan(q,{bus:'voice',reset:true}));
  const next=store.apply(p.id,mix.revision,scorePlan(mix,{ids:['voice'],depth:-12,bus:'ambience'}));
  const bed=await audio(next,'ambience');
  assert.ok(Math.abs(rms(bed,72000)/rms(bed,12000)-.251)<.002);
  const short=await audio(next,'ambience',{fromFrame:43,toFrame:52});
  assert.ok(Math.abs(rms(short,0)-rms(bed,68800))<.001);
  assert.equal(windowIdentity(mix,0,30).video,windowIdentity(next,0,30).video);
  assert.notEqual(windowIdentity(mix,0,30).sound,windowIdentity(next,0,30).sound);
  assert.throws(()=>busPlan(p,{bus:'voice',changes:{attack:1200}}));
  assert.throws(()=>busPlan(p,{bus:'voice',changes:{automation:[{frame:3,value:-80}]}}));
});
test('a listening deck serves a revision-bound master, four synchronous stems and a private A/B edit',async t=>{
  const {p,store,deck,read}=await setup(t);
  const request={baseRevision:p.revision,fromFrame:30,toFrame:49};
  const taps=await deck.generate(p,{...request,mode:'live'});
  assert.deepEqual(Object.keys(taps.streams).sort(),[...busKeys].sort());
  for(const token of Object.values(taps.streams)){
    assert.equal(read(deck.file(p,token)).length,19*1600*4);
    assert.throws(()=>deck.file({...p,id:'other'},token));
  }
  const result=await deck.generate(p,{...request,buses:{ambience:{solo:true}}});
  const exact=deck.file(p,result.streams.mix);
  assert.ok((await stat(exact)).size>0);
  assert.equal(store.get(p.id).revision,p.revision);
  const revised=store.apply(p.id,p.revision,busPlan(p,{bus:'effects',ids:['ambience']}));
  assert.throws(()=>deck.file(revised,result.streams.mix));
  await deck.discard(result.key,p.id);await assert.rejects(stat(exact));
});

import {musicFit} from '../www/music-fit.js';
test('music fitting uses detected beats, retains original end and exact target and auditions before commit',async t=>{
  const {p,store,deck,read,audio}=await setup(t);
  const clip=p.timeline.clips.find(c=>c.id==='music'),levels=Array.from({length:300},(_,i)=>i%50<5?[-3,-4]:[-32,-48]);
  for(const duration of [60,90,120,181,293]){
    const {ops,info}=musicFit(p,clip,{stepMs:10,levels},{duration,fadeFrames:4,tailFrames:10});
    assert.equal(info.bpm,120);if(duration===60)assert.ok(info.joins[0].matched);
    const list=ops.map(k=>k.clip||k.changes);
    assert.equal(list.at(-1).start+list.at(-1).duration,duration);
    assert.equal(list.at(-1).sourceIn+list.at(-1).duration,90);
    assert.ok(list.every((c,i)=>i===0||list[i-1].start+list[i-1].duration-c.start===4));
  }
  const fit={clipId:clip.id,duration:60,tailFrames:12};
  const listen=await deck.generate(p,{fit,baseRevision:p.revision,fromFrame:20,toFrame:60});
  assert.equal(read(deck.file(p,listen.streams.mix)).length,40*1600*4);
  const q=store.apply(p.id,p.revision,musicFit(p,clip,{stepMs:10,levels},fit).ops);
  assert.equal(q.timeline.clips.filter(k=>k.track==='music'&&k.assetId===clip.assetId).length,2);
  assert.ok(rms(await audio(q,'music'),72*1600)<.0001);
});

import {auditMix,listenFeedback} from '../src/audio-audit.mjs';
test('actual mix SHA and user marks are scoped to the audible version with numeric checks distinct from listening',async t=>{
  const {p,deck,store,dir}=await setup(t);
  const mix=await deck.generate(p,{baseRevision:p.revision});
  const mark=deck.mark(p,mix.key,{frame:42,verdict:'music-high'});
  assert.throws(()=>deck.mark(p,mix.key,{frame:91,verdict:'clear'}));
  for(let i=0;i<3;i++){
    const output=path.join(dir,'stable-'+i+'.wav');
    await renderSoundFile(p,{directory:dir,output,taps:i%2?{directory:dir,keys:[]}:null});
    assert.equal(await fileHash(output),mark.sha256,'tapping bus audio must leave the full mix unchanged');
  }
  const result=await auditMix(p,dir,{},undefined,store);
  assert.equal(result.sha256,mark.sha256);assert.equal(result.feedback[0].frame,42);
  assert.equal(result.subjective,'user-marked-positions');
  assert.ok(result.master.lufs> -40);
  assert.ok(result.buses.voice.activeSeconds>=.9&&result.buses.voice.activeSeconds<=1.1);
  assert.ok(result.windows.some(w=>w.kind==='voice-background-close'));
  const changed=store.apply(p.id,p.revision,busPlan(p,{bus:'voice',changes:{gainDb:-4}}));
  assert.equal(listenFeedback(store,changed).length,0);
});
