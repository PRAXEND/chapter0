import {outputView} from '../www/tracks.js';
import {createHash} from 'node:crypto';
import {portraitLayout,headline,portraitEnding} from './presentation.mjs';

export const timelineFrames=p=>(outputView(p).timeline?.clips||[]).reduce((n,c)=>c.hidden||c.enabled===false?n:Math.max(n,c.start+c.duration),0);
function canonical(value){
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
  return value;
}
const forScreen=({locked,laneId,...clip})=>{
    if(clip.envelope?.volume){
        const {volume,...visual}=clip.envelope;
        if(Object.keys(visual).some(k=>k!=='offset'))clip.envelope=visual;else delete clip.envelope;
      }
      for(const key of ['muted','gain','mixBus','busPan','busCompression','audioAdjust','ducking','pairFades','cutPair','syncTake'])delete clip[key];
  return clip;
};
const hash=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
function forSound({locked,laneId,framing,fit,pictureAdjust,viewport,transition,mask,effects,pictureEffects,visualFx,parentMotion,interpolation,...clip}){
  if(clip.envelope?.volume)clip.envelope={offset:clip.envelope.offset,volume:clip.envelope.volume};
  else delete clip.envelope;
  return clip;
}

export function soundRange(fromFrame,toFrame,total,fps){
  return {mixStart:Math.max(0,fromFrame-Math.ceil(3*fps)),mixEnd:Math.min(total,toFrame+Math.ceil(fps))};
}

// A cache key is not an editing credential. Calculate it from the resolved
// stack (including track solo, gain, order and adjacent cross-fades) and
// retain the same decoder/de-click margins as renderMix.
export function windowIdentity(p,fromFrame,toFrame,{proxies,quality='source',still=false}={}){
  p=outputView(p);
  const total=timelineFrames(p),fps=p.profile.fps,layout=portraitLayout(p);
  const {mixStart,mixEnd}=soundRange(fromFrame,toFrame,total,fps);
  const ending=layout&&portraitEnding(total,fps);
  const active=p.timeline.clips.filter(c=>c.enabled!==false&&!c.hidden);
  const picture=active.filter(c=>['video','graphic','caption'].includes(c.track)&&c.start<toFrame&&c.start+c.duration>fromFrame).map(forScreen);
  const audio=still?[]:active.filter(c=>['video','narration','music'].includes(c.track)&&!c.muted&&(c.gain??1)>0&&c.start<mixEnd&&c.start+c.duration>mixStart).map(forSound);
  const index=new Map((p.assets||[]).map(a=>[a.id,a]));
  const keys=new Set();
  function sources(clips,visual){
    return [...new Set(clips.map(c=>c.assetId).filter(Boolean))].sort().map(id=>{
      const a=index.get(id),proxy=visual&&proxies?.get(id);
      keys.add(id);
      return [id,a?.sha256||['unverified',p.revision,a?.path],a?.kind,proxy?.hash||proxy?.path];
    });
  }
  const video=hash([p.profile,fromFrame,toFrame,quality,picture,sources(picture,true),p.settings?.captionDisplay==='sidecar',
    layout&&[layout.id,headline(p),toFrame>ending.fade?total:null]]);
  const sound=still?null:hash([fps,mixStart,mixEnd,fromFrame,toFrame,audio,sources(audio,false),p.timeline.master,
    ending&&mixEnd>ending.musicFade?ending:null]);
  return {video,sound,keys:[...keys]};
}

function identity(p,pictureOnly){
  p=outputView(p);
  // Only visible/enabled clips contribute. An unrelated import, lock or publication
  // copy edit can coexist with an identical frozen picture and mix.
  const clips=(p.timeline?.clips||[]).filter(c=>!c.hidden&&c.enabled!==false&&(!pictureOnly||['video','graphic','caption'].includes(c.track))).map(pictureOnly?forScreen:({locked,laneId,...clip})=>clip);
  const ids=new Set(clips.map(c=>c.assetId).filter(Boolean));
  const sources=(p.assets||[]).filter(a=>ids.has(a.id)).map(a=>[a.id,a.sha256,a.kind]).sort((a,b)=>a[0].localeCompare(b[0]));
  if(pictureOnly&&(sources.length!==ids.size||sources.some(source=>!/^[a-f0-9]{64}$/.test(source[1]))))return null;
  const layout=portraitLayout(p);
  const graph=[p.profile,timelineFrames(p),clips,sources,p.settings?.captionDisplay==='sidecar',layout&&[layout.id,headline(p)]];
  if(!pictureOnly&&p.timeline?.master)graph.push(p.timeline.master);
  return createHash('sha256').update(JSON.stringify(canonical(graph))).digest('hex');
}

export const playbackIdentity=p=>identity(p,false);
export const pictureIdentity=p=>identity(p,true);
