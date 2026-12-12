import {lookFile} from './color-grade.mjs';
// Called after validateAdjustments, before sizing to the destination viewport.
export function transformSource(asset,a){
  if(!a)return {asset,filters:[]};
  const filters=[];
  let {width,height}=asset;
  const even=v=>2*Math.floor(v/2);
  if(a.left||a.right||a.top||a.bottom||a.rotate||a.mirrorX||a.mirrorY||a.perspective){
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
    if(a.perspective){
      const values=[0,1,3,2].flatMap((k,i)=>{
        const [x,y]=a.perspective[k];
        return ['x'+i+'=W*'+x.toFixed(8),'y'+i+'=H*'+y.toFixed(8)];
      });
      filters.push('perspective=sense=source:interpolation=cubic:'+values.join(':'));
    }
    asset={...asset,width,height,pixelAspect:1};
  }
  return {asset,filters};
}

export function grade(a={},master10=false){
  const filters=[];
  if(a?.brightness||a?.contrast||a?.saturation)
    if(master10){
      // eq only negotiates 8-bit YUV. Keep neutral chroma at code 512.
      const tone=(s,v=0)=>"'clip((val-512)*"+(1+(s||0)/100)+"+512+"+v+",0,1023)'";
      const chroma=tone(a.saturation);
      filters.push('format=yuv422p10le,lutyuv=y='+tone(a.contrast,(a.brightness||0)*1023/200)+':u='+chroma+':v='+chroma);
    }else filters.push(`eq=brightness=${(a.brightness||0)/200}:contrast=${1+(a.contrast||0)/100}:saturation=${1+(a.saturation||0)/100}`);
  if(a?.temperature)filters.push(`colorbalance=rm=${a.temperature/300}:bm=${-a.temperature/300}:pl=1`);
  if(a?.hue)filters.push('hue=h='+a.hue);
  if(a?.look)filters.push((master10?'format=gbrp16le':'format=gbrp')+',lut3d=file='+lookFile(a.look)+':interp=tetrahedral');
  if(a?.sharpness)filters.push('unsharp=5:5:'+a.sharpness/50+':5:5:0');
  if(a?.blur)filters.push('gblur=sigma='+a.blur);
  if(a?.mosaic){
    const size=Math.max(2,Math.round(a.mosaic));
    filters.push('pixelize=w='+size+':h='+size+':mode=avg');
  }
  return filters;
}

// FFmpeg alphamerge only accepts 8-bit video. Copy the three 10-bit
// picture planes and feed the fourth from the full-range mask instead.
export function mergeAlpha(chains,input,mask,out,master10,shortest=false,amount=1){
  const gain=amount<1?",lut=a='val*"+amount+"'":'';
  if(!master10){
    chains.push(`[${input}][${mask}]alphamerge${shortest?'=shortest=1':''}${gain}[${out}]`);
    return;
  }
  chains.push(`[${input}]format=yuv422p10le,setsar=1[ink_${out}]`,
    `[${mask}]scale=in_range=full:out_range=full,format=yuv422p10le,setsar=1[key_${out}]`,
    `[ink_${out}][key_${out}]mergeplanes=format=yuva422p10le:map1p=1:map2p=2:map3s=1${gain}[${out}]`);
}

// Generate the matte from the ungraded source. Each mask multiplies, never replaces,
// the previous alpha. The final matte is applied after any entrance transition.
export function matteChain(chains,clip,i,maskIndex,animatedMask,master10=false){
  const a=clip.pictureAdjust||{};
  let source='v'+i,alpha=clip.mask?(animatedMask||maskIndex+':v'):null;
  if(a.keyColor){
    chains.push(`[${source}]split[fg${i}][key${i}]`,
      `[key${i}]chromakey=0x${a.keyColor.slice(1)}:${(a.similarity??12)/100}:${(a.softness??6)/100},format=yuva420p,alphaextract,format=gray[keyed${i}]`);
    source='fg'+i;
    if(alpha)chains.push(`[keyed${i}][${alpha}]blend=all_mode=multiply[combined${i}]`);
    alpha=(alpha?'combined':'keyed')+i;
  }
  if(a.keyColor&&grade(a).length){
    chains.push(`[${source}]${grade(a,master10).join(',')},format=${master10?'yuv422p10le':'yuv420p'}[graded${i}]`);source='graded'+i;
  }
  return {source,apply(input){
    const amount=(a.opacity??100)/100;
    if(alpha){
      mergeAlpha(chains,input,alpha,'cut'+i,master10,false,amount);
    }else if(amount<1)chains.push(`[${input}]format=${master10?'yuva422p10le':'yuva420p'},lut=a='val*${amount}'[cut${i}]`);
    else return input;
    return 'cut'+i;
  }};
}

export function audioFilters(clip,fps,first){
  const a=clip.audioAdjust||{},filters=[];
  if(a.channel&&a.channel!=='stereo'){
    const sides={mono:'c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1',left:'c0=c0|c1=c0',right:'c0=c1|c1=c1',swap:'c0=c1|c1=c0'};
    filters.push('aformat=channel_layouts=stereo','pan=stereo|'+sides[a.channel]);
  }
  if(a.invertPhase)filters.push('volume=-1');
  if(a.lowCut)filters.push('highpass=f=85');
  // afftdn buffers 25 ms. Pad before the filter to keep the end of the
  // original and drop exactly that initial latency on our 48 kHz clock.
  if(a.denoise)filters.push('apad=pad_len=1200','afftdn=nr='+Math.max(.01,a.denoise)+':nf=-35:tn=1',
    'atrim=start_sample=1200','asetpts=PTS-STARTPTS');
  if(a.gate)filters.push('agate=threshold='+Number((.001+.00042*a.gate).toFixed(6))+':range=0.05:attack=6:release=180:ratio=2.5');
  if(a.deess)filters.push('deesser=i='+a.deess/100+':m=0.65:f=0.52');
  for(const [key,hz] of [['lowMid',250],['mid',1000],['presence',4000]]){
    if(a[key])filters.push('equalizer=f='+hz+':t=q:w=1:g='+a[key]);
  }
  if(a.bass)filters.push('bass=g='+a.bass);
  if(a.treble)filters.push('treble=g='+a.treble);
  if(a.balance){
    filters.push('aformat=channel_layouts=stereo',`pan=stereo|c0=${1-Math.max(0,a.balance)/100}*c0|c1=${1+Math.min(0,a.balance)/100}*c1`);
  }
  // A paired cut may coexist with an authored fade whose origin survived a
  // split or an outside trim. Multiply the two gains on separate sample grids.
  if(clip.pairFades){
    const samples=f=>Math.round(f*48000/fps);
    for(const type of ['in','out']){
      const fade=clip.pairFades[type];if(!fade)continue;
      const n=fade.frames;
      if(!Number.isSafeInteger(n)||n<1||n>clip.duration)throw Error('交叉淡化时长无效。');
      const begin=type==='in'?clip.start:clip.start+clip.duration-n;
      const start=samples(begin)-samples(clip.start),count=samples(begin+n)-samples(begin);
      filters.push('asetpts=PTS-STARTPTS+'+(samples(first)-samples(clip.start))+'/SR/TB',
        `afade=t=${type}:ss=${start}:ns=${count}`+(fade.shape==='qsin'?':curve=qsin':''),'asetpts=PTS-STARTPTS');
    }
  }
  if(a.fadeIn||a.fadeOut){
    const samples=f=>Math.round(f*48000/fps);
    const origin=clip.start-(a.offsetFrames||0),length=samples(origin+(a.totalFrames||clip.duration))-samples(origin);
    filters.push('asetpts=PTS-STARTPTS+'+(samples(first)-samples(origin))+'/SR/TB');
    for(const [type,sec] of [['in',a.fadeIn],['out',a.fadeOut]]){
      if(!sec)continue;
      const count=Math.min(length,Math.max(1,Math.round(sec*48000)));
      const shape=type==='in'?a.fadeInShape:a.fadeOutShape;
      filters.push(`afade=t=${type}:ss=${type==='in'?0:length-count}:ns=${count}`+(shape==='qsin'?':curve=qsin':''));
    }
    filters.push('asetpts=PTS-STARTPTS');
  }
  return filters;
}
