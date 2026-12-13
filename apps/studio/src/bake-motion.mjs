import {statfs,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {curveRuns} from '../www/clip-automation.js';
import {buildVisualInput,audioDecode,probeMedia} from './media.mjs';
import {ffBase,inputArgs,run} from './media-runtime.mjs';
import {fault} from './project.mjs';

export const processNames={stabilize:'防抖',blend:'帧混合',flow:'运动补帧'};
const pcm=['-ac','2','-ar','48000','-c:a','pcm_s24le'];
const timing=(fps,intermediate=false)=>['-c:v','libx264','-pix_fmt','yuv420p','-threads','2','-bf','0',
  '-preset',intermediate?'ultrafast':'veryfast','-crf',intermediate?'0':'14','-video_track_timescale',String(fps*1000)];

export async function bakeMotion(clean,asset,profile,kind,smoothing,ffmpeg,dir,signal){
  const {width,height,fps}=profile,stabilize=kind==='stabilize';
  if(!Object.hasOwn(processNames,kind)||stabilize&&(!Number.isInteger(smoothing)||smoothing<1||smoothing>100))
    throw fault('请选择有效的画面处理方式与防抖强度。');
  if(clean.duration<4||Math.min(width,height)<64)throw fault('画面过小或片段短于四帧，无法可靠分析运动。');
  const available=await run(ffmpeg,['-hide_banner','-filters'],{signal});
  if(stabilize?!['vidstabdetect','vidstabtransform'].every(x=>available.includes(x)):!available.includes('minterpolate'))
    throw fault('当前 FFmpeg 缺少'+processNames[kind]+'滤镜，请使用包含该滤镜的运行库。');
  const runs=curveRuns(clean),parts=[],joined=stabilize&&runs.length>1;
  const disk=await statfs(dir);
  const need=(joined?2:1)*width*height*clean.duration*.75+clean.duration/fps*600000;
  if(need+64*1024**2>disk.bsize*disk.bavail)throw fault('预估可用空间不足，请缩短处理区间或腾出磁盘空间。');
  const execute=(...args)=>run(ffmpeg,[...ffBase,...args],{cwd:dir,signal});
  const out=path.join(dir,kind+'.mov');
  async function analyzeAndRender(args,graph,audio){
    // Some arm64 libvidstab builds fail to read their own binary output.
    // Older versions only support the portable text representation.
    const options=await run(ffmpeg,['-hide_banner','-h','filter=vidstabdetect'],{signal});
    const format=options.includes('fileformat')?':fileformat=ascii':'';
    await execute(...args,'-filter_complex',graph+';[v0]vidstabdetect=shakiness=6:accuracy=12:result=move.trf'+format+'[measure]',
      '-map','[measure]','-an','-f','null','-');
    const stabilize=';[v0]vidstabtransform=input=move.trf:smoothing='+smoothing+':crop=black:optzoom=1:interpol=bicubic[stable]';
    await execute(...args,...audio.inputs,'-filter_complex',graph+stabilize+audio.graph,'-map','[stable]',
      ...timing(fps),...audio.output,'-movflags','+faststart',out);
  }
  for(const [i,run] of runs.entries()){
    signal?.throwIfAborted();
    const {args,chain}=buildVisualInput(run,run,asset,profile,0,stabilize?null:kind);
    const audio={inputs:[],graph:'',output:['-an']};
    if(asset.hasAudio){
      const {source,filter}=audioDecode(run,fps,run.start,run.start+run.duration,asset);
      audio.inputs=['-ss',String(source),...inputArgs(asset.path)];
      audio.graph=';[1:a:0]'+filter+'[sound]';
      audio.output=['-map','[sound]',...pcm];
    }
    if(stabilize&&!joined)await analyzeAndRender(args,chain,audio);
    else{
      const name='take-'+i+'.mov';
      await execute(...args,...audio.inputs,'-filter_complex',chain+audio.graph,'-map','[v0]',...timing(fps,joined),
        ...audio.output,'-movflags','+faststart',runs.length===1?out:name);
      parts.push('file '+name+'\nduration '+(run.duration/fps).toFixed(9));
    }
  }
  if(runs.length>1){
    await writeFile(path.join(dir,'takes.txt'),parts.join('\n')+'\n');
    const args=['-f','concat','-safe','1',...inputArgs('takes.txt')];
    if(stabilize)await analyzeAndRender(args,'[0:v]setpts=N/('+fps+'*TB)[v0]',
      {inputs:[],graph:'',output:asset.hasAudio?['-map','0:a:0','-c:a','copy']:['-an']});
    else await execute(...args,'-c','copy','-movflags','+faststart',out);
  }
  const result=await probeMedia(out,{signal});
  if(Math.round(result.duration*fps)!==clean.duration||result.frames&&result.frames!==clean.duration||
    Boolean(result.hasAudio)!==Boolean(asset.hasAudio)||asset.hasAudio&&(!result.audioDuration||
      Math.abs(result.audioDuration*48000-Math.round(clean.duration*48000/fps))>2))
    throw fault('处理后的帧数或原声长度与选区不一致，未替换片段。');
  return out;
}
