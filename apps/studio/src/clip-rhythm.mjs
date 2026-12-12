import {createReadStream} from 'node:fs';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {renderSoundFile} from './media.mjs';
import {ffBase,run,requiredTool,scratch,inputArgs} from './media-runtime.mjs';
import {fault} from './project.mjs';
import {curveEdit,validateTimeMap} from '../www/clip-automation.js';
import {audioRole} from '../www/tracks.js';

// 10 ms stereo windows. Do not downmix opposite-phase channels into silence.
// Keep both full-band RMS and the level of the first difference for attacks.
async function levels(file,signal){
  const data=[],size=160*4;
  let left=0,right=0,tail=Buffer.alloc(0);
  for await(const chunk of createReadStream(file,{highWaterMark:size*200,signal})){
    const bytes=tail.length?Buffer.concat([tail,chunk]):chunk;
    let offset=0;
    while(offset+size<=bytes.length){
      const end=offset+size;
      let sum=0,flux=0;
      for(;offset<end;offset+=4){
        const l=bytes.readInt16LE(offset)/32768,r=bytes.readInt16LE(offset+2)/32768;
        sum+=Math.max(l*l,r*r);
        flux+=Math.max((l-left)**2,(r-right)**2);left=l;right=r;
      }
      const db=n=>Math.round(10*Math.log10(Math.max(1e-10,n/160)));
      data.push([db(sum),db(flux)]);
    }
    tail=bytes.subarray(offset);
  }
  return data;
}

// A private audition uses clip effects and source timing, before track/master
// processing. Only the chosen clip can contribute, even under overlapping audio.
export async function analyzeRhythm(p,directory,{baseRevision,clipId,listen,ramp},signal){
  if(baseRevision!==p.revision)throw fault('工程已更新，请重新选择声音片段。',409);
  let c=p.timeline.clips.find(k=>k.id===clipId);
  if(!c||!audioRole(c.track)||c.soundBinding||c.enabled===false||c.hidden||c.muted||(c.gain??1)<=0||
    !p.assets.some(a=>a.id===c.assetId&&a.hasAudio))throw fault('请选择含有可播放声音的片段。',422);
  const {fps}=p.profile;
  if(!listen&&c.duration>fps*1800)throw fault('一次可分析 30 分钟的音频，请先分割较长的片段。',422);
  if(listen!==undefined&&(!Array.isArray(listen)||!listen.length||listen.length>2||listen.some((v,i)=>
    !Array.isArray(v)||v.length!==2||!v.every(Number.isSafeInteger)||v[0]<(i?listen[0][1]:0)||
    v[1]<=v[0]||v[1]>c.duration||v[1]-v[0]>6*fps)))throw fault('试听区间不在片段内或过长。',422);
  if(ramp!==undefined){
    if(!listen)throw fault('调整速度后请指定试听区间。',422);
    try{
      c={...c,...curveEdit(c,ramp)};
      validateTimeMap(c,p.assets.find(a=>a.id===c.assetId),fps);
    }catch(error){throw fault(error.message,422);}
  }
  const project={...p,style:null,timeline:{clips:[{...c,laneId:c.track}]}};
  return scratch(directory,async dir=>{
    const tool=await requiredTool('ffmpeg');
    const render=async (i,fromFrame,toFrame)=>{
      const output=path.join(dir,'sound-'+i+'.wav');
      await renderSoundFile(project,{directory,output,window:{fromFrame:c.start+fromFrame,toFrame:c.start+toFrame},laneId:c.track,signal});
      return inputArgs(output);
    };
    if(listen){
      const args=[];
      for(const [i,[a,b]] of listen.entries())args.push(...await render(i,a,b));
      if(listen.length===2)args.push('-filter_complex','[0:a][1:a]concat=n=2:v=0:a=1[out]','-map','[out]');
      const take=path.join(dir,'audition.wav');
      await run(tool,[...ffBase,...args,'-c:a','pcm_s16le',take],{signal});
      return readFile(take,{signal});
    }
    const sample=path.join(dir,'analysis.pcm');
    await run(tool,[...ffBase,...await render(0,0,c.duration),'-ar','16000','-ac','2','-f','s16le',sample],{signal});
    return {stepMs:10,levels:await levels(sample,signal)};
  });
}
