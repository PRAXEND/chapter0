import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {mkdtemp,rm} from 'node:fs/promises';
import {captionTable,parseCaptions} from '../www/captions.js';
import {createStore} from '../src/project.mjs';

test('VTT settings, ASS dialogue and comma text become editable cues without markup',()=>{
  const vtt='WEBVTT\n\nNOTE hidden\n\nline 1\n00:01.000 --> 00:02.500 align:start\n<i>开场</i> &amp; &lt;A&gt;';
  const ass='[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.00,0:00:02.50,Default,{\\b1}开场,一\\N二';
  const expected={track:'caption',start:30,duration:45};
  const {id,...a}=parseCaptions(vtt,30,'t.VTT')[0].clip,{id:bId,...b}=parseCaptions(ass,30,'t.ass')[0].clip;
  assert.deepEqual(a,{...expected,text:'开场 & <A>'});assert.deepEqual(b,{...expected,text:'开场,一\n二'});
  assert.throws(()=>parseCaptions(vtt+'\n\nbad',24,'a.vtt'));
  assert.throws(()=>parseCaptions(ass.replace('01.00','03.00'),30,'s.ssa'));
});
test('one reversible subtitle edit preserves protected rows, placements, literal replacement and project fps',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'vs-subs-')),store=createStore(dir,{});
  t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true});});
  let p=store.create({mode:'script',profile:{width:160,height:90,fps:24}});
  const {id}=p,clips=['甲乙丙丁','丙丁','锁丙丁'].map((text,i)=>({id:'line'+i,track:'caption',text,start:i*24,duration:24,portraitPlacement:'free',style:{color:'#ffffff',fontSize:35}}));
  p=store.apply(id,p.revision,[...clips.map(clip=>({op:'add',clip})),{op:'lock',id:'line2',locked:true}]);
  const table=captionTable(p),[first,second,locked]=table.rows;
  assert.throws(()=>table.split(locked,1,56));
  assert.throws(()=>table.replace([second],'丙丁',''));
  assert.equal(table.replace(table.rows,'丙丁','$&'),2);
  const right=table.split(first,2,9);assert.equal(right.start,9);
  table.merge(right);table.style(table.rows,'mint');
  const next=store.apply(id,p.revision,table.commands());
  assert.equal(next.timeline.clips[0].duration,9);assert.equal(next.timeline.clips[0].style.fontSize,35);
  assert.equal(next.timeline.clips[1].text,'$&\n$&');assert.equal(next.timeline.clips[1].duration,39);
  assert.equal(next.timeline.clips[1].portraitPlacement,'free');
  assert.deepEqual(next.timeline.clips[2],p.timeline.clips[2]);
  assert.deepEqual(store.undo(id,next.revision).timeline,p.timeline);
});
