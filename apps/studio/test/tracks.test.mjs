import {precisionPlan} from '../www/precision.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import {createStore} from '../src/project.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {probeMedia,renderProject,renderProjectFrame} from '../src/media.mjs';
import {pictureIdentity,playbackIdentity} from '../src/playback-identity.mjs';
import {groupSelection,activeClips,groupOf,lanesOf,timelineRows,dropLane,targetLane} from '../www/tracks.js';
import {detachPlan,separateAudio,editRange,placeMedia} from '../www/desk.js';
import {workspaceOptions} from '../www/workspace.js';

const profile={width:160,height:90,fps:24};
const lane=(id,role='video',index=0)=>({op:'lane-add',lane:{id,role,name:id},index});
const update=(id,changes)=>({op:'lane-update',id,changes});
const add=(assetId,id,props={})=>({op:'add',clip:{id,assetId,track:'video',start:0,duration:24,...props}});
const clip=(p,id)=>p.timeline.clips.find(k=>k.id===id);
const fades=(p,id)=>activeClips(p).find(k=>k.id===id).pairFades;
async function fixture(t,real=false){
  const dir=await mkdtemp(path.join(os.tmpdir(),'studio-buses-'));
  const options={probeMedia:real?probeMedia:async()=>({kind:'video',duration:4,width:160,height:90,hasAudio:true})};
  let db=createStore(dir,options);
  const {id}=db.create({mode:'script',profile});
  t.after(async()=>{db.close();await rm(dir,{recursive:true,force:true});});
  const file=path.join(dir,'a.mp4');
  if(real){
    const ff=await requiredTool('ffmpeg');
    execFileSync(ff,[...ffBase,'-f','lavfi','-i','color=red:s=160x90:r=24:d=1','-f','lavfi','-i','sine=f=1000:r=48000:d=1',
      '-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',file]);
  }else await writeFile(file,'source');
  const asset=await db.addAsset(id,file);
  const get=()=>db.get(id);
  return {dir,asset,get,id,get db(){return db;},reopen(){db.close();db=createStore(dir,options);},
    apply:(commands,actor)=>db.apply(id,get().revision,commands,actor),
    undo:()=>db.undo(id,get().revision),redo:()=>db.redo(id,get().revision)};
}

test('new lanes stay independently targetable, keep role, obey locks and support recovery and portable imports',async t=>{
  const f=await fixture(t),a=f.asset.id;
  let p=f.apply([lane('cam'),add(a,'top',{laneId:'cam'}),add(a,'under')]);
  assert.equal(lanesOf(p)[0].id,'cam');
  const hash=playbackIdentity(p);
  const marker={id:'beat',frame:9,label:'剪点',color:'#aeccfa'};
  p=f.apply([update('cam',{name:'特写',locked:true}),{op:'marker',marker}]);
  assert.equal(playbackIdentity(p),hash);
  assert.throws(()=>f.apply([{op:'move',id:'top',start:12}]),/锁/);
  assert.throws(()=>f.apply([update('cam',{locked:false})],'codex'),/锁/);
  assert.throws(()=>f.apply([{op:'lane-move',id:'video',index:0}]),/锁/);
  assert.throws(()=>f.apply([add(a,'invalid',{laneId:'cam'})]),/锁/);
  assert.throws(()=>f.apply([update('cam',{locked:false,hidden:true})]),/锁/);
  assert.equal(f.get().revision,p.revision);
  f.reopen();assert.equal(f.get().timeline.markers[0].label,'剪点');
  assert.equal(f.undo().timeline.lanes[0].name,'cam');
  assert.equal(f.redo().timeline.lanes[0].name,'特写');
  p=f.apply([update('cam',{locked:false}),{op:'marker',marker:{...marker,frame:12}}]);
  assert.equal(p.timeline.markers.length,1);
  const portable=path.join(f.db.paths(f.id).directory,'check.vstudio.json');
  f.db.snapshot(p,portable);const opened=await f.db.importSnapshot(portable);
  assert.deepEqual(opened.timeline,p.timeline);
  const raw=JSON.parse(await readFile(portable));raw.timeline.master={gainDb:'1,volume=999'};
  await writeFile(portable,JSON.stringify(raw));await assert.rejects(f.db.importSnapshot(portable),/主输出/);
  assert.throws(()=>f.apply([{op:'lane-remove',id:'cam'}]),/片段/);
  const dest=lanesOf(p).find(l=>l.role==='video'&&l.id!=='cam');
  p=f.apply([dropLane(p,clip(p,'top'),dest),{op:'lane-remove',id:'cam'},{op:'marker-remove',id:'beat'}]);
  assert.equal(clip(p,'top').laneId,'video');assert.equal(p.timeline.markers.length,0);
  assert.equal(targetLane(p,'video','cam'),'video');
  assert.throws(()=>f.apply([lane('bad','invalid')]));
  assert.throws(()=>f.apply([update('video',{pan:1000})]));
  assert.throws(()=>f.apply([lane('video')]));
  assert.throws(()=>f.apply([update('music',{hidden:true})]));
  assert.throws(()=>f.apply([add(a,'wrong',{laneId:'caption'})]));
  assert.throws(()=>f.apply([add(a,'wrong',{laneOrder:5})]));
  assert.throws(()=>f.apply([{op:'marker',marker},{op:'marker',marker:{...marker,id:'double'}}]));
});

test('link, cut into sync pairs, isolate, compound, undo and refuse lost/locked members',async t=>{
  const f=await fixture(t),a=f.asset.id;
  let p=f.apply([add(a,'v',{sourceIn:4})]);
  const [mute,sound]=separateAudio(clip(p,'v'),f.asset),sid=sound.clip.id;
  const group={id:'sync',kind:'link',name:'原声',members:['v',sid]};
  p=f.apply([mute,sound,{op:'group',group}]);
  p=f.apply([{op:'move',id:'v',start:4}]);
  assert.equal(clip(p,sid).start,4);
  assert.throws(()=>f.apply([{op:'move',id:'v',start:7},{op:'move',id:sid,start:13}]));
  p=f.apply([{op:'split',id:'v',atFrame:16,newId:'v2'},{op:'split',id:sid,atFrame:16,newId:'sound2'}]);
  assert.equal(p.timeline.groups.length,2);
  assert.deepEqual(groupOf(p,'v2').members,['v2','sound2']);
  p=f.apply([{op:'move',id:'sound2',start:20}]);
  assert.equal(clip(p,'v2').start,20);assert.equal(clip(p,'v').start,4);
  p=f.apply([{op:'move',id:'sound2',start:21,individual:true}]);
  assert.equal(clip(p,'v2').start,20);
  p=f.apply(groupSelection(p,['v2','v'],'compound'));
  const g=p.timeline.groups[0],folded=timelineRows(p);
  assert.equal(folded.display.size,1);assert.equal([...folded.display.values()][0].duration,29);
  assert.equal(timelineRows(p,g.id).display.size,4);
  assert.equal(f.undo().timeline.groups.length,2);p=f.redo();
  p=f.apply([update('narration',{locked:true})]);
  assert.throws(()=>f.apply([{op:'move',id:'v2',start:24}]),/锁/);
  assert.throws(()=>f.apply([{op:'ungroup',id:g.id}]),/锁/);
  f.apply([update('narration',{locked:false}),{op:'ungroup',id:g.id}]);
  assert.throws(()=>f.apply([{op:'group',group:{...group,members:['absent','v']}}]));
  assert.throws(()=>f.apply([{op:'group',group:{...group,members:['v','v']}}]));
});

test('insert/overwrite/ripple are lane-specific and the sync switch excludes only opted out lanes',async t=>{
  const f=await fixture(t),a=f.asset.id;
  let p=f.apply([lane('v2'),add(a,'a',{laneId:'v2',start:20}),add(a,'b',{start:20})]);
  p=f.apply(placeMedia(p,add(a,'c',{laneId:'v2',duration:6}).clip,'insert'));
  assert.equal(clip(p,'a').start,26);assert.equal(clip(p,'b').start,20);
  p=f.apply([{op:'ripple-remove',id:'c'}]);
  assert.equal(clip(p,'a').start,20);assert.equal(clip(p,'b').start,20);
  p=f.apply([update('v2',{sync:false})]);
  p=f.apply(editRange(p,15,20,true));
  assert.equal(clip(p,'a').start,20);assert.equal(clip(p,'b').start,15);
  assert.throws(()=>workspaceOptions({theme:'wrong'}));
  assert.throws(()=>workspaceOptions({left:1.4}));
  assert.equal(workspaceOptions({layout:'mix'}).theme,'graphite');
});

test('foreground, hidden lanes, pan, solo and master gain affect decoded output without changing clip values',async t=>{
  const f=await fixture(t,true),ff=await requiredTool('ffmpeg');
  const run=(...args)=>execFileSync(ff,[...ffBase,...args],{maxBuffer:16*1024*1024});
  const blue=path.join(f.dir,'blue.png');
  run('-f','lavfi','-i','color=blue:s=160x90:r=24:d=0.2','-frames:v','1',blue);
  const b=await f.db.addAsset(f.id,blue);
  let p=f.apply([lane('v2'),lane('voice','narration'),add(f.asset.id,'red',{muted:true}),
    add(b.id,'blue',{laneId:'v2'}),add(f.asset.id,'tone',{track:'narration',laneId:'voice'}),
    add(f.asset.id,'music',{track:'music',ducking:false})]);
  const frame=async p=>{
    const output=path.join(f.dir,'frame-'+p.revision+'.jpg');
    await renderProjectFrame(p,{output,directory:f.dir,frame:6});
    return run('-i',output,'-vf','scale=1:1','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-');
  };
  assert.ok((await frame(p))[2]>210,'blue in front');
  p=f.apply([update('v2',{hidden:true})]);assert.ok((await frame(p))[0]>210,'hidden');
  p=f.apply([update('v2',{hidden:false}),{op:'lane-move',id:'v2',index:2}]);
  assert.ok((await frame(p))[0]>210,'now behind');
  const image=pictureIdentity(p),sound=playbackIdentity(p);
  p=f.apply([update('voice',{pan:-100,gainDb:-6,compression:20,solo:true}),{op:'master',changes:{gainDb:-4,limiter:-1}}]);
  assert.equal(image,pictureIdentity(p));assert.notEqual(sound,playbackIdentity(p));
  assert.ok(activeClips(p).find(c=>c.id==='music').muted);
  assert.ok(!clip(p,'music').muted&&!clip(p,'tone').busPan);
  async function measure(){
    const output=path.join(f.dir,'mix-'+p.revision+'.mp4');
    await renderProject(p,{output,directory:f.dir});
    const samples=run('-ss','0.2','-i',output,'-t','0.4','-vn','-ac','2','-f','f32le','-');
    const peak=[0,0];
    for(let i=0;i<samples.length;i+=4)peak[(i/4)%2]=Math.max(peak[(i/4)%2],Math.abs(samples.readFloatLE(i)));
    return peak;
  }
  const [l,r]=await measure();
  assert.ok(l>.01&&r<l*.04,'left only');
  p=f.apply([{op:'master',changes:{gainDb:-10}}]);
  const [quiet]=await measure();assert.ok(quiet/l>.46&&quiet/l<.55,'-6 dB');
  p=f.apply([update('voice',{muted:true})]);assert.ok((await measure()).every(x=>x<1e-5));
});


test('precision roll, slip, slide and centered overlap use real source handles in a single edit',async t=>{
  const f=await fixture(t),a=f.asset.id;
  const shot=(id,start)=>add(a,id,{start,duration:24,sourceIn:12});
  const base=f.apply([shot('l',0),shot('m',24),shot('r',48)]);
  const plan=(type,amount)=>precisionPlan(f.get(),'m',type).build(amount);
  let p=f.apply(plan('roll',5).ops);
  assert.equal(clip(p,'m').duration,29);assert.equal(clip(p,'r').sourceIn,17);
  assert.equal(clip(p,'r').duration,19);assert.equal(clip(p,'r').start,53);
  assert.deepEqual(f.undo().timeline,base.timeline);
  p=f.apply(plan('slide',-5).ops);
  assert.equal(clip(p,'m').start,19);assert.equal(clip(p,'m').duration,24);
  assert.equal(clip(p,'l').duration,19);assert.equal(clip(p,'r').start,43);
  assert.equal(clip(p,'r').sourceIn,7);assert.equal(clip(p,'r').duration,29);
  assert.deepEqual(f.undo().timeline,base.timeline);
  p=f.apply(plan('slip',-4).ops);
  assert.equal(clip(p,'m').sourceIn,8);assert.equal(clip(p,'m').start,24);
  assert.throws(()=>plan('slip',-90));assert.deepEqual(f.undo().timeline,base.timeline);
  p=f.apply(plan('transition',12).ops);
  assert.equal(clip(p,'m').duration,30);assert.equal(clip(p,'r').start,42);
  assert.equal(clip(p,'r').duration,30);assert.equal(clip(p,'r').sourceIn,6);
  assert.deepEqual(clip(p,'r').transition,{duration:12,type:'fade'});
  assert.deepEqual(f.undo().timeline,base.timeline);
  f.apply([{op:'lock',id:'m',locked:true}]);
  assert.throws(()=>plan('slide',3),/锁/);
});

test('linked mixed updates follow exactly once while a range splice leaves earlier members in place',async t=>{
  const f=await fixture(t),a=f.asset.id;
  const p=f.apply([add(a,'x',{start:10,duration:10}),add(a,'y',{start:50,duration:10})]);
  f.apply(groupSelection(p,['x','y']));
  const shifted=f.apply([{op:'move',id:'x',start:12},{op:'update',id:'x',changes:{gain:.5}}]);
  assert.equal(clip(shifted,'y').start,52);
  const moved=f.apply([{op:'update',id:'y',changes:{start:50}}],'codex');
  assert.equal(clip(moved,'x').start,10);
  const result=f.apply(editRange(moved,30,40,true));
  assert.equal(clip(result,'x').start,10);assert.equal(clip(result,'y').start,40);
});

test('a director cannot modify locked audio via track controls and unrelated first edits can undo independently',async t=>{
  const f=await fixture(t);
  f.apply([add(f.asset.id,'word',{track:'narration'})]);
  f.apply([update('video',{name:'主画面'})]);
  f.apply([update('music',{gainDb:-12})],'codex');
  const restored=f.undo();
  assert.equal(lanesOf(restored).find(k=>k.id==='music').gainDb,-12);
  assert.equal(lanesOf(restored).find(k=>k.id==='video').name,'画面');
  f.apply([{op:'lock',id:'word',locked:true}]);
  assert.throws(()=>f.apply([update('narration',{gainDb:-50})],'codex'),/锁/);
  assert.throws(()=>f.apply([{op:'master',changes:{gainDb:-20}}],'codex'),/锁/);
  assert.throws(()=>f.apply([update('music',{solo:true})],'codex'),/锁/);
});

test('a hidden graphic silences its own bound cue but keeps other music audible',()=>{
  const p={timeline:{clips:[{id:'title',track:'graphic'},{id:'cue',track:'music',soundBinding:{ownerId:'title'}},{id:'song',track:'music'}]}};
  p.timeline.lanes=lanesOf(p).map(l=>l.role==='graphic'?{...l,hidden:true}:l);
  const [title,cue,song]=activeClips(p);
  assert.equal(title.hidden,true);assert.equal(cue.hidden,true);assert.ok(!song.hidden&&!song.muted);
});

test('v8 portrait hides the same subtitles in burned frames, sidecar and MP4 as the underlying timeline',async t=>{
  const f=await fixture(t,true);
  let p=f.apply([add(f.asset.id,'movie'),{op:'add',clip:{id:'word',track:'caption',start:0,duration:23,text:'隐藏对照'}}]);
  const portrait=p=>({...p,title:'测试',profile:{width:180,height:320,fps:24},style:{id:'henry-hot-news',version:8}});
  async function image(project,label){
    const output=path.join(f.dir,label+'.jpg');
    await renderProjectFrame(portrait(project),{output,directory:f.dir,frame:3});
    return readFile(output);
  }
  const on=await image(p,'on');
  p=f.apply([update('caption',{hidden:true})]);
  const off=await image(p,'off');
  const absent={...p,timeline:{clips:p.timeline.clips.filter(c=>c.id!=='word')}};
  assert.notDeepEqual(on,off);assert.deepEqual(off,await image(absent,'absent'));
  const full=async (project,name)=>renderProject(portrait(project),{output:path.join(f.dir,name+'.mp4'),directory:f.dir});
  const hidden=await full(p,'with-hidden'),empty=await full(absent,'without');
  assert.equal((await readFile(hidden.srtPath,'utf8')).trim(),'');
  const tool=await requiredTool('ffmpeg');
  const decoded=movie=>execFileSync(tool,[...ffBase,'-i',movie.videoPath,'-map','0:v:0','-f','framemd5','-']);
  assert.deepEqual(decoded(hidden),decoded(empty));
});

import {renderSoundFile} from '../src/media.mjs';
import {audioFilters} from '../src/adjustments.mjs';
test('audio crossfades borrow real handles, linear weights preserve a coherent tone and undo restores the cut',async t=>{
  const f=await fixture(t,true),asset=f.asset.id;
  const original=f.apply([add(asset,'in',{track:'music',start:0,duration:12}),add(asset,'out',{track:'music',start:12,sourceIn:12,duration:12})]);
  const plan=precisionPlan(original,'in','crossfade');
  const next=f.apply(plan.build(6,'tri').ops);
  assert.equal(clip(next,'in').duration,15);assert.equal(clip(next,'out').sourceIn,9);
  assert.equal(fades(next,'out').in.frames/24,.25);
  const ff=await requiredTool('ffmpeg'),output=path.join(f.dir,'tone.wav');
  async function peak(project){
    await renderSoundFile(project,{directory:f.dir,output,laneId:'music'});
    const buf=execFileSync(ff,[...ffBase,'-i',output,'-ac','1','-f','f32le','-']);
    assert.equal(buf.length,48000*4);
    return [6000,23880,41000].map(k=>Math.max(...Array.from({length:240},(_,i)=>Math.abs(buf.readFloatLE((k+i)*4)))));
  }
  const values=await peak(next);assert.ok(Math.max(...values)/Math.min(...values)<1.1,values.join('/'));
  assert.deepEqual(f.undo().timeline,original.timeline);
  const curved=await peak(f.apply(plan.build(6,'qsin').ops));
  assert.ok(curved[1]>curved[0]*1.3&&curved[1]<curved[0]*1.54,String(curved));
});
test('channel routing, phase and FFT noise reduction retain impulse sample indices, including the end',async()=>{
  const ff=await requiredTool('ffmpeg');
  const source="aevalsrc=if(eq(n\\,4500)+eq(n\\,47800)\\,0.9\\,0)|0:s=48000:d=1";
  const filters=audioFilters({start:0,duration:24,audioAdjust:{denoise:10,channel:'swap',invertPhase:true}},24,0);
  const data=execFileSync(ff,[...ffBase,'-f','lavfi','-i',source,'-af',filters.join(','),'-f','f32le','-']);
  assert.equal(data.length,48000*8);
  for(const i of [4500,47800]){
    assert.ok(Math.abs(data.readFloatLE(8*i))<.01);
    assert.ok(data.readFloatLE(8*i+4)<-.7);
  }
});

test('an adjustment cannot extend picture duration into a hidden shot or leave black after trimming',async()=>{
  const {timelineFrames}=await import('../src/playback-identity.mjs');
  const {endFrame}=await import('../www/export-model.js');
  const p={timeline:{clips:[{id:'visible',track:'video',start:0,duration:72},{id:'hidden',track:'video',hidden:true,start:0,duration:1440},
    {id:'grade',adjustment:true,track:'graphic',start:0,duration:1440}]}};
  assert.equal(endFrame(p),72);
  p.timeline.clips[0].duration=24;
  assert.equal(timelineFrames(p),24);assert.equal(p.timeline.clips[2].duration,1440);
  p.timeline.clips[0].hidden=true;
  assert.equal(timelineFrames(p),0);
});

test('same-source detached pairs share an audio clock through speed, trim and split while other links remain independent',async t=>{
  const f=await fixture(t),a=f.asset.id;
  let p=f.apply([add(a,'v',{sourceIn:8,duration:32})]);
  const [mute,sound]=separateAudio(clip(p,'v'),f.asset),sid=sound.clip.id;
  const ops=[mute,sound,{op:'group',group:{id:'pair',kind:'link',name:'访谈',members:['v',sid]}}];
  p=f.apply(ops);
  const cut={op:'time-map',id:'v',points:[{frame:0,sourceFrame:0},{frame:16,sourceFrame:8},{frame:32,sourceFrame:32}]};
  p=f.apply([cut],'codex');
  assert.deepEqual(clip(p,sid).timeMap,clip(p,'v').timeMap);
  assert.throws(()=>f.apply([cut,{op:'time-map',id:sid,points:null}]),/关联/);
  p=f.apply([{op:'split',id:'v',atFrame:18,newId:'v2'}]);
  assert.equal(p.timeline.groups.length,2);
  const right=groupOf(p,'v2').members.find(id=>id!=='v2');
  assert.equal(clip(p,right).start,18);
  p=f.apply([{op:'speed',id:right,speed:2}]);
  assert.equal(clip(p,'v2').duration,clip(p,right).duration);
  assert.equal(clip(p,'v2').speed,clip(p,right).speed);
  p=f.apply([{op:'trim',id:'v',edge:'start',atFrame:2}]);
  assert.equal(clip(p,sid).start,2);
  p=f.apply([{op:'lock',id:sid,locked:true}]);
  assert.throws(()=>f.apply([{op:'time-map',id:'v',points:null}]),/锁/);
});


test('separation cannot unmute original sound, apply destination gain or lose source channel processing',async t=>{
  const f=await fixture(t),a=f.asset.id;
  let p=f.apply([add(a,'v',{sourceIn:3,duration:24}),update('video',{muted:true,gainDb:-8,pan:-40,compression:55}),update('narration',{gainDb:6})]);
  const {plan,selected,ownTrack}=detachPlan(p,clip(p,'v'));
  assert.equal(ownTrack,true);
  p=f.apply(plan);
  const active=activeClips(p).find(k=>k.id===selected);
  assert.equal(active.muted,true);
  assert.equal(active.busPan,-40);
  assert.equal(active.busCompression,55);
  assert.ok(Math.abs(active.gain-10**(-8/20))<1e-8);
});

test('split and successive video transitions can be reopened, resized, auditioned without audio effects, and restored to a cut',async t=>{
  const f=await fixture(t),id=f.asset.id;
  f.apply([add(id,'a',{duration:72}),{op:'split',id:'a',atFrame:24,newId:'b'},{op:'split',id:'b',atFrame:48,newId:'c'}]);
  const build=(id,edge='end')=>precisionPlan(f.get(),id,'transition',edge);
  const first=build('a');
  assert.equal(first.sound,'tri');
  let p=f.apply(first.build(12,'wipe-right').ops);
  assert.equal(fades(p,'b').in.frames/24,.5);
  assert.equal(fades(p,'a').out.shape,'tri');
  assert.equal(clip(p,'b').stackOrigin,null);
  const reopened=build('b','start');
  assert.ok(reopened.existing);assert.equal(reopened.initial,12);assert.equal(reopened.initialType,'wipe-right');
  p=f.apply(reopened.build(4,'iris',false).ops);
  assert.equal(clip(p,'a').duration,26);
  assert.equal(clip(p,'b').start,22);
  assert.equal(clip(p,'b').sourceIn,22);
  assert.equal(clip(p,'b').audioAdjust?.fadeIn,undefined);
  assert.equal(clip(p,'b').transition.type,'iris');
  p=f.apply(build('b').build(6,'curtain').ops);
  assert.equal(clip(p,'c').start,45);assert.equal(fades(p,'b').out.frames/24,.25);
  p=f.apply(build('b','start').build(8,'fade',true).ops);
  assert.equal(fades(p,'b').in.frames/24,8/24);
  assert.equal(fades(p,'b').out.frames/24,.25);
  f.apply([{op:'update',id:'b',changes:{gain:.48}}]);
  p=f.apply(build('a').build(0).ops);
  assert.equal(clip(p,'a').duration,24);assert.equal(clip(p,'b').start,24);
  assert.equal(clip(p,'b').gain,.48);
  assert.equal(fades(p,'b')?.in,undefined);
  assert.equal(fades(p,'b').out.frames/24,.25);
  p=f.apply(build('c','start').build(0).ops);
  assert.equal(clip(p,'c').sourceIn,48);assert.equal(clip(p,'b').duration,24);
  assert.equal(fades(p,'b')?.out,undefined);
  assert.equal(clip(p,'c').transition,null);
});

test('paired audio removes only its own fades and never undoes a later user mix',async t=>{
  const f=await fixture(t),id=f.asset.id;
  f.apply([add(id,'l',{track:'narration',sourceIn:10}),add(id,'r',{track:'narration',sourceIn:20,start:24})]);
  const plan=()=>precisionPlan(f.get(),'r','crossfade','start');
  f.apply(plan().build(10,'qsin').ops);
  f.apply(plan().build(6,'tri').ops);
  const c=clip(f.get(),'l');
  f.apply([{op:'update',id:c.id,changes:{audioAdjust:{...c.audioAdjust,fadeOut:.1,balance:22}}}]);
  const restored=f.apply(plan().build(0).ops);
  assert.equal(clip(restored,'l').audioAdjust.balance,22);
  assert.equal(clip(restored,'l').audioAdjust.fadeOut,.1);
  assert.equal(fades(restored,'r')?.in,undefined);
});


test('matched split transition does not double the original signal at the cut',async t=>{
  const f=await fixture(t,true),tool=await requiredTool('ffmpeg');
  const p=f.apply([add(f.asset.id,'a',{audioAdjust:{fadeIn:.07}}),{op:'split',id:'a',atFrame:12,newId:'b'}]);
  const take=async(audio,tag,detach=false)=>{
    const out=path.join(f.dir,tag+'.mp4');
    let next=f.apply(precisionPlan(p,'a','transition').build(8,'fade',audio).ops);
    if(detach)for(const side of ['a','b']){
      const plan=detachPlan(next,clip(next,side));
      next=f.apply(plan.plan);
      assert.equal(fades(next,plan.selected)?.[side==='a'?'out':'in']?.frames,8);
    }
    if(detach==='unlink'){
      next=f.apply(next.timeline.groups.map(g=>({op:'ungroup',id:g.id})));
      assert.equal(next.timeline.groups.length,0);
    }
    next.timeline.clips=next.timeline.clips.filter(c=>!c.soundBinding);
    await renderProject(next,{directory:f.dir,output:out});
    const bytes=execFileSync(tool,[...ffBase,'-i',out,'-vn','-ac','1','-ar','48000','-f','f32le','-']);
    function rms(low,high){
      let sum=0;
      for(let i=low;i<high;i++)sum+=bytes.readFloatLE(i*4)**2;
      return Math.sqrt(sum/(high-low));
    }
    const ratio=rms(20500,27500)/rms(5300,12300);
    if(detach==='unlink')f.undo();
    if(detach){f.undo();f.undo();}
    f.undo();return 20*Math.log10(ratio);
  };
  const linked=await take(true,'linked'),bare=await take(false,'bare');
  t.diagnostic('Center / shoulder level at the cut, linked '+linked.toFixed(2)+' dB; bare '+bare.toFixed(2)+' dB');
  const separated=await take(true,'detached',true);
  t.diagnostic('Same overlap after detaching both sides '+separated.toFixed(2)+' dB');
  const unlinked=await take(true,'unlinked','unlink');
  t.diagnostic('Same overlap after unlink '+unlinked.toFixed(2)+' dB');
  assert.ok(Math.abs(linked)<.45&&bare>5.5&&Math.abs(separated)<.45&&Math.abs(unlinked)<.45);
});

test('a separated take survives inspector trims, compound conversion and a Codex split+edit transaction',async t=>{
  const f=await fixture(t),id=f.asset.id;
  let p=f.apply([add(id,'head',{duration:12}),add(id,'v',{start:12,duration:36})]);
  const {plan,selected}=detachPlan(p,clip(p,'v'));
  p=f.apply(plan);
  assert.throws(()=>f.apply([{op:'ripple-remove',id:'head'}]),/波纹/);
  assert.throws(()=>f.apply([{op:'update',id:'v',changes:{assetId:'replace'}}]),/解除/);
  p=f.apply([{op:'update',id:'v',changes:{sourceIn:14,pictureAdjust:{contrast:24}}}]);
  assert.equal(clip(p,selected).sourceIn,14);assert.ok(!clip(p,selected).pictureAdjust);
  for(const op of [{op:'move',id:'v',start:12},{op:'update',id:'v',changes:{start:16}}]){
    const trimmed=f.apply([{op:'trim',id:'v',edge:'start',atFrame:18},op]);
    for(const key of ['sourceIn','start','duration'])assert.equal(clip(trimmed,'v')[key],clip(trimmed,selected)[key]);
    p=f.undo();
  }
  const g=groupOf(p,'v');
  p=f.apply([{op:'group-update',id:g.id,changes:{muted:true,gainDb:-12,hidden:true}}]);
  assert.throws(()=>groupSelection(p,['head','v'],'compound'),/静音/);
  p=f.apply(groupSelection(p,['v'],'compound'));
  const comp=groupOf(p,'v');
  assert.ok(comp.muted&&comp.hidden&&comp.gainDb===-12);
  p=f.apply([{op:'group-update',id:comp.id,changes:{hidden:false,muted:false}}]);
  f.reopen();
  p=f.apply([{op:'split',id:'v',atFrame:24,newId:'right'},
    {op:'speed',id:'right',speed:2},{op:'update',id:'right',changes:{sourceIn:38}}],
  'codex');
  const right=groupOf(p,'right').members.find(id=>id!=='right');
  for(const key of ['syncTake','duration','speed','sourceIn','start'])assert.equal(clip(p,right)[key],clip(p,'right')[key]);
  assert.equal(clip(p,'right').duration,12);assert.equal(clip(p,right).sourceIn,38);
  p=f.apply([{op:'update',id:right,changes:{duration:10}}]);
  assert.equal(clip(p,'right').duration,10);
  const before=p.revision;
  assert.throws(()=>f.apply([{op:'update',id:right,changes:{sourceIn:13}},{op:'update',id:'right',changes:{sourceIn:22}}]),/关联/);
  assert.equal(f.get().revision,before);
});

test('restoring a paired cut after trimming the outside preserves unrelated fade clocks',async t=>{
  for(const track of ['narration','video'])for(const outer of [true,false]){
    const f=await fixture(t),id=f.asset.id,kind=track==='video'?'transition':'crossfade';
    f.apply([add(id,'l',{track,sourceIn:8,...outer&&{audioAdjust:{fadeIn:.25}}}),
      add(id,'r',{track,start:24,sourceIn:32,...outer&&{audioAdjust:{fadeOut:.25}}})]);
    const plan=()=>precisionPlan(f.get(),'l',kind);
    f.apply(plan().build(12).ops);
    f.apply([{op:'trim',id:'l',edge:'start',atFrame:2},{op:'trim',id:'r',edge:'end',atFrame:46}]);
    const next=f.apply(plan().build(0).ops);
    const l=clip(next,'l').audioAdjust,r=clip(next,'r').audioAdjust;
    assert.equal(l?.fadeOut,undefined);assert.equal(r?.fadeIn,undefined);
    if(outer){
      assert.equal(l.fadeIn,.25);assert.equal(l.offsetFrames,2);
      assert.equal(r.fadeOut,.25);assert.equal(r.totalFrames-r.offsetFrames,24);
    }
  }
});


test('a live transition cannot lose its cut handle through a one-sided property write or a split',async t=>{
  const f=await fixture(t),id=f.asset.id;
  f.apply([add(id,'a',{duration:24}),add(id,'b',{start:24,sourceIn:24})]);
  const joined=f.apply(precisionPlan(f.get(),'a','transition').build(12).ops);
  const split=(atFrame)=>({op:'split',id:'a',atFrame,newId:'inside'});
  assert.throws(()=>f.apply([split(21)]),/剪点|硬切/);
  assert.throws(()=>f.apply([{op:'update',id:'b',changes:{transition:null}}]),/剪点|硬切/);
  assert.throws(()=>f.apply([{op:'remove',id:'b'}]),/硬切/);
  assert.throws(()=>f.apply([{op:'update',id:'b',changes:{cutPair:null,transition:null}}]),/硬切/);
  let p=f.apply([split(6)]);
  assert.equal(clip(p,'b').cutPair.left,'inside');
  assert.ok(precisionPlan(p,'b','transition','start').existing);
  assert.deepEqual(f.undo().timeline,joined.timeline);
  p=f.redo();assert.equal(clip(p,'b').cutPair.left,'inside');
  p=f.apply([{op:'split',id:'b',atFrame:37,newId:'next'}]);
  assert.ok(!clip(p,'next').cutPair);
  f.apply([{op:'lock',id:'b',locked:true}]);
  assert.throws(()=>f.apply([{op:'split',id:'inside',atFrame:12,newId:'fail'}]),/锁/);
  assert.throws(()=>precisionPlan(f.get(),'inside','transition'),/锁/);
});

test('removing sync cuts also removes derived audio and isolated survivors keep the group mix',async t=>{
  const f=await fixture(t);
  let p=f.apply([add(f.asset.id,'v')]);
  const {plan,selected}=detachPlan(p,clip(p,'v'));
  p=f.apply(plan);
  const id=p.timeline.groups[0].id;
  p=f.apply([{op:'group-update',id,changes:{muted:true,gainDb:-6}}]);
  const single=f.apply([{op:'remove',id:'v',individual:true}]);
  assert.equal(clip(single,selected).muted,true);
  assert.ok(Math.abs(clip(single,selected).gain-.5012)<.001);
  f.undo();
  p=f.apply([{op:'split',id:'v',newId:'right',atFrame:12},{op:'remove',id:'right'}],'codex');
  assert.equal(p.timeline.clips.length,2);
  assert.ok(p.timeline.clips.every(c=>c.start===0&&c.duration===12));
  assert.equal(f.apply([{op:'remove',id:selected}]).timeline.clips.length,0);
});

test('J/L edits separate two originals with extended handles and preserve picture, lane mix, undo and lock',async t=>{
  const f=await fixture(t),a=f.asset.id;
  const before=f.apply([update('video',{gainDb:-3,pan:25}),add(a,'left',{sourceIn:10}),add(a,'right',{start:24,sourceIn:20})]);
  const edit=precisionPlan(before,'left','splitAudio','end');
  assert.deepEqual([edit.min,edit.max],[-20,23]);
  assert.throws(()=>edit.build(-21));
  for(const n of [-5,6]){
    const p=f.apply(edit.build(n).ops),sound=p.timeline.clips.filter(c=>c.track==='narration');
    assert.equal(pictureIdentity(before),pictureIdentity(p));
    assert.equal(clip(p,'left').muted,true);assert.equal(clip(p,'right').muted,true);
    assert.equal(sound.length,2);
    assert.deepEqual(sound.map(c=>[c.start,c.sourceIn,c.duration]),[[0,10,24+n],[24+n,20+n,24-n]]);
    const lane=lanesOf(p).find(l=>l.id===sound[0].laneId);
    assert.equal(lane.pan,25);assert.equal(lane.gainDb,-3);
    f.undo();
  }
  const locked=f.apply([{op:'lock',id:'right',locked:true}]);
  assert.throws(()=>precisionPlan(locked,'left','splitAudio','end'),/锁/);
});

test('parent transforms follow across lanes, cannot cycle or modify protected dependents, and render animated scale',async t=>{
  const f=await fixture(t,true),a=f.asset.id;
  const keys=[{frame:0,scale:1,x:.5},{frame:23,scale:.5,x:.68}];
  const p=f.apply([{op:'add',clip:{id:'pivot',track:'graphic',text:'',start:0,duration:24,keyframes:keys,geometry:{x:.5,y:.5}}},
    add(a,'screen',{parentId:'pivot'}),{op:'add',clip:{id:'child',start:0,duration:24,text:'A',track:'caption',parentId:'screen'}}]);
  const enabled=activeClips(p);
  assert.equal(enabled.find(c=>c.id==='screen').envelope.scale.at(-1).value,50);
  assert.equal(enabled.find(c=>c.id==='child').keyframes.at(-1).x,.68);
  assert.equal(clip(p,'screen').envelope,undefined,'no baked transforms persisted');
  assert.throws(()=>f.apply([{op:'update',id:'pivot',changes:{parentId:'child'}}]),/循环/);
  assert.throws(()=>f.apply([{op:'remove',id:'pivot'}]),/父图层/);
  const file=path.join(f.dir,'scale.mp4');
  await renderProject(p,{directory:f.dir,output:file});
  const pixels=execFileSync(await requiredTool('ffmpeg'),[...ffBase,'-i',file,'-pix_fmt','rgb24','-f','rawvideo','-'],{maxBuffer:3e6});
  const red=(n,x)=>pixels[(n*90*160+45*160+x)*3];
  assert.ok(red(0,12)>210);assert.ok(red(23,12)<25);assert.ok(red(23,105)>210);
  f.apply([{op:'lock',id:'child',locked:true}]);
  assert.throws(()=>f.apply([{op:'update',id:'pivot',changes:{keyframes:[]}}],'codex'),/锁定/);
  f.reopen();assert.equal(clip(f.get(),'screen').parentId,'pivot');
});

import {instancePlan} from '../www/layer-links.js';
test('a reusable compound rewires parent motion within new editable members',async t=>{
  const f=await fixture(t),a=f.asset.id;
  const original=f.apply([add(a,'v'),{op:'add',clip:{id:'tag',track:'caption',text:'A',duration:24,start:0,parentId:'v'}},
    {op:'group',group:{id:'pair',members:['v','tag'],kind:'compound',name:'标题'}}]);
  const p=f.apply(instancePlan(original,{groupId:'pair',start:42}));
  const copies=p.timeline.clips.filter(c=>c.start===42);
  const parent=copies.find(c=>c.track==='video'),child=copies.find(c=>c.track==='caption');
  assert.equal(child.parentId,parent.id);assert.notEqual(parent.id,'v');
  assert.equal(clip(p,'tag').parentId,'v');
  assert.equal(p.timeline.groups.length,2);
});
