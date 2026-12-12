import {open,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';

// Accept the exact mono PCM header produced by the local recorder. A recording
// never supplies a path, codec, remote URL or shell argument from the client.
export const waveLimit=44+96000*600*2;
export async function readRecording(file){
  const size=(await stat(file)).size;
  const reject=()=>{throw Object.assign(Error('仅支持 0.1 秒到 10 分钟的本机单声道 WAV 录音。'),{status:422});};
  if(size<=44||size>waveLimit||(size&1))reject();
  const header=Buffer.alloc(44),reader=await open(file,'r');
  try{if((await reader.read(header,0,44,0)).bytesRead!==44)reject();}
  finally{await reader.close();}
  const rate=header.readUInt32LE(24);
  if(header.toString('ascii',0,4)!=='RIFF'||header.readUInt32LE(4)!==size-8||
     header.toString('ascii',8,16)!=='WAVEfmt '||header.readUInt32LE(16)!==16||
     header.readUInt16LE(20)!==1||header.readUInt16LE(22)!==1||
     rate<16000||rate>96000||header.readUInt32LE(28)!==rate*2||
     header.readUInt16LE(32)!==2||header.readUInt16LE(34)!==16||
     header.toString('ascii',36,40)!=='data'||header.readUInt32LE(40)!==size-44)reject();
  const duration=(size-44)/(rate*2);
  if(duration<.1||duration>600)reject();
  const hash=createHash('sha256');
  for await(const block of createReadStream(file))hash.update(block);
  return {sha256:hash.digest('hex'),size,duration,sampleRate:rate};
}
