import assert from 'node:assert/strict';
import {gradeDiagnostic} from '../src/grade-diagnostic.mjs';
import {test} from 'node:test';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {grade} from '../src/adjustments.mjs';
import {parseCube} from '../src/color-grade.mjs';
import {grading,validLook,looks,coverage,keySample,defaultKey} from '../www/color-grade.js';
import {requiredTool,ffBase} from '../src/media-runtime.mjs';
import {createStore} from '../src/project.mjs';
import {renderProject,renderProjectFrame,probeMedia} from '../src/media.mjs';

const swap=Buffer.from('TITLE "fixture"\n# RGB to BGR\nLUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n0 0 0\n0 0 1\n0 1 0\n0 1 1\n1 0 0\n1 0 1\n1 1 0\n1 1 1\n');
test('cube parser accepts numeric grids only, validates framing and bounds transfer functions',()=>{
  const c=parseCube(swap);assert.deepEqual(c.sample([1,0,0]),[0,0,1]);
  const mix=grading({strength:25},c.sample);
  assert.deepEqual(mix([1,0,0]),[.75,0,.25]);
  assert.ok(Math.abs(c.sample([.2,.3,.4])[0]-.4)<1e-6);
  for(const text of ['LUT_3D_SIZE 4096','LUT_3D_SIZE 2\n0 0 0','movie=/tmp/a',swap.toString()+'0 0 0',
    swap.toString().replace('DOMAIN_MAX 1','DOMAIN_MAX -1')])assert.throws(()=>parseCube(Buffer.from(text)));
  for(const [,look] of Object.values(looks))assert.ok(grading(look)([.4,.57,.9]).every(v=>v>=0&&v<=1));
  for(const value of [{lut:'../../a.cube'},'bad',{bands:{red:[0,999,22]}},{curves:{rgb:[0,.2,4,5]}},{wheels:{high:[0,1,NaN]}}])
    assert.equal(validLook(value),false);
  assert.match(grade({look:{lut:'2'.repeat(64)}})[0],/grade-[0-9a-f]{32}\.cube/);
});
import {portableProject} from '../src/library.mjs';
test('an imported LUT survives a portable project round trip and changes exported pixels',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),"grade-test's project ")),store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  const tool=await requiredTool('ffmpeg'),run=(...args)=>execFileSync(tool,[...ffBase,...args]);
  const src=path.join(dir,'r.png');
  run('-f','lavfi','-i','color=red:s=160x90:d=1','-frames:v','1',src);
  const {id}=store.create({mode:'script',profile:{width:160,height:90,fps:24}});
  const original=await store.addAsset(id,src),p=store.addLut(id,store.get(id).revision,'客户 A 的调色表.cube',swap);
  const look={lut:p.luts[0].sha256};
  const clip={id:'shot',track:'video',assetId:original.id,start:0,duration:12,pictureAdjust:{look}};
  assert.throws(()=>store.apply(id,p.revision,[{op:'add',clip:{...clip,pictureAdjust:{look:{lut:'1'.repeat(64)}}}}]));
  const edited=store.apply(id,p.revision,[{op:'add',clip}]);
  const manifest=path.join(store.paths(id).directory,'project.vstudio.json');
  store.snapshot(edited,manifest);
  const raw=JSON.parse(await readFile(manifest));assert.equal(raw.luts[0].path,'assets/'+look.lut+'.cube');
  const portable=await portableProject(edited,path.join(dir,'delivery'));
  const bundle=JSON.parse(await readFile(portable));
  assert.equal(bundle.luts[0].path,raw.luts[0].path);
  const receiving=createStore(path.join(dir,'recipient'),{probeMedia});
  t.after(()=>receiving.close());
  const copy=await receiving.importSnapshot(portable);
  assert.notEqual(copy.luts[0].path,edited.luts[0].path);
  const output=path.join(dir,'check.mp4'),still=path.join(dir,'check.jpg');
  await renderProject(copy,{directory:dir,output});
  await renderProjectFrame(copy,{directory:dir,output:still,frame:3});
  for(const file of [output,still]){
    const colors=run('-i',file,'-frames:v','1','-vf','scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-');
    assert.ok(colors[2]>225&&colors[0]<20,colors.toString('hex'));
  }
  await writeFile(copy.luts[0].path,'corrupted');
  await assert.rejects(renderProjectFrame(copy,{directory:dir,output:still,frame:6}),/指纹/);
  await assert.rejects(portableProject(copy,path.join(dir,'broken')),/指纹/);
  const repaired=receiving.addLut(copy.id,copy.revision,'fixed.cube',swap);
  assert.equal(repaired.luts.length,1);assert.deepEqual(repaired.luts,copy.luts);
  await renderProjectFrame(repaired,{directory:dir,output:still,frame:6});
  await rm(repaired.luts[0].path);
  const restored=receiving.addLut(copy.id,repaired.revision,'restore.cube',swap);
  assert.deepEqual(await readFile(restored.luts[0].path),swap);
});

test('a masked adjustment spans shots, grades the underlying picture before titles and matches paused frames',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'adjustment-layer-')),store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  const tool=await requiredTool('ffmpeg'),run=(...args)=>execFileSync(tool,[...ffBase,...args]);
  const src=path.join(dir,'red.png');
  run('-f','lavfi','-i','color=red:s=160x90:d=1','-frames:v','1',src);
  const {id}=store.create({mode:'script',profile:{width:160,height:90,fps:24}});
  const original=await store.addAsset(id,src),p=store.addLut(id,store.get(id).revision,'invert.cube',swap);
  const clip={id:'a',track:'video',assetId:original.id,start:0,duration:8};
  const adjust={id:'look',track:'graphic',laneId:'adj',adjustment:true,start:4,duration:8,pictureAdjust:{look:{lut:p.luts[0].sha256}},
    mask:{shape:'rectangle',x:.25,y:.5,width:.5,height:1,feather:0}};
  const title={id:'mark',track:'graphic',text:'',start:0,duration:16,geometry:{x:.22,y:.2,width:.2,height:.2},style:{color:'#ff0000'}};
  const ops=[{op:'lane-add',lane:{id:'adj',name:'调节层',role:'graphic',color:'#aebba0'},index:0},
    ...[clip,{...clip,id:'b',start:8},adjust,title].map(clip=>({op:'add',clip}))];
  const edit=store.apply(id,p.revision,ops);
  for(const changes of [{pictureAdjust:{mirrorX:true}},{text:'unexpected'},{adjustment:false}])
    assert.throws(()=>store.apply(id,edit.revision,[{op:'update',id:'look',changes}]));
  const movie=path.join(dir,'range.mp4'),still=path.join(dir,'s.jpg');
  const pixels=file=>run('-i',file,'-an','-f','rawvideo','-pix_fmt','rgb24','-');
  function check(data,frame,on){
    const at=(x,y)=>(frame*160*90+y*160+x)*3;
    for(const [x,y,blue] of [[38,62,on],[122,62,false],[36,18,false]]){
      const i=at(x,y),rgb=[...data.subarray(i,i+3)];
      assert.ok(rgb[blue?2:0]>200&&rgb[blue?0:2]<45,JSON.stringify({frame,x,y,rgb,blue}));
    }
  }
  await renderProject(edit,{directory:dir,output:movie});
  const frames=pixels(movie);
  assert.equal(frames.length,16*160*90*3);
  for(let i=0;i<16;i++)check(frames,i,i>=4&&i<12);
  await renderProjectFrame(edit,{directory:dir,output:still,frame:8});check(pixels(still),0,true);
  const half=store.apply(id,edit.revision,[{op:'update',id:'look',changes:{pictureAdjust:{...adjust.pictureAdjust,opacity:50}}}]);
  await renderProjectFrame(half,{directory:dir,output:still,frame:7});
  const v=pixels(still),at=(62*160+40)*3;
  assert.ok(v[at]>100&&v[at+2]>100);
  const hidden=store.apply(id,half.revision,[{op:'lane-update',id:'adj',changes:{hidden:true}}]);
  await renderProjectFrame(hidden,{directory:dir,output:still,frame:7});check(pixels(still),0,false);
});

test('hue-qualified grades wrap red, honor softness, invert and isolate achromatics',()=>{
  const key={...defaultKey,center:355,spread:8,softness:10};
  assert.equal(coverage(key,[1,0,0]),1);
  const partial=coverage(key,[1,.18,0]);assert.ok(partial>0&&partial<1);
  assert.equal(coverage(key,[.5,.5,.5]),0);
  assert.equal(coverage(keySample([.5,.5,.5]),[.5,.5,.5]),1);
  assert.equal(coverage({...key,invert:true},[0,1,0]),1);
  assert.equal(validLook({qualifier:{...key,sMax:3}}),false);
  assert.equal(validLook({previewMatte:true}),false);
  assert.deepEqual(grading({qualifier:key,mono:true})([0,0,1]),[0,0,1]);
  assert.deepEqual(grading({qualifier:key,previewMatte:true})([1,0,0]),[1,1,1]);
});
test('qualifier limits the rendered monochrome effect to red, matte is preview only',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'look-keys-')),store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  const tool=await requiredTool('ffmpeg'),run=(...args)=>execFileSync(tool,[...ffBase,...args]);
  const src=path.join(dir,'rgb.png'),output=path.join(dir,'out.jpg');
  run('-f','lavfi','-i','color=red:s=160x90:d=1,drawbox=x=80:y=0:w=80:h=90:color=blue:t=fill','-frames:v','1',src);
  const {id}=store.create({mode:'script',profile:{width:160,height:90,fps:24}});
  const original=await store.addAsset(id,src);
  const look={mono:true,qualifier:keySample([1,0,0])};
  const clip={id:'shot',track:'video',assetId:original.id,start:0,duration:10,pictureAdjust:{look}};
  const edit=store.apply(id,store.get(id).revision,[{op:'add',clip}]);
  const pixels=async p=>{
    await renderProjectFrame(p,{directory:dir,output,frame:3});
    const buf=run('-i',output,'-pix_fmt','rgb24','-f','rawvideo','-');
    return [40,120].map(x=>[0,1,2].map(k=>buf[(160*42+x)*3+k]));
  };
  const [gray,blue]=await pixels(edit);
  assert.ok(Math.max(...gray)-Math.min(...gray)<12&&gray[0]>35);
  assert.ok(blue[2]>210&&blue[0]<20);
  const complex=structuredClone(edit);
  const top={id:'adjust',track:'graphic',adjustment:true,start:2,duration:8,pictureAdjust:{look:{mono:true}}};
  const prior={...top,id:'before',start:0,pictureAdjust:{brightness:2}};
  const middle={...top,id:'check',start:1,pictureAdjust:{opacity:30,look}};
  complex.timeline.clips.push(top,prior,middle);
  complex.timeline.clips[0].pictureAdjust.opacity=17;
  const unchanged=structuredClone(complex);
  const diagnose=(id,mode)=>gradeDiagnostic(complex,id,3,mode);
  const [red]=await pixels(diagnose('shot','sample'));
  assert.ok(red[0]>205&&red[1]<20&&red[2]<20,'sampler isolates lookup input');
  const [lit,dark]=await pixels(diagnose('shot','mask'));
  assert.ok(Math.min(...lit)>210&&Math.max(...dark)<20);
  assert.deepEqual(new Set(diagnose('check','sample').timeline.clips.map(c=>c.id)),new Set(['shot','before','check']));
  assert.throws(()=>diagnose('adjust','mask'),/取色/);
  assert.deepEqual(complex,unchanged);
  complex.timeline.clips[0].pictureAdjust={};
  const [redAdjusted]=await pixels(diagnose('check','sample'));
  assert.ok(redAdjusted[0]>210&&redAdjusted[2]<30,'upper layer excluded from adjustment input');
  const [selected,ignored]=await pixels(diagnose('check','mask'));
  assert.ok(Math.min(...selected)>205&&Math.max(...ignored)<25);
  const ghost=structuredClone(edit);
  ghost.timeline.clips[0].pictureAdjust.look.previewMatte=true;
  const [on,off]=await pixels(ghost);
  assert.ok(Math.min(...on)>210&&Math.max(...off)<20);
  assert.throws(()=>store.apply(id,edit.revision,[{op:'update',id:'shot',changes:{pictureAdjust:ghost.timeline.clips[0].pictureAdjust}}]),/黑白选区/);
});
