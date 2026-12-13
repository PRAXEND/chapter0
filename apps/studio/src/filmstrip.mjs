import path from 'node:path';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {run,ffBase,inputArgs,requiredTool,scratch} from './media-runtime.mjs';
import {createAss} from './text-tracks.mjs';
import {endFrame} from '../www/export-model.js';
import {renderProject} from './media.mjs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function around(frame,total,count=8){
  if(!Number.isSafeInteger(frame)||frame<0||frame>=total||!Number.isInteger(count)||count<2||count>16)throw Error('连续观察需要有效的中心帧和 2–16 帧长度。');
  count=Math.min(count,total);
  const start=Math.max(0,Math.min(total-count,frame-Math.floor(count/2)));
  return {fromFrame:start,toFrame:start+count,frame,count};
}

// Number every tile on the rendered image as well as the metadata. A contact
// sheet represents only the listed times, never continuous evidence for gaps.
export async function filmstrip(file,{cache,signal,seconds=0,fps,frames,width,height,step=1,still=false,quality=3}){
  if(!frames?.length||frames.length>16||!frames.every(n=>Number.isSafeInteger(n)&&n>=0)||
    !Number.isFinite(fps)||fps<=0||!Number.isFinite(seconds)||seconds<0||!Number.isSafeInteger(step)||step<1||step>1200)
    throw Error('观察区间或步长无效。');
  const portrait=height>width;
  const count=frames.length,cols=Math.min(count,portrait?4:count<=9?3:4);
  const rows=Math.ceil(count/cols);
  const w=still?720:portrait?216:336,h=still?480:portrait?314:200;
  return scratch(cache,async dir=>{
    const labels=frames.map((f,i)=>({track:'graphic',text:String(f),geometry:{x:.045,y:.915},start:i,duration:1,
      style:{fontSize:19,bold:true,backgroundColor:'#0b1014ee',color:'#fffbe6',align:'left'}}));
    await writeFile(path.join(dir,'frames.ass'),createAss(labels,{width:w,height:h,fps:10}),{signal});
    const filters=[
      ...(!still&&step>1?[`select='not(mod(n,${step}))'`]:[]),
      'trim=end_frame='+count,'metadata=mode=add:key=studio_tile:value=1','metadata=print:key=studio_tile:file=times.txt','settb=1/10','setpts=N',
      'scale='+w+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2',
      'pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2:color=0x0b0f13','setsar=1','ass=frames.ass',
      'tile='+cols+'x'+rows+':nb_frames='+count+':padding=2:color=0x222931'
    ];
    const ff=await requiredTool('ffmpeg');
    await run(ff,[...ffBase,...(seconds>0?['-ss',String(seconds)]:[]),...inputArgs(file),'-map','0:v:0','-an',
      '-vf',filters.join(','),'-frames:v','1','-update','1','-q:v',String(quality),'-threads','1','strip.jpg'],{cwd:dir,signal});
    const decoded=((await readFile(path.join(dir,'times.txt'),'utf8')).match(/^studio_tile=1$/gm)||[]).length;
    if(decoded!==count)throw Error('实际解码的图像不足，请缩短采样范围或调整源秒。');
    const bytes=await readFile(path.join(dir,'strip.jpg'),{signal});
    if(!bytes.length||bytes.length>1250000)throw Error('没有得到可用的对照图，请缩短范围。');
    return {bytes,sha256:digest(bytes),columns:cols,rows};
  });
}
export async function sequenceStrip(p,cache,frame,count,signal,frozen,total=endFrame(p)){
  const {fps,width,height}=p.profile;
  const range=around(frame,Math.min(endFrame(p),total),count);
  return scratch(cache,async dir=>{
    const file=frozen||path.join(dir,'strip.mp4');
    if(!frozen)await renderProject(p,{directory:cache,output:file,window:range,preview:true,signal});
    const frames=Array.from({length:range.count},(_,i)=>range.fromFrame+i);
    const {bytes,...meta}=await filmstrip(file,{cache:dir,signal,fps,frames,width,height,seconds:frozen?range.fromFrame/fps:0});
    return {bytes,meta:{...meta,...range,frames}};
  });
}

// Independent review keeps the original labelled still and adds the actual
// cut/action neighbourhood under it. It remains one signed image attachment.
export async function inspectionPlate(file,main,center,total,profile,cache,signal){
  const {width,height,fps}=profile;
  const {fromFrame,count}=around(center,total,8);
  const frames=Array.from({length:count},(_,i)=>fromFrame+i);
  const strip=await filmstrip(file,{cache,signal,seconds:fromFrame/fps,fps,frames,width,height,quality:4});
  return scratch(cache,async d=>{
    const low=path.join(d,'strip.jpg');
    await writeFile(low,strip.bytes,{signal});
    await run(await requiredTool('ffmpeg'),[...ffBase,...inputArgs(main),...inputArgs(low),
      '-filter_complex','[0:v]scale=640:480:force_original_aspect_ratio=decrease,pad=1024:480:(ow-iw)/2:(oh-ih)/2:0x0b0f13,setsar=1[a];[1:v]scale=1024:-2,setsar=1[b];[a][b]vstack[out]',
      '-map','[out]','-frames:v','1','-q:v','4','-threads','1','-update','1','plate.jpg'],{cwd:d,signal});
    const bytes=await readFile(path.join(d,'plate.jpg'),{signal});
    return {bytes,center,frames,columns:strip.columns};
  });
}
