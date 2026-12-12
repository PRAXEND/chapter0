import {alignments,textModes,typePlan} from './type-design.js';
import {sheet} from './track-panel.js';
import {draftSurface} from './frame-tools.js';

const options=dict=>Object.entries(dict).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
export const typeControls=`<div class="draw-row">
  <label>锚点<select name="align">${options(alignments)}</select></label>
  <label>文字动画<select name="typeMode">${options(textModes)}</select></label>
  <label class="swatch">强调色<input type="color" name="accent"></label></div>
  <div class="draw-row"><label>动画帧数<input type="number" name="typeFrames" min="1" max="10368000" placeholder="自动"></label>
  <label>投影<input type="number" name="shadow" min="0" max="30" step=".5"></label>
  <label class="desk-toggle"><input type="checkbox" name="underline">下划线</label></div>
  <details class="type-cues"><summary>逐字落点</summary><label>相对帧序列<input name="typeCues" placeholder="0, 4, 8, 15"></label></details>`;

export function fillType(f,s){
  const el=f.elements;
  el.align.value=s.align??'center';el.typeMode.value=s.typeMode??'none';el.typeFrames.value=s.typeFrames??'';
  el.typeCues.value=(s.typeCues||[]).join(', ');
  el.accent.value=(s.accent||'#ffcd60').slice(0,7);el.shadow.value=s.shadow||0;el.underline.checked=!!s.underline;
}
export function inputType(s,target){
  const k=target.name;
  if(!['align','typeMode','typeFrames','accent','shadow','underline','typeCues'].includes(k))return;
  if(['typeFrames','typeMode','typeCues'].includes(k)){delete s.typeSpan;delete s.typeOffset;}
  if(k==='typeCues'){
    if(target.value.trim())s.typeCues=target.value.trim().split(/[,，、\s]+/).map(Number);else delete s.typeCues;
  }else if(k==='typeFrames'&&!target.value)delete s.typeFrames;
  else s[k]=target.type==='checkbox'?target.checked:target.type==='number'?Number(target.value):target.value;
}
export function captionType({p,signal,view},clip,apply){
  const style=structuredClone(clip.style||{}),h=p.profile.height;
  const at=Math.max(clip.start,Math.min(clip.start+clip.duration-1,view.frame));
  const content=`<div class="fx-grid"><div class="fx-screen"><img alt="所选字幕合成预览"><small role="status"></small>
     <label>预览帧<input type="range" name="at" value="${at}" min="${clip.start}" max="${clip.start+clip.duration-1}"></label>
     <small>仅修改所选行。需要复用时，返回字幕表应用到匹配行。动画和颜色仅在烧录字幕时可见。</small></div>
    <div class="fx-stack"><div class="draw-row"><label>字体<select name="fontFamily">${options({'PingFang SC':'苹方','Songti SC':'宋体','Kaiti SC':'楷体','Heiti SC':'黑体','Helvetica Neue':'Helvetica','Noto Sans SC':'思源黑体'})}</select></label>
     <label>字号<input type="number" min="1" max="${h}" step="any" name="fontSize" required></label>
     <label class="swatch">颜色<input type="color" name="color"></label></div>
     <div class="draw-row"><label>字距<input type="number" min="-5" max="30" step="any" name="letterSpacing"></label>
     <label>描边<input type="number" min="0" max="20" step="any" name="outlineWidth"></label>
     <label class="desk-toggle"><input type="checkbox" name="bold">粗体</label></div>
     ${typeControls}</div></div>`;
  let surface;
  const resolve=()=>{
    const changed=typePlan({...clip,style:{}},{...style,color:style.color??'#ffffff'})[0].changes;
    return changed;
  };
  const d=sheet({title:'字幕排版与动画',signal,content,confirm:'应用到所选行',
    init(f){
      const el=f.elements,status=f.querySelector('[role=status]');
      fillType(f,style);
      el.fontFamily.value=style.fontFamily||'PingFang SC';
      el.fontSize.value=style.fontSize??Math.round(Math.min(p.profile.width*1.5,h)*.049);
      el.color.value=(style.color||'#ffffff').slice(0,7);el.bold.checked=style.bold!==false;
      el.letterSpacing.value=style.letterSpacing||0;el.outlineWidth.value=Number((style.outlineWidth??Math.max(1,h/380)).toFixed(2));
      surface=draftSurface({p,clip,frame:at,image:f.querySelector('img'),status,signal,route:'caption-frame'});
      function paint(){
        try{surface.show({frame:el.at.valueAsNumber,caption:{...resolve(),text:clip.text,start:clip.start,duration:clip.duration,laneId:clip.laneId}});}
        catch(e){status.textContent=e.message;}
      }
      f.oninput=e=>{
        const n=e.target;if(!n.validity.valid)return;
        if(['fontFamily','color','fontSize','letterSpacing','outlineWidth','bold'].includes(n.name))
          style[n.name]=n.type==='checkbox'?n.checked:n.type==='number'?Number(n.value):n.value;
        inputType(style,n);paint();
      };
      paint();
    },
    submit(){apply(resolve());}});
  d.classList.add('fx-sheet');d.addEventListener('close',surface.dispose,{once:true});
}
