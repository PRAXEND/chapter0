import {sheet,escapeText} from './track-panel.js';
import {draftSurface} from './frame-tools.js';
import {wheels,bands,channels,identity,looks,sat} from './color-grade.js';

const option=(value,title)=>`<option value="${escapeText(value)}">${escapeText(title)}</option>`;
const trim=x=>Math.round(x*1000)/1000;
const field=(name,label,min=-100,max=100,suffix='')=>`<label class="mix-row"><span>${label}</span>
  <input type="range" name="${name}" min="${min}" max="${max}" step="1" aria-label="${label}"><output data-unit="${suffix}"></output></label>`;
const point=e=>{
  const rect=e.currentTarget.getBoundingClientRect();
  return [sat((e.clientX-rect.left)/rect.width),sat((e.clientY-rect.top)/rect.height)];
};
function draggable(surface,move,begin){
  let pressed=false;
  surface.onpointerdown=e=>{
    if(e.button!==0)return;
    e.preventDefault();pressed=true;begin?.(point(e));move(point(e));
    try{surface.setPointerCapture(e.pointerId);}catch{}
  };
  surface.onpointermove=e=>{if(pressed)move(point(e));};
  surface.onpointerup=surface.onpointercancel=surface.onlostpointercapture=()=>{pressed=false;};
}
const line=(ctx,x,y,x2,y2)=>{ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.stroke();};
function plot(canvas,image,mode){
  if(!image?.naturalWidth)return;
  const source=document.createElement('canvas'),ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
  source.width=300;source.height=200;
  const reader=source.getContext('2d',{willReadFrequently:true});reader.drawImage(image,0,0,300,200);
  const pixels=reader.getImageData(0,0,300,200).data;
  ctx.clearRect(0,0,w,h);ctx.strokeStyle='#ffffff22';
  for(let i=0;i<=4;i++){line(ctx,0,h*i/4,w,h*i/4);line(ctx,w*i/4,0,w*i/4,h);}
  const histogram=Array.from({length:3},()=>new Uint32Array(256));
  const colors=['#ff8074','#93e9a1','#86bcff'];
  if(mode==='vectors'){
    for(const r of [h*.25,h*.48]){ctx.beginPath();ctx.arc(w/2,h/2,r,0,Math.PI*2);ctx.stroke();}
  }
  ctx.globalCompositeOperation='lighter';
  for(let i=0;i<pixels.length;i+=4){
    const [r,g,b]=[pixels[i],pixels[i+1],pixels[i+2]],luma=.2126*r+.7152*g+.0722*b;
    if(mode==='wave'){
      ctx.fillStyle='rgba(149,235,201,.12)';ctx.fillRect((i/4%300)*w/300,h-2-(h-3)*luma/255,2,2);
    }else if(mode==='vectors'){
      ctx.fillStyle=`rgba(${r},${g},${b},.13)`;
      ctx.fillRect(w/2+(b-luma)*h/474,h/2-(r-luma)*h/402,2,2);
    }else if(mode==='parade'){
      for(let k=0;k<3;k++){
        ctx.fillStyle=colors[k]+'23';
        ctx.fillRect((i/4%300/300+k)*w/3,h-2-(h-3)*pixels[i+k]/255,1,2);
      }
    }else for(let k=0;k<3;k++)histogram[k][pixels[i+k]]++;
  }
  if(mode==='hist'){
    const peak=Math.max(...histogram.map(v=>Math.max(...v)));
    histogram.forEach((values,i)=>{
      ctx.fillStyle=colors[i]+'98';ctx.strokeStyle=colors[i];
      ctx.beginPath();ctx.moveTo(0,h);
      values.forEach((v,k)=>ctx.lineTo(k*w/255,h-Math.sqrt(v/peak)*(h-4)));
      ctx.lineTo(w,h);ctx.fill();ctx.stroke();
    });
  }
  ctx.globalCompositeOperation='source-over';
}

export function colorRoom({p,view,commit,signal},clip){
  const frame=Math.max(clip.start,Math.min(clip.start+clip.duration-1,view.frame));
  let look=structuredClone(clip.pictureAdjust?.look||{}),surface,compare=false;
  const content=`<div class="color-split"><section class="scope-desk">
    <div class="color-frame"><img alt="当前调色合成帧"><small></small></div>
    <div class="hrow space"><select name="scope" aria-label="示波器">
      <option value="wave">亮度波形</option><option value="parade">RGB 分量</option><option value="hist">直方图</option><option value="vectors">矢量示波器</option>
    </select><button type="button" data-compare aria-pressed="false">查看调整前</button></div>
    <canvas width="800" height="248" aria-label="预览图像取样示波器"></canvas>
    <small class="help">示波器对合成预览帧降采样，供 SDR 画面参考。</small></section>
    <section class="grade-tools"><div class="look-tiles">
      ${Object.entries(looks).map(([k,[name]])=>`<button type="button" data-look="${k}"><i></i>${name}</button>`).join('')}</div>
    <label class="lut-source">工程 LUT<select name="lut">${option('','无')+(p.luts||[]).map(ref=>option(ref.sha256,ref.name)).join('')}</select></label>
    ${field('strength','强度',0,100,'%')}
    <nav>${[['curve','曲线'],['hsl','HSL'],['wheel','色轮']].map(([id,t])=>`<button type="button" data-grade="${id}">${t}</button>`).join('')}</nav>
    <section data-grade-view="curve"><select name="channel" aria-label="曲线通道">${Object.entries(channels).map(([k,t])=>option(k,t)).join('')}</select>
    <svg class="curve-graph" preserveAspectRatio="none" viewBox="0 0 240 144" aria-label="拖动五个曲线控制点"></svg>
    <button type="button" data-neutral="curve">还原此曲线</button></section>
    <section data-grade-view="hsl" hidden><div class="band-buttons">${Object.entries(bands).map(([k,[name,hue]])=>`<button type="button" data-band="${k}" style="--hue:${hue}" title="${name}" aria-label="${name}"></button>`).join('')}</div>
    ${field('hue','色相',-100,100,'°')}${field('sat','饱和度')}${field('light','明度')}
    <button type="button" data-neutral="hsl">还原此颜色</button></section>
    <section data-grade-view="wheel" hidden><select name="zone" aria-label="明暗范围">${Object.entries(wheels).map(([k,t])=>option(k,t)).join('')}</select>
    <div class="color-wheel" aria-label="拖动色轮控制色偏"><i></i></div>
    ${field('exposure','亮度')}<button type="button" data-neutral="wheel">还原此色轮</button></section>
    </section></div>`;
  const resolve=()=>{
    const changes={...clip.pictureAdjust};
    if(Object.keys(look).some(k=>k!=='strength'))changes.look=look;else delete changes.look;
    return changes;
  };
  const d=sheet({title:'调色工作区',signal,content,confirm:'应用调色',
    init(f){
      const fields=f.elements,image=f.querySelector('img'),canvas=f.querySelector('canvas'),svg=f.querySelector('svg');
      const wheel=f.querySelector('.color-wheel'),toggle=f.querySelector('[data-compare]');
      const scopes=()=>plot(canvas,image,fields.scope.value);
      const hsl=['hue','sat','light'];
      let band='red',anchor=0,tab='curve',preset=null;
      const curveKey=()=>fields.channel.value,zone=()=>fields.zone.value;
      const curves=()=>look.curves?.[curveKey()]||identity;
      const cast=()=>look.wheels?.[zone()]||[0,0,0];
      const value=(k,v)=>{const n=fields[k];n.value=v;const out=n.nextElementSibling;out.value=n.value+out.dataset.unit;};
      surface=draftSurface({p,clip,image,status:f.querySelector('.color-frame small'),frame,signal,loaded:scopes});
      const show=()=>{
        toggle.textContent=compare?'查看调整后':'查看调整前';toggle.setAttribute('aria-pressed',String(compare));
        surface.show(compare?{}:{pictureAdjust:resolve()});
      };
      function graph(){
        const list=curves(),points=list.map((v,i)=>[9+55.5*i,135-126*v]);
        svg.innerHTML=`<path d="M9 9H231V135H9Z M9 72H231 M120 9V135 M9 135L231 9" class="env-grid"/>
          <polyline class="env-curve" points="${points.map(v=>v.join(',')).join(' ')}"/>`+
          points.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="4.5"/>`).join('');
      }
      function paint(){
        const swatches=f.querySelectorAll('[data-band]');
        for(const n of swatches)n.setAttribute('aria-pressed',String(n.dataset.band===band));
        for(const n of f.querySelectorAll('[data-look]'))n.setAttribute('aria-pressed',String(n.dataset.look===preset));
        for(const n of f.querySelectorAll('[data-grade]'))n.setAttribute('aria-pressed',String(n.dataset.grade===tab));
        for(const n of f.querySelectorAll('[data-grade-view]'))n.hidden=n.dataset.gradeView!==tab;
        fields.lut.value=look.lut||'';value('strength',look.strength??100);
        hsl.forEach((k,i)=>value(k,look.bands?.[band]?.[i]??0));
        const [r,g,b]=cast(),exp=(r+g+b)/3;
        const x=(g-b)/(Math.sqrt(3)*50),y=(exp-r)/50;
        const dot=wheel.firstElementChild;
        dot.style.left=sat(.5+x/2)*100+'%';dot.style.top=sat(.5+y/2)*100+'%';
        value('exposure',Math.round(exp));graph();
      }
      const edit=()=>{preset=null;compare=false;paint();show();};
      draggable(svg,([,y])=>{
        const points=[...curves()];points[anchor]=trim(sat((135-y*144)/126));
        (look.curves??={})[curveKey()]=points;edit();
      },([x])=>{anchor=Math.max(0,Math.min(4,Math.round((x*240-9)/55.5)));});
      draggable(wheel,([x,y])=>{
        const ux=x*2-1,uy=y*2-1,d=Math.max(1,Math.hypot(ux,uy)),v=Number(fields.exposure.value);
        (look.wheels??={})[zone()]=[-uy,(uy+Math.sqrt(3)*ux)/2,(uy-Math.sqrt(3)*ux)/2]
          .map(f=>Math.round(Math.max(-100,Math.min(100,v+f*50/d))));
        edit();
      });
      fields.scope.onchange=scopes;fields.zone.onchange=fields.channel.onchange=paint;
      toggle.onclick=()=>{compare=!compare;show();};
      fields.lut.onchange=()=>{if(fields.lut.value)look.lut=fields.lut.value;else delete look.lut;edit();};
      fields.strength.oninput=()=>{look.strength=Number(fields.strength.value);compare=false;paint();show();};
      fields.exposure.oninput=()=>{
        const current=cast(),mean=current.reduce((a,b)=>a+b)/3;
        (look.wheels??={})[zone()]=current.map(v=>Math.round(Math.max(-100,Math.min(100,v-mean+Number(fields.exposure.value)))));
        edit();
      };
      for(const k of hsl)fields[k].oninput=()=>{(look.bands??={})[band]=hsl.map(k=>Number(fields[k].value));edit();};
      f.onclick=e=>{
        const box=e.target.closest('button');if(!box)return;
        const {look:name,grade,band:chosen,neutral}=box.dataset;
        if(name){
          preset=name;look=structuredClone(looks[name][1]);compare=false;paint();show();
        }else if(chosen){band=chosen;paint();}
        else if(grade){tab=grade;paint();}
        else if(neutral){
          if(neutral==='hsl')delete look.bands?.[band];
          if(neutral==='curve')delete look.curves?.[curveKey()];
          if(neutral==='wheel')delete look.wheels?.[zone()];
          for(const k of ['wheels','bands','curves'])if(look[k]&&!Object.keys(look[k]).length)delete look[k];
          edit();
        }
      };
      paint();show();
    },
    submit(){return commit([{op:'update',id:clip.id,changes:{pictureAdjust:resolve()}}],p.revision);}});
  d.classList.add('grade-sheet');d.addEventListener('close',surface.dispose,{once:true});
}
