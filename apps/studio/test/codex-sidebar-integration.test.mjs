// Uses the actual bundled App Server with a Responses fixture bound to loopback.
// Pass the copy of codex to test; no personal model endpoints, accounts or chats are used.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {CodexClient} from '../src/codex.mjs';

const binary=process.env.VIDEO_STUDIO_TEST_CODEX;
const optional={skip:binary?false:'set VIDEO_STUDIO_TEST_CODEX to the bundled Codex executable',timeout:90_000};
const hash=async file=>createHash('sha256').update(await readFile(file)).digest('hex');

function offlineLaunch(binary,desktopOrigin=false){
  return (args,cwd,env)=>{
    const unreachable='http://127.0.0.1:1';
    env={...env,NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost'};
    for(const name of ['HTTPS_PROXY','HTTP_PROXY','ALL_PROXY','https_proxy','http_proxy','all_proxy'])env[name]=unreachable;
    for(const name of ['OPENAI_API_KEY','CODEX_API_KEY','OPENAI_BASE_URL','OPENAI_ORG_ID','OPENAI_PROJECT_ID'])delete env[name];
    if(desktopOrigin)env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE='Codex Desktop';
    return spawn(binary,args,{cwd,env,stdio:['pipe','pipe','pipe']});
  };
}

async function endpoint(t,inspect,script=[]) {
  let calls=0;
  const server=http.createServer(async(req,res)=>{
    const chunks=[];
    for await(const part of req)if(inspect)chunks.push(part);
    if(req.method!=='POST'||req.url!=='/v1/responses'){res.writeHead(404).end();return;}
    calls++;
    if(inspect){
      const body=JSON.parse(Buffer.concat(chunks));
      inspect(body.tools||[],body.input||[]);
    }
    const next=script[calls-1];
    const item=next?{type:'function_call',id:'fc_'+calls,call_id:'call_'+calls,name:next[0],arguments:JSON.stringify(next[1]),status:'completed'}:{type:'message',id:'msg_'+calls,role:'assistant',status:'completed',content:[{type:'output_text',text:'offline fixture',annotations:[]}]};
    const response={id:'resp_'+calls,object:'response',created_at:1,model:'gpt-5.4',status:'completed',output:[item],usage:{input_tokens:2,output_tokens:2,total_tokens:4}};
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});
    const send=(type,data)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...data})+'\n\n');
    send('response.created',{response:{...response,status:'in_progress',output:[]}});
    if(next){
      send('response.output_item.added',{output_index:0,item:{...item,status:'in_progress',arguments:''}});
      send('response.function_call_arguments.delta',{item_id:item.id,output_index:0,delta:item.arguments});
      send('response.function_call_arguments.done',{item_id:item.id,output_index:0,arguments:item.arguments});
    }else{
      send('response.output_item.added',{output_index:0,item:{...item,status:'in_progress',content:[]}});
      send('response.output_text.delta',{item_id:item.id,output_index:0,content_index:0,delta:'offline fixture'});
    }
    send('response.output_item.done',{output_index:0,item});
    send('response.completed',{response});
    res.end();
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  return {url:'http://127.0.0.1:'+server.address().port+'/v1',calls:()=>calls};
}

test('installed App Server keeps first-cut, review, restart and continued legacy turns out of the desktop thread list',optional,async t=>{
  const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'studio-offline-accounts-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const desk=path.join(dir,'desktop'),studio=path.join(dir,'studio'),empty=path.join(dir,'empty');
  const origin=await endpoint(t);
  const config='model="gpt-5.4"\nmodel_provider="test"\n[model_providers.test]\nname="offline"\nbase_url="'+origin.url+'"\nwire_api="responses"\nsupports_websockets=false\n';
  for(const folder of [desk,studio]){await mkdir(folder,{mode:0o700});await writeFile(path.join(folder,'config.toml'),config);}
  await writeFile(path.join(desk,'auth.json'),JSON.stringify({OPENAI_API_KEY:'synthetic-offline-test-identity'}),{mode:0o600});
  const clients=[];
  const make=(shared,folder,cwd,old=false)=>{
    const client=new CodexClient({home:folder,desktopHome:shared,directory:cwd,launch:offlineLaunch(binary,old)});
    clients.push(client);return client;
  };
  t.after(()=>{for(const c of clients)c.close();});
  const message=async(c,id)=>{
    let turnId;
    assert.equal(await c.runTurn({threadId:id,prompt:'Synthetic sidebar integration test.',tool:()=>assert.fail('no tools'),onStart:t=>{turnId=t;},signal:AbortSignal.timeout(10000)}),'offline fixture');
    assert.ok(turnId);
    return turnId;
  };
  const create=async(c)=>{
    const id=await c.thread(null,[],'Respond once in the local test.',{model:'gpt-5.4'});
    const turn=await message(c,id);
    const {thread}=await c.request('thread/read',{threadId:id,includeTurns:false});
    return {id,turn,thread};
  };
  const list=async c=>(await c.request('thread/list',{limit:100})).data.map(r=>r.id);
  const old=make(empty,desk,undefined,true), legacy=await create(old);old.close();
  assert.equal(legacy.thread.originator,'Codex Desktop');
  const desktopCwd=path.join(dir,'manual-project');
  const normal=make(empty,desk,desktopCwd,true), user=await create(normal);normal.close();
  const before=await hash(legacy.thread.path), userBefore=await hash(user.thread.path);
  const c=make(desk,studio), a=await create(c), b=await create(c);
  assert.equal(a.thread.originator,'video_studio');
  assert.notEqual(a.id,b.id);assert.equal(c.profile.accountSource,'desktop-file');
  c.close();
  const reopened=make(desk,studio);
  for(const {id,turn} of [a,b]){
    assert.equal(await reopened.thread(id,[],'Resume the isolated test.',{}),id);
    assert.equal((await reopened.findTurn(id,turn)).turn.status,'completed');
    assert.ok((await list(reopened)).includes(id));
  }
  const desktop=make(empty,desk,desktopCwd);
  await desktop.connect();
  const visible=await list(desktop);
  assert.ok(visible.includes(legacy.id)&&visible.includes(user.id));
  for(const {id} of [a,b]){
    assert.ok(!visible.includes(id));
    await assert.rejects(desktop.request('thread/read',{threadId:id,includeTurns:false}),/not loaded|no rollout|not found/);
  }
  const noCharge=origin.calls();
  await assert.rejects(reopened.thread(user.id,[],'',{}, {allowLegacy:true}),/工作台身份/);
  await assert.rejects(reopened.thread(legacy.id,[],'',{}, {allowLegacy:true,legacyTurnId:randomUUID()}),/核对旧任务/);
  await assert.rejects(reopened.thread(randomUUID(),[],'',{}, {allowLegacy:true}),/not loaded|no rollout|not found/);
  assert.equal(origin.calls(),noCharge);
  assert.equal(await reopened.thread(legacy.id,[],'Continue registered project.',{}, {allowLegacy:true,legacyTurnId:legacy.turn}),legacy.id);
  assert.equal((await reopened.findTurn(legacy.id,legacy.turn)).turn.status,'completed');
  const signed=await reopened.request('thread/read',{threadId:legacy.id,includeTurns:false});
  assert.ok((await realpath(signed.thread.path)).startsWith(studio+path.sep));
  const localTurn=await message(reopened,legacy.id);
  assert.equal((await reopened.findTurn(legacy.id,localTurn)).turn.status,'completed');
  assert.equal((await desktop.findTurn(legacy.id,localTurn)).turn,null);
  assert.equal(await hash(legacy.thread.path),before);
  assert.equal(await hash(user.thread.path),userBefore);
  assert.ok((await list(desktop)).includes(legacy.id));
  assert.equal(origin.calls(),5);
});

test('official account/read shares the signed-in file identity and the connect button cannot replace the desktop login',optional,async t=>{
  const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'studio-test-offline-auth-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const desk=path.join(dir,'desktop'), auth=path.join(desk,'auth.json');
  await mkdir(desk,{mode:0o700});await writeFile(auth,JSON.stringify({OPENAI_API_KEY:'synthetic-file-only-no-inference'}),{mode:0o600});
  const before=await hash(auth), c=new CodexClient({home:path.join(dir,'studio'),desktopHome:desk,launch:offlineLaunch(binary)});
  t.after(()=>c.close());
  assert.deepEqual(await c.account(),{available:true,connected:true,accountType:'apiKey',accountSource:'desktop-file'});
  const status=await c.login();assert.equal(status.connected,true);assert.equal(status.authUrl,undefined);
  assert.equal(await hash(auth),before);
  const {data}=await c.request('thread/list',{limit:10});assert.ok(!data.length);
});

test('bundled App Server offers live web search only to a sourcing editor and clears it between projects',optional,async t=>{
  const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'studio-web-scope-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const desk=path.join(dir,'desktop'),studio=path.join(dir,'studio'),runs=[];
  const origin=await endpoint(t,tools=>runs.push(tools.map(x=>[x.type,x.external_web_access])));
  const config='model="gpt-5.4"\nmodel_provider="test"\n[model_providers.test]\nname="offline"\nbase_url="'+origin.url+'"\nwire_api="responses"\nsupports_websockets=false\n';
  for(const folder of [desk,studio]){await mkdir(folder,{mode:0o700});await writeFile(path.join(folder,'config.toml'),config);}
  await writeFile(path.join(desk,'auth.json'),JSON.stringify({OPENAI_API_KEY:'synthetic-offline-test-identity'}),{mode:0o600});
  const c=new CodexClient({home:studio,desktopHome:desk,launch:offlineLaunch(binary)});
  t.after(()=>c.close());
  for(const [sourceScope,publicSearch] of [['search',true],['project',true],['search',false]]){
    const id=await c.thread(null,[],'Respond once in the local test.',{model:'gpt-5.4',sourceScope},{publicSearch});
    assert.equal(await c.runTurn({threadId:id,prompt:'Synthetic scope test.',tool:()=>assert.fail('no tools'),signal:AbortSignal.timeout(10000)}),'offline fixture');
  }
  assert.deepEqual(runs.map(list=>list.filter(([t])=>t==='web_search')),[ [['web_search',true]], [], [] ]);
  assert.ok(runs.every(list=>list.every(([t])=>!/shell|computer/.test(t))));
});

async function fixtureClient(desk,studio,origin){
  const config='model="gpt-5.4"\nmodel_provider="test"\n[model_providers.test]\nname="offline"\nbase_url="'+origin.url+'"\nwire_api="responses"\nrequires_openai_auth=true\nsupports_websockets=false\n';
  for(const folder of [desk,studio]){await mkdir(folder,{mode:0o700});await writeFile(path.join(folder,'config.toml'),config);}
  await writeFile(path.join(desk,'auth.json'),JSON.stringify({OPENAI_API_KEY:'synthetic-offline-test-identity'}),{mode:0o600});
  return new CodexClient({home:studio,desktopHome:desk,launch:offlineLaunch(binary)});
}

test('bundled App Server discovers, previews and commits a real graphic and rejects a stale second write in one director turn',optional,async t=>{
  const {createDirector,directorTools}=await import('../src/production.mjs');
  const {createStore}=await import('../src/project.mjs');
  const media=await import('../src/media.mjs');
  const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'studio-offline-commands-')));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const desk=path.join(dir,'desktop'),studio=path.join(dir,'studio');
  const store=createStore(path.join(dir,'work'),media);
  t.after(()=>store.close());
  const p=store.create({title:'工具回环',profile:{fps:24,width:320,height:180},mode:'script',settings:{model:'gpt-5.4',sourceScope:'search',
    voiceMode:'original',voiceSelection:'user',shareFrames:true,shareTranscript:true}});
  const paramsJson=JSON.stringify({id:'local-title',look:'tag',text:'动作验证',start:0,duration:36});
  const action={action:'motion.graphic',paramsJson,baseRevision:p.revision};
  const calls=[
    ['studio_context',{}],['studio_capabilities',{action:action.action}],
    ['studio_action',{...action,mode:'preview',frames:[12]}],['studio_action',{...action,mode:'apply'}],
    ['studio_action',{...action,mode:'apply'}],['studio_context',{}],
    ['studio_panel',{panel:'local',reason:'选择你拍摄的录像'}],['studio_panel',{panel:'shell',reason:'拒绝未登记操作'}]
  ];
  const receipts=[],revisions=[],registered=[];
  const origin=await endpoint(t,(tools,input)=>{
    if(!registered.length)registered.push(...tools);
    const output=input.filter(i=>i.type==='function_call_output').at(-1)?.output;
    if(output)receipts.push(JSON.stringify(output));
    revisions.push(store.get(p.id).revision);
  },calls);
  const client=await fixtureClient(desk,studio,origin);
  t.after(()=>client.close());
  const director=createDirector({store,media,client,styleLibrary:{get:async()=>({id:'test',templates:[],references:[]})}});
  const events=[];
  const result=await director.run(p.id,{onEvent:e=>events.push(e),jobId:'roundtrip',kind:'revise',message:'验证图形试剪。',signal:AbortSignal.timeout(35000)});
  const names=registered.map(t=>t.name);
  for(const {name} of directorTools)assert.ok(names.includes(name),'missing '+name);
  assert.ok(registered.some(t=>t.type==='web_search'&&t.external_web_access));
  assert.ok(!registered.some(t=>/shell|computer/.test(t.type)));
  assert.equal(receipts.length,calls.length);
  assert.match(receipts[1],/motion.graphic/);
  assert.ok(receipts[2].includes('data:image/jpeg;base64,'),receipts[2].slice(0,260));
  assert.match(receipts[3],/local-title/);
  assert.match(receipts[4],/版本已变化/);
  assert.match(receipts[5],/动作验证/);
  assert.deepEqual(revisions,[1,1,1,1,2,2,2,2,2]);
  assert.match(receipts[6],/选择本地素材/);assert.match(receipts[7],/没有此面板/);
  assert.deepEqual(events.filter(e=>e.type==='studio-panel'),[{type:'studio-panel',panel:'local',message:'选择你拍摄的录像'}]);
  assert.equal(result.changed,true);
  assert.deepEqual(store.get(p.id).timeline.clips.map(c=>c.id),['local-title']);
});

// Only this opt-in integration check requests external media. The model stays on
// loopback. Keep regular builds repeatable when these public pages are unavailable.
if(process.env.VIDEO_STUDIO_TEST_PUBLIC_MEDIA==='1')test('live public pages import through the bundled director without a consent step', {timeout:240_000},async t=>{
  assert.ok(binary,'set VIDEO_STUDIO_TEST_CODEX to the bundled Codex executable');
  const {createDirector}=await import('../src/production.mjs');
  const {createStore}=await import('../src/project.mjs');
  const media=await import('../src/media.mjs');
  const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'studio-live-media-')));
  const desk=path.join(dir,'desktop'),studio=path.join(dir,'studio');
  const store=createStore(path.join(dir,'work'),media);
  let director;
  t.after(async()=>{await director?.close();store.close();await rm(dir,{recursive:true,force:true});});
  const p=store.create({title:'公开页面素材',profile:{fps:24,width:320,height:180},mode:'script',
    settings:{model:'gpt-5.4',voiceMode:'original',voiceSelection:'user',shareFrames:false,shareTranscript:false}});
  const pages=['https://www.unitree.com/g1','https://www.figure.ai/'];
  const script=[['studio_context',{}]],imports=[];
  let index=0,candidates=[],context,web=false;
  const origin=await endpoint(t,(tools,input)=>{
    web||=tools.some(tool=>tool.type==='web_search'&&tool.external_web_access);
    const out=input.filter(v=>v.type==='function_call_output').at(-1);
    if(!out)return;
    const txt=Array.isArray(out.output)?out.output.find(x=>x.type==='input_text')?.text:out.output;
    let data;
    try{data=JSON.parse(txt);}catch{/* An unavailable file should not hide other candidates. */}
    switch(script.at(-1)[0]){
      case 'studio_context':context=data;break;
      case 'studio_find':
        candidates=(Array.isArray(data)?data:[]).filter(x=>x.candidateId&&!x.requiresWindow);
        t.diagnostic(new URL(pages[index]).hostname+' · '+(Array.isArray(data)?data.length:0)+' candidates · '+candidates.length+' available as whole clips');
        candidates=candidates.slice(0,3);
        if(!candidates.length)index++;
        break;
      case 'studio_import':
        if(data?.assetId){imports.push(data.assetId);candidates=[];}
        if(!candidates.length)index++;
        break;
    }
    if(index<pages.length)script.push(candidates.length?['studio_import',{candidateId:candidates.shift().candidateId}]:['studio_find',{query:pages[index],kind:'video'}]);
  },script);
  const client=await fixtureClient(desk,studio,origin);
  director=createDirector({store,media,client,styleLibrary:{get:async()=>({id:'test',templates:[],references:[]})}});
  await director.run(p.id,{jobId:'live-media',kind:'revise',message:'从两家公司的演示页获取公开视频。',signal:AbortSignal.timeout(200_000)});
  assert.equal(context?.sourceScope,'search');
  assert.equal(context?.privacy?.shareFrames,false);
  assert.equal(web,true);
  const {assets}=store.get(p.id);
  assert.equal(new Set(imports).size,pages.length);
  assert.deepEqual(new Set(assets.map(a=>a.id)),new Set(imports));
  for(const asset of assets){
    await media.verifyOriginal(asset);
    const info=await media.probeMedia(asset.path);
    assert.ok(info.videoCodec&&info.width>0&&info.height>0&&info.duration>0);
    t.diagnostic([info.videoCodec,info.width+'×'+info.height,info.duration.toFixed(3)+'s',asset.sha256.slice(0,10)].join(' · '));
  }
});

test('one isolated App Server turn observes an action, aligns an effect and title, mixes, repairs and reuses a project draft',optional,async t=>{
  const {createDirector}=await import('../src/production.mjs');
  const {createStore}=await import('../src/project.mjs');
  const media=await import('../src/media.mjs');
  const {execFileSync}=await import('node:child_process');
  const {requiredTool,ffBase}=await import('../src/media-runtime.mjs');
  const dir=await realpath(await mkdtemp(path.join(os.tmpdir(),'studio-offline-flow-')));
  const store=createStore(path.join(dir,'data'),media);
  let client;
  t.after(async()=>{await client?.close();store.close();await rm(dir,{recursive:true,force:true});});
  const {id}=store.create({title:'完整工具回环',mode:'script',profile:{fps:24,width:320,height:180},
    settings:{model:'gpt-5.4',voiceMode:'original',voiceSelection:'user',sourceScope:'project',shareFrames:true,shareTranscript:true}});
  const file=path.join(dir,'test.mp4');
  execFileSync(await requiredTool('ffmpeg'),[...ffBase,'-f','lavfi','-i','testsrc2=s=320x180:r=24:d=3',
    '-f','lavfi','-i','sine=f=360:r=48000:d=3','-c:v','libx264','-c:a','aac',file]);
  const a=await store.addAsset(id,file);
  const add=clip=>({op:'add',clip});
  store.apply(id,store.get(id).revision,[add({id:'take',track:'video',start:0,duration:72,assetId:a.id}),
    add({id:'title',track:'graphic',start:0,duration:18,text:'观察',style:{fontSize:17}})]);
  const plan=[
    ['footage.compare',{windows:[{assetId:a.id,fromFrame:6,count:8}],detect:false},'read'],
    ['footage.note',{subject:'图案',action:'移动',angle:'全景',actionFrame:9}],
    ['motion.align',{clipId:'take',targets:[{id:'title'}]}],
    ['picture.fx',{clipId:'take',key:'scan',params:{strength:.18},start:3,duration:20}],
    ['audio.bus',{bus:'ambience',changes:{gainDb:-3}}],
    ['audio.audit',{},'read'],
    ['timeline.patch',{fromFrame:9,toFrame:27,edits:[{clipId:'title',changes:{text:'结果'}}]}],
    ['review.strip',{centers:[9],count:6},'read'],
    ['library.propose',{kind:'template',ids:['title'],name:'本片标注',cue:0}],
    ['library.apply',{start:36}],
    ['library.search',{kind:'template'},'read'],
  ];
  const calls=[['studio_context',{}]],receipts=new Map(),issues=[];
  let token,ref;
  const origin=await endpoint(t,(_,input)=>{
    const out=input.filter(v=>v.type==='function_call_output').at(-1);
    if(!out)return;
    const text=Array.isArray(out.output)?out.output.find(x=>x.type==='input_text')?.text:out.output;
    const step=calls.length-1;
    let data;
    try{data=JSON.parse(text);}catch{issues.push([step,String(text).slice(0,210)]);return;}
    if(step){
      const action=plan[step-1][0];
      if((!data.result&&!data.changed)||data.action!==action){issues.push([step,action,String(text).slice(0,240)]);return;}
      const images=Array.isArray(out.output)?out.output.filter(i=>i.type==='input_image').length:0;
      receipts.set(action,{...data.result,images});
      if(action==='footage.compare')token=data.result.candidates?.[0]?.token;
      if(action==='library.propose')ref=data.result.ref;
    }
    if(step===plan.length)return;
    const [action,parameters,mode='apply']=plan[step];
    const paramsJson=JSON.stringify({...parameters,
      ...(['footage.note','motion.align'].includes(action)&&{token}),...(action==='library.apply'&&{ref})});
    calls.push(['studio_action',{action,paramsJson,mode,baseRevision:data.revision}]);
  },calls);
  client=await fixtureClient(path.join(dir,'desktop'),path.join(dir,'studio'),origin);
  const director=createDirector({store,media,client,styleLibrary:{get:async()=>({id:'test',templates:[],references:[]})}});
  await director.run(id,{onEvent(){},jobId:'flow',kind:'revise',message:'本地合成素材测试',signal:AbortSignal.timeout(65000)});
  assert.deepEqual(issues,[]);
  assert.equal(receipts.size,plan.length);
  assert.ok(token&&ref?.sha256);
  assert.equal(receipts.get('footage.compare').images,1);
  assert.equal(receipts.get('audio.audit').subjective,'unverified');
  assert.equal(receipts.get('timeline.patch').images,2);
  assert.equal(receipts.get('timeline.patch').localReview.status,'checked');
  assert.equal(receipts.get('review.strip').images,1);
  assert.equal(receipts.get('library.search').items[0].draft,true);
  const {timeline}=store.get(id);
  const label=timeline.clips.find(c=>c.id==='title');
  assert.equal(label.start,9);assert.equal(label.text,'结果');
  assert.equal(timeline.clips.find(c=>c.kitStamp)?.start,36);
  assert.equal(timeline.clips.find(c=>c.id==='take').pictureEffects[0].type,'scan');
  assert.equal(timeline.master.buses.ambience.gainDb,-3);
});
