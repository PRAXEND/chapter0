import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {createStore} from '../src/project.mjs';
import {ffBase,requiredTool,backgroundMedia,run} from '../src/media-runtime.mjs';
import * as media from '../src/media.mjs';
import {draftPreviews} from '../src/draft-preview.mjs';
import {timelinePlayback} from '../src/timeline-playback.mjs';
import {windowIdentity} from '../src/playback-identity.mjs';

test('speculative native workers yield without changing an overlapping user job or the service',{skip:process.platform!=='darwin'},async()=>{
  const before=os.getPriority();
  const probe=async()=>{
    await new Promise(resolve=>setImmediate(resolve));
    return Number(await run(process.execPath,['-e',"console.log(require('node:os').getPriority())"]));
  };
  const [background,interactive]=await Promise.all([backgroundMedia(probe),probe()]);
  assert.equal(background,Math.max(before,os.constants.priority.PRIORITY_BELOW_NORMAL));
  assert.equal(interactive,before);
  assert.equal(os.getPriority(),before);
});

test('incremental keys track actual picture, title, pre-roll, lookahead, master and proxies',()=>{
  const p={profile:{width:432,height:768,fps:30},style:{id:'henry-technical-explainer',version:8},
    assets:[{id:'a',sha256:'1'.repeat(64)}],timeline:{clips:[
      {id:'v',assetId:'a',track:'video',start:0,duration:600},
      {id:'a',track:'narration',start:90,duration:60},
      {id:'b',track:'music',start:388,duration:60},
      {id:'g',track:'graphic',start:591,duration:9,text:'end'},
    ]}};
  const read=(options)=>windowIdentity(p,180,360,options);
  const base=read(),[video,before,after,end]=p.timeline.clips;
  end.text='remote';end.start+=500;
  assert.deepEqual(read(),base);
  before.gain=.8;
  assert.notEqual(read().sound,base.sound);assert.equal(read().video,base.video);
  delete before.gain;after.muted=true;
  assert.notEqual(read().sound,base.sound);delete after.muted;
  p.timeline.master={gainDb:-3};
  assert.notEqual(read().sound,base.sound);delete p.timeline.master;
  video.framing={scale:2};
  assert.equal(read().sound,base.sound);assert.notEqual(read().video,base.video);
  delete video.framing;assert.deepEqual(read(),base);
  assert.notEqual(read({proxies:new Map([['a',{hash:'b'}]])}).video,base.video);
  p.publication={title:'另一个标题'};p.title='另一个标题';
  assert.notEqual(read().video,base.video);
  p.assets[0].sha256='2'.repeat(64);assert.notEqual(read().sound,base.sound);
});

test('local window survives unrelated edits, stale receipts fail, audio and picture are independently recyclable',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'studio-parts-'));
  const store=createStore(dir,{probeMedia:media.probeMedia});
  const drafts=draftPreviews(store,media),player=timelinePlayback(store,media,drafts);
  t.after(async()=>{await drafts.close();store.close();await rm(dir,{recursive:true,force:true});});
  const file=path.join(dir,'source.mp4'),profile={width:320,height:180,fps:30};
  const ff=await requiredTool('ffmpeg');
  const run=(...args)=>execFileSync(ff,[...ffBase,...args],{maxBuffer:8*1024*1024});
  run('-f','lavfi','-i','testsrc2=s=320x180:r=30:d=6','-f','lavfi','-i','sine=f=375:r=48000:d=6',
    '-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',file);
  const {id}=store.create({mode:'script',profile}),a=await store.addAsset(id,file);
  let p=store.apply(id,store.get(id).revision,[{op:'add',clip:{id:'v',assetId:a.id,track:'video',start:0,duration:180}},
    {op:'add',clip:{id:'end',track:'caption',start:1200,duration:60,text:'before'}}]);
  const folder=path.join(store.paths(id).cache,'drafts');
  const {signal}=new AbortController();
  async function read(){
    const d=await player.describe(p,{frame:0,mode:'play',revision:p.revision,signal});
    const args={revision:p.revision,signal,identity:new URL(d.url,'http://local').searchParams.get('identity')};
    const path=await player.file(p,d.name,args);
    const hash=stream=>run('-i',path,'-map','0:'+stream,'-c','copy','-f','hash','-hash','sha256','-').toString();
    return {name:d.name,args,video:hash('v'),audio:hash('a')};
  }
  const list=async prefix=>Promise.all((await readdir(folder)).filter(n=>n.startsWith(prefix)&&!n.endsWith('.sha256')).sort()
    .map(async name=>[name,(await stat(path.join(folder,name))).ino]));
  const first=await read(),video=await list('picture-'),mix=await list('mix-');
  assert.equal(video.length,1);assert.equal(mix.length,1);
  p=store.apply(id,p.revision,[{op:'update',id:'end',changes:{text:'after'}}]);
  await assert.rejects(player.file(p,first.name,first.args),e=>e.status===409||/版本/.test(e.message));
  assert.equal((await read()).name,first.name);
  p=store.apply(id,p.revision,[{op:'update',id:'v',changes:{gain:.5}}]);
  const quieter=await read();
  assert.equal(quieter.video,first.video);assert.notEqual(quieter.audio,first.audio);
  assert.deepEqual(await list('picture-'),video);
  const mixes=await list('mix-');assert.equal(mixes.length,2);
  p=store.apply(id,p.revision,[{op:'add',clip:{id:'t',track:'caption',start:0,duration:50,text:'局部'}}]);
  const caption=await read();
  // Re-encoding after subtitle composition must not lose short seek groups.
  const ffprobe=await requiredTool('ffprobe');
  for(const {name} of [first,caption]){
    const {packets}=JSON.parse(execFileSync(ffprobe,['-v','error','-select_streams','v:0','-show_entries','packet=flags',
      '-of','json',path.join(folder,name)],{encoding:'utf8'}));
    const keys=packets.flatMap(({flags},i)=>flags.includes('K')?[i]:[]);
    assert.equal(keys[0],0);
    assert.equal(packets.length,180);
    assert.ok(keys.every((k,i)=>(keys[i+1]??packets.length)-k<=8));
  }
  assert.notEqual(caption.video,quieter.video);assert.equal(caption.audio,quieter.audio);
  assert.deepEqual(await list('mix-'),mixes);
  const streamed=await player.file(p,caption.name,{...caption.args,fragment:true});
  const sha=await media.fileHash(streamed);
  await writeFile(streamed,'truncated fragment');
  const fixed=await player.file(p,caption.name,{...caption.args,fragment:true});
  assert.equal(await media.fileHash(fixed),sha);
  const filePath=path.join(folder,caption.name);
  await writeFile(filePath,'truncated MP4');
  await assert.rejects(player.file(p,caption.name,caption.args),e=>e.status===409);
  const recovered=await read();
  assert.equal(recovered.video,caption.video);assert.equal(recovered.audio,caption.audio);
  assert.equal(recovered.name,caption.name);
  const still=await drafts.still(p,18,signal),jpeg=path.join(folder,still.name);
  const original=await media.fileHash(jpeg);
  // Reopening the service must not trust an unchanged content-derived name.
  await writeFile(jpeg,'corrupt frame');
  const reopened=draftPreviews(store,media);
  try{
    assert.equal((await reopened.still(p,18,signal)).name,still.name);
    assert.equal(await media.fileHash(jpeg),original);
    assert.equal(await reopened.valid(filePath,signal),true);
  }finally{await reopened.close();}
  await writeFile(a.path,'corrupt');
  await assert.rejects(read(),/指纹/);
});

test('v8 caption changes reuse only the texture, verify its bytes and never serve the old copy',
  {skip:os.availableParallelism()<3||process.env.VIDEO_STUDIO_SERIAL_PAPER==='1'},async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'studio-texture-'));
  const store=createStore(dir,{probeMedia:media.probeMedia});
  const drafts=draftPreviews(store,media),player=timelinePlayback(store,media,drafts);
  t.after(async()=>{await drafts.close();store.close();await rm(dir,{recursive:true,force:true});});
  const source=path.join(dir,'source.mp4'),ff=await requiredTool('ffmpeg');
  execFileSync(ff,[...ffBase,'-f','lavfi','-i','testsrc2=s=320x180:r=30:d=3','-c:v','libx264',source]);
  const {id}=store.create({mode:'script',profile:{width:270,height:480,fps:30},
    style:{id:'henry-hot-news',version:8},title:'核验文字'});
  const a=await store.addAsset(id,source);
  let p=store.apply(id,store.get(id).revision,[
    {op:'add',clip:{id:'a',track:'video',assetId:a.id,start:0,duration:90}},
    {op:'add',clip:{id:'line',track:'caption',start:0,duration:60,text:'第一句'}}
  ]);
  const folder=path.join(store.paths(id).cache,'drafts');
  const {signal}=new AbortController();
  async function check(text){
    if(text)p=store.apply(id,p.revision,[{op:'update',id:'line',changes:{text}}]);
    const d=await player.describe(p,{mode:'play',frame:0,revision:p.revision,signal});
    const file=path.join(folder,d.name);
    const caption=execFileSync(ff,[...ffBase,'-ss','0.5','-i',file,'-vf','crop=270:140:0:316',
      '-frames:v','1','-an','-f','hash','-hash','sha256','-'],{encoding:'utf8'});
    const textures=(await readdir(folder)).filter(v=>/^paper-.*\.mp4$/.test(v)).sort();
    const receipts=await Promise.all(textures.map(async name=>{
      const disk=path.join(folder,name);
      return {disk,ino:(await stat(disk)).ino,sha256:await media.fileHash(disk)};
    }));
    return {caption,receipts};
  }
  const first=await check(),next=await check('这是修改后的内容');
  assert.notEqual(first.caption,next.caption);
  assert.ok(first.receipts.length>=2);
  assert.deepEqual(next.receipts,first.receipts);
  await writeFile(next.receipts[0].disk,'truncated');
  const last=await check('需要恢复底纹');
  assert.notEqual(last.caption,next.caption);
  assert.equal(last.receipts[0].sha256,first.receipts[0].sha256);
  assert.deepEqual(last.receipts.slice(1),first.receipts.slice(1));
});
