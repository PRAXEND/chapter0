import {localKeys,hasMotion} from '../www/envelopes.js';
import {hasAlpha} from '../www/adjustments.js';
import {exposedMaskRegions} from './clip-mask.mjs';
import {viewportRect,normalizedViewport,compositionOrder} from '../www/canvas-tools.js';
export {viewportRect,normalizedViewport,compositionOrder};

export function overlapOnStage(a,b,profile) {
  if(a.track!=='video'||(!a.viewport&&!b.viewport))return true;
  const x=viewportRect(a.viewport,profile), y=viewportRect(b.viewport,profile);
  return x.x<y.x+y.width&&y.x<x.x+x.width&&x.y<y.y+y.height&&y.y<x.y+x.height;
}

function uncovered(area, mask) {
  const x = Math.max(area.x,mask.x), y = Math.max(area.y,mask.y);
  const endX = area.x+area.width, endY = area.y+area.height;
  const right = Math.min(endX,mask.x+mask.width), bottom = Math.min(endY,mask.y+mask.height);
  if (right<=x || bottom<=y) return [area];
  return [
    {x:area.x,y:area.y,width:area.width,height:y-area.y},
    {x:area.x,y:bottom,width:area.width,height:endY-bottom},
    {x:area.x,y,width:x-area.x,height:bottom-y},
    {x:right,y,width:endX-right,height:bottom-y},
  ].filter(r=>r.width>1e-9 && r.height>1e-9);
}

// Work down through the stack. Keep the actual exposed parts of a backdrop
// so movement or a source in a different pane cannot be credited to this shot.
// Evaluate small camera moves frame by frame. Long ramps use bounded
// samples and every explicit key. This is an estimate, never pixel evidence.
export function motionEdges(clip){
  if(!hasMotion(clip))return [];
  const edges=new Set(),stop=clip.start+clip.duration;
  for(const key of ['rotation','offsetX','offsetY','opacity']){
    const keys=localKeys(clip,key);
    for(const [i,k] of keys.entries()){
      const at=clip.start+k.frame,next=keys[i+1];
      if(at>clip.start&&at<stop)edges.add(at);
      if(!next||next.value===k.value||k.ease==='hold')continue;
      const right=Math.min(stop,clip.start+next.frame);
      for(let j=Math.max(clip.start,at)+Math.max(1,Math.ceil(clip.duration/96));j<right;j+=Math.max(1,Math.ceil(clip.duration/96)))edges.add(j);
    }
  }
  return [...edges];
}
export function visiblePanes(shots, profile, at) {
  if(shots.some(s=>hasAlpha(s.clip)))return exposedMaskRegions(shots,profile,normalizedViewport,at);
  const result=[], covered=[];
  for (const shot of [...shots].reverse()) {
    const rect=normalizedViewport(shot.clip.viewport,profile);
    const regions=covered.reduce((areas,mask)=>areas.flatMap(area=>uncovered(area,mask)),[rect]);
    if (!regions.length) continue;
    result.unshift({shot,regions});
    if (rect.width===1 && rect.height===1) break;
    covered.push(rect);
  }
  return result;
}
