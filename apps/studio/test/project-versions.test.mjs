import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startStudio} from '../src/server.mjs';
import {createStore} from '../src/project.mjs';
import {mkdtemp,rm,writeFile,readFile,readdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import {requiredTool,ffBase} from '../src/media-runtime.mjs';

test('preview a previous version and fork it without old sharing flags, job receipts or shared writable media',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-history-'));
  const service=await startStudio({root,dependencies:{director:{close(){}}}}),{store}=service;
  t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
  const origin=new URL(service.url).origin,entry=await fetch(service.url,{redirect:'manual'});
  const headers={cookie:entry.headers.get('set-cookie').split(';')[0],origin,'content-type':'application/json'};
  const {id}=store.create({title:'相机',mode:'script',profile:{width:160,height:90,fps:24},
    settings:{shareFrames:true,cloudEnabled:true,cloudBudget:18,shareTranscript:true,presetVoice:'dylan',voiceMode:'preset',voiceConsent:true}});
  const api=(route,body)=>fetch(origin+'/api/projects/'+id+'/'+route,{method:body?'POST':'GET',headers,body:JSON.stringify(body)});
  const tool=await requiredTool('ffmpeg'),pic=path.join(root,'chart.png');
  execFileSync(tool,[...ffBase,'-f','lavfi','-i','testsrc2=s=160x90','-frames:v','1',pic]);
  const a=await store.addAsset(id,pic,{kind:'original',jobId:'not-to-share'});
  const change=store.apply(id,store.get(id).revision,[{op:'add',clip:{id:'clip',assetId:a.id,track:'video',start:0,duration:100}},
    {op:'lock',id:'clip',locked:true},{op:'marker',marker:{id:'mark',frame:10,label:'开场'}}]);
  store.setMeta(id,{threadId:'old',directorThreadStore:'not-to-share',directorState:{stale:true}});
  const proof={facts:[{assetId:a.id,text:'颜色',url:'https://example.com/research'}],storyboard:[{assetId:a.id,videoClipId:'clip'}]};
  store.setMeta(id,proof);
  const anchors=[{assetId:a.id,sourceFrame:0,label:'起始动作'}];
  const revision=store.configure(id,change.revision,{title:'想保留的版本',sourceAnchors:anchors,
    settings:{durationMinSeconds:60,durationMaxSeconds:70,targetDuration:null}}).revision;
  const latest=store.configure(id,revision,{title:'当前标题'});
  const result=await api('versions');assert.ok(result.ok);
  const {rows}=await result.json();assert.ok(rows.length>2);
  assert.equal(rows[1].revision,revision);assert.equal(rows[1].frames,100);
  assert.ok(!JSON.stringify(rows).includes(root)&&!rows[1].settings);
  assert.equal((await api('version-frame',{revision,frame:101})).status,422);
  const img=await api('version-frame',{revision,frame:8});
  assert.ok(img.ok,img.ok?'':await img.text());assert.equal(img.headers.get('Content-Type'),'image/jpeg');
  const pair={baseRevision:latest.revision,previous:revision,revision,frame:99};
  for(const [patch,status] of [[{baseRevision:revision},409],[{frame:100},422],[{revision:1},422],[{previous:latest.revision},422]]){
    assert.equal((await api('version-clip',{...pair,...patch})).status,status);
  }
  for(const take of [revision,latest.revision]){
    const video=await api('version-clip',{...pair,revision:take});
    assert.ok(video.ok,video.ok?'':await video.text());
    assert.equal(video.headers.get('Content-Type'),'video/mp4');
    assert.equal(video.headers.get('X-From-Frame'),'4');assert.equal(video.headers.get('X-To-Frame'),'100');
    assert.equal(Buffer.from(await video.arrayBuffer()).toString('ascii',4,8),'ftyp');
  }
  assert.equal(store.get(id).revision,latest.revision);
  const request={revision,title:'另一个版本',requestId:'forked-for-test'};
  const attempts=await Promise.all([api('fork',request),api('fork',request)]);
  for(const r of attempts)assert.ok(r.ok,r.ok?'':await r.text());
  const received=await Promise.all(attempts.map(r=>r.json()));
  assert.equal(received[0].id,received[1].id);assert.equal(store.list().length,2);
  const fork=store.get(received[0].id);
  assert.deepEqual(fork.timeline,latest.timeline);
  assert.deepEqual(fork.sourceAnchors,anchors);assert.deepEqual(fork.facts,proof.facts);assert.deepEqual(fork.storyboard,proof.storyboard);
  assert.equal(fork.settings.durationMinSeconds,60);assert.equal(fork.settings.durationMaxSeconds,70);assert.equal(fork.settings.targetDuration,null);
  assert.equal(fork.title,request.title);assert.equal(fork.revision,1);
  assert.equal(fork.settings.shareFrames,false);assert.equal(fork.settings.shareTranscript,false);
  assert.equal(fork.settings.cloudEnabled,false);assert.equal(fork.settings.cloudBudget,0);
  assert.equal(fork.settings.voiceConsent,false);assert.equal(fork.settings.presetVoice,'dylan');
  assert.ok(!fork.threadId&&!fork.directorState&&!fork.assets[0].source?.jobId&&!fork.directorThreadStore);
  assert.equal((await api('fork',{...request,title:'另一名称'})).status,409);
  assert.deepEqual(store.get(id),latest);
  await writeFile(a.path,'changed');
  assert.equal((await readFile(fork.assets[0].path)).length,(await readFile(pic)).length);
  assert.ok(!(await api('fork',{...request,requestId:'failed-media-test'})).ok);
  assert.equal((await readdir(path.join(root,'projects'))).length,2);
  assert.equal(store.list().length,2);
});
test('history is paginated, source grants and dedicated voice references are excluded',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-versions-'));
  const store=createStore(root,{probeMedia:async()=>({kind:'audio',duration:1,hasAudio:true})});
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
  const {id}=store.create({mode:'script'});
  const mic=path.join(root,'source.wav');await writeFile(mic,'voice');
  const a=await store.addAsset(id,mic,{role:'voice-reference',kind:'file'});
  let p=store.apply(id,store.get(id).revision,[{op:'catalog',items:[{id:a.id,folder:'参考',tags:[],favorite:true}]}]);
  store.setMeta(id,{facts:[{assetId:a.id}],storyboard:[{assetId:a.id}],sourceAnchors:[{assetId:a.id,sourceFrame:2,label:'private'}]});
  for(let i=0;i<36;i++)p=store.configure(id,p.revision,{title:'版本 '+i});
  const first=store.versions(id);assert.equal(first.rows.length,24);
  const second=store.versions(id,first.before);assert.equal(second.before,null);
  assert.equal(new Set([...first.rows,...second.rows].map(r=>r.revision)).size,p.revision);
  const fork=await store.fork(id,{revision:p.revision,title:'副本',requestId:'track-fork-id'});
  assert.equal(fork.assets.length,0);assert.deepEqual(fork.timeline.catalog,[]);
  for(const name of ['facts','storyboard','sourceAnchors'])assert.deepEqual(fork[name],[]);
  const controller=new AbortController();controller.abort();
  await assert.rejects(store.fork(id,{revision:p.revision,requestId:'aborted-fork',title:'中止'},null,controller.signal));
  assert.equal(store.list().length,2);
});

test('a range of a version becomes a private, reversible 24→30 fps sequence with its own picture and sound',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-sequence-'));
  const service=await startStudio({root,dependencies:{director:{close(){}}}}),{store}=service;
  t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
  const origin=new URL(service.url).origin,entry=await fetch(service.url,{redirect:'manual'});
  const headers={cookie:entry.headers.get('set-cookie').split(';')[0],origin,'content-type':'application/json'};
  const source=store.create({title:'图卡',mode:'script',profile:{width:160,height:90,fps:24}});
  const {id}=store.create({title:'正片',mode:'script',profile:{width:160,height:90,fps:30}});
  const tool=await requiredTool('ffmpeg'),file=path.join(root,'blue.mov');
  execFileSync(tool,[...ffBase,'-f','lavfi','-i','color=blue:s=160x90:r=24:d=2',
    '-f','lavfi','-i','sine=duration=2:sample_rate=48000','-c:a','pcm_s16le','-c:v','libx264',file]);
  const a=await store.addAsset(source.id,file,{kind:'original',credit:'当地片库'});
  const c=store.apply(source.id,store.get(source.id).revision,[{op:'add',clip:{id:'blue',track:'video',assetId:a.id,start:0,duration:48}}]);
  const newest=store.apply(c.id,c.revision,[{op:'update',id:'blue',changes:{muted:true}}]);
  const request={from:c.id,baseRevision:1,revision:c.revision,fromFrame:5,toFrame:29,position:'append'};
  const route=async patch=>fetch(origin+'/api/projects/'+id+'/sequence',{method:'POST',headers,body:JSON.stringify({...request,...patch})});
  assert.equal((await route({from:id})).status,422);
  assert.equal((await route({toFrame:49})).status,422);
  const first=await route({});
  assert.equal(first.status,201,first.ok?'':await first.text());
  const {project:p,clipId,reused}=await first.json(),[shot]=p.timeline.clips,[asset]=p.assets;
  assert.equal(clipId,shot.id);assert.ok(!reused);assert.equal(shot.duration,30);assert.equal(shot.fit,'contain');
  assert.equal(asset.frames,24);assert.equal(asset.videoCodec,'prores');assert.equal(asset.audioCodec,'pcm_s24le');
  assert.equal(asset.source.revision,c.revision);assert.equal(asset.source.credit,'当地片库');
  assert.ok(!asset.path&&!JSON.stringify(p).includes(root));
  assert.equal((await route({})).status,409);
  const second=await store.placeSequence(id,{...request,baseRevision:p.revision});
  assert.equal(second.reused,true);assert.equal(second.project.assets.length,1);
  assert.equal(second.project.timeline.clips.find(c=>c.id===second.clipId).start,30);
  assert.equal(second.project.timeline.lanes.filter(l=>l.name==='子序列').length,1);
  let draft=store.undo(id,second.project.revision);
  draft=store.apply(id,draft.revision,[{op:'update',id:clipId,changes:{sourceIn:4,start:8,duration:22,gain:.7}}]);
  const refresh={...request,clipId,revision:newest.revision,baseRevision:draft.revision};
  await assert.rejects(store.placeSequence(id,{...refresh,toFrame:18}),/短于/);
  const updated=await store.placeSequence(id,refresh),final=updated.project;
  const [after]=final.timeline.clips;
  assert.equal(after.id,shot.id);assert.equal(after.start,8);assert.equal(after.duration,22);
  assert.equal(after.sourceIn,4);assert.equal(after.gain,.7);assert.notEqual(after.assetId,asset.id);
  const level=file=>{
    const samples=execFileSync(tool,[...ffBase,'-i',file,'-vn','-ac','1','-ar','48000','-f','s16le','-']);
    let max=0;for(let i=0;i<samples.length;i+=2)max=Math.max(max,Math.abs(samples.readInt16LE(i)));
    return max;
  };
  assert.ok(level(final.assets[0].path)>1000);assert.ok(level(final.assets[1].path)<5);
  const revert=store.undo(id,final.revision);
  assert.equal(revert.timeline.clips[0].assetId,asset.id);
  assert.equal(store.get(c.id).revision,newest.revision);
  const locked=store.apply(id,revert.revision,[{op:'lock',id:clipId,locked:true}]);
  await assert.rejects(store.placeSequence(id,{...refresh,baseRevision:locked.revision}),/锁定/);
  const controller=new AbortController();controller.abort();
  await assert.rejects(store.placeSequence(id,{...request,baseRevision:locked.revision},controller.signal),{name:'AbortError'});
  const voice=store.configure(c.id,newest.revision,{settings:{voiceReferenceAssetId:a.id}});
  await assert.rejects(store.placeSequence(id,{...request,baseRevision:locked.revision,revision:voice.revision}),/音色参考/);
  await writeFile(final.assets[0].path,'changed');
  await assert.rejects(store.placeSequence(id,{...request,baseRevision:locked.revision}),/改变|不匹配|变化/);
  assert.equal(store.get(id).revision,locked.revision);
});

test('nested sidecar captions are optional, append ignores hidden tails, and audible music retains its attribution',async t=>{
  const {renderProject,probeMedia}=await import('../src/media.mjs');
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-sequence-title-'));
  const store=createStore(root,{probeMedia});
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
  const profile={width:320,height:180,fps:24};
  const {id}=store.create({title:'素材',mode:'script',profile,settings:{captionDisplay:'sidecar'}});
  const parent=store.create({title:'片尾',mode:'script',profile});
  const tool=await requiredTool('ffmpeg'),probe=await requiredTool('ffprobe'),file=path.join(root,'blue.mov');
  execFileSync(tool,[...ffBase,'-f','lavfi','-i','color=blue:s=320x180:r=24:d=1',
    '-f','lavfi','-i','sine=duration=1:sample_rate=48000','-c:a','pcm_s16le','-c:v','libx264',file]);
  const a=await store.addAsset(id,file);
  const music={assetId:a.id,sha256:a.sha256,credit:'Example Musician',license:'attribution',
    url:'https://example.org/track',licenseUrl:'https://example.org/license'};
  store.setMeta(id,{styleAudio:{music:{...music,taskId:'omit-this'},voice:{referenceHash:'private'}}});
  const video={id:'frame',track:'video',assetId:a.id,start:0,duration:24,muted:true};
  const c=store.apply(id,store.get(id).revision,[{op:'add',clip:video},
    {op:'add',clip:{id:'bed',assetId:a.id,track:'music',start:0,duration:12}},
    {op:'add',clip:{id:'title',track:'caption',start:0,duration:22,text:'TEST 123'}}]);
  const fork=await store.fork(id,{revision:c.revision,title:'副本',requestId:'new-version-untouched'});
  assert.deepEqual(fork.styleAudio,{music});
  const own=await store.addAsset(parent.id,file);
  const ready=store.apply(parent.id,store.get(parent.id).revision,[{op:'add',clip:{...video,assetId:own.id,hidden:true,start:180}},
    {op:'add',clip:{...video,assetId:own.id,id:'main',duration:3}}]);
  const req={baseRevision:ready.revision,from:id,revision:c.revision,position:'append',fromFrame:0,toFrame:12};
  const first=await store.placeSequence(parent.id,req);
  const placed=first.project.timeline.clips.find(c=>c.id===first.clipId);
  assert.equal(placed.start,3);
  const off=await store.placeSequence(parent.id,{...req,baseRevision:first.project.revision,burnCaptions:false,clipId:placed.id});
  const [burned,plain]=off.project.assets.filter(a=>a.source.kind==='sequence');
  function still(file){
    return execFileSync(tool,[...ffBase,'-i',file,'-frames:v','1','-f','rawvideo','-pix_fmt','gray','-']);
  }
  const delta=still(burned.path),bg=still(plain.path);
  assert.ok(delta.filter((v,i)=>Math.abs(bg[i]-v)>65).length>50,'the default bakes external text; optional clean plate omits it');
  const render=async(p,tag,window)=>{
    const output=path.join(root,tag+'.mp4');
    await renderProject(p,{directory:store.paths(p.id).directory,output,window});
    return execFileSync(probe,['-v','error','-show_entries','format_tags=comment','-of','csv=p=0',output],{encoding:'utf8'});
  };
  assert.match(await render(fork,'fork'),/Example Musician/);
  assert.match(await render(off.project,'parent'),/Example Musician/);
  assert.doesNotMatch(await render(fork,'part',{fromFrame:12,toFrame:24}),/Example Musician/);
});
