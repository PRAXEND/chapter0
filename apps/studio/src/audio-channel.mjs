import path from 'node:path';
import {stat,unlink} from 'node:fs/promises';
import {ffBase,run,inputArgs} from './media-runtime.mjs';
import {addToBus,duckMusic} from './mix-bus.mjs';
import {audioFilters} from './adjustments.mjs';
import {volumeFilter} from './envelopes.mjs';
import {busKeys,audible,validateBuses} from '../www/mix-routing.js';
import {decibels} from '../www/tracks.js';

const round=v=>Number(v.toFixed(8));
const compression=amount=>'acompressor=threshold=0.15:ratio='+round(1+7*amount/100)+':attack=12:release=150';
function channel(b,fps,first){
  const out=audioFilters({audioAdjust:{...b,balance:b.pan}},fps,first);
  if(b.compression)out.push(compression(b.compression));
  if(b.gainDb)out.push('volume='+round(decibels(b.gainDb)));
  if(b.automation)out.push(volumeFilter({start:0,envelope:{volume:b.automation}},fps,first));
  return out.length?out.join(','):'anull';
}

// Process every bus to completion before summing. FFmpeg's parallel
// asplit / sidechaincompress / amix diamond can lose the last input buffer
// if one consumer reaches EOF early. Monitoring is a read-only tap here.
export async function finishBuses(paths,{work,master,fps,first,preMaster,busId,tap,samples,ffmpeg,signal}){
  const settings=preMaster?{}:master.buses||{};
  validateBuses(settings);
  const mix=path.join(work,'mix.wav');
  const raw=file=>['-f','f32le','-ar','48000','-ac','2',...inputArgs(file)];
  async function processBus(id,file){
    if(!file||!audible(settings,id))return null;
    const fx=channel(settings[id]||{},fps,first);
    if(fx!=='anull'){
      const out=path.join(work,id+'-post.f32');
      await run(ffmpeg,[...ffBase,...raw(file),'-af',fx+',apad,atrim=end_sample='+samples,'-c:a','pcm_f32le',
        '-ar','48000','-ac','2','-f','f32le',out],{signal});
      if((await stat(out)).size!==samples*8)throw Error('总线处理后的采样数不一致。');
      await unlink(file);file=out;
    }
    if(tap){
      await run(ffmpeg,[...ffBase,...raw(file),'-af','atrim=start_sample='+tap.start+':end_sample='+tap.end+
        ',asetpts=PTS-STARTPTS','-c:a','pcm_f32le','-rf64','auto',path.join(tap.directory,id+'.wav')],{signal});
      tap.keys.push(id);
    }
    return file;
  }
  const channels={voice:await processBus('voice',paths.voice)};
  if(!preMaster)await duckMusic(paths.music,channels.voice,samples,settings.music||{},signal);
  if(paths.music&&paths.fixed)await addToBus(paths.music,paths.fixed,samples,0,samples,false,signal);
  channels.music=await processBus('music',paths.music||paths.fixed);
  for(const id of ['ambience','effects'])channels[id]=await processBus(id,paths[id]);
  let total;
  for(const id of busKeys){
    const file=channels[id];if(!file||busId&&busId!==id)continue;
    if(!total)total=file;
    else await addToBus(total,file,samples,0,samples,false,signal);
  }
  const filters=[];
  if(!preMaster&&!busId){
    if(master.gainDb)filters.push('volume='+round(decibels(master.gainDb)));
    if(master.compression)filters.push(compression(master.compression));
    filters.push(master.limiter==null?'alimiter=limit=0.96:latency=1':
      'alimiter=limit='+round(decibels(master.limiter))+':latency=1:level=0');
  }
  const input=total?raw(total):['-f','lavfi','-i','anullsrc=r=48000:cl=stereo'];
  await run(ffmpeg,[...ffBase,...input,'-af',[...filters,'apad','atrim=end_sample='+samples].join(','),
    '-c:a',preMaster||busId?'pcm_f32le':'pcm_s24le','-rf64','auto',mix],{signal});
  return mix;
}
