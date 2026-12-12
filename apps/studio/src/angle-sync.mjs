import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {setImmediate as yieldIO} from 'node:timers/promises';
import {verifiedAngles} from '../www/angles.js';
import {verifyOriginal} from './media.mjs';
import {scratch,mediaSlot,run,ffBase,inputArgs,requiredTool} from './media-runtime.mjs';
import {fault} from './project.mjs';

const hz=4000,block=40;
function energy(x){
  const values=new Float64Array(Math.floor(x.length/block));
  let previous=0;
  for(let i=0;i<values.length;i++){
    let p=0;
    for(let j=0;j<block;j++)p+=x[i*block+j]**2;
    const current=Math.log1p(600*Math.sqrt(p/block));
    values[i]=.45*current+(i ? .55*(current-previous) : 0);previous=current;
  }
  return values;
}
// Project and source advance in the same direction. Positive delta means
// that this camera started earlier, so more of its recording is trimmed.
function correlation(x,y,delta,minimum,limit){
  const start=Math.max(0,-delta),end=Math.min(x.length,y.length-delta);
  if(end-start<minimum)return -1;
  let a=0,b=0,aa=0,bb=0,ab=0,n=0;
  const step=Math.max(1,Math.ceil((end-start)/limit));
  for(let i=start;i<end;i+=step){
    const l=x[i],r=y[i+delta];a+=l;b+=r;aa+=l*l;bb+=r*r;ab+=l*r;n++;
  }
  const u=aa-a*a/n,v=bb-b*b/n;
  return u<1e-8*n||v<1e-8*n?-1:(ab-a*b/n)/Math.sqrt(u*v);
}
export async function syncOffset(first,second,fps,signal){
  const left=energy(first),right=energy(second);
  const min=Math.max(100,Math.min(600,Math.round(Math.min(left.length,right.length)*.55)));
  const uncertain={matched:false,reason:'缺少清晰且唯一的共同声响，请按同步事件手动对齐。'};
  for(const energy of [left,right]){
    const levels=energy.slice().sort();
    if(levels.length<min||levels[Math.floor(levels.length*.98)]-levels[Math.floor(levels.length*.02)]<.07)return uncertain;
  }
  const results=[];
  for(let n=Math.max(-3000,min-left.length);n<=Math.min(3000,right.length-min);n++){
    if(n%240===0){await yieldIO();signal?.throwIfAborted();}
    results.push({n,score:correlation(left,right,n,min,2000)});
  }
  results.sort((a,b)=>b.score-a.score);
  const best=results[0],alt=best&&results.find(r=>Math.abs(best.n-r.n)>6);
  if(!best||best.score<.33||best.score-(alt?.score??0)<.055)return uncertain;
  let fine=0,lag=best.n*block;
  for(let n=(best.n-2)*block;n<=(best.n+2)*block;n++){
    const score=correlation(first,second,n,(min-3)*block,10000);
    if(score>fine){fine=score;lag=n;}
  }
  if(fine<.3&&best.score<.64)return uncertain;
  const seconds=fine>=.3?lag/hz:best.n/100;
  return {matched:true,offset:Math.sign(seconds)*Math.round(Math.abs(seconds)*fps),seconds,correlation:Math.round(Math.max(fine,best.score)*1000)/1000};
}

export async function alignAngles(p,directory,{baseRevision,ids},signal){
  if(p.revision!==baseRevision)throw fault('工程已更新。',409);
  const angles=verifiedAngles(p,ids?.map?.(id=>({id,offset:0})));
  const audio=angles.map(({id})=>p.assets.find(a=>a.id===id));
  if(!audio[0].hasAudio)throw fault('第一机位需要有同期声，或改用手动对齐。',422);
  return mediaSlot(()=>scratch(directory,async work=>{
    const ffmpeg=await requiredTool('ffmpeg');
    async function samples(a){
      await verifyOriginal(a,signal);
      const file=path.join(work,'sound.f32le');
      await run(ffmpeg,[...ffBase,...inputArgs(a.path),'-map','0:a:0','-vn','-t','75','-ar',String(hz),
        '-ac','1','-af','asetpts=PTS-STARTPTS,highpass=f=80,aresample='+hz+
          ((a.audioStart??0)>0?',adelay='+Math.round(hz*a.audioStart)+'S:all=1':
            (a.audioStart??0)<0?',atrim=start_sample='+Math.round(-hz*a.audioStart)+',asetpts=PTS-STARTPTS':''),'-f','f32le',file],{signal});
      const bytes=await readFile(file,{signal});
      return new Float32Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length));
    }
    const reference=await samples(audio[0]),response=[];
    for(const a of audio.slice(1)){
      signal?.throwIfAborted();
      const result=a.hasAudio?await syncOffset(reference,await samples(a),p.profile.fps,signal):{matched:false,reason:'这个机位没有声音。'};
      response.push({id:a.id,...result});
    }
    return {angles:response};
  }),signal);
}
