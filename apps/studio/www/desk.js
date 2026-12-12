import {curveRuns} from './clip-automation.js';
import {soundEffect,laneFor,lanesOf,groupOf} from './tracks.js';
import {meterFrame} from './audio-meter.js';
import {filterMedia,folders} from './library-tools.js';
import {busNames,route} from './mix-routing.js';
import {blendModes,pictureRanges,audioRanges} from './adjustments.js';
export {placeMedia,editRange} from './splice.js';
import {attachDividers,changeDisplay,displayOptions} from './workspace.js';

const paths={
  target:'M3 10V5Q3 3 5 3H10M14 3H19Q21 3 21 5V10M21 14V19Q21 21 19 21H14M10 21H5Q3 21 3 19V14M8 12H16M12 8V16',
  cameras:'M3 4H10V10H3ZM14 4H21V10H14ZM3 14H10V20H3ZM14 14H21V20H14Z',
  'start-topic':'M10 3H5Q3 3 3 5V9M3 15V19Q3 21 5 21H9M21 15V19Q21 21 19 21H15M10 8L16 12L10 16ZM18 2V8M15 5H21',
  'start-script':'M5 3H14L19 8V11M19 8H14V3M5 3V21H10M8 8H11M8 12H13M8 16H10M14 14L21 17.5L14 21Z',
  'start-interview':'M2 10V14M6 7V17M10 4V20M14 8V16M18 6V18M22 10V14',
  'left-top':'M4 11V5Q4 4 5 4H11M13 20H19Q20 20 20 19V13M14 4H20V10M4 14V20H10M8 12H16M12 8V16',
  down:'M6 9L12 15L18 9',
  locked:'M5 10H19V21H5ZM8 10V7A4 4 0 0 1 16 7V10M12 14V17',
  unlocked:'M5 10H19V21H5ZM8 10V7A4 4 0 0 1 16 7M12 14V17',
  speaker:'M3 9V15H7L13 20V4L7 9ZM16 8Q20 12 16 16M19 5Q25 12 19 19',
  mute:'M3 9V15H7L13 20V4L7 9ZM16 10L21 15M21 10L16 15',
  music:'M8 17V6L20 3V14M8 18A3 3 0 1 1 2 18A3 3 0 1 1 8 18M20 15A3 3 0 1 1 14 15A3 3 0 1 1 20 15',
  eye:'M2 12Q12 -2 22 12Q12 26 2 12ZM15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12Z',
  'eye-off':'M2 12Q12 -2 22 12Q12 26 2 12ZM4 20L20 4',
  grade:'M16 8A5 5 0 1 1 6 8A5 5 0 1 1 16 8M12 15A5 5 0 1 1 2 15A5 5 0 1 1 12 15M22 15A5 5 0 1 1 12 15A5 5 0 1 1 22 15',
  keyframes:'M12 3L21 12L12 21L3 12ZM8 12H16M12 8V16',
  compound:'M4 5H16V16H4ZM8 19H20V9M10 8V13M7.5 10.5H12.5',
  link:'M10 7L12 5A5 5 0 0 1 19 12L16 15M8 9L5 12A5 5 0 0 0 12 19L14 17M9 15L15 9',
  layers:'M4 5H16V16H4ZM8 19H20V9M10 8V13M7.5 10.5H12.5',
  layout:'M4 3H20Q22 3 22 5V19Q22 21 20 21H4Q2 21 2 19V5Q2 3 4 3ZM3 15H21M9 4V14M16 4V14',
  'layout-edit':'M2 4H22V20H2ZM2 14H22M8 4V14M16 4V14',
  'layout-cut':'M2 4H22V20H2ZM2 12H22M16 4V12M5 16H13',
  'layout-mix':'M2 4H22V20H2ZM2 14H22M8 4V14M15 11V8M18 11V6M12 11V9',
  'layout-focus':'M2 4H22V20H2ZM2 16H22M10 7L15 10L10 13Z',
  moon:'M20.7 14.1A9 9 0 0 1 9.9 3.3 9 9 0 1 0 20.7 14.1Z',
  sun:'M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6.4 6.4M17.6 17.6L19 19M5 19L6.4 17.6M17.6 6.4L19 5M16 12A4 4 0 1 1 8 12A4 4 0 1 1 16 12Z',
  render:'M5 12V19Q5 21 7 21H17Q19 21 19 19V12M12 15V3M7 8L12 3L17 8',
  preview:'M8 6L18 12L8 18Z',
  pin:'M5 5H19V17H5ZM2 8V20H16',
  save:'M5 12L10 17L20 7',
  send:'M4 12L12 4L20 12M12 4V20',
  history:'M4 5V10H9M4 10A8.5 8.5 0 1 1 4.7 16M12 7V12L15.5 14',
  menu:'M4 4H20Q22 4 22 6V18Q22 20 20 20H4Q2 20 2 18V6Q2 4 4 4ZM9 4V20M5 8H6M5 12H6',
  assets:'M3 6Q3 4 5 4H10L13 7H19Q21 7 21 9V18Q21 20 19 20H5Q3 20 3 18ZM3 10H21',
  edit:'M3 6H8M16 6H21M3 18H14M19 18H21M11 3V9M16 15V21M4 12H20M5 5V7M19 5V7',
  style:'M12 2L22 8L12 14L2 8ZM2 12L12 18L22 12M2 16L12 22L22 16',
  deliver:'M12 2V15M7 7L12 2L17 7M4 11V19Q4 21 6 21H18Q20 21 20 19V11',
  settings:'M4 7H9M13 7H20M4 17H13M17 17H20M13 7A2 2 0 1 1 9 7A2 2 0 1 1 13 7ZM17 17A2 2 0 1 1 13 17A2 2 0 1 1 17 17Z',
  plus:'M12 5V19M5 12H19',sound:'M3 10V14M7 6V18M11 3V21M15 7V17M19 10V14',
  codex:'M8 5L2 12L8 19M16 5L22 12L16 19M14 4L10 20',search:'M16 16L21 21M18 10.5A7.5 7.5 0 1 1 3 10.5A7.5 7.5 0 1 1 18 10.5Z',
  picture:'M3 5H21V19H3ZM3 16L9 10L14 15L17 12L21 16M16 8H16.5',
  caption:'M4 5H20V19H4ZM7 12H12M15 12H17M7 15H9M12 15H17',
  fx:'M11 3Q11 11 3 12Q11 13 11 21Q12 13 20 12Q12 11 11 3ZM19 3V7M17 5H21',
  undo:'M8 5L3 10L8 15M4 10H14A6 6 0 0 1 20 16V18',redo:'M16 5L21 10L16 15M20 10H10A6 6 0 0 0 4 16V18',
  split:'M5 6L19 18M5 18L19 6M8 6A3 3 0 1 1 2 6A3 3 0 1 1 8 6ZM8 18A3 3 0 1 1 2 18A3 3 0 1 1 8 18Z',
  remove:'M4 6H20M9 6V3H15V6M6 6L7 21H17L18 6M10 10V17M14 10V17',
  ripple:'M2 12H8M5 9L8 12L5 15M22 12H16M19 9L16 12L19 15M12 4V20',
  snap:'M3 5H9V13A3 3 0 0 0 15 13V5H21V13A9 9 0 0 1 3 13ZM3 9H9M15 9H21',
  copy:'M8 8H20V21H8ZM4 16V3H16',paste:'M8 5H5V21H19V5H16M8 3H16V8H8ZM9 12H15M9 16H13',
  loop:'M6 18Q3 18 3 15V9Q3 6 6 6H19M16 3L19 6L16 9M18 6Q21 6 21 9V15Q21 18 18 18H5M8 15L5 18L8 21',
  marker:'M6 21V3H19L16 8L19 13H6',cutBack:'M5 5V19M18 5L9 12L18 19',cutNext:'M19 5V19M6 5L15 12L6 19',
  expand:'M4 10V4H10M14 4H20V10M20 14V20H14M10 20H4V14'
};
export const icon=name=>paths[name]?`<svg class="glyph" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`:'';
const by=id=>document.getElementById(id);
const safeColor=(v,neutral)=>/^#[0-9a-f]{6}$/i.test(v)?v:neutral;
const sliders=(spec,state,keys=Object.keys(spec))=>keys.map(key=>{
  const [name,min,max,neutral,step=1]=spec[key],v=state[key]??neutral;
  return `<label class="fader" data-parameter="${key}"><span>${name}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${v}" id="fx-${key}"><output>${v}</output></label>`;
}).join('');
const toggle=(key,title,on)=>`<label class="check"><input type="checkbox" id="fx-${key}" ${on?'checked':''}>${title}</label>`;
const color=(key,title,v)=>`<label class="swatch">${title}<input type="color" id="fx-${key}" value="${v}"></label>`;
const reset=kind=>`<button type="button" data-reset="${kind}">还原${kind==='sound'?'声音':'画面'}参数</button>`;

export function adjustmentPanel(c,asset,section){
  const a=c.audioAdjust||{},p=c.pictureAdjust||{},st=c.style||{};
  const image=c.track==='video'||c.adjustment?`<details id="picture-controls"><summary>调色与质感</summary>
    ${c.adjustment?sliders(pictureRanges,p,['opacity']):''}
    ${sliders(pictureRanges,p,['brightness','contrast','saturation','temperature','hue','sharpness','blur','mosaic'])}
    ${reset('picture')}</details>
    <details><summary>裁剪、旋转与镜像</summary>
    <div class="actions"><label>旋转 <select id="fx-rotate">${[0,90,180,270].map(v=>`<option value="${v}" ${v===(p.rotate||0)?'selected':''}>${v}°</option>`).join('')}</select></label>
    ${toggle('mirrorX','左右',p.mirrorX)}${toggle('mirrorY','上下',p.mirrorY)}</div>
    ${sliders(pictureRanges,p,['left','right','top','bottom'])}</details>
    <details><summary>层级、透明度与色度抠图</summary>
    <label class="field">层级（数值越大越靠前）<input id="fx-layer" type="number" step="1" min="-10000" max="10000" value="${c.layer??0}"></label>
    <label class="field">混合模式<select id="fx-blend">${Object.entries(blendModes).map(([key,label])=>`<option value="${key}" ${p.blend===key?'selected':''}>${label}</option>`).join('')}</select></label>
    ${sliders(pictureRanges,p,['opacity'])}
    <div class="actions">${toggle('key','抠去指定颜色',p.keyColor)}${color('keyColor','取色',safeColor(p.keyColor,'#00ff00'))}</div>
    ${sliders(pictureRanges,p,['similarity','softness'])}</details>`:'';
  const audio=asset?.hasAudio?`<details><summary>声音 · 淡入淡出与均衡</summary>
    <label class="field">混音总线<select id="fx-bus"><option value="">自动 · ${busNames[route({...c,mixBus:null},asset)]}</option>${Object.entries(busNames).map(([id,n])=>`<option value="${id}" ${c.mixBus===id?'selected':''}>${n}</option>`).join('')}</select></label>
    ${sliders(audioRanges,a,['fadeIn','fadeOut','balance'])}
    <div class="form-grid">${[['fadeInShape','淡入曲线'],['fadeOutShape','淡出曲线']].map(([key,label])=>`<label class="field">${label}<select id="fx-${key}"><option value="tri">线性</option><option value="qsin" ${a[key]==='qsin'?'selected':''}>等功率</option></select></label>`).join('')}</div>
    <label class="field">声道映射<select id="fx-channel">${Object.entries({stereo:'原始立体声',mono:'混为单声道',left:'两侧使用左声道',right:'两侧使用右声道',swap:'交换左右声道'}).map(([key,label])=>`<option value="${key}" ${a.channel===key?'selected':''}>${label}</option>`).join('')}</select></label>
    ${toggle('invertPhase','反转相位',a.invertPhase)}
    <details><summary>均衡、齿音与降噪</summary>${sliders(audioRanges,a,['bass','lowMid','mid','presence','treble','denoise','deess','gate'])}
    ${toggle('lowCut','过滤低频杂音（85 Hz）',a.lowCut)}</details>
    ${c.track==='music'?toggle('duck','人声出现时降低音乐',c.ducking!==false):''}
    <div class="actions">${reset('sound')}</div></details>`:'';
  const text=!c.motion&&['caption','graphic'].includes(c.track)?`<div class="actions caption-paint">
    ${color('fg','文字色',safeColor(st.color,'#ffffff'))}${toggle('box','底色',!!st.backgroundColor)}
    ${color('bg','背景色',safeColor(st.backgroundColor,'#172235'))}</div>
    ${c.shape?'':`<details><summary>字体与描边</summary>
    <label class="field">字体<select id="fx-fontFace">${[['','跟随工程'],['PingFang SC','苹方'],['Songti SC','宋体'],['Kaiti SC','楷体'],['Heiti SC','黑体'],['Helvetica Neue','Helvetica Neue']].map(([name,label])=>`<option value="${name}" ${name===st.fontFamily?'selected':''}>${label}</option>`).join('')}</select></label>
    <div class="actions">${toggle('bold','粗体',st.bold!==false)}${toggle('italic','斜体',st.italic)}${color('outline','描边色',safeColor(st.outlineColor,'#12151b'))}</div>
    ${sliders({edge:['描边宽度',0,20,2,.5],spacing:['字距',-5,30,0,.5]}, {edge:st.outlineWidth,spacing:st.letterSpacing})}
    <small>启用背景色时改用文字底板。</small></details>`}`:'';
  if(!section)return image+audio+text;
  const split=image.indexOf('</details>')+'</details>'.length;
  return {color:image.slice(0,split),picture:c.adjustment?'':image.slice(split),audio,text}[section]||'';
}
export function readAdjustments(c,changed){
  const changes={},value=k=>by('fx-'+k).value,on=k=>by('fx-'+k).checked;
  for(const [field,spec,flags] of [['pictureAdjust',pictureRanges,['mirrorX','mirrorY']],['audioAdjust',audioRanges,['lowCut','invertPhase']]]){
    const data={...c[field]},picture=field==='pictureAdjust';
    let dirty=false;
    for(const k of Object.keys(spec))if(changed('fx-'+k)){
      dirty=true;data[k]=Number(value(k));
      if(k==='fadeIn'||k==='fadeOut'){delete data.offsetFrames;delete data.totalFrames;}
    }
    for(const k of flags)if(changed('fx-'+k)){dirty=true;data[k]=on(k);}
    if(!picture)for(const key of ['channel','fadeInShape','fadeOutShape'])if(changed('fx-'+key)){data[key]=value(key);dirty=true;}
    if(picture&&changed('fx-blend')){dirty=true;data.blend=value('blend');}
    if(picture&&changed('fx-rotate')){dirty=true;data.rotate=Number(value('rotate'));}
    if(picture&&(changed('fx-key')||changed('fx-keyColor'))){
      dirty=true;if(on('key'))data.keyColor=value('keyColor');else delete data.keyColor;
    }
    if(dirty)changes[field]=data;
  }
  if(changed('fx-layer')){
    if(value('layer')==='')throw Error('请填写画面层级。');
    changes.layer=Number(value('layer'));
  }
  if(changed('fx-bus'))changes.mixBus=value('bus')||null;
  if(changed('fx-duck'))changes.ducking=on('duck');
  if(['fg','box','bg','fontFace','bold','italic','edge','spacing','outline'].some(k=>changed('fx-'+k))){
    const st=changes.style={...c.style};
    if(changed('fx-fg'))st.color=value('fg');
    if(changed('fx-box')||changed('fx-bg')){
      if(on('box'))st.backgroundColor=value('bg');else delete st.backgroundColor;
    }
    if(changed('fx-fontFace'))st.fontFamily=value('fontFace');
    if(changed('fx-bold'))st.bold=on('bold');
    if(changed('fx-italic'))st.italic=on('italic');
    if(changed('fx-outline'))st.outlineColor=value('outline');
    if(changed('fx-edge'))st.outlineWidth=Number(value('edge'));
    if(changed('fx-spacing'))st.letterSpacing=Number(value('spacing'));
    if(c.track==='caption')changes.portraitPlacement='free';
  }
  return changes;
}
export function refreshAdjustments(){
  for(const el of document.querySelectorAll('.fader input'))el.nextElementSibling.value=el.value;
}
export function resetAdjustments(kind){
  const sound=kind==='sound',ranges=sound?audioRanges:pictureRanges;
  const values=Object.fromEntries(Object.entries(ranges).map(([k,s])=>[k,s[3]]));
  Object.assign(values,sound?{lowCut:false,invertPhase:false,channel:'stereo',fadeInShape:'tri',fadeOutShape:'tri'}:{mirrorX:false,mirrorY:false,rotate:0,blend:'normal',key:false,keyColor:'#00ff00',layer:0});
  for(const [k,v] of Object.entries(values)){
    const input=by('fx-'+k);
    if(!input||input.disabled)continue;
    if(input.type==='checkbox')input.checked=v;else input.value=v;
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }
}

// Paint a single bitmap per strip. Never scale a full-length waveform
// element to the size of an individual short ramp segment on the timeline.
export function wavePainter(canvas,url,asset,fps){
  const image=new Image(),ctx=canvas.getContext('2d');
  let clip;
  function draw(c){
    clip=c;
    if(!image.naturalWidth)return;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    for(const run of curveRuns(c)){
      const dest=f=>Math.round(canvas.width*(f-c.start)/c.duration);
      const x=dest(run.start),width=dest(run.start+run.duration)-x;
      const k=image.naturalWidth/(asset.duration*fps);
      if(width)ctx.drawImage(image,k*(run.sourceIn||0),0,k*run.duration*(run.speed||1),image.naturalHeight,x,0,width,canvas.height);
    }
  }
  image.onload=()=>{if(clip)draw(clip);};image.src=url;
  return draw;
}

export function separateAudio(c,asset){
  if(c?.track!=='video'||!asset?.hasAudio||c.locked||c.muted)throw Error('请选中已解锁、包含原声且未静音的画面。');
  // One link and one source clock. Rendering independent short tempo
  // segments here would introduce gaps at every hand-drawn speed change.
  const {assetId,start,duration,sourceIn,speed,sampleWindow,timeMap}=c;
  const syncTake=crypto.randomUUID();
  const clip={id:crypto.randomUUID(),track:'narration',assetId,start,duration,sourceIn,speed,syncTake,
    ...(sampleWindow&&{sampleWindow:structuredClone(sampleWindow)}),...(timeMap&&{timeMap:structuredClone(timeMap)}),
    ...c.envelope?.volume&&{envelope:structuredClone({volume:c.envelope.volume,...c.envelope.offset&&{offset:c.envelope.offset}})},
    gain:c.gain??1,hidden:c.hidden,enabled:c.enabled,...c.audioAdjust&&{audioAdjust:structuredClone(c.audioAdjust)}};
  return [{op:'update',id:c.id,changes:{muted:true,syncTake}},{op:'add',clip}];
}

export function detachPlan(p,c,target='narration'){
  const [mute,add]=separateAudio(c,p.assets.find(a=>a.id===c?.assetId));
  const source=laneFor(p,c),dest=lanesOf(p).find(l=>l.id===target&&l.role==='narration');
  if(!dest||dest.locked||source.locked)throw Error('请先选择可编辑的旁白轨，并确认画面轨已解锁。');
  const bus=l=>({muted:!!(l.muted||l.hidden),solo:!!l.solo,pan:l.pan||0,compression:l.compression||0,gainDb:l.gainDb||0});
  const plan=[mute],g=groupOf(p,c.id),mix=bus(source);
  // Don't change the sound of an existing destination track or apply group
  // gain twice. Keep the source bus on a dedicated track when mixes differ.
  if(JSON.stringify(mix)!==JSON.stringify(bus(dest))){
    const lane={id:crypto.randomUUID(),role:'narration',name:'同期声',...mix};
    plan.push({op:'lane-add',lane,index:lanesOf(p).indexOf(dest)});
    add.clip.laneId=lane.id;
  }else if(dest.id!=='narration')add.clip.laneId=dest.id;
  plan.push(add);
  if(g)plan.push({op:'ungroup',id:g.id});
  plan.push({op:'group',group:{id:crypto.randomUUID(),kind:'link',name:'画面与同期声',...g,
    members:[...(g?.members||[c.id]),add.clip.id]}});
  return {plan,selected:add.clip.id,ownTrack:add.clip.laneId!==undefined&&add.clip.laneId!==dest.id,muted:mix.muted};
}
export function parseSrt(text,fps){
  const blocks=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim().split(/\n[ \t]*\n+/);
  if(blocks.length>10000)throw Error('每次最多导入一万条字幕。');
  const stamp=s=>{
    const m=/^(\d{2}):([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(s);
    return m&&+m[1]<25?((+m[1]*60+Number(m[2]))*60+Number(m[3]))*1000+Number(m[4]):NaN;
  };
  return blocks.map((block,i)=>{
    const lines=block.trim().split('\n');
    if(/^\d+$/.test(lines[0]))lines.shift();
    const times=lines.shift().trim().split(/\s*-->\s*/),[a,b]=times.map(stamp);
    const text=lines.join('\n').trim(),start=Math.round(a*fps/1000),end=Math.max(start+1,Math.round(b*fps/1000));
    if(times.length!==2||!(b>a)||end>86400*fps||!text||text.length>4000)
      throw Error('第 '+(i+1)+' 条字幕无效。请检查起止时间和文字，未导入任何行。');
    return {op:'add',clip:{id:crypto.randomUUID(),track:'caption',text,start,duration:end-start}};
  });
}


export function bindWorkspace(view){
  const desk=document.querySelector('.workspace'),grip=by('deck-grip');
  // The upper deck and timeline both stay reachable on small native windows.
  const resize=height=>{
    const max=Math.max(132,desk.clientHeight-202),min=Math.min(max,174);
    const h=Math.round(Math.min(max,Math.max(min,height)));
    desk.style.setProperty('--rail-height',h+'px');
    grip.setAttribute('aria-valuenow',h);
    grip.setAttribute('aria-valuemin',min);grip.setAttribute('aria-valuemax',max);
  };
  const detach=attachDividers(desk);
  const auto=()=>{
    const pref=displayOptions();
    resize(pref.rail||Math.min(420,Math.max(innerHeight<=700?230:295,innerHeight*({cut:.48,focus:.27,mix:.41}[pref.layout]||.36))));
  };
  auto();
  const observer=new ResizeObserver(auto);observer.observe(desk);
  const side=desk.querySelector('.right-deck');
  const compact=new ResizeObserver(()=>side.classList.toggle('compact',side.clientHeight<410));compact.observe(side);
  let anchor;
  grip.onpointerdown=e=>{
    if(e.button!==0)return;
    e.preventDefault();anchor={y:e.clientY,h:desk.querySelector('.timeline').offsetHeight};grip.setPointerCapture(e.pointerId);
  };
  grip.onpointermove=e=>{if(anchor)resize(view.rail=anchor.h+anchor.y-e.clientY);};
  grip.onlostpointercapture=grip.onpointercancel=()=>{if(anchor)changeDisplay({rail:desk.querySelector('.timeline').offsetHeight});anchor=null;};
  grip.ondblclick=()=>{delete view.rail;changeDisplay({rail:0});auto();};
  grip.onkeydown=e=>{
    if(!['ArrowUp','ArrowDown','Home'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    if(e.key==='Home')grip.ondblclick();
    else{resize(view.rail=desk.querySelector('.timeline').offsetHeight+(e.key==='ArrowUp'?20:-20));changeDisplay({rail:desk.querySelector('.timeline').offsetHeight});}
  };
  desk.onclick=e=>{
    const tab=e.target.closest('button[data-pane]'),reset=e.target.closest('[data-reset]');
    if(tab)showPane(view,tab.dataset.pane);
    if(reset)resetAdjustments(reset.dataset.reset);
  };
  showPane(view,view.pane||'conversation');
  return ()=>{observer.disconnect();compact.disconnect();detach();};
}
export function showPane(view,which){
  const desk=document.querySelector('.workspace');if(!desk)return;
  view.pane=desk.dataset.pane=which;
  for(const b of desk.querySelectorAll('button[data-pane]'))b.setAttribute('aria-pressed',String(b.dataset.pane===which));
  for(const panel of desk.querySelectorAll('[data-panel]'))panel.inert=panel.dataset.panel!==which;
  if(which==='mixer')meterFrame(by('mixer'),view.frame);
}
export const assetMime='application/x-studio-asset';
export function mediaShelf(p,view,esc){
  const holder=by('media-list');
  const kind={audio:'音频',video:'视频',image:'图片'},all=p.assets;
  const options=[['','全部'],['video','视频'],['image','图片'],['audio','音频'],['starred','收藏'],['unused','未用'],...folders(p).map(name=>['folder:'+name,name])];
  if(!options.some(([key])=>key===view.kind))view.kind='';
  by('media-filter').innerHTML=options.map(([key,name])=>`<option value="${esc(key)}">${esc(name)}</option>`).join('');
  const {matches,index}=filterMedia(p,view);
  by('media-count').textContent=all.length;
  const camera=by('camera-switch');
  if(camera){
    camera.disabled=all.filter(a=>a.kind==='video').length<2;
    camera.title=camera.disabled?'导入两份录像后可使用多机位剪辑':'多机位剪辑与同期声对齐';
  }
  by('media-filter').value=view.kind||'';by('media-query').value=view.query||'';
  const time=n=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');
  const before=holder.scrollTop;
  holder.innerHTML=matches.map(a=>{
    const endpoint='/api/projects/'+encodeURIComponent(p.id)+'/assets/'+encodeURIComponent(a.id);
    const src=a.kind==='audio'?endpoint+'/waveform':endpoint+'/thumb?ms='+Math.round(a.kind==='video'?Math.min(1,a.duration*.2)*1000:0);
    return `<article draggable="true" data-media="${esc(a.id)}" title="${esc(a.name)} · 拖入时间线">
      <button class="media-preview" data-act="asset-play" data-id="${esc(a.id)}" aria-label="查看 ${esc(a.name)}">
        <img class="media-${a.kind}" src="${esc(src)}" loading="lazy" draggable="false" alt="">
        <small>${a.kind==='image'?kind[a.kind]:(soundEffect(a)?'音效 · ':'')+time(a.duration)}</small></button>
      <button class="media-add" data-act="insert-here" data-id="${esc(a.id)}" title="在播放头加入 ${esc(a.name)}" aria-label="在播放头加入 ${esc(a.name)}">${icon('plus')}</button>
      <span>${index.get(a.id)?.favorite?'<b title="已收藏">★</b> ':''}${esc(a.name)}</span></article>`;
  }).join('')||`<p class="help">${all.length?'没有匹配的素材。':'导入视频、音频或图片，拖到下方时间线开始剪辑。'}</p>`;
  holder.scrollTop=before;
  holder.ondragstart=e=>{
    const item=e.target.closest('[data-media]');if(!item)return;
    e.dataTransfer.effectAllowed='copy';
    e.dataTransfer.setData(assetMime,JSON.stringify({project:p.id,id:item.dataset.media}));
  };
  by('media-query').oninput=e=>{view.query=e.target.value;mediaShelf(p,view,esc);};
  by('media-filter').onchange=e=>{view.kind=e.target.value;mediaShelf(p,view,esc);};
}
export function addMedia(a,start,fps,track=a.kind==='audio'?'music':'video'){
  if(!a||!(track==='video'?a.kind!=='audio':['narration','music'].includes(track)&&a.hasAudio))throw Error('请把画面拖到画面轨，声音拖到旁白或音乐轨。');
  return {id:crypto.randomUUID(),assetId:a.id,track,start,...soundEffect(a)&&{role:'sfx'},sourceIn:0,duration:Math.max(1,Math.round((a.kind==='image'?4:a.duration)*fps)),gain:1,speed:1};
}
