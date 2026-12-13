import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {validateEnvelopes,localKeys,sample,sectionEnvelope,moveAnchor,editEnvelope} from '../www/envelopes.js';
import {pictureIdentity} from '../src/playback-identity.mjs';
import {renderProject,renderPreviewWindow,renderProjectFrame,probeMedia} from '../src/media.mjs';
import {requiredTool,ffBase} from '../src/media-runtime.mjs';
import {timelineCommands} from '../src/clip-edit.mjs';
const keys=(a,b,ease='smooth')=>[{frame:0,value:a,ease},{frame:24,value:b}];
test('envelope validation, time offsets, bounded manual handles and picture-only identity',()=>{
  const c={track:'video',start:42,duration:26,envelope:{opacity:keys(20,100),volume:keys(-5,-25)}};
  const asset={hasAudio:true};
  validateEnvelopes(c,asset);
  for(const bad of [{volume:[{frame:0,value:99}]},{opacity:[{frame:NaN,value:2}]},{offset:1.5},
    {rotation:[{frame:0,value:0,ease:'movie'}]},{opacity:[]},{opacity:[{frame:1,value:0,ease:'custom',handles:[0,4]}]}])
    assert.throws(()=>validateEnvelopes({...c,envelope:bad},asset));
  const section={...c,envelope:sectionEnvelope(c,5),start:47,duration:21};
  for(let i=0;i<21;i++)assert.equal(sample(localKeys(section,'opacity'),i),sample(c.envelope.opacity,i+5));
  const list=localKeys(section,'volume');moveAnchor(list,1,22,-80,-60,12,21);
  assert.deepEqual(list[1],{frame:20,value:-60});assert.equal(editEnvelope(section,'volume',list).volume[1].frame,25);
  const link={profile:{width:128,height:72,fps:24},timeline:{clips:[c]}};
  const hash=pictureIdentity(link);c.envelope.volume=keys(-12,-30);assert.equal(hash,pictureIdentity(link));
  c.envelope.opacity=keys(0,100);assert.notEqual(hash,pictureIdentity(link));
});
test('animated opacity, offset, rotation and dB automation are present in frames, rendered audio and trimmed playback',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-curves-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const tool=await requiredTool('ffmpeg');
  const run=(...args)=>execFileSync(tool,[...ffBase,...args],{maxBuffer:12*1024*1024});
  const profile={width:160,height:90,fps:24},file=path.join(dir,'red.mp4');
  run('-f','lavfi','-i','color=red:s=160x90:r=24:d=2','-f','lavfi','-i','sine=f=480:r=48000:d=2',
    '-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',file);
  const asset={...await probeMedia(file),path:file,id:'red'};
  const c={track:'video',id:'v',assetId:'red',start:0,duration:30,envelope:{
    opacity:[{frame:0,value:0,ease:'custom',handles:[0,1]},{frame:24,value:100}],
    offsetX:keys(0,30,'linear'),rotation:keys(0,20),volume:keys(-30,0,'linear')}};
  const p={profile,assets:[asset],timeline:{clips:[c]}};
  const output=path.join(dir,'movie.mp4');
  await renderProject(p,{directory:dir,output});
  const pixel=(input,i,x=80,y=45)=>{
    const data=run('-i',input,'-vf','select=eq(n\\,'+i+')','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-');
    return data[(y*160+x)*3];
  };
  assert.ok(pixel(output,0)<10);
  assert.ok(Math.abs(pixel(output,12)-126)<10);
  assert.ok(pixel(output,24)>237);
  assert.ok(pixel(output,24,10)<10);
  assert.ok(pixel(output,24,55,1)<20);
  const audio=run('-i',output,'-vn','-ac','1','-ar','48000','-f','f32le','-');
  const peak=start=>Math.max(...Array.from({length:480},(_,i)=>Math.abs(audio.readFloatLE((start+i)*4))));
  assert.ok(peak(44000)>peak(4800)*14);
  const still=path.join(dir,'still.jpg');
  await renderProjectFrame(p,{directory:dir,output:still,frame:12});
  assert.ok(Math.abs(pixel(still,0)-pixel(output,12))<10);
  const [left,right]=[...timelineCommands([{op:'split',id:'v',newId:'v2',atFrame:9}],p)];
  p.timeline.clips=[{...c,...left.changes},right.clip];
  const part=path.join(dir,'part.mp4');
  await renderPreviewWindow(p,{directory:dir,output:part,window:{fromFrame:9,toFrame:25}});
  assert.ok(Math.abs(pixel(part,3)-pixel(output,12))<10);
  assert.ok(Math.abs(pixel(part,15)-pixel(output,24))<10);
});

test('custom mask paths and layer operations use identical math for QA and render, RGB blend modes combine pixels',async t=>{
  const {maskSampler}=await import('../src/clip-mask.mjs');
  const {defaultMask,validateMask}=await import('../www/clip-automation.js');
  const shape={...defaultMask,shape:'polygon',width:1,height:1,points:[[.1,.1],[.9,.1],[.9,.9],[.1,.9]]};
  const mini={...defaultMask,width:.2,height:.4,angle:20,op:'subtract'};
  const mask={...shape,layers:[mini]};
  validateMask(mask);
  for(const bad of [{...shape,points:[[0,0],[1,1]]},{...mask,layers:[{...mini,op:'wrong'}]},
    {...shape,layers:Array(9).fill(mini)},{...shape,angle:'1+movie'}])assert.throws(()=>validateMask(bad));
  const sampleAt=m=>maskSampler(m,160,90);
  assert.equal(sampleAt(mask)(80,45),0);assert.equal(sampleAt(mask)(32,45),1);assert.equal(sampleAt(mask)(2,45),0);
  assert.equal(sampleAt({...shape,layers:[{...mini,op:'intersect'}]})(32,45),0);
  assert.equal(sampleAt({...shape,layers:[{...mini,op:'add'}]})(80,45),1);
  const flat={...defaultMask,shape:'rectangle',width:.8,height:.2,angle:90};
  assert.equal(sampleAt(flat)(80,15),1);assert.equal(sampleAt(flat)(50,45),0);
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-paths-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const tool=await requiredTool('ffmpeg'),run=(...args)=>execFileSync(tool,[...ffBase,...args]);
  const assets=[];
  for(const color of ['blue','red']){
    const file=path.join(dir,color+'.png');
    run('-f','lavfi','-i','color='+color+':s=160x90:r=24:d=0.1','-frames:v','1',file);
    assets.push({...await probeMedia(file),path:file,id:color});
  }
  const clips=assets.map(({id},layer)=>({track:'video',id,assetId:id,start:0,duration:12,layer}));
  Object.assign(clips[1],{mask,pictureAdjust:{blend:'screen'}});
  const p={profile:{width:160,height:90,fps:24},assets,timeline:{clips}};
  const output=path.join(dir,'combined.jpg');
  await renderProjectFrame(p,{directory:dir,output,frame:3});
  const rgb=run('-i',output,'-f','rawvideo','-pix_fmt','rgb24','-');
  const at=(x,y=45)=>[...rgb.subarray(3*(x+160*y),3*(x+160*y)+3)];
  assert.ok(at(80)[0]<18&&at(80)[2]>220,'hole');
  assert.ok(at(32)[0]>220&&at(32)[2]>220,'screen');
  assert.ok(at(2)[0]<18&&at(2)[2]>220,'outside');
});

import {visiblePanes,motionEdges} from '../src/viewport.mjs';
test('visibility follows motion and never credits unproven blended action',()=>{
  const base={clip:{start:0,duration:25}},top={clip:{start:0,duration:25,envelope:{opacity:keys(0,100,'linear')}}};
  const visible=i=>visiblePanes([base,top],{width:160,height:90},i).map(p=>p.shot);
  assert.deepEqual(visible(0),[base]);assert.deepEqual(visible(24),[top]);
  assert.ok(motionEdges(top.clip).includes(3));
  top.clip.envelope.offsetX=keys(0,100,'linear');
  assert.deepEqual(visible(24),[base]);assert.deepEqual(visible(12),[base,top]);
  top.clip.pictureAdjust={blend:'multiply'};assert.deepEqual(visible(12),[base]);
});
test('moving multiply blends with the destination, never the background it left behind',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-positions-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const tool=await requiredTool('ffmpeg');
  const run=(...args)=>execFileSync(tool,[...ffBase,...args]);
  const assets=[];
  for(const [id,source] of [['base','color=red:s=160x90,drawbox=x=80:w=80:h=90:y=0:t=fill:color=blue'],['top','color=gray:s=160x90']]){
    const file=path.join(dir,id+'.png');
    run('-f','lavfi','-i',source,'-frames:v','1',file);
    assets.push({...await probeMedia(file),path:file,id});
  }
  const clips=assets.map(a=>({id:a.id,assetId:a.id,track:'video',start:0,duration:25}));
  Object.assign(clips[1],{viewport:{x:0,y:0,width:.5,height:1},pictureAdjust:{blend:'multiply'},envelope:{offsetX:keys(0,50)}});
  const p={profile:{width:160,height:90,fps:24},assets,timeline:{clips}},output=path.join(dir,'test.mp4');
  await renderProject(p,{directory:dir,output});
  const data=run('-i',output,'-vf','select=eq(n\\,24)','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-');
  const at=x=>[...data.slice((160*45+x)*3,(160*45+x+1)*3)];
  assert.ok(at(40)[0]>225,String(at(40)));
  const right=at(112);
  assert.ok(right[2]>105&&right[2]<155&&right[0]<20,String(right));
});

import {expression} from '../src/envelopes.mjs';

test('two-axis Bézier control handles use the same position on screen, after trim and in FFmpeg',async()=>{
  const handles=[.13,.62,.42,1];
  const points=[{frame:0,value:0,ease:'custom',handles},{frame:24,value:100}];
  const c={track:'video',start:3,duration:25,envelope:{opacity:points}};
  validateEnvelopes(c);
  assert.throws(()=>validateEnvelopes({...c,envelope:{opacity:[{...points[0],handles:[.9,.7,.2,.6]}]}}));
  const ff=await requiredTool('ffmpeg');
  const pixels=execFileSync(ff,[...ffBase,'-f','lavfi','-i','nullsrc=s=2x2:r=24,format=gray',
    '-vf',"geq=lum='round(2.55*("+expression(c,'opacity','N',c.start)+"))'",'-frames:v','25','-f','rawvideo','-']);
  for(let i=0;i<=24;i++)assert.ok(Math.abs(pixels[i*4]-2.55*sample(points,i))<1.1);
  assert.ok(pixels[12*4]>176);
  assert.equal(sample(localKeys({...c,envelope:sectionEnvelope(c,6)},'opacity'),6),sample(points,12));
});
