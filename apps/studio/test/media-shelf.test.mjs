import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,rm,writeFile,readdir,unlink,readFile} from 'node:fs/promises';
import {addMedia} from '../www/desk.js';
import {isMusicBed} from '../src/music-evidence.mjs';
import {assembleQuotes,recoverQuotes} from '../www/media-page.js';
import {createStore} from '../src/project.mjs';

test('selective media copy between two projects is independent, revision-bound and all-or-nothing',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-reuse-'));
  const store=createStore(root,{probeMedia:async()=>({kind:'audio',hasAudio:true,duration:7})});
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
  const {id:from}=store.create({mode:'script'}),{id,revision}=store.create({mode:'script'});
  async function add(n,extra={}){
    const filename=path.join(root,n+'.wav');await writeFile(filename,n);
    return store.addAsset(from,filename,{credit:'署名',rights:'授权',requestId:'paid',url:'https://example.com/?v=source&X-Amz-Signature=token',...extra});
  }
  const a=await add('first'),b=await add('last',{role:'sfx'}),privateTake=await add('sample',{role:'voice-reference'});
  const shelf=store.mediaShelf(from);
  assert.deepEqual(shelf.assets.map(x=>x.id),[a.id,b.id]);
  assert.ok(!JSON.stringify(shelf).includes(root));
  const spec={baseRevision:revision,from,sourceRevision:shelf.revision,items:shelf.assets};
  const copy=(patch={},signal)=>store.reuseAssets(id,{...spec,...patch},signal);
  await assert.rejects(copy({items:[privateTake]}),{status:422});
  await assert.rejects(copy({sourceRevision:shelf.revision-1}),{status:409});
  await assert.rejects(copy({},AbortSignal.abort()),{name:'AbortError'});
  await writeFile(b.path,'changed');
  await assert.rejects(copy(),/指纹/);
  assert.equal(store.get(id).assets.length,0);
  assert.deepEqual(await readdir(store.paths(id).assets),[]);
  await writeFile(b.path,'last');
  const p=await copy();
  assert.equal(p.revision,revision+1);assert.equal(p.timeline.clips.length,0);
  assert.equal(p.assets.length,2);
  assert.equal(p.assets[0].source.rights,'授权');
  assert.equal(p.assets[0].source.requestId,undefined);
  assert.equal(p.assets[0].source.url,'https://example.com/?v=source');
  assert.notEqual(p.assets[0].id,a.id);
  const effect=p.assets[1],clip=addMedia(effect,0,24);
  assert.equal(shelf.assets[1].sfx,true);
  assert.equal(clip.role,'sfx');assert.equal(effect.source.role,'sfx');
  assert.equal(isMusicBed({track:'music'},effect),false);
  assert.equal((await copy({baseRevision:p.revision})).revision,p.revision);
  await unlink(a.path);
  assert.equal(await readFile(p.assets[0].path,'utf8'),'first');
  assert.equal(store.get(from).revision,shelf.revision);
});

test('dialogue assembly appends in selection order with separate lanes, paired captions and a single undo',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-paper-'));
  const store=createStore(root,{probeMedia:async()=>({kind:'video',hasAudio:true,width:160,height:90,duration:7})});
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
  const {id}=store.create({mode:'interview',profile:{width:160,height:90,fps:24}});
  const file=path.join(root,'a.mov');await writeFile(file,'demo');
  const {id:assetId}=await store.addAsset(id,file);
  const before=store.apply(id,store.get(id).revision,[{op:'add',clip:{track:'video',id:'master',assetId,start:0,duration:12}}]);
  const lines=[{assetId,text:'乙',start:3,end:5},{assetId,text:'甲',start:.5,end:1.5}];
  assert.throws(()=>assembleQuotes(before,[{...lines[0],end:3}]));
  const {ops,start,duration}=assembleQuotes(before,lines);
  assert.equal(start,12);assert.equal(duration,72);
  const muted={...before,timeline:{lanes:[{role:'video',id:'video'},{role:'video',id:'alt',hidden:true},{role:'graphic',id:'graphic'}],clips:[
    ...before.timeline.clips,{track:'video',laneId:'alt',start:0,duration:360},
    {track:'video',enabled:false,start:90,duration:110},{track:'graphic',adjustment:true,start:1,duration:70}
  ]}};
  assert.equal(assembleQuotes(muted,lines).start,12);
  assert.deepEqual([...recoverQuotes(lines,[lines[1],lines[0]])],[1,0]);
  assert.deepEqual([...recoverQuotes(lines,[{...lines[0],text:'新内容'},lines[1]])],[1]);
  const result=store.apply(id,before.revision,ops);
  const added=result.timeline.clips.filter(x=>x.id!=='master');
  assert.deepEqual(added.filter(c=>c.track==='caption').map(c=>[c.text,c.start,c.duration]),[['乙',12,48],['甲',60,24]]);
  assert.deepEqual(added.filter(c=>c.track==='video').map(c=>c.sourceIn),[72,12]);
  assert.equal(result.timeline.groups.length,2);
  const back=store.undo(id,result.revision);assert.deepEqual(back.timeline,before.timeline);
  const audio=assembleQuotes(back,lines,{audioOnly:true,subtitles:false});
  const next=store.apply(id,back.revision,audio.ops);
  assert.equal(next.timeline.clips.filter(c=>c.track==='narration').length,2);
  assert.ok(!next.timeline.clips.some(c=>c.track==='caption'));
});
