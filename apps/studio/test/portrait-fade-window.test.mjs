import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {withPortraitPaper} from '../src/portrait-paper.mjs';
import {rateText} from '../www/frame-clock.js';
import {requiredTool} from '../src/media-runtime.mjs';
import {portraitEnding,portraitGraph,portraitLayout,portraitScript} from '../src/presentation.mjs';

const project={profile:{width:120,height:216,fps:24},style:{id:'henry-hot-news',version:8},title:'动作与原声',
  timeline:{clips:[{id:'caption',track:'caption',start:0,duration:90,text:'全幅淡出'}]}};
const layout=portraitLayout(project);

// The previously shipped filter evaluated this expression on every sample of every frame.
function originalGraph(from,total){
  const {width,height,fps}=project.profile,{black,fade}=portraitEnding(total,fps);
  const t='clip((N-1+'+from+'-'+fade+')/'+Math.max(1,black-fade)+',0,1)';
  return 'color=c=0x030405:s='+width+'x'+height+':r='+fps+',settb=1/'+fps+',setpts=N+'+from+
    ',ass=portrait.ass:fontsdir=fonts,setpts=N[paper];[paper][0:v]overlay=x=0:y='+layout.top+
    ':shortest=1[stage];[stage]split[f][b];[b]drawbox=c=black:t=fill[black];[f][black]blend=all_expr=\''+
    'A*(1-('+t+')*('+t+')*(3-2*('+t+')))+B*('+t+')*('+t+')*(3-2*('+t+'))\':shortest=1[outportrait]';
}

test('portrait skips the pixel expression for unchanged windows and the final black hold',()=>{
  const total=90,{fade,black}=portraitEnding(total,project.profile.fps);
  const graph=(from,to)=>portraitGraph(project,layout,'[0:v]',from,total,to);
  assert.doesNotMatch(graph(0,fade+1),/blend=|drawbox=/);
  assert.doesNotMatch(graph(fade,fade+1),/blend=|drawbox=/);
  assert.doesNotMatch(graph(black,total),/blend=/);
  assert.match(graph(black,total),/drawbox=c=black:t=fill/);
  assert.doesNotMatch(graph(0,total),/blend=all_expr/);
  const steps=(from,to)=>Array.from(graph(from,to).matchAll(/enable='eq\(n,(\d+)\)'/g),m=>Number(m[1]));
  assert.deepEqual(steps(0,total),Array.from({length:black-fade-1},(_,i)=>fade+i+1));
  assert.deepEqual(steps(fade-1,fade+3),[2,3]);
  assert.deepEqual(steps(black-2,total),[0,1]);
  assert.deepEqual(steps(black,total),[]);
});

test('actual frame hashes match the shipped fade at both boundaries, during a window and across a full portrait',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'studio-fade-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await symlink(fileURLToPath(new URL('../src/fonts/',import.meta.url)),path.join(dir,'fonts'));
  const ffmpeg=await requiredTool('ffmpeg'), {width,fps}=project.profile;
  function hashes(graph,from,to){
    const picture='testsrc2=size='+width+'x'+layout.contentHeight+':rate='+fps+
      ',trim=start_frame='+from+':end_frame='+to+',setpts=PTS-STARTPTS';
    const lines=execFileSync(ffmpeg,['-nostdin','-v','error','-filter_complex_threads','2','-f','lavfi','-i',picture,
      '-filter_complex',graph,'-map','[outportrait]','-frames:v',String(to-from),'-threads','1',
      '-pix_fmt','yuv420p','-f','framehash','pipe:1'],{cwd:dir,encoding:'utf8'});
    return lines.split('\n').filter(s=>s.startsWith('0,')).map(s=>s.split(',').at(-1).trim());
  }
  for(const total of [90,2,1]){
    await writeFile(path.join(dir,'portrait.ass'),portraitScript(project,layout,0,total,total));
    const reference=hashes(originalGraph(0,total),0,total);
    assert.equal(reference.length,total);
    const {fade,black}=portraitEnding(total,fps);
    const ranges=total>2?[[0,total],[0,fade+1],[fade,fade+1],[fade-2,fade+4],
      [fade+6,fade+11],[black-3,black+4],[black,total]]:[[0,total],[total-1,total]];
    for(const [from,to] of ranges){
      await writeFile(path.join(dir,'portrait.ass'),portraitScript(project,layout,from,to,total));
      const actual=hashes(portraitGraph(project,layout,'[0:v]',from,total,to),from,to);
      assert.deepEqual(actual,reference.slice(from,to),'frames ['+from+','+to+') of '+total);
    }
  }
});

test('portrait 10-bit master retains all legal input steps, smoothstep and limited black in a fractional-rate window',async t=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),'studio-fade-depth-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await symlink(fileURLToPath(new URL('../src/fonts/',import.meta.url)),path.join(dir,'fonts'));
  const ffmpeg=await requiredTool('ffmpeg'),profile={...project.profile,fps:30000/1001};
  const p={...project,profile}, {width,height,fps}=profile;
  const {black,fade}=portraitEnding(90,fps),from=fade-1,to=black+2;
  const n=width*layout.contentHeight,input=Buffer.alloc(n*4);
  for(let i=0;i<n;i++){
    input.writeUInt16LE(64+i%877,i*2);
    input.writeUInt16LE(i<n/2?143:719,(n+i)*2);
  }
  await writeFile(path.join(dir,'portrait.ass'),portraitScript(p,layout,from,to,90));
  const graph=portraitGraph(p,layout,'[0:v]',from,90,to,false,true);
  const raw=execFileSync(ffmpeg,['-nostdin','-v','error','-filter_complex_threads','2','-f','rawvideo',
    '-s',width+'x'+layout.contentHeight,'-r','30000/1001','-pix_fmt','yuv422p10le','-i','pipe:0',
    '-filter_complex',graph,'-map','[outportrait]','-frames:v',String(to-from),'-threads','1',
    '-pix_fmt','yuv422p10le','-f','rawvideo','pipe:1'],
    {cwd:dir,maxBuffer:8*1024*1024,input:Buffer.concat(Array(to-from).fill(input))});
  const size=width*height;
  assert.equal(raw.length,size*4*(to-from));
  for(let frame=from;frame<to;frame++){
    const base=(frame-from)*size*4;
    const at=Math.min(1,Math.max(0,(frame-fade)/(black-fade))),w=at*at*(3-2*at);
    for(const [offset,start,hold,count] of [[layout.top*width,64,64,877],
      [size+layout.top*width/2,143,512,1],[size*1.5+layout.top*width/2,719,512,1]]){
      for(let i=0;i<count;i++){
        const value=raw.readUInt16LE(base+(offset+i)*2);
        assert.equal(value,Math.trunc((start+i)*(1-w)+hold*w),'frame '+frame+', code '+(start+i));
      }
    }
  }
});

test('parallel portrait paper matches every frame, including split captions and off-grid NTSC windows',
  {skip:os.availableParallelism()<3||process.env.VIDEO_STUDIO_SERIAL_PAPER==='1'},async t=>{
  const ffmpeg=await requiredTool('ffmpeg');
  for(const fps of [30,30000/1001]){
    const work=await mkdtemp(path.join(os.tmpdir(),'studio-plate-'));
    t.after(()=>rm(work,{recursive:true,force:true}));
    const total=102,from=7,to=101,width=project.profile.width;
    const p={...project,profile:{...project.profile,fps},timeline:{clips:[
      {track:'caption',start:0,duration:33,text:'转动开始'},
      {track:'caption',start:33,duration:60,text:'注意剪点'}
    ]}};
    await withPortraitPaper({work,project:p,layout,from,to,total,ffmpeg},async preparing=>{
      const inputs=await preparing;
      assert.ok(inputs?.length,'parallel path did not generate its real media');
      const hashes=prepared=>{
        const graph=portraitGraph(p,layout,'[0:v]',from,total,to,false,false,prepared?2:null);
        return execFileSync(ffmpeg,['-nostdin','-v','error','-filter_complex_threads','2',
          '-f','lavfi','-i','testsrc2=s='+width+'x'+layout.contentHeight+':r='+rateText(fps),
          '-f','lavfi','-i','anullsrc=r=48000:d=0.01',...(prepared?inputs:[]),
          '-filter_complex',graph,'-map','[outportrait]','-frames:v',String(to-from),
          '-threads','1','-pix_fmt','yuv420p','-f','framehash','pipe:1'],
          {cwd:work,encoding:'utf8'}).split('\n').filter(line=>line.startsWith('0,'));
      };
      const reference=hashes(false);
      assert.equal(reference.length,to-from);
      assert.deepEqual(hashes(true),reference);
    });
  }
});

test('a failed parallel paper can use its original drawing and an aborted job releases all writers',
  {skip:os.availableParallelism()<3||process.env.VIDEO_STUDIO_SERIAL_PAPER==='1'},async t=>{
  const args={project,layout,from:0,to:90,total:90};
  const root=async()=>{
    const dir=await mkdtemp(path.join(os.tmpdir(),'studio-plate-guard-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    return dir;
  };
  const work=await root();
  const result=await withPortraitPaper({...args,work,ffmpeg:path.join(work,'missing')},async next=>{
    assert.ok(next);
    assert.deepEqual(await next,[]);
    return readFile(path.join(work,'portrait.ass'),'utf8');
  });
  assert.equal(result,portraitScript(project,layout,0,90,90));
  const abort=Error('stop composition');
  await assert.rejects(withPortraitPaper({...args,work:await root(),ffmpeg:await requiredTool('ffmpeg')},async next=>{
    assert.ok(next);
    throw abort;
  }),err=>err===abort);
});
