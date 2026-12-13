import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {planeImage,followPoint} from '../src/source-plane.mjs';
import {trackedPath} from '../src/point-tracking.mjs';
import {followMask} from '../src/mask-follow.mjs';
import {validCorners} from '../www/adjustments.js';
import {framingFor} from '../www/clip-automation.js';
import {createStore} from '../src/project.mjs';
import {renderProjectFrame,probeMedia} from '../src/media.mjs';
import {requiredTool,ffBase} from '../src/media-runtime.mjs';

const profile={width:160,height:100,fps:24};
const {width,height}=profile;
function pattern(frame,occlude=false){
  const data=Buffer.alloc(width*height,34);
  for(let j=-10;j<10&&!occlude;j++)for(let i=-10;i<10;i++){
    data[(50+j)*width+36+2*frame+i]=Math.max(16,Math.round(150+i*3+40*Math.sin(.57*j)+33*Math.sin(.82*i)));
  }
  return {frame,data};
}
const sample={width,height,frame:11,x:58/160,y:.5,size:.2};
test('point tracking rejects featureless targets, stops at occlusion and handles a cut in either direction',async()=>{
  const sequence=Array.from({length:42},(_,i)=>pattern(i,i===4||i>=30));
  await assert.rejects(trackedPath(sequence,{...sample,x:.87}),/纹理/);
  const path=await trackedPath(sequence,sample);
  assert.deepEqual(path.stops,[4,30]);
  assert.equal(path.points[0].frame,5);assert.equal(path.points.at(-1).frame,29);
  for(const point of path.points)assert.ok(Math.abs(point.x*width-(36+point.frame*2))<=1.1);
  await assert.rejects(trackedPath(sequence,sample,AbortSignal.abort()),{name:'AbortError'});
});
test('rectification rejects invalid corners and source tracking follows output frames across a time ramp',async t=>{
  const corners=[[.16,.1],[.89,.05],[.95,.94],[.1,.97]];
  assert.ok(validCorners(corners));
  for(const wrong of [[[0,0],[0,1],[1,1],[1,0]],[[0,0],[1,0],[1,1],[1,1]],[[0,0],[1,0],[.1,.1],[0,1]],'foo'])
    assert.equal(validCorners(wrong),false);
  const dir=await mkdtemp(path.join(os.tmpdir(),'plane-')),store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  const movie=path.join(dir,'src.mkv'),raw=path.join(dir,'src.gray');
  await writeFile(raw,Buffer.concat(Array.from({length:44},(_,i)=>pattern(i).data)));
  const ffmpeg=await requiredTool('ffmpeg');
  const run=(...args)=>execFileSync(ffmpeg,[...ffBase,...args]);
  run('-f','rawvideo','-video_size','160x100','-pixel_format','gray','-framerate','24','-i',raw,'-c:v','ffv1',movie);
  const {id}=store.create({mode:'script',profile}),a=await store.addAsset(id,movie);
  const clip={id:'a',track:'video',assetId:a.id,start:7,duration:36,sourceIn:2,
    timeMap:{points:[{frame:0,sourceFrame:0},{frame:18,sourceFrame:12},{frame:36,sourceFrame:36}]}};
  const p=store.apply(id,store.get(id).revision,[{op:'add',clip}]);
  const opts={frame:25,x:64/width,y:.5,size:.2};
  const frame=await planeImage(p,clip,opts,dir);
  assert.equal(frame.toString('ascii',1,4),'PNG');
  const pathData=await followPoint(p,clip,opts,dir);
  assert.deepEqual(pathData.stops,[]);
  assert.ok(Math.abs(pathData.points[0].x*width-40)<3);
  assert.ok(Math.abs(pathData.points.at(-1).x*width-110)<4);
  const layer={id:'layer',track:'graphic',start:clip.start,duration:clip.duration,adjustment:true,pictureAdjust:{mosaic:70}};
  const top={...p,timeline:{...p.timeline,clips:[...p.timeline.clips,layer]}};
  for(const sel of [clip,layer]){
    const maskPath=await followMask(top,sel,opts,dir);
    assert.deepEqual(maskPath.stops,[]);
    assert.ok(Math.abs(maskPath.points[0].x*width-40)<3);
    assert.ok(Math.abs(maskPath.points.at(-1).x*width-110)<4);
  }
  await assert.rejects(followMask(top,{...layer,start:4},opts,dir),/镜头边界/);
  const framing=framingFor(pathData.points.map(k=>({...k,zoom:2})),clip.duration);
  const next=store.apply(id,p.revision,[{op:'update',id:clip.id,changes:{framing}}]);
  const output=path.join(dir,'frame.jpg');
  await renderProjectFrame(next,{directory:dir,output,frame:25});
  const pixels=run('-i',output,'-pix_fmt','gray','-f','rawvideo','-');
  assert.ok(pixels[50*width+80]>50,'target centered');
  const corrected=store.apply(id,next.revision,[{op:'update',id:clip.id,changes:{framing:null,pictureAdjust:{perspective:corners}}}]);
  await renderProjectFrame(corrected,{directory:dir,output,frame:25});
  assert.throws(()=>store.apply(id,corrected.revision,[{op:'update',id:clip.id,changes:{pictureAdjust:{perspective:'x0=movie'}}}]));
});

import {trackPlane} from '../src/point-tracking.mjs';
import {planeFit,transformPoint,trackedMask} from '../www/plane-track.js';
import {atPath} from '../www/mask-path.js';

test('a missing texture can return, while the missing interval remains marked as estimated',async()=>{
  const sequence=Array.from({length:42},(_,i)=>pattern(i,i===4||i===5||i>=30));
  const path=await trackedPath(sequence,{...sample,recover:true});
  assert.equal(path.points[0].frame,0);assert.equal(path.points.at(-1).frame,29);
  assert.deepEqual(path.recoveries,[{fromFrame:4,toFrame:6,resumed:3}]);
  assert.deepEqual(path.stops,[30]);
});

test('four-point perspective and degraded affine estimates produce editable pen keys without hiding occlusion',async()=>{
  const anchors=[[.2,.25],[.65,.25],[.65,.75],[.2,.75]];
  const corners=[[.13,.12],[.65,.29],[.92,.85],[.1,.77]];
  const matrix=planeFit(anchors.map((from,i)=>({from,to:corners[i]})));
  for(const [i,p] of anchors.entries())assert.deepEqual(transformPoint(matrix,p),corners[i]);
  assert.throws(()=>planeFit([{from:[.2,.4],to:[0,0]},{from:[.2,.4],to:[1,1]}]),/共线/);
  const frames=Array.from({length:13},(_,n)=>{
    const data=Buffer.alloc(width*height,30);
    for(const [k,[u,v]] of anchors.entries()){
      if(k===0&&n===5)continue;
      for(let j=-6;j<=6;j++)for(let i=-6;i<=6;i++)
        data[(v*height+j)*width+u*width+n*2+i]=Math.round(126+45*Math.sin((i+2*k)*.6)+47*Math.cos((j-3*k)*.4));
    }
    return {data,frame:n};
  });
  const info=await trackPlane(frames,{width,height,frame:0,size:.12,anchors,recover:true});
  assert.deepEqual(info.uncertain,[5]);assert.equal(info.recoveries[0].anchor,0);
  assert.equal(info.samples,13);
  const mask=trackedMask({shape:'rectangle',x:.45,y:.47,width:.2,height:.14},0,info,0);
  assert.ok(mask.path.length>=2);assert.deepEqual(atPath(mask,0)[0],[.425,.45]);
  assert.ok(Math.abs(atPath(mask,12)[0][0]-.5)<.007);
});

import {alignAction,followLayer} from '../www/motion-anchor.js';
import {activeClips} from '../www/tracks.js';
test('a measured action follows speed-ramped source time, pane scale and graphic/JSX motion',()=>{
  const source={id:'shot',track:'video',start:7,duration:36,sourceIn:2,
    viewport:{x:0,y:0,width:.5,height:1},
    timeMap:{points:[{frame:0,sourceFrame:0},{frame:18,sourceFrame:12},{frame:36,sourceFrame:36}]}};
  const label={id:'label',track:'graphic',geometry:{x:.2,y:.25},text:'label',start:7,duration:36};
  const jsx={id:'jsx',track:'graphic',motion:{componentId:'test'},start:7,duration:36};
  const sound={id:'ping',track:'music',start:0,duration:10};
  const p={profile:{width:320,height:180,fps:24},timeline:{clips:[source,label,jsx,sound]}};
  const {ops,info}=alignAction(p,source,14/24,[{id:'label',local:2},{id:'ping',offset:1}]);
  assert.equal(info.frame,25);assert.deepEqual(ops.map(o=>o.start),[23,26]);
  const motion={points:[{frame:0,x:.15,y:.4},{frame:18,x:.4,y:.4},{frame:35,x:.8,y:.4}]};
  Object.assign(label,followLayer(p,source,label,motion,25).changes);
  Object.assign(jsx,followLayer(p,source,jsx,motion,25).changes);
  const layers=activeClips(p);
  const keys=layers.find(c=>c.id==='label').keyframes;
  assert.equal(keys.at(-1).x,.4);assert.equal(keys[0].x,.075);
  assert.equal(layers.find(c=>c.id==='jsx').parentMotion.offsetX.at(-1).value,20);
});
