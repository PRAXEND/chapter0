import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {createStore} from '../src/project.mjs';
import {studioAction} from '../src/studio-actions.mjs';
import {libraryUser} from '../src/creative-bank.mjs';
import {componentClip} from '../src/motion-components.mjs';
import {contentStage} from '../www/motion-clock.js';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {probeMedia,renderProject,renderProjectFrame} from '../src/media.mjs';

const cases=[
  ['henry-hot-news','hot-reaction-text','text',1080,1920],
  ['henry-technical-explainer','impact-title','title',1920,1080]
];

// A serializable template alone doesn't prove that a later project will
// actually show the letters in the monitor or in its encoded output.
for(const [id,componentId,slot,width,height] of cases){
  test(id+' v8: published media, JSX, effect and mix survive a new film, archive and restart',
    {skip:process.platform!=='darwin',timeout:150_000},async t=>{
    const directory=await mkdtemp(path.join(os.tmpdir(),'v8-reuse-'));
    const priorCache=process.env.VIDEO_STUDIO_MOTION_CACHE;
    process.env.VIDEO_STUDIO_MOTION_CACHE=path.join(directory,'raster');
    let store=createStore(directory,{probeMedia});
    t.after(async()=>{
      if(priorCache==null)delete process.env.VIDEO_STUDIO_MOTION_CACHE;
      else process.env.VIDEO_STUDIO_MOTION_CACHE=priorCache;
      store.close();
      await rm(directory,{recursive:true,force:true});
    });
    const ffmpeg=await requiredTool('ffmpeg');
    const run=args=>execFileSync(ffmpeg,[...ffBase,...args],{maxBuffer:16*1024*1024});
    const file=path.join(directory,'moving.mp4');
    run(['-f','lavfi','-i','testsrc2=s=640x360:r=30:d=3,eq=brightness=-0.36:saturation=0.3',
      '-f','lavfi','-i','sine=f=670:r=48000:d=3','-c:v','libx264','-threads','2','-c:a','aac',file]);
    const profile={fps:30,width,height},style={id,version:8},settings={shareFrames:true,sceneSound:false};
    const create=()=>store.create({mode:'script',profile,style,settings,title:'测试动作'});
    const add=clip=>({op:'add',clip});
    const shot=assetId=>({id:'plate',track:'video',assetId,muted:true,start:0,duration:90});
    const original=create();
    const a=await store.addAsset(original.id,file);
    const buses={music:{gainDb:-5}};
    const p=store.apply(original.id,store.get(original.id).revision,[
      add({...shot(a.id),pictureAdjust:{brightness:4}}),
      add({id:'caption',track:'caption',start:0,duration:90,text:'示范',portraitPlacement:'free',
        style:{fontSize:36,typeMode:'reveal',typeFrames:7,color:'#39bbbb'}}),
      add(componentClip({id:'head',componentId,start:0,duration:54},contentStage(profile,style))),
      {op:'master',changes:{buses}}
    ]);
    const save=(kind,fields)=>libraryUser(store,p,{part:'save',kind,name:kind,...fields}).item;
    const media=save('media',{ids:[a.id]});
    const title=save('template',{ids:['head'],cue:12});
    const effect=save('effect',{ids:['plate'],channel:'video'});
    const preference=save('style',{mix:true,captionId:'caption',rules:{proof:'看清动作再落字'},fromRevision:original.revision});
    libraryUser(store,p,{part:'default',ref:preference});
    let fresh=create();
    const call=async(action,params)=>{
      const {saved}=await studioAction({store},fresh,{baseRevision:fresh.revision,action:'library.'+action,
        mode:'apply',paramsJson:JSON.stringify(params)});
      assert.ok(saved.revision>fresh.revision);
      fresh=saved;
    };
    await call('reuse',{ref:media});
    const src=fresh.assets.find(v=>v.sha256===a.sha256);
    assert.ok(src,'media set must resolve to its original digest');
    fresh=store.apply(fresh.id,fresh.revision,[add(shot(src.id)),
      add({id:'new-caption',track:'caption',text:'另一条字幕',start:0,duration:90}),
      add({id:'music',track:'music',assetId:src.id,start:0,duration:90})]);
    await call('apply',{ref:effect,clipId:'plate'});
    await call('apply',{ref:title,actionFrame:24,values:{['0.props.'+slot]:'动作验证'}});
    for(const ref of [title,media,effect,preference])libraryUser(store,p,{part:'archive',ref});
    store.close();
    store=createStore(directory,{probeMedia});
    const film=store.get(fresh.id);
    assert.equal(film.creativeProfile.sha256,preference.sha256);
    assert.equal(film.timeline.master.buses.music.gainDb,-5);
    assert.equal(film.timeline.clips.find(c=>c.id==='plate').pictureAdjust.brightness,4);
    const inherited=film.timeline.clips.find(c=>c.id==='new-caption');
    assert.equal(inherited.style.typeMode,'reveal');
    assert.equal(inherited.portraitPlacement,'free');
    assert.equal(inherited.text,'另一条字幕');
    const overlay=film.timeline.clips.find(c=>c.kitStamp?.id===title.id);
    assert.equal(overlay.start,12);
    assert.equal(overlay.motion.props[slot],'动作验证');
    assert.equal(overlay.motion.lockAspect,true);
    const frame=38;
    const output=path.join(directory,'film.mp4');
    const delivery=await renderProject(film,{directory,output});
    if(width<height&&os.availableParallelism()>=3&&process.env.VIDEO_STUDIO_SERIAL_PAPER!=='1')
      assert.equal(delivery.parallelPaper,true);
    const check=await probeMedia(output);
    assert.deepEqual([check.width,check.height,check.frames,check.hasAudio],[width,height,90,true]);
    run(['-xerror','-i',output,'-f','null','-']);
    const audio=run(['-i',output,'-vn','-ac','1','-ar','48000','-f','s16le','-']);
    assert.ok(audio.length>=3*48000*2);
    let peak=0;
    for(let i=0;i<audio.length;i+=2)peak=Math.max(peak,Math.abs(audio.readInt16LE(i)));
    assert.ok(peak>200,'the new project plays real samples');
    const pixels=(video,n)=>run(['-i',video,'-vf','select=eq(n\\,'+n+')','-frames:v','1',
      '-an','-pix_fmt','gray','-f','rawvideo','-']);
    async function still(project,name){
      const jpeg=path.join(directory,name+'.jpg');
      await renderProjectFrame(project,{directory,output:jpeg,frame,maxWidth:width});
      return pixels(jpeg,0);
    }
    const preview=await still(film,'monitor');
    const control=structuredClone(film);
    control.timeline.clips=control.timeline.clips.filter(c=>c.id!==overlay.id);
    const bare=await still(control,'control');
    const final=pixels(output,frame);
    let ink=0,retained=0;
    for(const buf of [preview,bare,final])assert.equal(buf.length,width*height);
    for(let i=0;i<final.length;i++){
      const contrast=preview[i]-bare[i];
      if(Math.abs(contrast)<75)continue;
      ink++;
      if((final[i]-bare[i])/contrast>.5)retained++;
    }
    t.diagnostic(JSON.stringify({width,height,componentId,frame,ink,retained,peak,parallel:!!delivery.parallelPaper}));
    assert.ok(ink>500,'the selected frame should contain the actual JSX layer');
    assert.ok(retained/ink>.92,'the exported letters must land on the monitor pixels');
    assert.equal(store.get(fresh.id).revision,film.revision);
  });
}
