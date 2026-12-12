import {lookFile} from './color-grade.mjs';
// Called after validateAdjustments, before sizing to the destination viewport.
export function transformSource(asset,a){
  if(!a)return {asset,filters:[]};
  const filters=[];
  let {width,height}=asset;
  const even=v=>2*Math.floor(v/2);
  if(a.left||a.right||a.top||a.bottom||a.rotate||a.mirrorX||a.mirrorY){
    if(asset.pixelAspect&&asset.pixelAspect!==1){
      width=Math.max(2,even(width*asset.pixelAspect));
      filters.push('scale='+width+':'+height,'setsar=1');
    }
    if(a.left||a.right||a.top||a.bottom){
      const x=even(width*(a.left||0)/100),y=even(height*(a.top||0)/100);
      width=Math.max(2,even(width*(1-(a.right||0)/100))-x);
      height=Math.max(2,even(height*(1-(a.bottom||0)/100))-y);
      filters.push(`crop=${width}:${height}:${x}:${y}`);
    }
    if(a.rotate===90||a.rotate===270){
      filters.push('transpose='+(a.rotate===90?'clock':'cclock'));
      [width,height]=[height,width];
    }
    if(a.rotate===180)filters.push('hflip','vflip');
    if(a.mirrorX)filters.push('hflip');
    if(a.mirrorY)filters.push('vflip');
    asset={...asset,width,height,pixelAspect:1};
  }
  return {asset,filters};
}

export function grade(a={}){
  const filters=[];
  if(a?.brightness||a?.contrast||a?.saturation)
    filters.push(`eq=brightness=${(a.brightness||0)/200}:contrast=${1+(a.contrast||0)/100}:saturation=${1+(a.saturation||0)/100}`);
  if(a?.temperature)filters.push(`colorbalance=rm=${a.temperature/300}:bm=${-a.temperature/300}:pl=1`);
  if(a?.hue)filters.push('hue=h='+a.hue);
  if(a?.look)filters.push('format=gbrp,lut3d=file='+lookFile(a.look)+':interp=tetrahedral');
  if(a?.sharpness)filters.push('unsharp=5:5:'+a.sharpness/50+':5:5:0');
  if(a?.blur)filters.push('gblur=sigma='+a.blur);
  return filters;
}

// Generate the matte from the ungraded source. Each mask multiplies, never replaces,
// the previous alpha. The final matte is applied after any entrance transition.
export function matteChain(chains,clip,i,maskIndex){
  const a=clip.pictureAdjust||{};
  let source='v'+i,alpha=clip.mask?maskIndex+':v':null;
  if(a.keyColor){
    chains.push(`[${source}]split[fg${i}][key${i}]`,
      `[key${i}]chromakey=0x${a.keyColor.slice(1)}:${(a.similarity??12)/100}:${(a.softness??6)/100},format=yuva420p,alphaextract,format=gray[keyed${i}]`);
    source='fg'+i;
    if(alpha)chains.push(`[keyed${i}][${alpha}]blend=all_mode=multiply[combined${i}]`);
    alpha=(alpha?'combined':'keyed')+i;
  }
  if(a.keyColor&&grade(a).length){
    chains.push(`[${source}]${grade(a).join(',')},format=yuv420p[graded${i}]`);source='graded'+i;
  }
  return {source,apply(input){
    const amount=(a.opacity??100)/100;
    if(alpha){
      chains.push(`[${input}][${alpha}]alphamerge${amount<1?",lut=a='val*"+amount+"'":''}[cut${i}]`);
    }else if(amount<1)chains.push(`[${input}]format=yuva420p,lut=a='val*${amount}'[cut${i}]`);
    else return input;
    return 'cut'+i;
  }};
}

export function audioFilters(clip,fps,first){
  const a=clip.audioAdjust,filters=[];
  if(!a)return filters;
  if(a.lowCut)filters.push('highpass=f=85');
  if(a.bass)filters.push('bass=g='+a.bass);
  if(a.treble)filters.push('treble=g='+a.treble);
  if(a.balance){
    filters.push('aformat=channel_layouts=stereo',`pan=stereo|c0=${1-Math.max(0,a.balance)/100}*c0|c1=${1+Math.min(0,a.balance)/100}*c1`);
  }
  if(a.fadeIn||a.fadeOut){
    const samples=f=>Math.round(f*48000/fps);
    const origin=clip.start-(a.offsetFrames||0),length=samples(origin+(a.totalFrames||clip.duration))-samples(origin);
    filters.push('asetpts=PTS-STARTPTS+'+(samples(first)-samples(origin))+'/SR/TB');
    for(const [type,sec] of [['in',a.fadeIn],['out',a.fadeOut]]){
      if(!sec)continue;
      const count=Math.min(length,Math.max(1,Math.round(sec*48000)));
      filters.push(`afade=t=${type}:ss=${type==='in'?0:length-count}:ns=${count}`);
    }
    filters.push('asetpts=PTS-STARTPTS');
  }
  return filters;
}
