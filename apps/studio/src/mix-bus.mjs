import {open,statfs} from 'node:fs/promises';
import {endianness} from 'node:os';

const frameBytes=2*Float32Array.BYTES_PER_ELEMENT;
const blockBytes=256*1024;

// One sparse file per bus. Always release a decoded clip before decoding
// the next one, so 4,000 cuts need no more temporary space than 4 cuts.
export async function reserveMix(work,samples,count,maxClip){
  const free=await statfs(work);
  const temporary=frameBytes*(count*samples+Math.max(maxClip,2*samples));
  if(free.bavail*free.bsize<temporary+64*1024*1024)
    throw Error('本次混音需要约 '+Math.ceil(temporary/1024/1024)+' MB 可用空间。请缩短区间或腾出磁盘空间。');
}

async function read(handle,buffer,bytes,position){
  let done=0;
  while(done<bytes){
    const {bytesRead}=await handle.read(buffer,done,bytes-done,position+done);
    if(!bytesRead)throw Error('临时混音数据不完整。');
    done+=bytesRead;
  }
}

export async function addToBus(bus,pcm,samples,offset,length,create,signal){
  if(![samples,offset,length].every(n=>Number.isSafeInteger(n)&&n>=0)||offset+length>samples)
    throw Error('声音片段超出混音时钟。');
  signal?.throwIfAborted();
  const output=await open(bus,create?'wx+':'r+');
  try{
    if(create)await output.truncate(samples*frameBytes);
    const input=await open(pcm,'r');
    try{
      const size=(await input.stat()).size;
      if(!size||size%frameBytes!==0)throw Error('声音片段没有完整采样。');
      const limit=Math.min(length*frameBytes,size),step=Math.min(blockBytes,limit);
      const before=Buffer.alloc(step),part=Buffer.alloc(step);
      const a=new Float32Array(before.buffer),b=new Float32Array(part.buffer);
      for(let pos=0;pos<limit;pos+=step){
        signal?.throwIfAborted();
        const bytes=Math.min(limit-pos,step),at=offset*frameBytes+pos;
        await read(input,part,bytes,pos);
        if(!create){
          await read(output,before,bytes,at);
          if(endianness()==='LE'){
            for(let i=0;i<bytes/4;i++)b[i]+=a[i];
          }else{
            for(let i=0;i<bytes;i+=4)part.writeFloatLE(before.readFloatLE(i)+part.readFloatLE(i),i);
          }
        }
        let done=0;
        while(done<bytes){
          const {bytesWritten}=await output.write(part,done,bytes-done,at+done);
          if(!bytesWritten)throw Error('混音写入失败，请检查剩余储存空间。');
          done+=bytesWritten;
        }
      }
    }finally{await input.close();}
  }finally{await output.close();}
}

// The foreground and bed are already placed on the same interleaved 48 kHz
// sample grid. Maintaining one RMS state across blocks avoids filter-scheduler
// EOF races and ensures that tapping a bus never changes the last packet.
export async function duckMusic(music,voice,samples,{duck=100,attack=12,release=320},signal){
  if(!duck||!voice||!music)return;
  const fg=await open(voice,'r');
  try{
    const bg=await open(music,'r+');
    try{
      const a=Buffer.alloc(blockBytes),b=Buffer.alloc(blockBytes);
      const key=new Float32Array(a.buffer,a.byteOffset,a.length/4),bed=new Float32Array(b.buffer,b.byteOffset,b.length/4);
      const rising=1-Math.exp(-4/(48*attack)),falling=1-Math.exp(-4/(48*release));
      const ratio=1+7*duck/100,threshold=.025**2,power=(1/ratio-1)/2;
      let current=0;
      for(let at=0;at<samples*frameBytes;at+=blockBytes){
        signal?.throwIfAborted();
        const bytes=Math.min(blockBytes,samples*frameBytes-at);
        await Promise.all([read(fg,a,bytes,at),read(bg,b,bytes,at)]);
        if(endianness()!=='LE'){a.swap32();b.swap32();}
        for(let i=0;i<bytes/4;i+=2){
          const magnitude=(Math.abs(key[i])+Math.abs(key[i+1]))*.5;
          const target=magnitude*magnitude;
          current+=(target-current)*(target>current?rising:falling);
          if(current>threshold){
            const scale=Math.pow(current/threshold,power);
            bed[i]*=scale;bed[i+1]*=scale;
          }
        }
        if(endianness()!=='LE')b.swap32();
        let done=0;
        while(done<bytes){
          const {bytesWritten}=await bg.write(b,done,bytes-done,at+done);
          if(!bytesWritten)throw Error('音乐避让写入失败，请检查存储空间。');
          done+=bytesWritten;
        }
      }
    }finally{await bg.close();}
  }finally{await fg.close();}
}
