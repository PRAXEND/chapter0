import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {section} from '../src/clip-edit.mjs';
import {ffBase,requiredTool} from '../src/media-runtime.mjs';
import {cueSchedule,typePlan} from '../www/type-design.js';
import {createAss,createSrt} from '../src/text-tracks.mjs';
import {previewProject} from '../src/proxies.mjs';
import {captionTable} from '../www/captions.js';

const profile={width:360,height:160,fps:30};
const clip={id:'titling',track:'caption',text:'VIDEO',start:0,duration:20,geometry:{x:.5,y:.5},
  style:{fontSize:44,fontFamily:'Helvetica Neue',typeMode:'reveal',typeFrames:20}};
test('graphemes, spoken cues, validation, lock-safe caption presets and clean sidecars',()=>{
  const c={...clip,text:'A\u0301👩🏽‍💻字',style:{...clip.style,typeCues:[0,4,14]}};
  assert.deepEqual(cueSchedule(c).units.map(u=>u.frame),[0,4,14]);
  assert.throws(()=>typePlan(c,{typeCues:[1,4,2]}));
  assert.throws(()=>typePlan(c,{accent:'{\\move(1,2)}'}));
  const ops=typePlan(c,{underline:true,shadow:3,accent:'#ffaa88',align:'left'});
  const ass=createAss([{...c,...ops[0].changes}],profile);
  assert.match(ass,/\\an4/);assert.match(ass,/\\u1/);assert.match(ass,/\\shad3/);
  const srt=createSrt([c],profile.fps);
  assert.ok(srt.includes(c.text));assert.ok(!srt.includes('\\alpha'));
  const table=captionTable({profile,timeline:{clips:[c,{...c,id:'locked',locked:true}]}});
  table.style(table.rows,'lyric');
  const update=table.commands();
  assert.equal(update.length,1);assert.equal(update[0].changes.style.typeMode,'word');
  assert.equal(update[0].changes.portraitPlacement,'free');
});
test('libass reveals without changing anchor position and cutting preserves character timing',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'studio-type-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const ff=await requiredTool('ffmpeg'),area=profile.width*profile.height;
  async function draw(clips){
    await writeFile(path.join(dir,'type.ass'),createAss(clips,profile));
    return execFileSync(ff,[...ffBase,'-f','lavfi','-i','color=black:s=360x160:r=30','-vf','ass=type.ass',
      '-frames:v','20','-pix_fmt','gray','-f','rawvideo','-'],{cwd:dir,maxBuffer:2<<20});
  }
  const raw=await draw([clip]),width=at=>{
    const ink=[];
    for(let n=0;n<area;n++)if(raw[at*area+n]>150)ink.push(n%profile.width);
    return [Math.min(...ink),Math.max(...ink)];
  };
  assert.ok(width(0)[1]<width(4)[1]&&width(4)[1]<width(19)[1]);
  assert.equal(width(0)[0],width(19)[0]);
  const cut=await draw([[0,9],[9,20]].map(([a,b])=>({...clip,...section(clip,a,b,{profile})})));
  assert.ok(raw.equals(cut));
});

test('native caption ink covers the same width on source, half and quarter canvases',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'studio-subtitle-scale-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const ff=await requiredTool('ffmpeg');
  const caption={...clip,text:'图文间距 1234',style:{fontSize:88,fontFamily:'PingFang SC',letterSpacing:16,outlineWidth:0,shadow:12}};
  const p={profile:{width:1440,height:640,fps:30},timeline:{clips:[caption]}};
  const widths=[];
  for(const quality of ['source','half','quarter']){
    const view=previewProject(p,quality),{width,height}=view.profile;
    await writeFile(path.join(dir,'size.ass'),createAss(view.timeline.clips,view.profile));
    const pixels=execFileSync(ff,[...ffBase,'-f','lavfi','-i','color=black:s='+width+'x'+height+':r=30',
      '-vf','ass=size.ass','-frames:v','1','-pix_fmt','gray','-f','rawvideo','-'],{cwd:dir,maxBuffer:2<<20});
    let left=width,right=0;
    for(let i=0;i<pixels.length;i++)if(pixels[i]>150){left=Math.min(left,i%width);right=Math.max(right,i%width);}
    assert.ok(right-left>width*.2);
    widths.push((right-left+1)/width);
  }
  assert.ok(Math.max(...widths)-Math.min(...widths)<.012,JSON.stringify(widths));
});
