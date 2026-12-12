import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {editableKeys,compileGraphic,graphicDefaults,layerPoint,layerValues,shapeLooks,titleLooks,graphicStage} from '../www/graphic-layer.js';
import {startStudio} from '../src/server.mjs';
import {createStore,validateClip} from '../src/project.mjs';
import {renderProject,renderProjectFrame,probeMedia} from '../src/media.mjs';
import {requiredTool,ffBase} from '../src/media-runtime.mjs';

const project={profile:{width:1080,height:1920,fps:30},style:{id:'henry-hot-news',version:8},timeline:{clips:[]}};
const layer=(p,look)=>({id:'g',start:0,duration:24,laneId:'graphic',values:graphicDefaults(p,look)});

test('title and vector factory respects v8 content height, styling bounds and lane conditions',()=>{
  const p=project;
  const stationary={track:'graphic',duration:8,keyframes:[{frame:0,x:.8}]};
  const keys=editableKeys(stationary);assert.equal(keys.length,1);
  keys[0].x=.5;assert.equal(layerPoint({...stationary,keyframes:keys},7).x,.5);
  assert.equal(editableKeys({...stationary,keyframes:[...keys,{frame:8,x:.4}]}).length,2);
  assert.deepEqual(graphicStage(p),{top:656,width:1080,height:608});
  for(const look of [...Object.keys(titleLooks),...Object.keys(shapeLooks)]){
    const {clip}=compileGraphic(p,{...layer(p,look),animation:'bounce',angle:33});
    validateClip(clip,p);
    assert.equal(layerPoint(clip,13).rotation,33);
    assert.ok(layerPoint(clip,0).scale<layerPoint(clip,13).scale);
  }
  const spec=layer(p,'arrow');
  for(const value of [NaN,Infinity,{},null,'2',43210]){
    assert.throws(()=>compileGraphic(p,{...spec,values:{...spec.values,x:value}}));
    assert.throws(()=>compileGraphic(p,{...spec,scale:value}));
  }
  assert.throws(()=>compileGraphic(p,{...spec,values:{...spec.values,points:Array(129).fill([1,0])}}));
  assert.throws(()=>compileGraphic(p,{...spec,animation:'hand',waypoints:[{frame:2,opacity:5}]}));
  assert.throws(()=>compileGraphic({...p,timeline:{clips:[],lanes:[{id:'graphic',role:'graphic',hidden:true}]}},spec));
  const {clip}=compileGraphic(p,{...spec,animation:'lift',angle:28});
  const withClip={...p,timeline:{clips:[clip]}};
  const edit={...spec,edit:true,values:layerValues(p,clip),animation:'keep'};
  edit.values.x=.6;
  const updated=compileGraphic(withClip,edit);
  assert.equal(updated.command.op,'update');
  assert.equal(updated.clip.keyframes[0].rotation,28);
  assert.equal(updated.clip.keyframes[0].x,.6);
  assert.equal(updated.clip.keyframes[0].y,clip.keyframes[0].y);
  clip.locked=true;assert.throws(()=>compileGraphic(withClip,edit),/锁定/);
});

test('editable shapes through store, draft and rendered movie have the same position throughout the move',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-graphics-'));
  const store=createStore(root,{probeMedia});
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
  const profile={width:320,height:180,fps:24};
  const {id}=store.create({mode:'script',profile});
  const tool=await requiredTool('ffmpeg');
  const run=(...args)=>execFileSync(tool,[...ffBase,...args]);
  const source=path.join(root,'base.png');
  run('-f','lavfi','-i','color=c=black:size=320x180','-frames:v','1',source);
  const asset=await store.addAsset(id,source);
  const p=store.apply(id,store.get(id).revision,[{op:'add',clip:{id:'bg',track:'video',assetId:asset.id,start:0,duration:24}}]);
  const spec=layer(p,'circle');
  const point=(frame,x)=>({frame,x,y:.4,rotation:0,scale:1,opacity:1});
  Object.assign(spec,{animation:'hand',waypoints:[point(0,.2),point(20,.8)]});
  const {command,clip}=compileGraphic(p,spec);
  const draft=structuredClone(p);draft.timeline.clips.push(clip);
  const still=path.join(root,'still.jpg'),movie=path.join(root,'test.mp4');
  const next=store.apply(id,p.revision,[command]);
  await renderProject(next,{directory:root,output:movie});
  const pix=(name,index)=>run('-i',name,'-vf','select=eq(n\\,'+index+')','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','-');
  const center=pixels=>{
    let n=0,x=0,y=0;
    for(let k=0;k<pixels.length;k+=3)if(pixels[k]>160&&pixels[k+1]>120){n++;x+=k/3%320;y+=Math.floor(k/960);}
    assert.ok(n>400);return [x/n,y/n];
  };
  for(const i of [0,10,20]){
    await renderProjectFrame(draft,{directory:root,output:still,frame:i});
    const target=layerPoint(clip,i);
    for(const [x,y] of [center(pix(movie,i)),center(pix(still,0))]){
      assert.ok(Math.abs(x-320*target.x)<2,'x '+x);
      assert.ok(Math.abs(y-180*target.y)<2,'y '+y);
    }
  }
  const change=compileGraphic(next,{...spec,edit:true,animation:'none',values:graphicDefaults(next,'serif')});
  const replaced=store.apply(id,next.revision,[change.command]);
  assert.equal(replaced.timeline.clips[1].shape,null);
  assert.deepEqual(store.undo(id,replaced.revision).timeline,next.timeline);
});

test('graphic frame endpoint preserves the eventual ASS z-order with a later overlapping foreground',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-z-order-'));
  const service=await startStudio({root,dependencies:{director:{close(){}}}}),{store}=service;
  t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
  const origin=new URL(service.url).origin,entry=await fetch(service.url,{redirect:'manual'});
  const headers={cookie:entry.headers.get('set-cookie').split(';')[0],origin,'content-type':'application/json'};
  const p=store.create({mode:'script',profile:{width:320,height:180,fps:24}});
  const api=body=>fetch(origin+'/api/projects/'+p.id+'/graphic-frame',{method:'POST',headers,body:JSON.stringify(body)});
  const tool=await requiredTool('ffmpeg');
  const run=(...args)=>execFileSync(tool,[...ffBase,...args]);
  const back=path.join(root,'base.png');
  run('-f','lavfi','-i','color=c=black:size=320x180','-frames:v','1',back);
  const a=await store.addAsset(p.id,back);
  const fg={...layer(p,'rect'),id:'red',start:10};fg.values.style.color='#ff0000';
  const bg={...layer(p,'rect'),id:'blue'};bg.values.style.color='#0000ff';
  const edit=store.apply(p.id,store.get(p.id).revision,[{op:'add',clip:{id:'source',track:'video',assetId:a.id,start:0,duration:40}},compileGraphic(p,fg).command]);
  const body={baseRevision:edit.revision,graphic:bg,frame:15};
  for(const patch of [{graphic:{...bg,values:{...bg.values,x:'bad'}}},{frame:24},{baseRevision:p.revision}])
    assert.equal((await api({...body,...patch})).status,'baseRevision' in patch?409:422);
  const ghost=await api(body);assert.ok(ghost.ok,ghost.ok?'':await ghost.text());
  const picture=Buffer.from(await ghost.arrayBuffer());
  assert.deepEqual(store.get(p.id),edit);
  const final=store.apply(p.id,body.baseRevision,[compileGraphic(edit,bg).command]);
  const output=path.join(root,'shot.jpg');
  await renderProjectFrame(final,{directory:root,output,frame:15});
  for(const args of [[['-i','-'],{input:picture}],[['-i',output],{}]]){
    const rgb=execFileSync(tool,[...ffBase,...args[0],'-vf','scale=320:180','-pix_fmt','rgb24','-f','rawvideo','-'],args[1]);
    const at=(90*320+160)*3;
    assert.ok(rgb[at]>220&&rgb[at+2]<20,'later red clip is in front');
  }
});
