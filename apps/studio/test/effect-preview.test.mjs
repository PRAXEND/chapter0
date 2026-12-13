import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {mkdtemp,rm,readdir,readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {startStudio} from '../src/server.mjs';
import {renderProjectFrame} from '../src/media.mjs';
import {requiredTool,ffBase} from '../src/media-runtime.mjs';
import {effectTarget} from '../www/effect-gallery.js';
import {precisionPlan} from '../www/precision.js';
import {layerPlan,layerRange} from '../www/effect-plans.js';
import {previewProject} from '../src/proxies.mjs';

test('a cut can be auditioned with handles and a new tracked mask can be previewed without changing project history',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-proposal-'));
  const service=await startStudio({root,dependencies:{director:{close(){}}}}),{store}=service;
  t.after(async()=>{await service.close();await rm(root,{recursive:true,force:true});});
  const origin=new URL(service.url).origin,entry=await fetch(service.url,{redirect:'manual'});
  const headers={cookie:entry.headers.get('set-cookie').split(';')[0],origin,'content-type':'application/json'};
  const p=store.create({mode:'script',profile:{width:322,height:180,fps:24}});
  const api=(route,body)=>fetch(origin+'/api/projects/'+p.id+'/'+route,{method:'POST',headers,body:JSON.stringify(body)});
  const tool=await requiredTool('ffmpeg');
  const run=(...args)=>execFileSync(tool,[...ffBase,...args]);
  const ops=[];
  for(const [k,color] of ['red','blue'].entries()){
    const back=path.join(root,color+'.png');
    run('-f','lavfi','-i','color=c='+color+':size=320x180','-frames:v','1',back);
    const a=await store.addAsset(p.id,back);
    ops.push({op:'add',clip:{id:color,track:'video',assetId:a.id,start:48*k,duration:48}});
  }
  const edit=store.apply(p.id,store.get(p.id).revision,ops);
  const snapshot=store.history(p.id),files=await readdir(store.paths(p.id).assets);
  const fx=(id,edge,drop=true)=>effectTarget(edit,{frame:5},{family:'transition',key:'iris',drop,id,edge});
  assert.throws(()=>fx('red','start'),/这一端/);
  assert.throws(()=>fx('blue','end'),/这一端/);
  assert.equal(fx('blue',null,false).edge,'start');
  assert.equal(fx('red','end').edge,'end');
  const query={baseRevision:edit.revision,clipId:'red',kind:'transition',delta:12,type:'fade'};
  const trailer=await api('cut-preview',query);
  assert.ok(trailer.ok,trailer.ok?'':await trailer.text());
  assert.equal(trailer.headers.get('X-From-Frame'),'18');
  assert.equal(trailer.headers.get('X-To-Frame'),'78');
  const pixels=execFileSync(tool,[...ffBase,'-i','pipe:0','-vf','scale=4:4','-pix_fmt','rgb24','-f','rawvideo','-'],
    {input:Buffer.from(await trailer.arrayBuffer())});
  assert.equal(pixels.length,60*48);
  assert.ok(pixels[0]>180&&pixels.at(-1)>180);
  assert.ok(pixels[48*30]>60&&pixels[48*30+2]>60,'middle of the transition blends the two sources');
  for(const change of [{type:'nope'},{edge:'invalid'},{kind:'remove'},{delta:5000},{delta:1.1}]){
    const reply=await api('cut-preview',{...query,...change});assert.ok(!reply.ok);
  }
  const spec=layerRange({inFrame:24,outFrame:42},edit.timeline.clips[0],'mosaic');
  assert.equal(spec.duration,19);
  const plan=layerPlan(edit,spec),proposal=plan[1].clip;
  assert.equal(proposal.pictureAdjust.mosaic,36);
  const mask={clipId:spec.id,baseRevision:edit.revision,frame:24,newLayer:spec,pictureAdjust:proposal.pictureAdjust,mask:proposal.mask};
  assert.ok(!(await api('adjust-frame',{...mask,clipId:'blue'})).ok);
  assert.ok(!(await api('adjust-frame',{...mask,newLayer:{...spec,laneId:'video'}})).ok);
  assert.ok(!(await api('adjust-frame',{...mask,newLayer:{...spec,mode:'__proto__'}})).ok);
  const preview=await api('adjust-frame',mask);
  assert.ok(preview.ok,preview.ok?'':await preview.text());
  const image=Buffer.from(await preview.arrayBuffer());
  assert.deepEqual(store.get(p.id),edit);
  assert.deepEqual(store.history(p.id),snapshot);
  assert.deepEqual(await readdir(store.paths(p.id).assets),files,'audition does not create a live transition sound');
  const final=store.apply(p.id,edit.revision,plan);
  const output=path.join(root,'cut.jpg');
  await renderProjectFrame(final,{directory:root,output,frame:24});
  assert.deepEqual(image,await readFile(output));
  assert.equal((await api('cut-preview',query)).status,409);
  const restored=store.undo(p.id,final.revision);
  const transition=precisionPlan(restored,'red','transition').build(12,'fade');
  const result=store.apply(p.id,restored.revision,transition.ops).timeline.clips;
  assert.equal(result.find(k=>k.id==='blue').transition.duration,12);
});

test('reduced previews preserve signed letter spacing, shadow, zero outline and animation time',()=>{
  const style={letterSpacing:-4,shadow:12,outlineWidth:0,fontSize:60,strokeWidth:6,typeFrames:15,typeCues:[0,9,22]};
  const project={profile:{width:1080,height:1920},timeline:{clips:[{style},{style:{...style,outlineWidth:2,letterSpacing:16}}]}};
  const quarter=previewProject(project,'quarter');
  assert.deepEqual(quarter.timeline.clips[0].style,{...style,letterSpacing:-1,shadow:3,fontSize:15,strokeWidth:1.5});
  assert.equal(quarter.timeline.clips[1].style.outlineWidth,.5);
  assert.equal(quarter.timeline.clips[1].style.letterSpacing,4);
  assert.equal(style.letterSpacing,-4);
  assert.equal(style.shadow,12);
});

test('reduced previews scale mosaic and blur without mutating saved values',()=>{
  const pictureAdjust={blur:10,mosaic:20};
  const project={profile:{width:1920,height:1080},timeline:{clips:[{pictureAdjust},{adjustment:true,pictureAdjust}]}};
  const half=previewProject(project,'proxy');
  for(const clip of half.timeline.clips)assert.deepEqual(clip.pictureAdjust,{blur:5,mosaic:10});
  assert.deepEqual(pictureAdjust,{blur:10,mosaic:20});
});
