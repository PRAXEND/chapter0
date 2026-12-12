import {sourceTimestamp} from '../www/frame-clock.js';
import {open,readFile,unlink} from 'node:fs/promises';
import {setImmediate as yieldThread} from 'node:timers/promises';
import {endianness} from 'node:os';
import {ffBase,inputArgs,run} from './media-runtime.mjs';
import {sourceAt} from '../www/clip-automation.js';

const hz=48000,channels=2,bytes=8;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const frames=seconds=>Math.round(seconds*hz);
const raw=['-ar',String(hz),'-ac','2','-f','f32le'];
const fade=t=>.5-.5*Math.cos(Math.PI*t);

// Decide on the authored clock, including hidden parts. A split exactly on
// a rate change must not send a shortened half back through constant atempo.
export function changingTempo(c){
  const points=c.timeMap?.points;
  if(!points||points.length<3)return false;
  const end=points.at(-1),rate=end.sourceFrame/end.frame;
  return points.some(k=>Math.abs(k.sourceFrame-k.frame*rate)>1e-8);
}

// Search for a common shift of both channels. Correlation of L and R
// separately remains meaningful for anti-phase material. The search is
// centered on the source clock every hop so phase corrections cannot drift.
function align(pcm,tail,center,hop,min,max){
  const ideal=clamp(center,min,max);
  const radius=Math.min(480,Math.floor(hop/2));
  if(!radius||ideal===tail+hop)return ideal;
  const lo=Math.max(min,ideal-radius),hi=Math.min(max,ideal+radius);
  let winner=ideal,best=-Infinity;
  const pass=(a,b,step,stride)=>{
    let norm=0;
    for(let i=tail*2;i<(tail+hop)*2;i+=stride*2)norm+=pcm[i]*pcm[i]+pcm[i+1]*pcm[i+1];
    if(norm<1e-8)return false;
    function tryOffset(offset){
      let dot=0,energy=0;
      const delta=(offset-hop-tail)*2;
      for(let i=tail*2;i<(tail+hop)*2;i+=stride*2){
        const l=pcm[i+delta],r=pcm[i+delta+1];
        dot+=pcm[i]*l+pcm[i+1]*r;energy+=l*l+r*r;
      }
      const score=(energy<1e-8?0:dot/Math.sqrt(norm*energy))-.06*((offset-ideal)/radius)**2;
      if(score>best){winner=offset;best=score;}
    }
    best=-Infinity;tryOffset(ideal);
    for(let i=a;i<=b;i+=step)tryOffset(i);
    return true;
  };
  if(!pass(lo,hi,5,6))return ideal;
  pass(Math.max(lo,winner-5),Math.min(hi,winner+5),1,2);
  return winner;
}

// Every block is regenerated on the same absolute grid, even for a one-frame
// preview or a clip whose visible part begins in the middle of a ramp.
// Adjacent blocks use the same unshifted join window. The overlap blends
// into/out of that window once. No zeros are inserted between rate sections.
export async function stretchBlock({pcm,sourceFirst,sourceEnd,position,start,end,hop,total,signal}){
  const out=new Float32Array(channels*(end-start));
  let tail=position(start);
  for(let at=start,i=0;at<end;at+=hop,i++){
    if(i%20===0){signal?.throwIfAborted();await yieldThread();}
    const step=Math.min(hop,end-at),next=position(at+step);
    const center=at+step===end?next:align(pcm,tail,next,step,sourceFirst+step,sourceEnd-Math.min(hop,total-at-step));
    for(let j=0;j<step;j++){
      const t=fade((j+.5)/step),l=2*(tail+j),r=2*(center-step+j),k=2*(at-start+j);
      out[k]=pcm[l]*(1-t)+pcm[r]*t;
      out[k+1]=pcm[l+1]*(1-t)+pcm[r+1]*t;
    }
    tail=center;
  }
  return out;
}

async function readPcm(ffmpeg,asset,from,to,file,signal){
  const source=Math.max(0,from/hz),samples=to-from;
  const lead=frames(Math.max(0,(asset.audioStart||0)-source));
  if(lead>=samples)return new Float32Array(samples*2);
  const filter=['aresample=48000',...(lead?['adelay='+lead+'S:all=1']:[]),
    'apad=whole_len='+samples,'atrim=end_sample='+samples,'asetpts=PTS-STARTPTS'];
  await run(ffmpeg,[...ffBase,'-ss',sourceTimestamp(asset,source).toFixed(9),...inputArgs(asset.path),
    '-map','0:a:0','-vn','-af',filter.join(','),...raw,file],{signal});
  const data=await readFile(file,{signal});
  await unlink(file);
  if(data.length!==samples*bytes)throw Error('变速源录音解码不完整。');
  if(endianness()==='BE')data.swap32();
  return new Float32Array(data.buffer,data.byteOffset,samples*channels);
}

export async function retimeAudio({clip,asset,fps,first,end,ffmpeg,file,signal,reverse=false}){
  const offset=clip.timeMap.offsetFrames??0,base=clip.start-offset;
  const time=n=>frames((base+n)/fps)-frames(base/fps);
  const lo=time(first-base),hi=time(end-base),total=time(clip.timeMap.points.at(-1).frame);
  const map=t=>frames(sourceAt(clip,t*fps/hz-offset)/fps);
  const startSample=Math.max(0,map(0)),endSample=map(total);
  // Leave space on both sides of a boundary anchor at either extreme speed.
  const hop=Math.max(1,Math.min(960,Math.floor((endSample-startSample)/3)));
  const block=hop*200;
  const output=await open(file,'wx');
  try{
    for(let start=lo-lo%block;start<hi;start+=block){
      signal?.throwIfAborted();
      const stop=Math.min(total,start+block);
      const from=Math.max(startSample,map(start)-4*hop);
      const to=Math.min(endSample,map(stop)+4*hop);
      const pcm=await readPcm(ffmpeg,asset,from,to,file+'.source',signal);
      // A block boundary can be only a few samples away from the end of
      // a very slow source. Both adjacent hops must fit around the anchor.
      const position=t=>clamp(map(t),startSample+Math.min(t,hop),endSample-Math.min(total-t,hop))-from;
      const values=await stretchBlock({pcm,sourceFirst:0,sourceEnd:to-from,position,start,end:stop,hop,total,signal});
      const piece=values.subarray(Math.max(0,lo-start)*2,Math.min(hi-start,stop-start)*2);
      if(reverse){
        for(let a=0,b=piece.length-2;a<b;a+=2,b-=2){
          const l=piece[a],r=piece[a+1];piece[a]=piece[b];piece[a+1]=piece[b+1];piece[b]=l;piece[b+1]=r;
        }
      }
      const at=(reverse?hi-Math.min(hi,stop):Math.max(lo,start)-lo)*bytes;
      const data=Buffer.from(piece.buffer,piece.byteOffset,piece.byteLength);
      if(endianness()==='BE')data.swap32();
      let written=0;
      while(written<data.length){
        const result=await output.write(data,written,data.length-written,at+written);
        if(!result.bytesWritten)throw Error('变速录音写入失败。');
        written+=result.bytesWritten;
      }
    }
  }finally{await output.close();}
  return [...raw,...inputArgs(file)];
}
