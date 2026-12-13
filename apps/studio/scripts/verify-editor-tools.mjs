// macOS smoke test for the shipping WebView. No model account, user projects,
// downloads or system-wide input. The only movie is a generated moving target.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import {startStudio} from '../src/server.mjs';
import {requiredTool} from '../src/media-runtime.mjs';
import {listenFeedback} from '../src/audio-audit.mjs';
import {librarySearch} from '../src/creative-bank.mjs';
import assert from 'node:assert/strict';

const run=promisify(execFile),root=await mkdtemp(path.join(os.tmpdir(),'studio-tools-webkit-'));
const src=name=>fileURLToPath(new URL('../test/'+name,import.meta.url));
const server=await startStudio({root:path.join(root,'data'),owner:false,
  dependencies:{director:{account:async()=>({available:true,connected:false}),close(){}}}});
try{
  const binary=path.join(root,'editor-webkit'),probe=path.join(root,'probe.js'),movie=path.join(root,'target.mp4');
  await Promise.all([
    run('/usr/bin/xcrun',['swiftc',src('timeline-player-webkit.swift'),'-framework','AVKit','-o',binary],{timeout:90000}),
    run(await requiredTool('ffmpeg'),['-v','error','-f','lavfi','-i','color=c=0x122733:s=320x180:r=30:d=9',
      '-f','lavfi','-i','testsrc=s=52x44:r=30:d=9','-f','lavfi','-i','sine=frequency=330:sample_rate=48000:d=9',
      '-filter_complex',"[0:v][1:v]overlay=x='134+25*t':y=68:shortest=1[out]",'-map','[out]','-map','2:a',
      '-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-c:a','aac',movie])
  ]);
  const {store}=server,{id}=store.create({mode:'script',title:'剪辑回归',profile:{width:320,height:180,fps:30}});
  const a=await store.addAsset(id,movie);
  const p=store.apply(id,store.get(id).revision,[
    {id:'moving',track:'video',assetId:a.id,start:0,duration:120,sourceIn:0,fit:'contain'},
    {id:'tail',track:'video',assetId:a.id,start:120,duration:60,sourceIn:120},
    {id:'label',track:'graphic',text:'跟随',start:0,duration:52,geometry:{x:.5,y:.29},style:{fontSize:21,color:'#ffd266'}},
    {id:'sub',track:'caption',text:'字幕试排',start:0,duration:69,style:{fontSize:15}},
    {id:'song',track:'music',assetId:a.id,start:0,duration:180,gain:.18}
  ].map(clip=>({op:'add',clip})));
  await writeFile(probe,'const id='+JSON.stringify(p.id)+';\n'+await readFile(src('editor-tools-webkit.js'),'utf8'));
  const {stdout}=await run(binary,[server.url,probe,'1160','765'],{timeout:110000});
  const result=JSON.parse(stdout);
  assert.equal(result.passed,true);
  const now=store.get(id),kits=librarySearch(store,now,{},false).items;
  assert.deepEqual([...new Set(kits.map(k=>k.kind))].sort(),['effect','media','style','template']);
  const created=store.create({mode:'script'});
  assert.equal(created.creativeProfile?.spec.rules.proof,'先看原片动作再出字');
  assert.equal(now.creativeProfile?.spec.rules.proof,'先看原片动作再出字');
  assert.equal(now.timeline.master.buses.music.gainDb,-6);
  assert.equal(now.timeline.clips.find(c=>c.id==='sub').style.typeMode,'highlight');
  assert.ok(now.timeline.clips.find(c=>c.id==='label').followPath.length>1);
  assert.ok(now.timeline.clips.find(c=>c.id==='moving').pictureEffects.length);
  assert.equal(now.timeline.clips.filter(c=>c.kitStamp?.kind==='template').length,2);
  assert.ok(listenFeedback(store,now).some(m=>m.verdict==='clear'));
  console.log(JSON.stringify({...result,revision:now.revision,templates:kits.length}));
}catch(e){
  if(e.stdout)process.stderr.write(e.stdout);
  throw e;
}finally{
  await server.close();await rm(root,{recursive:true,force:true});
}
