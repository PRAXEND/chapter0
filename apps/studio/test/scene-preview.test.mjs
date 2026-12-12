import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {startStudio} from '../src/server.mjs';
import {sceneProblem} from '../www/style-desk.js';

test('reference posters use verified sources and scene previews never commit sound or edits',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'scene-view-'));
  const service=await startStudio({root,dependencies:{director:{close(){}}}}),{store}=service;
  t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
  const origin=new URL(service.url).origin,entry=await fetch(service.url,{redirect:'manual'});
  const headers={cookie:entry.headers.get('set-cookie').split(';')[0],origin,'content-type':'application/json'};
  const api=(route,body)=>fetch(origin+'/api/'+route,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});
  const file=path.join(root,'blue.mp4');
  execFileSync(await requiredTool('ffmpeg'),[...ffBase,'-f','lavfi','-i','color=blue:r=24:s=640x360:d=6','-c:v','libx264',file]);
  for(const [template,id] of [['action-result','henry-hot-news'],['step-reveal','henry-technical-explainer']]){
    const style={id,version:8},s=await (await api('styles/'+id+'/8')).json();
    assert.equal(s.baseline.verified,true);
    const poster=await api('styles/'+id+'/8/references/'+encodeURIComponent(s.baseline.id)+'?view=poster');
    assert.equal(poster.headers.get('Content-Type')?.split(';')[0],'image/jpeg');
    assert.ok((await poster.arrayBuffer()).byteLength>300);
    const project=await (await api('projects',{title:'试排',style,mode:'script',profile:{fps:24,width:640,height:360}})).json();
    const k=project.id,asset=await store.addAsset(k,file);
    const p=store.apply(k,store.get(k).revision,[{op:'add',clip:{id:'picture',track:'video',assetId:asset.id,start:10,duration:100,sourceIn:15}}]);
    const scene={clipId:'picture',start:10,duration:90,actionFrame:44,baseRevision:p.revision,
      soundEnabled:true,text:'第一句',followup:'第二句',template};
    const route='projects/'+k+'/scene',before=store.history(k),images=[],positions=[];
    assert.equal(sceneProblem(p,scene),'');
    assert.equal((await api(route+'/preview/ignored',scene)).ok,false);
    assert.equal((await api(route+'/other',scene)).ok,false);
    assert.equal((await api(route+'/preview',{...scene,actionFrame:110})).status,422);
    assert.equal((await api(route+'/preview',{...scene,baseRevision:p.revision-1})).status,409);
    for(const stage of ['source','start','end','end']){
      const res=await api(route+'/preview',{...scene,stage});
      assert.equal(res.status,200,res.ok?'':await res.text());
      positions.push(Number(res.headers.get('x-frame')));
      images.push(Buffer.from(await res.arrayBuffer()));
    }
    assert.equal(positions[0],scene.actionFrame);
    assert.equal(positions[1]<positions[0],template==='step-reveal');
    assert.ok(positions[2]>positions[1]);
    assert.ok(!images[1].equals(images[0])&&!images[2].equals(images[1]));
    assert.ok(images[2].equals(images[3]));
    assert.deepEqual(store.get(k),p);
    assert.deepEqual(store.history(k),before);
    assert.equal(store.listJobs(k).length,0);
    const lock=(id,locked)=>store.apply(k,store.get(k).revision,[{op:'lane-update',id,changes:{locked}}]);
    const beforeFiles=await readdir(store.paths(k).assets);
    for(const track of ['graphic','music']){
      const locked=lock(track,true);
      assert.equal((await api(route,{...scene,baseRevision:locked.revision})).status,409);
      assert.deepEqual(store.get(k),locked);
      assert.deepEqual(await readdir(store.paths(k).assets),beforeFiles);
      lock(track,false);
    }
    const blocked=store.apply(k,store.get(k).revision,[{op:'add',clip:{id:'cover',track:'video',assetId:asset.id,start:36,duration:20,layer:2}}]);
    for(const endpoint of [route,route+'/preview'])assert.equal((await api(endpoint,{...scene,baseRevision:blocked.revision})).status,422);
    assert.deepEqual(store.get(k),blocked);
    const pip=store.apply(k,blocked.revision,[{op:'update',id:'cover',changes:{viewport:{x:.5,y:0,width:.5,height:.5}}}]);
    assert.equal((await api(route+'/preview',{...scene,stage:'source',baseRevision:pip.revision})).status,200);
    const current=store.apply(k,pip.revision,[{op:'remove',id:'cover'}]);
    scene.baseRevision=current.revision;
    const applied=await api(route,scene);
    assert.equal(applied.status,200,applied.ok?'':await applied.text());
    const saved=store.get(k),layers=saved.timeline.clips.filter(c=>c.track==='graphic');
    assert.deepEqual(layers.map(c=>c.text),[scene.text,scene.followup]);
    assert.ok(layers.every(c=>c.anchorAssetId===asset.id&&c.anchorSourceFrame===49));
    assert.ok(saved.timeline.clips.some(c=>c.role==='sfx'));
    assert.equal(saved.revision,current.revision+1);
    assert.deepEqual(store.undo(k,saved.revision).timeline,current.timeline);
  }
});
