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

// Route one constant-length PCM file per category, not one open descriptor per
// clip. A fixed bed shares musical processing but bypasses the voice follower.
// Post-fader taps retain the sidechain. Lane stems bypass mix processing.
export function mixGraph(paths,master={},fps,first,{preMaster=false,busId=null,tap=null}={}){
  const settings=preMaster?{}:master.buses||{};
  validateBuses(settings);
  const inputs=[],src={},filters=[];
  if(busId==='music'&&(!paths.music||settings.music?.duck===0))paths={music:paths.music,fixed:paths.fixed};
  for(const role of [...busKeys,'fixed']){
    if(!paths[role])continue;
    src[role]='['+inputs.length+':a]';inputs.push(paths[role]);
  }
  const channels={};
  function assign(id,source){
    if(!source)return;
    const chain=preMaster?'anull':channel(settings[id]||{},fps,first);
    const mute=audible(settings,id)?'':',volume=0';
    filters.push(source+chain+mute+'[out_'+id+']');
    channels[id]='[out_'+id+']';
  }
  for(const name of ['voice','ambience','effects'])assign(name,src[name]);
  const {duck=100,attack=12,release=320}=settings.music||{};
  if(!preMaster&&duck&&src.music&&src.voice){
    if(busId!=='music')filters.push('[out_voice]asplit[voice][key]');
    filters.push(src.music+(busId==='music'?'[out_voice]':'[key]')+'sidechaincompress=threshold=0.025:ratio='+
      round(1+7*duck/100)+':attack='+attack+':release='+release+'[dipped]');
    if(busId==='music')delete channels.voice;else channels.voice='[voice]';
    src.music='[dipped]';
  }
  if(src.music&&src.fixed){
    filters.push(src.music+src.fixed+'amix=inputs=2:normalize=0[music]');
    assign('music','[music]');
  }else assign('music',src.music||src.fixed);

  if(tap){
    for(const [id,v] of Object.entries(channels)){
      filters.push(v+'asplit[main_'+id+'][pre_'+id+']','[pre_'+id+']atrim=start_sample='+tap.start+
        ':end_sample='+tap.end+',asetpts=PTS-STARTPTS[tap_'+id+']');
      channels[id]='[main_'+id+']';
      tap.keys.push(id);
    }
  }
  if(busId){
    for(const [k,v] of Object.entries(channels))if(k!==busId)filters.push(v+'anullsink');
    if(!channels[busId])return {inputs:[],filters:[]};
    filters.push(channels[busId]+'anull[out]');
  }else{
    const streams=busKeys.map(k=>channels[k]).filter(Boolean);
    const merge=streams.length>1?'amix=inputs='+streams.length+':normalize=0,':'';
    const post=[];
    if(master.gainDb)post.push('volume='+round(decibels(master.gainDb)));
    if(master.compression)post.push(compression(master.compression));
    post.push(master.limiter==null?'alimiter=limit=0.96:latency=1':
      'alimiter=limit='+round(decibels(master.limiter))+':latency=1:level=0');
    filters.push(streams.join('')+merge+(preMaster?'anull':post.join(','))+'[out]');
  }
  return {inputs,filters};
}
