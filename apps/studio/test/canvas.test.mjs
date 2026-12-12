import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {mkdtemp,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {startStudio} from '../src/server.mjs';
import {renderProjectFrame} from '../src/media.mjs';
import {requiredTool,ffBase} from '../src/media-runtime.mjs';
import {positions,tiling,viewportRect,canvasLayers,canvasChanges,resizeWindow,applyCanvas,overlapBounds} from '../www/canvas-tools.js';

test('free resize, ratio handles, edge constraints, snap and all 2–9 pane walls cover the chroma grid',()=>{
  const r=positions.topLeft[1],h=resizeWindow(r,'se',.15,.01,{ratio:true});
  assert.ok(Math.abs(h.height-.47)<1e-8);
  const col={x:.13,y:.15,width:.2,height:.3};
  assert.ok(Math.abs(resizeWindow(col,'move',.168,0,{grid:.009}).x-.3)<1e-12);
  assert.equal(resizeWindow(col,'move',-1,0).x,0);
  for(const edge of ['ne','se','nw','sw','n','s','w','e'])for(const ratio of [true,false]){
    const next=resizeWindow(col,edge,10,10,{ratio});
    viewportRect(next,{width:1920,height:1080});
    if(ratio)assert.ok(Math.abs(next.width/next.height-col.width/col.height)<1e-8);
  }
  for(let count=2;count<=9;count++)for(const kind of ['wall','columns','stack']){
    const stage={width:326,height:182};
    const ranges=tiling(kind,count).map(v=>viewportRect(v,stage));
    const area=ranges.reduce((n,v)=>n+v.width*v.height,0);
    assert.equal(area,stage.width*stage.height);
    for(let i=0;i<ranges.length;i++)for(const b of ranges.slice(i+1)){
      const a=ranges[i];assert.ok(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y);
    }
  }
});
test('layout editor moves unlocked shots only, preview and saved split frame meet with no empty columns',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-wall-'));
  const service=await startStudio({root,dependencies:{director:{close(){}}}}),{store}=service;
  t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
  const origin=new URL(service.url).origin,entry=await fetch(service.url,{redirect:'manual'});
  const headers={cookie:entry.headers.get('set-cookie').split(';')[0],origin,'content-type':'application/json'};
  const p=store.create({mode:'script',profile:{width:322,height:180,fps:24}});
  const api=body=>fetch(origin+'/api/projects/'+p.id+'/canvas-frame',{method:'POST',headers,body:JSON.stringify(body)});
  const tool=await requiredTool('ffmpeg');
  const run=(...args)=>execFileSync(tool,[...ffBase,...args]);
  const ops=[];
  for(const [k,color] of ['red','blue'].entries()){
    const back=path.join(root,color+'.png');
    run('-f','lavfi','-i','color=c='+color+':size=320x180','-frames:v','1',back);
    const a=await store.addAsset(p.id,back);
    ops.push({op:'add',clip:{id:color,track:'video',assetId:a.id,layer:2-k,start:0,duration:48}});
  }
  const edit=store.apply(p.id,store.get(p.id).revision,ops);
  const view=canvasLayers(edit,9);
  assert.equal(view[0].id,'red');
  const slots=tiling('columns',2),windows=view.map((c,i)=>({id:c.id,viewport:slots[i],fit:'cover'}));
  const body={baseRevision:edit.revision,windows,frame:9};
  const ghost=await api(body);assert.ok(ghost.ok,ghost.ok?'':await ghost.text());
  const picture=Buffer.from(await ghost.arrayBuffer());
  assert.deepEqual(store.get(p.id),edit);
  const commands=canvasChanges(edit,9,windows),final=store.apply(p.id,body.baseRevision,commands);
  const output=path.join(root,'frame.jpg');
  await renderProjectFrame(final,{directory:root,output,frame:9});
  for(const args of [[['-i','-'],{input:picture}],[['-i',output],{}]]){
    const rgb=execFileSync(tool,[...ffBase,...args[0],'-vf','scale=322:180','-pix_fmt','rgb24','-f','rawvideo','-'],args[1]);
    for(let x=0;x<322;x++){
      const at=(90*322+x)*3;
      assert.ok(rgb[at]+rgb[at+2]>164,'visible seam at '+x);
      if(x<158||x>165)assert.ok(rgb[at+(x<162?0:2)]>183);
    }
  }
  assert.equal((await api(body)).status,409);
  const back=store.undo(p.id,final.revision);assert.deepEqual(back.timeline,edit.timeline);
  const partial=store.apply(p.id,back.revision,[
    {op:'update',id:'blue',changes:{duration:60*24,fit:'contain',framing:{from:{x:.5,y:.5,zoom:1.06}}}},
    {op:'update',id:'red',changes:{start:20*24,duration:4*24}},
  ]);
  const active=21*24;
  assert.deepEqual(overlapBounds(canvasLayers(partial,active)),{start:480,end:576,partial:true});
  const whole=applyCanvas(partial,active,windows,false);
  assert.equal(whole.length,2);
  assert.equal(whole.find(x=>x.id==='blue').changes.fit,undefined,'an animated shot cannot silently change its fit');
  const plan=applyCanvas(partial,active,windows);
  assert.equal(plan.length,4);
  const limited=store.apply(p.id,partial.revision,plan);
  assert.equal(limited.timeline.clips.length,4);
  assert.deepEqual(limited.timeline.clips.filter(k=>k.assetId===ops[1].clip.assetId).map(c=>[c.start,c.duration,!!c.viewport]),
    [[0,480,false],[480,96,true],[576,864,false]]);
  for(const frame of [479,480,575,576]){
    const target=path.join(root,'test-'+frame+'.jpg');
    await renderProjectFrame(limited,{directory:root,output:target,frame});
    const rgb=run('-i',target,'-pix_fmt','rgb24','-f','rawvideo','-');
    const pixel=x=>(90*322+x)*3;
    assert.ok(rgb[pixel(30)+(frame>=480&&frame<576?0:2)]>180,'unexpected left color at '+frame);
    assert.ok(rgb[pixel(258)+2]>180,'unexpected right color at '+frame);
  }
  const restore=store.undo(p.id,limited.revision);
  assert.deepEqual(restore.timeline,partial.timeline);
  const unlocked=store.undo(p.id,restore.revision);
  const locked=store.apply(p.id,unlocked.revision,[{op:'lane-update',id:'video',changes:{locked:true}}]);
  assert.throws(()=>canvasChanges(locked,9,windows),/解锁/);
  assert.equal((await api({...body,baseRevision:locked.revision})).status,422);
});
