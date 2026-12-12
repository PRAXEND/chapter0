// Text remains editable and sidecar-friendly. Units are grapheme clusters,
// not UTF-16 code units, so an emoji or accented character is never split.
export const textModes={none:'同时出现',reveal:'逐字出现',highlight:'逐字强调',progress:'逐字着色',word:'逐词强调'};
export const alignments={left:'左对齐',center:'居中',right:'右对齐'};
export const typeKeys=['align','underline','strike','shadow','shadowColor','typeMode','typeFrames','typeSpan','typeOffset','accent','typeCues'];
export const plainTypeKeys=['fontSize','color','fontFamily','backgroundColor','outlineColor','outlineWidth','bold','italic','letterSpacing'];
const inRange=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
const frame=v=>Number.isSafeInteger(v)&&v>=0&&v<=86400*120;
const pigment=s=>typeof s==='string'&&/^#[\da-f]{6}([\da-f]{2})?$/i.test(s);
export function validateType(clip){
  const s=clip.style||{};
  if(!typeKeys.some(k=>s[k]!=null))return;
  if(!['caption','graphic'].includes(clip.track)||typeof clip.text!=='string'||clip.motion||clip.shape||
    !Object.hasOwn(textModes,s.typeMode??'none')||!Object.hasOwn(alignments,s.align??'center')||
    !inRange(s.shadow??0,0,30)||!['shadowColor','accent'].every(k=>s[k]==null||pigment(s[k]))||
    !['underline','strike'].every(k=>s[k]==null||typeof s[k]==='boolean')||
    !['typeSpan','typeFrames'].every(k=>s[k]==null||frame(s[k])&&s[k]>0)||!frame(s.typeOffset??0))
    throw Error('请检查文字动画、对齐方式、阴影和时长。');
  if(s.typeCues!=null&&(!Array.isArray(s.typeCues)||s.typeCues.length>400||
    !s.typeCues.every((f,i)=>frame(f)&&(!i||f>=s.typeCues[i-1]))))
    throw Error('文字落点须按出现顺序填写非负整数帧。');
  if(s.typeMode&&s.typeMode!=='none'&&clip.text.length>400)throw Error('逐字动画每层最多 400 字，请分句制作。');
}
export function typePlan(clip,patch){
  if(!['caption','graphic'].includes(clip?.track)||!clip.text||clip.motion||clip.shape||!patch||typeof patch!=='object'||
    Array.isArray(patch)||!Object.keys(patch).length||Object.keys(patch).some(k=>![...plainTypeKeys,...typeKeys].includes(k)))
    throw Error('请选择字幕或文字图层，并提供可编辑的文字样式。');
  const style={...clip.style};
  if('typeFrames' in patch||'typeMode' in patch||'typeCues' in patch){
    for(const k of ['typeOffset','typeSpan','typeCues'])delete style[k];
  }
  for(const [k,v] of Object.entries(patch))if(v==null)delete style[k];else style[k]=v;
  if(!['backgroundColor','color','outlineColor'].every(k=>style[k]==null||pigment(style[k]))||
    !['bold','italic'].every(k=>style[k]==null||typeof style[k]==='boolean')||
    style.fontFamily!=null&&!['PingFang SC','Songti SC','Heiti SC','Kaiti SC','Helvetica Neue','Noto Sans SC'].includes(style.fontFamily)||
    !inRange(style.fontSize??48,1,8192)||!inRange(style.letterSpacing??0,-5,30)||!inRange(style.outlineWidth??2,0,20))
    throw Error('请检查字体、颜色、字号、字距和描边。');
  const changes={style,...(clip.track==='caption'?{portraitPlacement:'free'}:{})};
  validateType({...clip,...changes});
  return [{op:'update',id:clip.id,changes}];
}
export function sliceType(c,from){
  const s=c.style;
  if(!s?.typeMode||s.typeMode==='none')return;
  return {...s,typeSpan:s.typeSpan??c.duration,typeOffset:Math.max(0,(s.typeOffset||0)+from)};
}
export function cueSchedule(c){
  const s=c.style||{},mode=s.typeMode;
  if(!mode||mode==='none'||!c.text)return;
  validateType(c);
  const granularity=mode==='word'?'word':'grapheme';
  const units=[];
  for(const {segment} of new Intl.Segmenter('zh',{granularity}).segment(c.text.replace(/\r\n?/g,'\n'))){
    if(units.length&&!segment.trim())units.at(-1).text+=segment;
    else units.push({text:segment});
  }
  const span=s.typeSpan??c.duration,run=s.typeFrames??(mode==='reveal'?Math.ceil(span*.68):span);
  const offset=s.typeOffset||0;
  let prior=0;
  for(const [i,u] of units.entries()){
    prior=Math.max(prior,s.typeCues?.[i]??Math.floor(i*run/units.length));
    u.frame=prior-offset;
  }
  return {mode,units,end:Math.max(prior+1,run)-offset};
}
