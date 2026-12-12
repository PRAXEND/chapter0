import {outputView} from '../www/tracks.js';
import {createHash} from 'node:crypto';
import {portraitLayout,headline} from './presentation.mjs';

export const timelineFrames=p=>(outputView(p).timeline?.clips||[]).reduce((n,c)=>c.hidden||c.enabled===false?n:Math.max(n,c.start+c.duration),0);
function canonical(value){
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
  return value;
}
function identity(p,pictureOnly){
  p=outputView(p);
  // Only visible/enabled clips contribute. An unrelated import, lock or publication
  // copy edit can coexist with an identical frozen picture and mix.
  const clips=(p.timeline?.clips||[]).filter(c=>!c.hidden&&c.enabled!==false&&(!pictureOnly||['video','graphic','caption'].includes(c.track))).map(({locked,laneId,...clip})=>{
    if(pictureOnly){
      if(clip.envelope?.volume){
        const {volume,...visual}=clip.envelope;
        if(Object.keys(visual).some(k=>k!=='offset'))clip.envelope=visual;else delete clip.envelope;
      }
      for(const key of ['muted','gain','busPan','busCompression','audioAdjust','ducking','pairFades','cutPair','syncTake'])delete clip[key];
    }
    return clip;
  });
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
