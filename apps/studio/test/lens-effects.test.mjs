import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import {lensEffects,lensPlan,validateLens} from '../www/lens-effects.js';
import {section} from '../src/clip-edit.mjs';
import {particleFiles} from '../src/lens-effects.mjs';
import {buildVisualInput} from '../src/media.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {splitPictureEffects} from '../src/news-effects.mjs';

const source={id:'video',assetId:'a',track:'video',start:24,duration:15,sourceIn:0};
test('lens edits are bounded, editable, removable and use the sequence clock',()=>{
  const edit=o=>lensPlan(source,o)[0].changes;
  const fx=edit({key:'dust',start:26,params:{strength:.92}});
  assert.equal(fx.pictureEffects[0].duration,13);
  assert.deepEqual(lensPlan({...source,...fx},{index:0,key:null})[0].changes.pictureEffects,[]);
  assert.throws(()=>edit({key:'scan',params:{shader:'raw'}}));
  assert.throws(()=>edit({key:'scan',start:0}));
  assert.throws(()=>validateLens({type:'bloom',duration:2,x:NaN},source));
  const [,tail]=splitPictureEffects(fx.pictureEffects,7);
  assert.equal(tail[0].phaseFrames,5);assert.equal(tail[0].duration,8);
});
test('every lens effect changes actual pixels in its window and agrees with random seek',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'studio-fx-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const ff=await requiredTool('ffmpeg'),width=192,height=128,fps=30;
  const file=path.join(dir,'source.mkv');
  execFileSync(ff,[...ffBase,'-f','lavfi','-i','testsrc2=size=192x128:rate=30','-frames:v','20','-c:v','ffv1',file]);
  const asset={kind:'video',path:file,width,height,frameRate:fps};
  for(const master10 of [false,true]){
    const bytes=width*height*(master10?4:1.5),profile={width,height,fps,master10};
    async function draw(type,n=0,duration=15,cut=false){
      let c={...source,pictureEffects:type?[{type,offsetFrames:2,duration:11,strength:.92,radius:.54}]:[]};
      if(cut)c={...c,...section(c,n,source.duration,{profile,assets:[{...asset,duration:1,id:'a'}]})};
      const span={top:c,start:source.start+n,duration};
      await particleFiles(span,profile,dir);
      const {args,chain}=buildVisualInput(c,span,asset,profile,0);
      return execFileSync(ff,[...ffBase,...args,'-filter_complex_threads','1','-filter_complex',chain,'-map','[v0]',
        '-frames:v',String(duration),'-pix_fmt',master10?'yuv422p10le':'yuv420p','-f','rawvideo','pipe:1'],
        {cwd:dir,maxBuffer:3<<20,stdio:['ignore','pipe','pipe']});
    }
    const original=await draw();
    for(const type of Object.keys(lensEffects))await t.test(type+' '+(master10?'10-bit':'8-bit'),async()=>{
      const result=await draw(type);
      assert.equal(result.length,bytes*15);
      assert.ok(result.subarray(0,bytes).equals(original.subarray(0,bytes)),'before');
      assert.ok(result.subarray(-bytes).equals(original.subarray(-bytes)),'after');
      const middle=result.subarray(10*bytes,11*bytes);
      assert.ok(!middle.equals(original.subarray(10*bytes,11*bytes)),'visible');
      const at=await draw(type,10,1);
      assert.ok(at.equals(middle),'seek');
      assert.ok((await draw(type,10,1,true)).equals(middle),'cut');
    });
  }
});
