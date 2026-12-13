import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {createStore} from '../src/project.mjs';
import {componentClip,motionCatalog} from '../src/motion-components.mjs';
import {libraryUser,librarySearch,libraryPlan,validateKit} from '../src/creative-bank.mjs';
import {creativeOperation} from '../src/creative-service.mjs';
import {digest,contextProfile} from '../src/kit-style.mjs';
import {studioAction} from '../src/studio-actions.mjs';
import {requiredTool,ffBase} from '../src/media-runtime.mjs';
import {probeMedia} from '../src/media.mjs';

const profile={fps:30,width:320,height:180};
const add=clip=>({op:'add',clip});
const title={id:'title',track:'graphic',text:'机制',start:8,duration:32,style:{color:'#ffaa00',fontSize:20},
  geometry:{x:.45,y:.25},keyframes:[{frame:0,x:.2,opacity:.2},{frame:10,x:.45,opacity:1}]};
const box={id:'box',track:'graphic',shape:'outline',text:'',parentId:'title',start:12,duration:12,
  geometry:{x:.6,y:.33,width:.45,height:.23},style:{color:'#ffaaaa',strokeWidth:2}};
const caption={id:'caption',track:'caption',text:'开始抓取',start:0,duration:36,style:{color:'#00ccff',typeMode:'reveal',typeFrames:8}};
const mix={voice:{gainDb:3,bass:1},music:{gainDb:-5,solo:true,automation:[{frame:0,value:-4}]}};
async function setup(t,real){
  const root=await mkdtemp(path.join(os.tmpdir(),'studio-kits-'));
  const store=createStore(root,{probeMedia:real?probeMedia:async()=>({kind:'video',duration:10,width:320,height:180,hasAudio:true})});
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
  const create=(settings={},options={})=>store.create({mode:'script',profile,settings:{shareFrames:true,...settings},...options});
  const user=(p,a)=>libraryUser(store,p,a);
  const call=(p,action,data,mode='apply',frames)=>studioAction({store},p,{baseRevision:p.revision,
    action:'library.'+action,mode,paramsJson:JSON.stringify(data),frames});
  const operate=(p,request)=>creativeOperation(store,p,{baseRevision:p.revision,...request});
  const source=async(p,name,extra={})=>{
    const file=path.join(root,name);
    if(real)execFileSync(await requiredTool('ffmpeg'),[...ffBase,'-f','lavfi','-i','testsrc2=s=320x180:r=30:d=3','-c:v','libx264',file]);
    else await writeFile(file,name);
    return store.addAsset(p.id,file,extra);
  };
  return {store,create,user,call,source,operate};
}

test('drafts are local, published template versions expand with precise cue, retimed editable keys and parent links',async t=>{
  const {store,create,user,call}=await setup(t);
  let p=create();
  p=store.apply(p.id,p.revision,[add(title),add(box)]);
  const target=create({}, {profile:{...profile,fps:60}});
  const {response:{result:{ref}}}=await call(p,'propose',{name:'标注',kind:'template',ids:['title','box'],cue:6});
  assert.equal(librarySearch(store,target).total,0);
  assert.equal(librarySearch(store,p).items[0].draft,true);
  await assert.rejects(()=>call(target,'apply',{ref,start:0}),/没有这个/);
  user(p,{part:'publish',ref});
  const {response:{result:{card}}}=await call(target,'search',{ref},'read');
  assert.equal(card.slots[0].name,'0.text');assert.equal(card.slots[1].type,'color');
  const data={ref,values:{'0.text':'接触','1.color':'#c0c0c0'},actionFrame:30};
  const plan=await call(target,'apply',data,'plan');
  assert.equal(plan.response.result.start,18);assert.equal(plan.response.result.duration,64);
  const {saved}=await call(target,'apply',data);
  const [main,child]=saved.timeline.clips;
  assert.equal(main.text,'接触');assert.equal(main.keyframes[1].frame,20);
  assert.equal(child.parentId,main.id);assert.equal(child.start,26);assert.equal(child.style.color,'#c0c0c0');
  assert.deepEqual(saved.timeline.groups[0].members,[main.id,child.id]);
  assert.deepEqual(plan.response.result.ids,saved.timeline.groups[0].members);
  assert.deepEqual(main.kitStamp,ref);
  await assert.rejects(()=>call(p,'propose',{kind:'template',ids:['title'],name:'改写',previous:ref}),/同类/);
  const spec=user(p,{part:'list',ref}).spec;
  spec.layers[0].text='二版';
  const {item:next}=user(p,{part:'save',previous:ref,kind:'template',spec,name:ref.name});
  assert.equal(next.version,2);
  assert.throws(()=>user(p,{part:'save',previous:ref,kind:'template',spec,name:ref.name}),/新版本/);
  assert.equal(user(p,{part:'list'}).total,1);
  assert.equal(user(p,{part:'list',history:true}).total,2);
  assert.equal(libraryPlan(store,p,{ref,start:80}).ops[0].clip.text,'机制');
  user(p,{part:'archive',ref});
  assert.throws(()=>libraryPlan(store,p,{ref,start:80}),/没有这个/);
  assert.equal(store.get(saved.id).timeline.clips[0].text,'接触');
  user(p,{part:'archive',ref,restore:true});
  assert.equal(user(p,{part:'list',ref}).spec.layers[0].text,'机制');
  assert.throws(()=>libraryPlan(store,p,{ref,actionFrame:1}),/前置/);
  assert.throws(()=>libraryPlan(store,p,{ref:{...ref,sha256:'0'.repeat(64)},start:0}),/新版本/);
  assert.throws(()=>libraryPlan(store,p,{ref,start:0,values:{'0.html':'bad'}}),/没有这个/);
});

test('all installed JSX clips round-trip as parameterized templates; arbitrary executable or malformed manifests fail closed',async t=>{
  const {store,create,user}=await setup(t);
  let p=create();
  for(const m of motionCatalog){
    const clip=componentClip({id:'unit-'+m.id,componentId:m.id,start:0,duration:Math.max(360,m.referenceDuration)},profile);
    p=store.apply(p.id,p.revision,[add(clip)]);
    const {item:ref}=user(p,{part:'save',name:m.name,kind:'template',ids:[clip.id]});
    const {card}=user(p,{part:'list',ref});
    assert.deepEqual(card.slots.map(v=>v.name),m.fields.map(v=>'0.props.'+v.key));
    const {ops}=libraryPlan(store,p,{ref,start:12,values:Object.fromEntries(card.slots.map(v=>[v.name,v.value]))});
    assert.equal(ops[0].clip.motion.componentId,m.id);
  }
  const ref=user(p,{part:'list'}).items[0];
  const pack=user(p,{part:'export',ref});
  assert.equal(user(p,{part:'import',pack}).item.id,ref.id);
  const changed=structuredClone(pack);changed.item.spec.duration+=1;
  assert.throws(()=>user(p,{part:'import',pack:changed}),/指纹/);
  changed.item.sha256=digest(changed.item.spec);
  assert.notEqual(user(p,{part:'import',pack:changed}).item.id,ref.id);
  for(const patch of [{script:'alert(1)'},{assetId:'hidden'},{motion:{componentId:'external',props:{}}},
    {text:'file:///Users/private-user/mov'},JSON.parse('{"__proto__":{"s":true}}')]){
    const item=structuredClone(pack.item);
    Object.assign(item.spec.layers[0],patch);
    if(Object.hasOwn(patch,'__proto__'))Object.defineProperty(item.spec.layers[0],'__proto__',{value:{},enumerable:true});
    item.sha256=digest(item.spec);
    assert.throws(()=>validateKit(item));
  }
});


test('personal defaults use a reviewed edit and a specific style release only. Another project, fork or import cannot change this one',async t=>{
  const {store,create,user,call}=await setup(t);
  let p=create();const original=p;
  p=store.apply(p.id,p.revision,[add(caption),{op:'master',changes:{buses:mix}}]);
  assert.equal(p.creativeProfile,undefined);
  const changes=user(p,{part:'changes'});
  assert.deepEqual(changes.example.dimensions,['新增图层','混音']);
  const rules={proof:'以真实接触帧为准',pace:'留两帧反应'};
  const request={kind:'style',name:'动作',rules,captionId:'caption',mix:true,fromRevision:1};
  const {item:ref}=user(p,{...request,part:'save'});
  assert.ok(!create().creativeProfile);
  const spec=user(p,{part:'list',ref}).spec;
  assert.deepEqual(spec.buses,{voice:{bass:1,gainDb:3},music:{gainDb:-5}});
  assert.deepEqual(spec.example,changes.example);
  assert.ok(!JSON.stringify(spec).includes(caption.text));assert.ok(!JSON.stringify(spec).includes(p.id));
  user(p,{part:'default',ref});
  const fresh=create();
  assert.deepEqual(fresh.creativeProfile.spec.rules,rules);
  assert.deepEqual(fresh.timeline.master.buses,spec.buses);
  const withCaption=store.apply(fresh.id,fresh.revision,[add({...caption,style:undefined,text:'新文案'})]);
  assert.deepEqual(withCaption.timeline.clips[0].style,caption.style);
  assert.ok(!store.get(original.id).creativeProfile);
  const tech=create({},{style:{id:'henry-technical-explainer'}});
  assert.ok(!tech.creativeProfile);
  assert.throws(()=>user(tech,{part:'style',ref}),/绑定/);
  const chosen=user(p,{part:'style',ref});
  assert.deepEqual(chosen.timeline,p.timeline);
  assert.equal(chosen.creativeProfile.version,1);
  const second=user(chosen,{part:'save',...request,rules:{sound:'保留现场声'},previous:ref}).item;
  assert.equal(second.version,2);
  assert.equal(create().creativeProfile.version,1);
  user(chosen,{part:'default',ref:second});
  const newProject=create();
  assert.equal(newProject.creativeProfile.version,2);
  for(const history of [false,true]){
    assert.deepEqual(librarySearch(store,chosen,{kind:'style',history}).items.map(x=>x.version),[1]);
    assert.deepEqual(librarySearch(store,newProject,{kind:'style',history}).items.map(x=>x.version),[2]);
  }
  assert.throws(()=>librarySearch(store,chosen,{ref:second}),/没有这个/);
  assert.throws(()=>librarySearch(store,newProject,{ref}),/没有这个/);
  assert.deepEqual(librarySearch(store,chosen,{ref}).card.rules,rules);
  user(chosen,{part:'archive',ref:second});
  assert.equal(create().creativeProfile,undefined);
  const copied=await store.fork(chosen.id,{title:'副本',requestId:'kit-test-fork-000001',revision:chosen.revision});
  assert.deepEqual(copied.creativeProfile,chosen.creativeProfile);
  const snapshot=store.snapshot(chosen),reopened=await store.importSnapshot(snapshot);
  assert.deepEqual(reopened.creativeProfile,chosen.creativeProfile);
  assert.equal(contextProfile(reopened).private,true);
  assert.equal((await call(reopened,'search',{},'read')).response.result.total,0);
  const swapped=store.configure(chosen.id,chosen.revision,{style:tech.style});
  assert.equal(swapped.creativeProfile,undefined);
  assert.throws(()=>store.setMeta(fresh.id,{creativeProfile:{}}));
  await assert.rejects(()=>call(withCaption,'propose',{name:'不能自动授权',kind:'style',ids:['caption']}),/草稿/);
});

test('asset sets deduplicate by digest, carry bins and attribution, and never rebroadcast credentials or reference recordings',async t=>{
  const {store,create,user,source,call}=await setup(t);
  let p=create();
  const movie=await source(p,'movie.mov',{credit:'授权机构',url:'https://example.org/a?token=secret&id=123#q',license:'original'});
  const voice=await source(p,'private.mov',{role:'voice-reference'});
  p=store.get(p.id);
  const item={id:movie.id,folder:'验证',tags:['实验','实拍'],favorite:true};
  p=store.apply(p.id,p.revision,[{op:'catalog',items:[item]}]);
  assert.throws(()=>user(p,{part:'save',kind:'media',name:'禁止',ids:[voice.id]}),/参考/);
  const {item:ref}=user(p,{part:'save',kind:'media',name:'实验',ids:[movie.id]});
  const pack=user(p,{part:'export',ref});
  assert.ok(!JSON.stringify(pack).includes(p.id)&&!JSON.stringify(pack).includes('secret')&&!JSON.stringify(pack).includes('/Users'));
  assert.equal(pack.item.spec.items[0].url,'https://example.org/a?id=123');
  const restricted=create({sourceScope:'project'});
  assert.equal(librarySearch(store,restricted).total,0);
  await assert.rejects(()=>call(restricted,'reuse',{ref}),/没有这个/);
  const target=create();
  assert.equal(librarySearch(store,target,{query:'实拍 实验'}).total,1);
  const {saved}=await call(target,'reuse',{ref});
  assert.deepEqual(saved.timeline.catalog[0],{...item,id:saved.assets[0].id,favorite:false});
  assert.equal(saved.assets[0].source.credit,'授权机构');
  assert.equal(saved.assets[0].source.license,'original');
  assert.equal(saved.assets[0].sha256,movie.sha256);
  assert.equal(saved.assets.length,1);
  assert.equal((await call(saved,'reuse',{ref})).response.changed,false);
  const other=await setup(t),empty=other.create();
  other.user(empty,{part:'import',pack});
  await assert.rejects(()=>other.call(empty,'reuse',{ref}),/尚未关联/);
  assert.throws(()=>other.user(empty,{part:'bind',ref}),/缺少对应/);
  await other.source(empty,'movie.mov');
  other.user(other.store.get(empty.id),{part:'bind',ref});
  assert.equal((await other.call(other.create(),'reuse',{ref})).saved.assets[0].sha256,movie.sha256);
  await writeFile(movie.path,'corrupted');
  await assert.rejects(()=>call(create(),'reuse',{ref}),/指纹/);
  assert.equal((await readFile(saved.assets[0].path)).toString(),'movie.mov');
});

test('video, sound and caption presets retime separately, preserve other channels, enforce locks and undo cleanly',async t=>{
  const {store,create,user,source,call,operate}=await setup(t);
  let p=create();
  const a=await source(p,'plate.mov');
  const item={id:'picture',track:'video',assetId:a.id,start:0,duration:40,
    pictureEffects:[{type:'camera-shake',offsetFrames:8,duration:12}],
    mask:{shape:'rectangle',x:.5,y:.4,width:.5,height:.4,feather:0},
    envelope:{opacity:[{frame:0,value:50},{frame:8,value:100}],volume:[{frame:0,value:-3},{frame:30,value:-8}]},
    audioAdjust:{bass:3,fadeIn:.15},gain:.9};
  const dest={id:'target',track:'video',assetId:a.id,start:48,duration:20,envelope:{volume:[{frame:0,value:4}]}};
  p=store.apply(p.id,store.get(p.id).revision,[add(item),add(dest),add(caption)]);
  function effect(channel,id='picture'){return user(p,{part:'save',kind:'effect',channel,name:channel,ids:[id]}).item;}
  const video=effect('video'),audio=effect('sound'),type=effect('text','caption');
  const select=p=>p.timeline.clips.find(c=>c.id==='target');
  const after=(await call(p,'apply',{ref:video,clipId:'target'})).saved;
  assert.deepEqual(select(after).mask,item.mask);
  assert.equal(select(after).pictureEffects[0].offsetFrames,4);
  assert.equal(select(after).pictureEffects[0].duration,6);
  assert.equal(select(after).envelope.opacity[1].frame,4);
  assert.deepEqual(select(after).envelope.volume,dest.envelope.volume);
  const {project:both}=await operate(after,{part:'apply',ref:audio,clipId:'target'});
  assert.equal(select(both).envelope.volume[1].frame,15);
  assert.deepEqual(select(both).envelope.opacity,select(after).envelope.opacity);
  const undone=store.undo(p.id,both.revision);assert.deepEqual(select(undone),select(after));
  const locked=store.apply(p.id,undone.revision,[{op:'lock',id:'target',locked:true}]);
  await assert.rejects(()=>call(locked,'apply',{ref:video,clipId:'target'}),/锁定/);
  const text=(await call(locked,'apply',{ref:type,clipId:'caption'})).saved;
  assert.deepEqual(text.timeline.clips.find(c=>c.id==='caption').kitStamp,type);
});

test('visual builder and agent use the actual compositor without publishing trial frames or edits',async t=>{
  const {store,create,user,operate,source,call}=await setup(t,true);
  let p=create();const a=await source(p,'real.mp4');p=store.get(p.id);
  p=store.apply(p.id,p.revision,[add({id:'real',assetId:a.id,start:0,duration:90,track:'video'}),add(title),add(box)]);
  const {spec}=user(p,{part:'capture',kind:'template',ids:['title','box'],cue:6});
  const request={part:'preview',kind:'template',spec,frame:56,actionFrame:54};
  const {jpeg}=await operate(p,request);
  assert.ok(jpeg.length>500);assert.equal(jpeg.readUInt16BE(),0xffd8);
  const {item:ref}=user(p,{part:'save',kind:'template',name:'带图文',spec});
  const preview=await call(p,'apply',{ref,actionFrame:54},'preview',[56]);
  assert.deepEqual(preview.images[0].bytes,jpeg);
  assert.equal(store.get(p.id).revision,p.revision);
  const {project}=await operate(p,{part:'apply',ref,actionFrame:54});
  assert.equal(project.revision,p.revision+1);
  await assert.rejects(()=>operate(p,request),/版本/);
});

test('suggestions describe relative edits without learning a global move, raw text, or any unapproved default',async t=>{
  const {store,create,user,source}=await setup(t);
  const initial=create(),a=await source(initial,'proof.mov');
  const video={id:'proof',track:'video',start:0,duration:96,assetId:a.id};
  const p=store.apply(initial.id,store.get(initial.id).revision,[add(video),add(title),add(caption)]);
  const move=(id,start,changes)=>({op:'update',id,changes:{start,...changes}});
  const global=store.apply(p.id,p.revision,[move('proof',20),move('title',28),move('caption',20)]);
  assert.deepEqual(user(global,{part:'changes'}).suggestions,[]);
  const changed=store.apply(p.id,global.revision,[
    move('title',34),move('proof',20,{duration:90}),{op:'master',changes:{buses:{music:{gainDb:-6}}}}
  ]);
  const {suggestions}=user(changed,{part:'changes'});
  assert.deepEqual(suggestions.map(x=>x.key),['motion','pace','sound']);
  assert.match(suggestions[0].text,/延后约 0.2 秒/);
  assert.match(suggestions[2].text,/-6 dB/);
  assert.ok(!JSON.stringify(suggestions).includes(title.text));
  assert.equal(create().creativeProfile,undefined);
  assert.equal(librarySearch(store,changed).total,0);
  const mix=store.apply(p.id,changed.revision,[{op:'master',changes:{buses:{music:{gainDb:-3}}}}]);
  const comparison=user(mix,{part:'changes'});
  assert.equal(comparison.count,0);
  assert.ok(comparison.last>comparison.first);
  assert.deepEqual(comparison.example.dimensions,['混音']);
});
