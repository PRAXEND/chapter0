import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {probeMedia} from '../src/media.mjs';
import {analyzeRhythm} from '../src/clip-rhythm.mjs';
import {createStore} from '../src/project.mjs';
import {ripplePauses,pauses,conflicts,attacks,rhythmMarkers} from '../www/clip-rhythm.js';

test('anti-phase stereo attacks, interior pauses, audition, synchronised cuts and undo',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'silence-')),store=createStore(dir,{probeMedia});
  t.after(async()=>{store.close();await rm(dir,{force:true,recursive:true});});
  const file=path.join(dir,'beats.mkv');
  const tone="0.3*sin(2*PI*t*330)*lt(mod(t,2),1)";
  execFileSync(await requiredTool('ffmpeg'),[...ffBase,'-f','lavfi','-i','color=red:s=160x90:r=25:d=6',
    '-f','lavfi','-i',`aevalsrc='${tone}|-${tone}':s=48000:d=6`,'-c:v','ffv1','-c:a','pcm_s16le',file]);
  const {id}=store.create({mode:'script',profile:{width:160,height:90,fps:25}});
  const asset=await store.addAsset(id,file);
  const apply=commands=>store.apply(id,store.get(id).revision,commands);
  const pair=['video','narration'];
  const p=apply([...pair.map(track=>({op:'add',clip:{id:track,track,assetId:asset.id,start:10,duration:150,muted:track==='video'}})),
    {op:'group',group:{id:'pair',name:'访谈',kind:'link',members:pair}},
    {op:'add',clip:{id:'word',track:'caption',text:'第三句',start:114,duration:12}},
    {op:'marker',marker:{id:'chapter',frame:115,label:'章节'}}]);
  const c=p.timeline.clips.find(k=>k.id==='narration');
  const analyze=(extra={})=>analyzeRhythm(p,store.paths(id).cache,{clipId:c.id,baseRevision:p.revision,...extra});
  const data=await analyze();
  const spans=pauses(data,25,{margin:100}),beats=attacks(data,25);
  assert.deepEqual(spans,[{a:28,b:47},{a:78,b:97}]);
  assert.deepEqual(beats.map(k=>k.a),[50,100]);
  assert.deepEqual(rhythmMarkers(p,c,beats).map(k=>[k.op,k.marker.frame]),[['marker',60],['marker',110]]);
  assert.ok(conflicts(p,c,spans[0]).risk);
  await assert.rejects(analyze({baseRevision:p.revision-1}),{status:409});
  await assert.rejects(analyze({listen:[[12,32],[22,50]]}),{status:422});
  await assert.rejects(analyze({clipId:'video'}),{status:422});
  const sound=path.join(dir,'cut.wav');
  await writeFile(sound,await analyze({listen:[[3,28],[47,72]]}));
  assert.equal((await probeMedia(sound)).duration,2);
  const cut=apply(ripplePauses(p,c,spans));
  const parts=track=>cut.timeline.clips.filter(x=>x.track===track).sort((a,b)=>a.start-b.start);
  for(const track of pair){
    assert.deepEqual(parts(track).map(x=>[x.start,x.duration,x.sourceIn??0]),[[10,28,0],[38,31,47],[69,53,97]]);
  }
  assert.equal(parts('caption')[0].start,76);
  assert.equal(cut.timeline.markers[0].frame,77);
  assert.deepEqual(cut.timeline.groups.map(g=>g.members.length),[2,2,2]);
  assert.equal(cut.revision,p.revision+1);
  assert.deepEqual(store.undo(id,cut.revision).timeline,p.timeline);
  const marks=apply([28,35,47,78,97].map((offset,i)=>({op:'marker',marker:{id:'m'+i,frame:c.start+offset,label:'节拍'+i}})));
  assert.throws(()=>ripplePauses(marks,c,spans),/标记会重叠/);
  const merged=apply(ripplePauses(marks,c,spans,true,true));
  assert.deepEqual(merged.timeline.markers.map(m=>[m.frame,m.label]),[[38,'节拍0 · 节拍1 · 节拍2'],[69,'节拍3 · 节拍4'],[77,'章节']]);
  assert.deepEqual(store.undo(id,merged.revision).timeline,marks.timeline);
});

test('silence shrinking guards disabled sync, edge pauses and locked neighbours',()=>{
  const levels=[-90,-90,-20,-80,-80,-18,-90,-90].map(x=>[x,x]);
  assert.deepEqual(pauses({levels,stepMs:100},30,{margin:0,minMs:150}),[{a:9,b:15}]);
  const c={track:'music',id:'c',start:2,duration:70};
  const p={timeline:{lanes:[{id:'music',role:'music',sync:false}],clips:[c]}};
  const a=[{a:10,b:20}];
  assert.throws(()=>ripplePauses(p,c,a),/联动/);
  p.timeline.lanes[0].sync=true;
  assert.throws(()=>ripplePauses(p,c,[{a:1,b:18},...a]),/重叠/);
  p.timeline.clips.push({id:'x',locked:true,start:75,duration:10,track:'music'});
  assert.throws(()=>ripplePauses(p,c,a),/锁定/);
});
