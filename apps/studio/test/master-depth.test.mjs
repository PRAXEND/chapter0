import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {createStore} from '../src/project.mjs';
import {probeMedia,renderProject} from '../src/media.mjs';
import {defaultMask} from '../www/clip-automation.js';

async function stairs(t){
  const directory=await mkdtemp(path.join(os.tmpdir(),'studio-stairs-'));
  const ff=await requiredTool('ffmpeg'),source=path.join(directory,'steps.mov');
  const width=1024,height=896,profile={width,height,fps:30},duration=12;
  const raw=Buffer.alloc(width*height*4);
  for(let i=0;i<width*height;i++){
    const tile=Math.floor(i%width/32)+32*Math.floor(i/width/32);
    raw.writeUInt16LE(Math.min(940,64+tile),i*2);
    raw.writeUInt16LE(512,2*(i+width*height));
  }
  execFileSync(ff,[...ffBase,'-f','rawvideo','-pixel_format','yuv422p10le','-video_size',width+'x'+height,'-framerate','30',
    '-i','pipe:0','-an','-c:v','prores_ks','-profile:v','2','-pix_fmt','yuv422p10le','-threads','2','-color_primaries','bt709',
    '-color_trc','bt709','-colorspace','bt709',source],{input:Buffer.concat(Array(duration).fill(raw))});
  const store=createStore(directory,{probeMedia});
  t.after(async()=>{store.close();await rm(directory,{recursive:true,force:true});});
  const {id}=store.create({mode:'script',profile});
  const asset=await store.addAsset(id,source);
  const base={id:'base',track:'video',assetId:asset.id,muted:true,start:0,duration};
  async function exportClips(clips){
    const p={...store.get(id),timeline:{clips}};
    const output=path.join(directory,'master.mov');
    const result=await renderProject(p,{directory,output,format:'prores'});
    const info=await probeMedia(output);
    assert.equal(info.pixelFormat,'yuv422p10le');
    assert.equal(info.frames,duration);
    assert.equal(result.frames,duration);
    return output;
  }
  const samples=(file,frame=0)=>{
    const pixels=execFileSync(ff,[...ffBase,'-i',file,'-vf',`select=eq(n\\,${frame})`,'-frames:v','1','-an',
      '-pix_fmt','yuv422p10le','-f','rawvideo','pipe:1'],{maxBuffer:width*height*5});
    return Array.from({length:877},(_,i)=>pixels.readUInt16LE(2*(width*(Math.floor(i/32)*32+16)+i%32*32+16)));
  };
  return {source,base,samples,exportClips};
}
test('ProRes preserves every legal 10-bit luma step in both spans without conversion to an 8-bit proxy',async t=>{
  const {source,base,samples,exportClips}=await stairs(t);
  const known=Array.from({length:877},(_,i)=>i+64);
  assert.deepEqual(samples(source),known);
  const mov=await exportClips([{...base,duration:5},{...base,id:'cut',start:5,sourceIn:5,duration:7}]);
  assert.deepEqual(samples(mov,0),known);
  assert.deepEqual(samples(mov,11),known);
  assert.equal((await probeMedia(mov)).colorMatrix,'bt709');
});

test('ProRes preserves shadow detail outside a moving alpha matte, including through a title and adjustment stack',async t=>{
  const {base,samples,exportClips}=await stairs(t);
  const mask={...defaultMask,x:.72,y:.5,width:.22,height:.5,feather:.018};
  const opacity=[{frame:0,value:60},{frame:11,value:90}];
  const mov=await exportClips([base,
    {...base,id:'top',layer:1,mask,envelope:{opacity,offsetX:[{frame:0,value:-4},{frame:11,value:2}]},pictureAdjust:{brightness:25,opacity:80}},
    {id:'tone',start:0,duration:12,track:'graphic',mask,adjustment:true,pictureAdjust:{brightness:6}},
    {id:'line',track:'caption',start:0,duration:12,text:'明暗检查',style:{fontSize:40}}]);
  for(const frame of [1,9]){
    const values=samples(mov,frame);
    const untouched=values.filter((_,i)=>i%32<8&&i<600);
    assert.equal(new Set(untouched).size,untouched.length);
    assert.ok(values[32*13+23]>32*13+23+95);
  }
});

test('master compositing keeps 10-bit video outside a v8 motion title',{skip:process.platform!=='darwin',timeout:90000},async t=>{
  const {base,samples,exportClips}=await stairs(t);
  const mov=await exportClips([base,{id:'head',track:'graphic',start:0,duration:12,
    motion:{componentId:'impact-title',props:{title:'看动作',label:'现场',size:70}},
    geometry:{x:.5,y:.5,width:.68,height:.48}}]);
  const values=samples(mov,9);
  const shadow=values.slice(0,128);
  assert.equal(new Set(shadow).size,shadow.length);
  assert.ok(values.some((value,i)=>Math.abs(value-64-i)>24));
});

test('a 10-bit wipe retains each source luma step on both sides of the moving cut',async t=>{
  const {base,samples,exportClips}=await stairs(t);
  const mov=await exportClips([{...base,duration:8},{...base,id:'flipped',start:4,sourceIn:4,layer:1,
    duration:8,pictureAdjust:{mirrorX:true},transition:{type:'wipe-right',duration:4}}]);
  for(const frame of [4,5,6]){
    const values=samples(mov,frame);
    for(let i=0;i<864;i++){
      const x=i%32;
      const expected=x<8*(frame-3)?64+i+31-2*x:64+i;
      assert.equal(values[i],expected,'frame '+frame+' at staircase '+i);
    }
  }
});
