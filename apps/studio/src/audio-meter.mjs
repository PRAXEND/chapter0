import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';
import path from 'node:path';
import {renderSoundFile} from './media.mjs';
import {ffBase,run,requiredTool,scratch,inputArgs} from './media-runtime.mjs';
import {fault} from './project.mjs';
import {endFrame} from '../www/export-model.js';
import {lanesOf,audioRole} from '../www/tracks.js';

const db=n=>Number.isFinite(n)?Math.round(n*10)/10:null;
// A peak is the maximum sample in a 100 ms block. Integrated loudness and
// true peak are measured by FFmpeg on the actual rendered stereo output.
export async function measureAudio(p,directory,{baseRevision,fromFrame=0,toFrame=endFrame(p),laneId=null,busId=null},signal){
  if(baseRevision!==p.revision)throw fault('当前工程已更新。',409);
  const {fps}=p.profile;
  if(!Number.isInteger(fromFrame)||!Number.isInteger(toFrame)||fromFrame<0||fromFrame>=toFrame||
    toFrame>endFrame(p)||toFrame-fromFrame>fps*3600)throw fault('每次可测量最多 60 分钟的音频，请设置入出点。',422);
  if(laneId!==null&&!lanesOf(p).some(l=>l.id===laneId&&audioRole(l.role)))throw fault('请指定音频通道。',422);
  return scratch(directory,async dir=>{
    const output=path.join(dir,'measure.wav'),window={fromFrame,toFrame};
    const {samples}=await renderSoundFile(p,{directory,output,window,laneId,busId,signal});
    const levels=await measureOutput(output,dir,samples,signal);
    return {revision:p.revision,laneId,busId,fromFrame,toFrame,fps,...levels};
  });
}

export async function measureOutput(output,dir,samples,signal,detailed=false){
    const filter='apad=whole_len='+Math.ceil(samples/4800)*4800+',ebur128=metadata=1:peak=true,'+
      'astats=metadata=1:reset=1:measure_perchannel=Peak_level:measure_overall=RMS_level,ametadata=print:file=levels.txt';
    await run(await requiredTool('ffmpeg'),[...ffBase,...inputArgs(output),'-af',filter,'-f','null','-'],{cwd:dir,signal});
    const readings=[],rms=[],current={};
    const lines=createInterface({input:createReadStream(path.join(dir,'levels.txt'),{signal}),crlfDelay:Infinity});
    for await(const line of lines){
      if(line.startsWith('frame:')){readings.push([null,null]);rms.push(null);continue;}
      const [key,value]=line.split('=');
      if(key==='lavfi.astats.Overall.RMS_level')rms[rms.length-1]=db(Number(value));
      else if(key==='lavfi.astats.1.Peak_level')readings.at(-1)[0]=db(Number(value));
      else if(key==='lavfi.astats.2.Peak_level')readings.at(-1)[1]=db(Number(value));
      else if(key.startsWith('lavfi.r128.'))current[key.slice(11)]=Number(value);
    }
    signal?.throwIfAborted();
    const loudness=samples>=19200&&current.I>-70?db(current.I):null;
    return {readings,loudness,...detailed&&{rms},truePeak:db(20*Math.log10(current.true_peak)),
      range:samples>=144000&&loudness!=null?db(current.LRA):null};
}
