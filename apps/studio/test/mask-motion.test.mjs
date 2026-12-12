import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import {mkdtemp,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createStore} from '../src/project.mjs';
import {probeMedia,renderProjectFrame,renderProject} from '../src/media.mjs';
import {requiredTool,ffBase} from '../src/media-runtime.mjs';
import {localKeys,sample} from '../www/envelopes.js';

test('traveling masks reveal the same pixels in split shots, adjustment layers, seek frames and final video',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'moving-mask-'));
  const store=createStore(root,{probeMedia});
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
  const tool=await requiredTool('ffmpeg'),ff=(...args)=>execFileSync(tool,[...ffBase,...args],{maxBuffer:2*1024*1024});
  const {id}=store.create({mode:'script',profile:{width:320,height:180,fps:24}});
  const op=(...ops)=>store.apply(id,store.get(id).revision,ops);
  const src=path.join(root,'check.png');
  ff('-f','lavfi','-i','nullsrc=s=320x180:d=1,geq=lum=30+195*mod(floor(X/4)\\,2):cb=128:cr=128','-frames:v','1',src);
  const a=await store.addAsset(id,src);
  const base={id:'check',track:'video',assetId:a.id,start:0,duration:25};
  const mask={shape:'rectangle',width:.2,height:.4,x:.15,y:.5,feather:0};
  const envelope={maskX:[{frame:0,value:0,ease:'smooth'},{frame:24,value:70}],
    maskY:[{frame:0,value:0},{frame:24,value:30}]};
  const layer={id:'layer',track:'graphic',adjustment:true,mask,envelope,start:0,duration:25,pictureAdjust:{mosaic:16}};
  const first=op({op:'add',clip:base},{op:'add',clip:layer});
  const cut=op({op:'split',id:'layer',newId:'after',atFrame:9});
  const tail=cut.timeline.clips.find(c=>c.id==='after');
  assert.equal(sample(localKeys(tail,'maskX'),3),35);
  const output=path.join(root,'movie.mp4');
  await renderProject(cut,{directory:root,output});
  const pixels=ff('-i',output,'-pix_fmt','gray','-f','rawvideo','-');
  assert.equal(pixels.length,25*320*180);
  const at=(n,k)=>Math.round((k==='maskX'?320:180)*((k==='maskX'?.15:.5)+sample(envelope[k],n)/100));
  const flat=(bytes,x,y)=>{const offset=y*320+x;return Math.abs(bytes[offset-2]-bytes[offset+2])<30;};
  for(const n of [0,5,8,9,12,19,24]){
    const filename=path.join(root,'f'+n+'.jpg');
    await renderProjectFrame(first,{directory:root,output:filename,frame:n});
    const still=ff('-i',filename,'-pix_fmt','gray','-f','rawvideo','-');
    for(const frame of [pixels.subarray(n*320*180),still]){
      const x=at(n,'maskX'),y=at(n,'maskY');
      assert.ok(flat(frame,x,y),'selected area should be pixelated at '+n);
      assert.ok(!flat(frame,x+(x<160?64:-64),y),'outside mask should retain detail at '+n);
      assert.ok(!flat(frame,x,y-45),'vertical movement should be visible at '+n);
    }
  }
  const cleared=op({op:'update',id:'after',changes:{mask:null}});
  assert.ok(!cleared.timeline.clips.find(c=>c.id==='after').envelope);
  assert.throws(()=>op({op:'update',id:'after',changes:{envelope}}),/蒙版/);
  const shot=op({op:'remove',id:'layer'},{op:'remove',id:'after'},
    {op:'update',id:'check',changes:{mask:{...mask,invert:true},envelope}});
  const inverse=path.join(root,'inverse.mp4');
  await renderProject(shot,{directory:root,output:inverse});
  const neg=ff('-i',inverse,'-pix_fmt','gray','-f','rawvideo','-');
  for(const n of [0,5,12,24]){
    const row=(n*180+at(n,'maskY'))*320;
    assert.ok(neg[row+at(n,'maskX')]<12);
    assert.ok(neg[row+6]>185,'outside moving hole');
  }
});
