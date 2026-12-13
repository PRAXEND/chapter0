import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,rm,readdir,writeFile,readFile} from 'node:fs/promises';
import {createStore} from '../src/project.mjs';
import {filterMedia,folders} from '../www/library-tools.js';
import {playbackIdentity} from '../src/playback-identity.mjs';

async function fixture(t){
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-bins-')),store=createStore(dir,{probeMedia:async()=>({kind:'image',width:320,height:240})});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  const {id}=store.create({mode:'script'}),file=path.join(dir,'one.png');
  await writeFile(file,'original');
  const asset=await store.addAsset(id,file);
  const p=store.apply(id,store.get(id).revision,[{op:'add',clip:{id:'frame',assetId:asset.id,track:'video',start:0,duration:30,pictureAdjust:{contrast:12}}}]);
  return {p,id,store,asset,file};
}
test('organizing metadata and captured presets are reversible, portable and do not invalidate a good cut',async t=>{
  const {p,store,id,asset}=await fixture(t);
  const item={id:asset.id,folder:'外景',favorite:true,tags:['海岸','SUN']};
  const ops=[{op:'catalog',items:[item]},{op:'preset',name:'冷调',id:'ocean',source:'frame'}];
  assert.throws(()=>store.apply(id,p.revision,[{op:'catalog',items:[{...item,id:'bad-id'}]}],'codex'));
  assert.throws(()=>store.apply(id,p.revision,[{op:'catalog',items:[{...item,id:'bad-id'}]}]));
  const next=store.apply(id,p.revision,ops);
  assert.deepEqual(next.timeline.catalog,[item]);
  assert.equal(next.timeline.presets[0].changes.pictureAdjust.contrast,12);
  assert.equal(playbackIdentity(p),playbackIdentity(next));
  assert.deepEqual(folders(next),['外景']);
  assert.equal(filterMedia(next,{kind:'folder:外景',query:'海 sun'}).matches.length,1);
  assert.equal(filterMedia(next,{kind:'unused'}).matches.length,0);
  assert.equal(filterMedia(next,{kind:'starred'}).matches.length,1);
  const snapshot=path.join(store.paths(id).directory,'project.vstudio.json');
  store.snapshot(next,snapshot);
  const copy=await store.importSnapshot(snapshot);
  assert.deepEqual(copy.timeline,next.timeline);
  const back=store.undo(id,next.revision);
  assert.deepEqual(back.timeline,p.timeline);
  const redone=store.redo(id,back.revision);
  assert.deepEqual(redone.timeline,next.timeline);
  const cleared=store.apply(id,redone.revision,[{op:'preset-remove',id:'ocean'}]);
  assert.deepEqual(cleared.timeline.presets,[]);
});
test('offline recovery checks the original hash before replacing an asset, including duplicate imports',async t=>{
  const {p,store,id,asset,file}=await fixture(t),guard={baseRevision:p.revision,relink:asset.id};
  await rm(asset.path);await writeFile(file,'same name, different content');
  await assert.rejects(store.addAsset(id,file,{},guard),/指纹/);
  assert.deepEqual(store.get(id),p);await assert.rejects(readFile(asset.path));
  await writeFile(file,'original');
  const restored=await store.addAsset(id,file,{},guard);
  assert.equal(restored.asset.id,asset.id);
  assert.deepEqual(await readFile(asset.path),await readFile(file));
  await writeFile(asset.path,'broken');
  await assert.rejects(store.addAsset(id,file,{},guard));
  await assert.rejects(store.addAsset(id,file),/重新链接/);
  assert.equal(await readFile(asset.path,'utf8'),'broken');
  await store.addAsset(id,file,{},{...guard,baseRevision:restored.revision});
  const recovered=path.join(store.paths(id).directory,'recovered');
  const entries=await readdir(recovered);
  assert.equal(entries.length,1);assert.equal(await readFile(path.join(recovered,entries[0]),'utf8'),'broken');
  assert.deepEqual(await readFile(asset.path),await readFile(file));
  assert.deepEqual(store.get(id).timeline,p.timeline);
});

test('Codex can organize existing media and create validated presets without taking over user undo',async t=>{
  const {p,store,id,asset}=await fixture(t);
  const item={id:asset.id,folder:'外景',favorite:true,tags:['海岸']};
  const next=store.apply(id,p.revision,[{op:'catalog',items:[item]},{op:'preset',name:'冷调',id:'ocean',source:'frame'}],'codex');
  assert.deepEqual(next.timeline.catalog,[item]);
  assert.equal(next.timeline.presets[0].changes.pictureAdjust.contrast,12);
  assert.equal(playbackIdentity(p),playbackIdentity(next));
  assert.equal(store.history(id).undoLabel,'添加片段');
});
