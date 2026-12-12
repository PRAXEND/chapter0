import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {metalScene,metalPreview} from '../src/metal-preview.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {probeMedia} from '../src/media.mjs';

const profile={width:320,height:180,fps:30};
const media=new Map([['v',{kind:'video',videoCodec:'h264',pixelFormat:'yuv420p',frameRate:30,frames:90,width:320,height:180,path:'/clip.mp4'}]]);
const clip={assetId:'v',track:'video',duration:30,start:3,sourceIn:2};

test('fast path accepts only verified SDR cuts and translates animation into local screen coordinates',()=>{
  const request=(c,p=profile)=>metalScene({start:8,duration:20,top:c},media,p);
  const scene=request({...clip,envelope:{offsetX:[{frame:0,value:0},{frame:10,value:25}]}});
  assert.equal(scene.layers[0].first,7);
  const scan=request({...clip,pictureEffects:[{type:'scan',duration:10,strength:1}]});
  assert.equal(scan.layers[0].poses[0].scanGain,.35);
  assert.equal(scan.layers[0].poses[5].scanGain,0);
  assert.equal(scene.layers[0].poses[0].x,40);
  assert.equal(scene.layers[0].poses.at(-1).x,80);
  for(const unsupported of [{timeMap:{}},{pictureEffects:[{}]},{pictureAdjust:{blur:7}},{mask:{}},{speed:2},{sourceIn:.5}])
    assert.equal(request({...clip,...unsupported}),undefined);
  assert.equal(request(clip,{...profile,master10:true}),undefined);
});

test('Apple hardware compositor writes 30 timed frames, moves an inset and leaves the background intact',
  {skip:process.platform!=='darwin'||!process.env.VIDEO_STUDIO_METAL_HELPER},async t=>{
    const dir=await mkdtemp(path.join(os.tmpdir(),'studio-metal-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const ff=await requiredTool('ffmpeg'),files=new Map();
    for(const [key,color] of [['a','blue'],['b','red']]){
      const file=path.join(dir,key+'.mp4');
      execFileSync(ff,[...ffBase,'-f','lavfi','-i','color=c='+color+':s=320x180:r=30:d=2','-c:v','libx264',file]);
      files.set(key,{...await probeMedia(file),path:file});
    }
    const out=path.join(dir,'result.mp4');
    const span={start:3,duration:30,layers:[{...clip,assetId:'a',pictureEffects:[{type:'scan',offsetFrames:6,duration:10}]},{...clip,assetId:'b',
      viewport:{x:0,y:0,width:.5,height:.5},envelope:{offsetX:[{frame:0,value:0},{frame:29,value:50}]}}]};
    assert.equal(await metalPreview(span,files,profile,out,new AbortController().signal),true);
    const info=await probeMedia(out);
    assert.equal(info.frameRate,30);assert.equal(info.frames,30);
    const bytes=execFileSync(ff,[...ffBase,'-i',out,'-vf','scale=4:2:flags=neighbor','-pix_fmt','rgb24','-f','rawvideo','-']);
    const pixel=(frame,x,y)=>Array.from(bytes.slice((frame*8+y*4+x)*3,(frame*8+y*4+x)*3+3));
    assert.ok(pixel(0,0,0)[0]>200&&pixel(0,3,0)[2]>200);
    assert.ok(pixel(29,0,0)[2]>200&&pixel(29,3,0)[0]>200);
    assert.ok(pixel(0,2,1)[2]>200&&pixel(29,2,1)[2]>200);
  });
