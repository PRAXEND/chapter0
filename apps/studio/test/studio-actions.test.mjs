import {test} from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,rm,writeFile,readFile,readdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {reviseLine} from '../src/storyboard.mjs';
import {createStore} from '../src/project.mjs';
import {studioAction,implementations} from '../src/studio-actions.mjs';
import {actionHelp,actionNames,capabilities,parameters} from '../src/action-help.mjs';
import {directorTools,createDirector} from '../src/production.mjs';
import {createStyleLibrary} from '../src/style.mjs';
import {probeMedia,renderProjectFrame,renderProject} from '../src/media.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {motionCatalog} from '../src/motion-components.mjs';
import {createProxyStore} from '../src/proxies.mjs';
import {manualExports} from '../src/manual-export.mjs';
import {effectIndex} from '../www/effect-gallery.js';
import * as media from '../src/media.mjs';

const profile={fps:24,width:320,height:180};
const add=clip=>({op:'add',clip});
const shot=(id,assetId,start=0,duration=60,sourceIn=24)=>add({id,assetId,track:'video',start,duration,sourceIn});
const args=(p,action,data={},mode='apply',frames)=>({baseRevision:p.revision,action,paramsJson:JSON.stringify(data),mode,frames});
async function setup(t,{real=false,style,shareFrames=true}={}){
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-background-actions-'));
  const store=createStore(root,{probeMedia:real?probeMedia:async()=>({kind:'video',hasAudio:true,width:640,height:360,duration:14,frameRate:24})});
  const proxies=createProxyStore(store,media),exportsQueue=manualExports(store);
  t.after(async()=>{await exportsQueue.close();await proxies.close();store.close();await rm(root,{recursive:true,force:true});});
  const p=store.create({title:'本地测试',profile,style,mode:'script',settings:{voiceSelection:'user',voiceMode:'original',shareFrames,sourceScope:'project'}});
  const {id}=p,files=[];
  for(let i=0;i<2;i++){
    const file=path.join(root,i+'.mp4');
    if(real){
      const picture=i?'color=c=blue:s=320x180:r=24:d=7':'testsrc2=s=320x180:r=24:d=7';
      execFileSync(await requiredTool('ffmpeg'),[...ffBase,'-f','lavfi','-i',picture,'-f','lavfi','-i',
        'aevalsrc=if(between(t\\,1.1\\,2.2)\\,0\\,sin(2*PI*(350+29*t)*t)*(.2+.05*sin(10*t))):s=48000:d=7',
        '-c:v','libx264','-pix_fmt','yuv420p','-g','24','-c:a','aac',file]);
    }else await writeFile(file,'fake'+i);
    files.push((await store.addAsset(id,file)).id);
  }
  const deps={store,styleLibrary:createStyleLibrary(root),media,proxies,exportsQueue};
  const current=()=>store.get(id);
  const call=(action,data,mode,frames,extra)=>studioAction(deps,current(),args(current(),action,data,mode,frames),extra);
  const apply=ops=>store.apply(id,current().revision,ops);
  return {root,id,files,deps,current,call,apply,store};
}

test('the advertised tool directory, enums, examples and dispatchers agree',()=>{
  const tool=directorTools.find(t=>t.name==='studio_action'),properties=tool.inputSchema.properties;
  assert.deepEqual(properties.action.enum,actionNames);
  assert.equal(new Set(directorTools.map(t=>t.name)).size,directorTools.length);
  assert.deepEqual(Object.fromEntries(actionNames.map(k=>[k,actionHelp[k].type])),implementations);
  for(const action of actionNames){
    const help=capabilities({revision:1,settings:{}},{action}).actions[action];
    assert.ok(help.title&&typeof help.params==='string');assert.deepEqual(parameters(action,JSON.stringify(help.example)),help.example);
  }
  assert.throws(()=>parameters('timeline.edit','{"commands":[],"__proto__":{}}'),/保留/);
  assert.throws(()=>parameters('export.start','{"path":"/tmp"}'),/参数/);
  assert.throws(()=>parameters('toString','{}'),/能力|action/);
  assert.ok(capabilities({settings:{}},{query:'马赛克'}).actions['picture.layer']);
});

test('every installed card and JSX component can be tried on the same real project revision without a single write',async t=>{
  const {current,apply,files,call,store,id}=await setup(t);
  const p=apply([shot('first',files[0]),shot('next',files[1],60)]);
  const old=store.history(id),assets=await readdir(store.paths(id).assets);
  const list=capabilities(p,{group:'motion'}).actions;
  assert.equal(list['motion.effect'].values.length,effectIndex.length);
  for(const {family,key} of effectIndex){
    const options={family,key,clipId:'first',duration:family==='transition'?6:40,start:0,text:'结构'};
    try{const result=await call('motion.effect',options,'plan');
      assert.equal(result.response.changed,false);assert.ok(result.response.result.proposal.count>=1);
    }catch(e){throw Error(family+' '+key+' '+e.message);}
  }
  assert.equal(list['motion.component'].values.length,motionCatalog.length);
  for(const c of motionCatalog){
    try{
      const draft=await call('motion.component',{componentId:c.id,start:0,duration:100},'plan');
      const layers=draft.response.result.proposal.layers;
      const graphics=layers.filter(x=>x.track==='graphic');
      assert.equal(graphics.length,1);assert.equal(graphics[0].componentId,c.id);
      assert.ok(layers.every(x=>x===graphics[0]||x.track==='music'&&x.owner===graphics[0].id));
    }catch(e){throw Error(c.id+' '+e.message);}
  }
  assert.deepEqual(store.history(id),old);assert.deepEqual(current(),p);
  assert.deepEqual(await readdir(store.paths(id).assets),assets);
});

test('advanced clips and mixer operations are version-checked, shared with the editor and cannot unlock user content',async t=>{
  const {apply,current,call,files,deps,store,id}=await setup(t);
  const [assetId,b]=files,clipId='shot';
  const p=apply([shot(clipId,assetId),shot('next',b,60)]);
  const old=store.history(id);
  const plan=await call('timeline.precision',{clipId,kind:'transition',type:'iris',delta:10},'plan');
  assert.equal(plan.response.result.cut,60);assert.equal(current().revision,p.revision);
  await call('timeline.precision',{clipId,kind:'transition',type:'iris',delta:10});
  assert.equal(current().timeline.clips[1].transition.type,'iris');
  await call('timeline.precision',{clipId,kind:'transition',delta:0});
  assert.equal(current().timeline.clips[1].start,60);
  await call('timeline.precision',{clipId,kind:'slip',delta:3});
  await call('timeline.precision',{clipId,kind:'roll',delta:2});
  assert.equal(current().timeline.clips[0].duration,62);
  await call('timeline.speed',{clipId,preset:'rush'});
  await call('motion.envelope',{clipId,channel:'opacity',points:[{frame:0,value:0,ease:'custom',handles:[.12,.85]},{frame:16,value:100}]});
  await call('picture.mask',{clipId,layers:actionHelp['picture.mask'].example.layers});
  await call('picture.focus',{clipId,points:[{frame:0,x:.5,y:.5,zoom:1},{frame:61,x:.43,y:.4,zoom:1.3}]});
  await call('picture.grade',{clipId,preset:'film',pictureAdjust:{keyColor:'#00ff00',contrast:4,blend:'multiply'}});
  await call('audio.mix',{clipId,gain:.6,audioAdjust:{presence:2,lowCut:true,fadeIn:.12}});
  await call('library.organize',{ids:[assetId],favorite:true,tags:['动作']});
  await call('library.preset',{method:'save',clipId,name:'胶片',id:'look'});
  await call('library.preset',{method:'apply',ids:['next'],id:'look'});
  assert.equal(current().timeline.clips.find(x=>x.id==='next').pictureAdjust.contrast,4);
  await call('timeline.edit',{commands:[{op:'master',changes:{compression:10,limiter:-1}},
    {op:'lane-update',id:'music',changes:{gainDb:-8,muted:true}},{op:'marker',marker:{id:'one',frame:31,label:'动作'}}]});
  assert.equal(current().timeline.master.compression,10);
  await call('timeline.detach',{clipId});
  assert.ok(current().timeline.groups[0].members.includes(clipId));
  assert.equal(store.history(id).undoLabel,old.undoLabel);
  assert.equal(store.history(id).canUndo,false);
  assert.match(store.history(id).undoReason,/其他改动/);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM timeline_edits WHERE project=?').get(id).n,1);
  await assert.rejects(studioAction(deps,current(),args(p,'timeline.edit',{commands:[{op:'remove',id:clipId}]})),/版本/);
  const locked=apply([{op:'lock',id:clipId,locked:true}]);
  for(const mode of ['plan','apply']){
    await assert.rejects(call('timeline.edit',{commands:[{op:'lock',id:clipId,locked:false}]},mode),/解锁/);
    await assert.rejects(call('picture.grade',{clipId,preset:'clean'},mode),/锁定/);
  }
  await assert.rejects(call('timeline.edit',{commands:[{op:'lane-update',id:'music',changes:{locked:false}}]}),/锁定/);
  assert.deepEqual(current(),locked);
});
test('graphics, caption editing, layout, range placement, groups and camera changes round trip',async t=>{
  const {call,files,current,apply}=await setup(t);
  const [a,b]=files;
  apply([shot('one',a)]);
  await call('timeline.place',{assetId:b,id:'two',start:0,duration:60,mode:'overlay'});
  await call('picture.canvas',{frame:10,ids:['one','two'],layout:'columns'});
  assert.deepEqual(current().timeline.clips.map(c=>c.viewport.width),[.5,.5]);
  await call('picture.layer',{mode:'grade',start:0,duration:60,pictureAdjust:{contrast:8}});
  await call('motion.graphic',{id:'title',look:'tag',text:'碰撞',start:8,duration:36});
  await call('motion.graphic',{clipId:'title',text:'接触'});
  await call('motion.animate',{clipId:'title',name:'bounce'});
  await call('text.captions',{method:'import',format:'srt',text:'1\n00:00:00,000 --> 00:00:02,000\n第一次试验\n'});
  const sub=()=>current().timeline.clips.filter(c=>c.track==='caption');
  const clipId=sub()[0].id;
  await call('text.captions',{method:'split',clipId,at:24,offset:3});
  assert.equal(sub().length,2);
  await call('text.captions',{method:'merge',clipId});
  await call('text.captions',{method:'style',preset:'mint'});
  await call('text.captions',{method:'replace',before:'第一次',after:'第二次'});
  assert.match(sub()[0].text,/第二次/);
  await call('timeline.group',{ids:['one','two'],kind:'compound',name:'双画面'});
  await call('timeline.range',{kind:'lift',fromFrame:50,toFrame:60});
  await call('timeline.cameras',{angles:[{id:a,offset:0},{id:b,offset:6}],start:0,stop:48,at:60,audio:a,cuts:[{id:a,frame:0},{id:b,frame:24}]});
  const cam=current().timeline.clips.find(c=>c.start===84&&c.cameraAngles);
  await call('timeline.cameras',{clipId:cam.id,assetId:a});
  assert.equal(current().timeline.clips.find(c=>c.id===cam.id).sourceIn,24);
  const versions=await call('project.versions',{},'read');assert.ok(versions.response.result.rows.length>=1);
});

test('on Mac every JSX component reaches the real preview renderer and a submitted frame matches its proposal',{skip:process.platform!=='darwin',timeout:240000},async t=>{
  const {root,files,call,current,apply,store,id}=await setup(t,{real:true});
  const p=apply([shot('main',files[0],0,124,0)]);
  const cache=path.join(root,'motion-cache'),original=process.env.VIDEO_STUDIO_MOTION_CACHE;
  process.env.VIDEO_STUDIO_MOTION_CACHE=cache;
  t.after(()=>{if(original==null)delete process.env.VIDEO_STUDIO_MOTION_CACHE;else process.env.VIDEO_STUDIO_MOTION_CACHE=original;});
  const base=path.join(root,'base.jpg');await renderProjectFrame(p,{directory:root,output:base,frame:23});
  const plain=await readFile(base),history=store.history(id),assets=await readdir(store.paths(id).assets);
  let first;
  for(const component of motionCatalog){
    const spec={componentId:component.id,shotId:'main',offsetFrames:0,duration:96};
    const {images}=await call('motion.component',spec,'preview',[23]);
    assert.equal(images.length,1,component.id);
    assert.ok(images[0].bytes.length>300&&!images[0].bytes.equals(plain),component.id);
    if(!first)first={spec,bytes:images[0].bytes};
  }
  assert.deepEqual(current(),p);assert.deepEqual(store.history(id),history);
  assert.deepEqual(await readdir(store.paths(id).assets),assets);
  assert.equal((await call('motion.component',first.spec)).response.changed,true);
  const output=path.join(root,'committed.jpg');await renderProjectFrame(current(),{directory:root,output,frame:23});
  assert.ok((await readFile(output)).equals(first.bytes));
  const actual=await renderProject(current(),{directory:root,output:path.join(root,'render.mp4'),preview:true,window:{fromFrame:18,toFrame:32}});
  assert.equal((await probeMedia(actual.videoPath)).frames,14);
});
test('workbench sound and source analysis, local media processing and manual delivery share the project clock',async t=>{
  const {call,current,apply,files,deps,root}=await setup(t,{real:true});
  const p=apply([shot('main',files[0],0,108,0)]);
  const levels=await call('audio.meter',{fromFrame:0,toFrame:96},'read');
  assert.ok(levels.response.result.readings.items.length>20);
  const info=(await call('audio.rhythm',{clipId:'main'},'read')).response.result;
  assert.equal(info.pauses.items.length,1);
  assert.ok(info.pauses.items[0].a>=25&&info.pauses.items[0].b<=54);
  await call('audio.rhythmEdit',{clipId:'main',method:'pauses'});
  assert.match(current().timeline.markers[0].label,/停顿/);
  const cut=await call('audio.rhythmEdit',{clipId:'main',method:'remove',indices:[0]},'plan');
  assert.ok(cut.response.result.proposal.endFrame<108);
  const angles=(await call('timeline.sync',{ids:files},'read')).response.result.angles;
  assert.equal(angles.length,2);
  const status=await call('library.status',{ids:files},'read');
  assert.ok(status.response.result.rows.every(r=>r.verified));
  const sample=(await call('picture.source',{clipId:'main',frame:20},'read')).images[0];
  assert.ok(sample.bytes.length>500);
  const track=await call('picture.track',{clipId:'main',frame:20,target:'focus',x:.3,y:.2,size:.17},'plan');
  assert.ok(track.response.result.points.length>=1);
  const frozen=await call('timeline.derive',{kind:'freeze',clipId:'main',frame:15,length:10});
  assert.ok(frozen.saved.timeline.clips.some(c=>c.id===frozen.response.result.clipId&&c.duration===10));
  const result=await call('export.start',{range:'range',fromFrame:8,toFrame:32,outputs:['h264','wav']});
  const {id}=result.response.result;
  assert.ok(id);await deps.exportsQueue.settled();
  const [done]=(await call('export.status',{id},'read')).response.result;
  assert.ok(!JSON.stringify(done).includes(root));assert.equal(done.status,'done');
  assert.equal(done.count,2);assert.equal(current().revision,p.revision+2);
});
test('the scene tool anchors to a visible shot, stages sound only on disk in preview and commits it atomically',async t=>{
  const style={id:'henry-hot-news',version:8};
  const {store,id,files,call,apply,current}=await setup(t,{real:true,style});
  const p=apply([shot('main',files[0],0,108,0)]);
  const spec={template:'action-result',clipId:'main',start:0,duration:100,actionFrame:45,text:'触水了',followup:'舱体浮在海面',soundEnabled:true};
  const old=await readdir(store.paths(id).assets);
  const draft=await call('motion.scene',spec,'preview',[51]);
  assert.ok(draft.images[0].bytes.length>500);
  assert.equal(current().revision,p.revision);assert.deepEqual(await readdir(store.paths(id).assets),old);
  const posted=await call('motion.scene',spec);
  assert.equal(posted.saved.revision,p.revision+1);
  const sound=posted.saved.timeline.clips.find(c=>c.role==='sfx');assert.equal(sound.start,44);
  assert.deepEqual(draft.response.result.proposal.added,posted.response.changes.added);
});
test('unshared or stale proposals cannot escape and manual review forbids edits',async t=>{
  const {files,call,apply,current}=await setup(t,{shareFrames:false});
  const p=apply([shot('first',files[0])]);
  const a={clipId:'first',preset:'film'};
  await assert.rejects(call('picture.grade',a,'preview',[5]),/帧分享/);
  await assert.rejects(call('picture.source',{clipId:'first',frame:3},'read'),/帧分享/);
  await assert.rejects(call('picture.grade',a,'apply',undefined,{manual:true}),/审稿/);
  await assert.rejects(call('picture.grade',a,'apply',undefined,{signal:AbortSignal.abort()}),{name:'AbortError'});
  assert.deepEqual(current(),p);
});

test('derived footage and edits have one revision and a blocked overlay leaves no orphan on disk',async t=>{
  const {call,current,files,apply,id,store}=await setup(t,{real:true});
  const overlay=shot('pinned',files[1],10,18,0);
  overlay.clip.layer=2;
  const p=apply([shot('main',files[0],0,108,0),overlay,{op:'lock',id:'pinned',locked:true}]);
  const shelf=async()=>(await readdir(store.paths(id).assets)).sort();
  const before=await shelf(),history=store.history(id);
  const freeze=()=>call('timeline.derive',{kind:'freeze',clipId:'main',frame:15,length:10});
  await assert.rejects(freeze(),/锁定/);
  assert.deepEqual(current(),p);
  assert.deepEqual(await shelf(),before);assert.deepEqual(store.history(id),history);
  const unlocked=apply([{op:'lock',id:'pinned',locked:false}]);
  const first=(await freeze()).saved;
  assert.equal(first.revision,unlocked.revision+1);
  const next=(await freeze()).saved;
  assert.equal(next.revision,first.revision+1);
  assert.equal(next.assets.length,p.assets.length+1);
  assert.equal((await shelf()).length,before.length+1);
});

test('director undo only replays contiguous changes from the current turn and leaves the user journal alone',async t=>{
  const {call,current,apply,files,store,id}=await setup(t);
  const start=apply([shot('main',files[0])]);
  const history=store.directorHistory(id);
  const use=(action,data,mode='apply')=>call(action,data,mode,undefined,{history});
  const step=direction=>use('timeline.step',{direction});
  const title=()=>use('motion.graphic',{id:'title',look:'tag',start:4,duration:10,text:'测试'});
  await assert.rejects(step('undo'),/本次创作/);
  assert.equal((await title()).response.history.canUndo,true);
  await use('timeline.edit',{commands:[{op:'move',id:'title',start:18}]});
  assert.equal((await step('undo')).response.history.canRedo,true);
  assert.equal(current().timeline.clips[1].start,4);
  await step('undo');
  assert.deepEqual(current().timeline,start.timeline);
  assert.equal(store.history(id).undoLabel,'添加片段');
  assert.equal(store.history(id).canRedo,false);
  await step('redo');await step('redo');
  assert.equal(current().timeline.clips[1].start,18);
  assert.equal((await use('timeline.history',{},'read')).response.result.canUndo,true);
  const locked=apply([{op:'lock',id:'title',locked:true}]);
  await assert.rejects(step('undo'),/本次创作/);
  assert.deepEqual(current(),locked);
  await use('timeline.edit',{commands:[{op:'move',id:'main',start:4}]});
  await step('undo');
  await assert.rejects(step('undo'),/本次创作/);
  assert.deepEqual(current().timeline,locked.timeline);
  assert.equal(store.history(id).undoLabel,'锁定片段');
});


test('the director can transcribe raw media and insert locally synthesized speech with its timing in one version',async t=>{
  const {call,current,apply,files,store,id,deps}=await setup(t,{real:true});
  const text='声音验证',start=15,ff=await requiredTool('ffmpeg');
  let renders=0,reads=0;
  deps.audio={synthesize:async(line,{output,mode,voice})=>{
    assert.equal(line,text);assert.equal(mode,'preset');assert.equal(voice,'dylan');renders++;
    execFileSync(ff,[...ffBase,'-f','lavfi','-i','sine=frequency=540:duration=1:sample_rate=48000','-c:a','pcm_s16le',output]);
    return {duration:1,model:'local-test',preset:'dylan'};
  },transcribe:async()=>{reads++;return [{start:0,end:1,text}];}};
  const p=apply([shot('main',files[0])]);
  await assert.rejects(call('audio.speak',{text,start}),/可合成/);
  const aligned=await call('audio.transcribe',{assetId:files[0]});
  assert.equal(aligned.response.result.rows,1);
  await call('audio.transcribe',{assetId:files[0]});
  assert.equal(reads,1);assert.equal(current().revision,p.revision);
  const base=store.configure(id,p.revision,{settings:{voiceSelection:'user',voiceMode:'preset',presetVoice:'dylan'}});
  await assert.rejects(call('audio.speak',{text,start,captionLaneId:'video'}),/轨道/);
  assert.deepEqual(current(),base);
  const out=await call('audio.speak',{text,start});
  assert.equal(out.response.revision,base.revision+1);
  const clip=current().timeline.clips.find(x=>x.track==='narration');
  assert.equal(clip.start,start);assert.equal(clip.duration,24);
  const cap=current().timeline.clips.find(x=>x.speechGroup===clip.id&&x.track==='caption');
  assert.equal(cap.text,text);assert.equal(cap.speechAssetId,clip.assetId);
  assert.equal(Object.keys(current().speechAlignments).length,1);
  await call('audio.speak',{text,start:48});
  assert.equal(renders,2);
  assert.equal(current().assets.length,base.assets.length+1);
});


test('changing the effective adjustment stack cannot bypass a video lock in plan, preview or commit',async t=>{
  const {call,current,apply,files}=await setup(t);
  const layer={id:'grade-a',laneId:'lane-a',mode:'grade',start:0,duration:40,pictureAdjust:{contrast:80}};
  apply([shot('locked',files[0]),shot('next',files[1],60)]);
  await call('picture.layer',layer);
  const base=apply([{op:'lock',id:'locked',locked:true}]);
  for(const mode of ['plan','preview','apply']){
    const args=[mode,mode==='preview'?[3]:undefined];
    await assert.rejects(call('picture.layer',{mode:'mosaic',start:5,duration:7},...args),/已锁定/);
    for(const change of [{op:'remove',id:layer.id},{op:'move',id:layer.id,start:61},
      {op:'update',id:layer.id,changes:{pictureAdjust:{contrast:20}}},{op:'lane-update',id:layer.laneId,changes:{hidden:true}}])
      await assert.rejects(call('timeline.edit',{commands:[change]},...args),/已锁定/);
  }
  assert.deepEqual(current(),base);
  await call('picture.layer',{mode:'mosaic',start:60,duration:5});
  assert.equal(current().revision,base.revision+1);
});


test('two new overlapping layers without explicit ids keep their preview order, handles and pixels on commit',async t=>{
  const {files,call,current,root}=await setup(t,{real:true});
  const request={commands:files.map(assetId=>add({assetId,track:'video',start:0,duration:24}))};
  const before=await call('timeline.edit',request,'preview',[0,16]);
  for(let index=0;index<4;index++){
    const check=await call('timeline.edit',request,'plan');
    assert.deepEqual(check.response.result.proposal,before.response.result.proposal);
  }
  const after=await call('timeline.edit',request);
  assert.deepEqual(after.response.changes,before.response.result.proposal);
  assert.deepEqual(current().timeline.clips.map(c=>c.assetId),files);
  for(const {frame,bytes} of before.images){
    const output=path.join(root,'check-'+frame+'.jpg');
    await renderProjectFrame(current(),{directory:root,output,frame});
    assert.ok((await readFile(output)).equals(bytes));
  }
});

test('unlocking the view of an overlapping lane or compound cannot replace a protected shot',async t=>{
  const {call,apply,files,current}=await setup(t);
  const above=shot('upper',files[1],0,40);above.clip.laneId='upper-lane';
  const other=shot('later',files[1],61,30);other.clip.laneId='upper-lane';
  const lane=changes=>({op:'lane-update',id:'upper-lane',changes});
  const group=changes=>({op:'group-update',id:'top',changes});
  const p=apply([{op:'lane-add',lane:{id:'upper-lane',role:'video',name:'上层'},index:0},
    shot('main',files[0]),above,other,{op:'group',group:{id:'top',name:'复合',kind:'compound',members:['upper','later']}},
    lane({hidden:true}),{op:'lock',id:'main',locked:true}]);
  await assert.rejects(call('timeline.edit',{commands:[lane({hidden:false})]}),/已锁定/);
  assert.deepEqual(current(),p);
  const fresh=apply([lane({hidden:false}),group({hidden:true})]);
  await assert.rejects(call('timeline.edit',{commands:[group({hidden:false})]}),/已锁定/);
  assert.deepEqual(current(),fresh);
});

test('an uncaptioned local voice can be revised without capturing, moving or rewriting a synchronous independent caption',async t=>{
  const {call,current,apply,store,id,deps}=await setup(t,{real:true});
  const ff=await requiredTool('ffmpeg');
  deps.audio={synthesize:async(text,{output})=>{
    const seconds=text.length;
    execFileSync(ff,[...ffBase,'-f','lavfi','-i','sine=frequency=510:duration='+seconds+':sample_rate=48000','-c:a','pcm_s16le',output]);
    return {duration:seconds,model:'local-test',preset:'dylan'};
  }};
  store.configure(id,current().revision,{settings:{voiceSelection:'user',voiceMode:'preset'}});
  const original=apply([add({id:'own',track:'caption',start:0,duration:24,text:'独立信息'})]).timeline.clips[0];
  const action=await call('audio.speak',{text:'一',start:0,captions:false});
  const target=action.response.result.clipId;
  await assert.rejects(reviseLine(deps,current(),'own','错误'),/独立旁白/);
  const before=current();
  await reviseLine(deps,before,target,'两个');
  const project=current();
  assert.equal(project.revision,before.revision+1);
  assert.equal(project.timeline.clips.find(c=>c.id===target).duration,48);
  assert.deepEqual(project.timeline.clips.filter(c=>c.track==='caption'),[original]);
});


test('the studio meter samples both the current composite and source plane using the same SDR scale as the inspector',async t=>{
  const {call,files,apply,store,id,current}=await setup(t,{real:true});
  const p=apply([shot('blue',files[1],0,70,0)]);
  const points=[{x:.5,y:.5}];
  for(const target of [{clipId:'blue'},{}]){
    const meter=(await call('picture.scope',{frame:22,points,...target},'read')).response.result;
    assert.equal(meter.view,target.clipId?'source':'timeline');
    assert.ok(meter.meanRGBY[2]>240&&meter.meanRGBY[1]<8);
    assert.match(meter.samples[0].hex,/^#0.0.f./);
    assert.equal(meter.paradeRGBY.length,12);
    for(const channel of [...meter.histogramRGB,meter.vectorDensity.flat()])assert.equal(channel.reduce((x,y)=>x+y),60000);
  }
  assert.deepEqual(current(),p);
  const plane=(await call('picture.source',{clipId:'blue',frame:22},'read')).images[0];
  assert.equal(plane.mime,'image/png');assert.equal(plane.bytes.subarray(1,4).toString(),'PNG');
  store.configure(id,p.revision,{settings:{shareFrames:false}});
  await assert.rejects(call('picture.scope',{frame:22},'read'),/分享/);
});

test('source observations require the actual inspected frame and never leak through a closed sharing switch',async t=>{
  const {id,store,files,current,call}=await setup(t,{real:true});
  const params={windows:[{assetId:files[0],fromFrame:11,count:9},{assetId:files[1],fromFrame:0,count:6,step:3}],detect:true};
  const comp=await call('footage.compare',params,'read');
  const [a,b]=comp.response.result.candidates;
  assert.deepEqual(a.frames,[11,12,13,14,15,16,17,18,19]);assert.equal(b.continuous,false);
  assert.equal(comp.images.length,2);assert.equal(comp.images[0].inspected[2].sourceFrame,13);
  if(process.platform==='darwin')assert.ok(Array.isArray(a.vision?.people),'expected native Vision person detector');
  const input={token:b.token,subject:'物体',angle:'正面',action:'测试颜色',actionFrame:4};
  await assert.rejects(call('footage.note',input),/实际查看/);
  await call('footage.note',{...input,actionFrame:6});
  const found=await call('footage.index',{query:'测试颜色'},'read');
  assert.equal(found.response.result.observations[0].seconds,.25);
  store.configure(id,current().revision,{settings:{shareFrames:false}});
  await assert.rejects(call('footage.compare',params,'read'),/分享/);
  await assert.rejects(call('footage.index',{},'read'),/分享/);
});


test('targeted revision splits only its window and exposes matched continuous frames, clocks and mix',async t=>{
  const {call,files,current,apply}=await setup(t,{real:true});
  apply([shot('main',files[0]),add({id:'cap',track:'caption',start:0,duration:60,text:'保留字幕'})]);
  const before=current();
  const patch={fromFrame:15,toFrame:36,edits:[{clipId:'main',changes:{pictureAdjust:{brightness:-54}}}]};
  const proposed=await call('timeline.patch',patch,'preview',[20]);
  assert.equal(proposed.images.length,2);
  assert.ok(proposed.response.result.comparison.frames[0].changedFraction>.3);
  assert.equal(current().revision,before.revision);
  const result=await call('timeline.patch',patch);
  assert.equal(result.saved.revision,before.revision+1);
  assert.equal(result.response.result.localReview.status,'checked');
  assert.equal(result.response.result.localReview.frame,25);
  assert.ok(result.response.result.localReview.picture.metrics.changedFraction>.25);
  assert.equal(result.images.length,2);
  assert.equal(result.images[0].inspected,undefined);
  assert.ok(result.images[1].inspected.every(k=>k.revision===result.saved.revision));
  const pictures=current().timeline.clips.filter(c=>c.track==='video').sort((a,b)=>a.start-b.start);
  assert.deepEqual(pictures.map(c=>[c.start,c.duration,c.sourceIn,c.pictureAdjust?.brightness]),
    [[0,15,24,undefined],[15,21,39,-54],[36,24,60,undefined]]);
  assert.deepEqual(current().timeline.clips.find(c=>c.id==='cap'),before.timeline.clips.find(c=>c.id==='cap'));
  const compared=await call('review.compare',{mode:'both',frame:20,count:6,revision:before.revision},'read');
  assert.equal(compared.images.length,2);
  const {picture,sound}=compared.response.result;
  assert.ok(picture.metrics.meanRgbDelta>10);
  assert.deepEqual(picture.strips[1].frames,[17,18,19,20,21,22]);
  assert.ok(Math.abs(sound.before.master.lufs-sound.after.master.lufs)<.5);
  const strip=await call('review.strip',{centers:[15],count:8},'read');
  assert.equal(strip.images[0].inspected.length,8);
  const clock=strip.response.result.strips[0].clock;
  assert.equal(clock[4].frame,15);
  assert.ok(clock[4].layers.some(k=>k.assetId===files[0]&&k.sourceSeconds===39/24));
  await assert.rejects(call('timeline.patch',{...patch,edits:[{clipId:'cap',changes:{duration:3}}]}),/局部/);
});

test('terminal inspection plates preserve the signed still and show the numbered cut neighbourhood',async t=>{
  const {root,files,current}=await setup(t,{real:true});
  const file=current().assets.find(a=>a.id===files[0]).path;
  const anchor=path.join(root,'hero.jpg');
  await media.frameAt(file,.5,anchor,{maxWidth:640});
  const bytes=await readFile(anchor);
  const plate=await media.inspectionPlate(file,anchor,42,168,profile,root);
  assert.deepEqual(plate.frames,[38,39,40,41,42,43,44,45]);
  assert.ok(plate.bytes.length>bytes.length);
  assert.ok(bytes.equals(await readFile(anchor)));
});

test('a local patch compares only the shared channels and never relabels old audio as a human verdict',async t=>{
  const {call,files,apply}=await setup(t,{real:true,shareFrames:false});
  apply([shot('main',files[0]),add({id:'voice',track:'narration',assetId:files[0],start:0,duration:60})]);
  const video=await call('timeline.patch',{fromFrame:0,toFrame:60,edits:[{clipId:'main',changes:{pictureAdjust:{brightness:-10}}}]});
  assert.equal(video.response.result.localReview.status,'private');assert.equal(video.images.length,0);
  const mix=await call('timeline.patch',{fromFrame:0,toFrame:60,edits:[{clipId:'voice',changes:{gain:.022}}]});
  const compare=mix.response.result.localReview;
  assert.equal(compare.status,'checked');
  assert.equal(compare.mode,'sound');assert.equal(mix.images.length,0);
  assert.notEqual(compare.sound.before.sha256,compare.sound.after.sha256);
  assert.equal(compare.sound.after.subjective,'unverified');
});

test('leading audio never shifts the actual action between single frames, Codex strips and a delivered title',async t=>{
  const {readVisualFrame}=await import('../src/director-visual.mjs');
  const {root,id,store,deps,current,call,apply}=await setup(t,{real:true});
  const ff=await requiredTool('ffmpeg'),input=path.join(root,'delayed-picture.mov');
  execFileSync(ff,[...ffBase,'-itsoffset','0.5','-f','lavfi','-i',
    "color=black:s=320x180:r=24:d=3,drawbox=c=white:t=fill:enable='gte(n,12)'",
    '-f','lavfi','-i','sine=f=482:r=48000:d=3.5','-map','0:v:0','-map','1:a:0',
    '-c:v','libx264','-pix_fmt','yuv420p','-c:a','pcm_s16le',input]);
  const a=await store.addAsset(id,input);
  assert.equal(a.videoStart,.5);
  assert.equal(a.audioStart,-.5);
  apply([shot('shot',a.id,0,30,4),add({id:'title',track:'graphic',start:0,duration:6,text:'亮起'})]);
  const pixel=(bytes,x,y)=>execFileSync(ff,[...ffBase,'-i','pipe:0','-vf','crop=4:4:'+x+':'+y+',format=gray',
    '-frames:v','1','-f','rawvideo','pipe:1'],{input:bytes})[0];
  const single=await readVisualFrame(deps,current(),{source:'asset',id:a.id,seconds:.5});
  assert.equal(single.frame.seconds,.5);
  assert.ok(pixel(Buffer.from(single.url.split(',')[1],'base64'),60,60)>205);
  const seen=await call('footage.compare',{windows:[{assetId:a.id,fromFrame:11,count:3}]},'read');
  assert.ok(pixel(seen.images[0].bytes,100,90)<40);
  assert.ok(pixel(seen.images[0].bytes,438,90)>205);
  const {token}=seen.response.result.candidates[0];
  const note={subject:'灯',action:'亮起',angle:'正面',actionFrame:12,token};
  await call('footage.note',note);
  const move={clipId:'shot',token,targets:[{id:'title'}]};
  await call('motion.align',move);
  assert.equal(current().timeline.clips.find(c=>c.id==='title').start,8);
  const output=path.join(root,'actual.mp4');
  await renderProject(current(),{directory:root,output});
  const sync=execFileSync(ff,[...ffBase,'-i',output,'-vf','crop=4:4:24:24,format=gray','-an','-f','rawvideo','-']);
  assert.ok(sync[7*16]<40&&sync[8*16]>205);
  // A registered receipt alone cannot excuse changed source bytes.
  await writeFile(a.path,'replaced');
  await assert.rejects(call('footage.note',note),/指纹/);
  await assert.rejects(call('motion.align',move),/指纹/);
  await assert.rejects(call('footage.index',{scan:true,assetId:a.id},'read'),/指纹/);
});
