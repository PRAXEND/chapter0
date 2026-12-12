// One parameter contract for inspector, project writes, renderer and director.
// [display name, min, max, neutral, step]. No raw filter strings cross this boundary.
import {validLook} from './color-grade.js';
import {validateEnvelopes,hasMotion} from './envelopes.js';
export const pictureRanges={
  opacity:['不透明度 %',0,100,100],brightness:['亮度',-100,100,0],contrast:['对比度',-100,100,0],
  saturation:['饱和度',-100,100,0],temperature:['色温',-100,100,0],hue:['色相 °',-180,180,0],
  sharpness:['锐化',0,100,0],blur:['高斯模糊',0,40,0],mosaic:['马赛克',0,100,0],
  similarity:['抠色范围 %',1,100,12],softness:['边缘柔化 %',0,100,6],
  left:['裁左 %',0,95,0],right:['裁右 %',0,95,0],top:['裁上 %',0,95,0],bottom:['裁下 %',0,95,0]
};
export const audioRanges={
  fadeIn:['淡入 秒',0,60,0,.01],fadeOut:['淡出 秒',0,60,0,.01],balance:['左右平衡',-100,100,0],
  bass:['低频 dB',-12,12,0],lowMid:['250 Hz',-12,12,0],mid:['1 kHz',-12,12,0],presence:['4 kHz',-12,12,0],
  treble:['高频 dB',-12,12,0],denoise:['降噪 dB',0,24,0],deess:['去齿音 %',0,100,0],gate:['噪声门 %',0,100,0]
};
export const blendModes={normal:'正常',multiply:'正片叠底',screen:'滤色',overlay:'叠加',softlight:'柔光',hardlight:'强光',addition:'相加',darken:'变暗',lighten:'变亮',difference:'差值',exclusion:'排除'};
export const hasAlpha=c=>!!(hasMotion(c)||c.pictureAdjust?.blend&&c.pictureAdjust.blend!=='normal'||c.mask||c.pictureAdjust?.keyColor||(c.pictureAdjust?.opacity??100)<100);
const bool=v=>typeof v==='boolean',clock=v=>Number.isSafeInteger(v)&&v>=0&&v<=86400*60;
export const rectangleCorners=()=>[[0,0],[1,0],[1,1],[0,1]];
export function validCorners(corners){
  if(!Array.isArray(corners)||corners.length!==4||!corners.every(p=>Array.isArray(p)&&p.length===2&&
    p.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))return false;
  // A strictly convex, clockwise quad prevents a self-crossing or nearly singular homography.
  return corners.every(([x,y],i)=>{
    const [u,v]=corners[(i+1)%4],[s,t]=corners[(i+2)%4];
    return (u-x)*(t-y)-(v-y)*(s-x)>.002;
  });
}
function fields(obj,ranges,extra){
  if(typeof obj!=='object'||Array.isArray(obj))throw Error('请使用片段调整参数。');
  for(const [k,v] of Object.entries(obj)){
    if(Object.hasOwn(extra,k)&&extra[k](v))continue;
    if(Object.hasOwn(ranges,k)){
      const [label,min,max]=ranges[k];
      if(Number.isFinite(v)&&v>=min&&v<=max)continue;
      throw Error(label+' 须在 '+min+' 到 '+max+' 之间。');
    }
    throw Error('无法识别的片段调整参数。');
  }
}
export function validateAdjustments(c,asset){
  validateEnvelopes(c,asset);
  if(c.layer!=null&&(c.track!=='video'||!Number.isSafeInteger(c.layer)||Math.abs(c.layer)>10000))throw Error('画面层级须为 -10000 到 10000 之间的整数。');
  const p=c.pictureAdjust,a=c.audioAdjust;
  if(c.adjustment!=null){
    if(c.adjustment!==true||c.track!=='graphic'||c.text||c.motion||c.geometry||c.keyframes?.length||c.assetId||c.shape||c.style||c.transition||c.soundDesign)
      throw Error('请将调节层单独放在图形轨道，勿带入素材、样式或文字。');
    if(p&&Object.keys(p).some(k=>!['brightness','contrast','saturation','temperature','hue','sharpness','blur','mosaic','opacity','look'].includes(k)))
      throw Error('调节层仅支持调色、质感和强度。');
  }
  if(p!=null){
    if(c.track!=='video'&&!c.adjustment)throw Error('画面参数只适用于画面轨。');
    fields(p,pictureRanges,{perspective:validCorners,look:validLook,blend:v=>typeof v==='string'&&Object.hasOwn(blendModes,v),mirrorX:bool,mirrorY:bool,rotate:v=>[0,90,180,270].includes(v),keyColor:v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)});
    if((p.left||0)+(p.right||0)>95||(p.top||0)+(p.bottom||0)>95)throw Error('裁剪后每边至少保留 5%。');
  }
  if(a!=null){
    if(!['video','narration','music'].includes(c.track)||!asset?.hasAudio)throw Error('此素材没有可调整的音轨。');
    fields(a,audioRanges,{lowCut:bool,offsetFrames:clock,totalFrames:clock,
      channel:v=>['stereo','mono','left','right','swap'].includes(v),invertPhase:bool,
      fadeInShape:v=>['tri','qsin'].includes(v),fadeOutShape:v=>['tri','qsin'].includes(v)});
    if((a.offsetFrames??0)+c.duration>(a.totalFrames??c.duration))throw Error('淡入淡出时钟超出范围。');
  }
}

// A cut preserves the original envelope, including when a speed ramp creates many audio runs.
export function sectionAudio(c,from,duration){
  const a=c.audioAdjust;
  if(!a?.fadeIn&&!a?.fadeOut)return a;
  const offsetFrames=Math.max(0,(a.offsetFrames||0)+from);
  const extended=Math.max(0,-(a.offsetFrames||0)-from);
  return {...a,offsetFrames,totalFrames:Math.max(offsetFrames+duration,(a.totalFrames||c.duration)+extended)};
}
