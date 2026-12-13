import {sheet} from './track-panel.js';
import {draftSurface} from './frame-tools.js';
import {lensEffects,lensPlan,lensDefaults} from './lens-effects.js';

const knobs={
  strength:['强度',0,1,.01],radius:['半径',0,1,.01],x:['中心 X',0,1,.01],y:['中心 Y',0,1,.01],
  speed:['速度',.05,8,.05],seed:['随机种子',0,65535,1]
};
const uses={
  'lens-blur':['x','y','radius'],'light-sweep':['radius','speed'],bloom:['radius'],scan:['speed'],dust:['radius','speed','seed']
};
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export function lensEditor({p,commit,signal,view},clip,initial){
  const list=(clip.pictureEffects||[]).map((e,i)=>[i,e]).filter(([,e])=>Object.hasOwn(lensEffects,e.type));
  const frame=clamp(view.frame,clip.start,clip.start+clip.duration-1);
  const content=`<div class="fx-grid"><div class="fx-screen"><img alt="当前帧叠加效果"><small role="status"></small>
    <label>查看帧<input type="range" name="at" value="${frame}" min="${clip.start}" max="${clip.start+clip.duration-1}"></label>
    <button type="button" data-compare aria-pressed="false">对比原效果</button></div>
    <div class="fx-stack"><label>效果叠层<select name="slot"><option value="">＋ 叠加一层</option>${list.map(([i,e])=>`<option value="${i}">${i+1} · ${lensEffects[e.type]}</option>`).join('')}</select></label>
    <label>镜头特效<select name="kind">${Object.entries(lensEffects).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
    <div class="fx-bounds"><label>相对起点<input type="number" name="offset" min="0" max="${clip.duration-1}" required></label>
    <label>持续帧数<input type="number" name="lengthFrames" min="1" max="${clip.duration}" required></label></div>
    ${Object.entries(knobs).map(([k,[t,a,b,s]])=>`<label class="fx-knob">${t}<output></output><input type="range" name="${k}" min="${a}" max="${b}" step="${s}"></label>`).join('')}
    </div></div>`;
  let surface,ops;
  const d=sheet({title:'镜头特效',signal,content,confirm:'应用效果',extra:'<button type="submit" class="danger" name="remove" formnovalidate>移除此层</button>',
    init(f){
      const els=f.elements,base=f.querySelector('[data-compare]'),status=f.querySelector('small');
      surface=draftSurface({p,clip,frame,image:f.querySelector('img'),status,signal});
      const index=()=>els.slot.value===''?undefined:Number(els.slot.value);
      els.slot.value=String(initial?'':list.at(-1)?.[0]??'');
      ops=remove=>lensPlan(clip,{index:index(),key:remove?null:els.kind.value,start:clip.start+els.offset.valueAsNumber,
        duration:els.lengthFrames.valueAsNumber,params:Object.fromEntries(Object.keys(knobs).map(k=>[k,els[k].valueAsNumber]))});
      function paint(){
        const type=els.kind.value;
        for(const k of Object.keys(knobs)){
          const row=els[k].closest('label');
          row.hidden=k!=='strength'&&!uses[type]?.includes(k);
          row.querySelector('output').textContent=els[k].value;
        }
        const old=base.getAttribute('aria-pressed')==='true';
        base.textContent=old?'查看应用后':'对比原效果';
        try{surface.show({frame:els.at.valueAsNumber,...(old?{}:ops(false)[0].changes)});}
        catch(e){status.textContent=e.message;}
      }
      function load(){
        const fx=clip.pictureEffects?.[index()];
        els.kind.value=fx?.type||initial||'bloom';
        els.offset.value=fx?.offsetFrames??0;els.lengthFrames.value=fx?.duration??clip.duration;
        els.namedItem('remove').disabled=!fx;
        for(const k of Object.keys(knobs))els[k].value=fx?.[k]??lensDefaults[k];
        base.setAttribute('aria-pressed','false');
        const start=clip.start+Number(els.offset.value);
        els.at.value=clamp(frame,start,start+Number(els.lengthFrames.value)-1);paint();
      }
      f.oninput=e=>{
        if(e.target===els.slot)return load();
        if(e.target===els.offset&&els.offset.validity.valid){
          els.lengthFrames.value=Math.min(Number(els.lengthFrames.value),clip.duration-Number(els.offset.value));
          els.at.value=clip.start+Number(els.offset.value);
        }
        paint();
      };
      base.onclick=()=>{base.setAttribute('aria-pressed',String(base.getAttribute('aria-pressed')!=='true'));paint();};
      load();
    },
    submit:(_,name)=>commit(ops(name==='remove'),p.revision)});
  d.classList.add('fx-sheet');d.addEventListener('close',surface.dispose,{once:true});
}
