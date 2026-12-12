import {sheet,escapeText} from './track-panel.js';
import {draftSurface} from './frame-tools.js';
import {wheels,bands,channels,identity,looks,sat,defaultKey,keySample} from './color-grade.js';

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
const keyFields=[
 ['center','色相',360],['spread','色宽',180],['sMin','饱和下限',100],['sMax','饱和上限',100],
 ['lMin','明度下限',100],['lMax','明度上限',100],['softness','羽化',100],
];
function sampleColor(image,e){
  const r=image.getBoundingClientRect(),w=image.naturalWidth,h=image.naturalHeight;
  const scale=Math.min(r.width/w,r.height/h);
  // Account for the letterbox in the monitor. Read just the local 3x3 patch.
  const x=(e.clientX-r.left-r.width/2)/scale+w/2,y=(e.clientY-r.top-r.height/2)/scale+h/2;
  if(x<0||y<0||x>=w||y>=h||!w)return null;
  const ctx=document.createElement('canvas').getContext('2d');
  ctx.drawImage(image,Math.max(0,Math.min(w-3,Math.round(x)-1)),Math.max(0,Math.min(h-3,Math.round(y)-1)),3,3,0,0,3,3);
  const pixels=ctx.getImageData(0,0,3,3).data;
  return [0,1,2].map(i=>{
    let sum=0;
    for(let n=i;n<pixels.length;n+=4)sum+=pixels[n];
    return sum/(9*255);
  });
}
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

export function colorRoom({p,view,commit,signal},clip,initial){
  const frame=Math.max(clip.start,Math.min(clip.start+clip.duration-1,view.frame));
  let look=structuredClone(clip.pictureAdjust?.look||{}),surface,compare=false;
  function withPreset(name){
    const {qualifier}=look;
    look=structuredClone(looks[name][1]);
    if(qualifier&&name!=='clean')look.qualifier=qualifier;
  }
  if(initial)withPreset(initial);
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
    <nav>${[['curve','曲线'],['hsl','HSL'],['wheel','色轮'],['key','选区']].map(([id,t])=>`<button type="button" data-grade="${id}">${t}</button>`).join('')}</nav>
    <section data-grade-view="curve"><select name="channel" aria-label="曲线通道">${Object.entries(channels).map(([k,t])=>option(k,t)).join('')}</select>
    <svg class="curve-graph" preserveAspectRatio="none" viewBox="0 0 240 144" aria-label="拖动五个曲线控制点"></svg>
    <button type="button" data-neutral="curve">还原此曲线</button></section>
    <section data-grade-view="hsl" hidden><div class="band-buttons">${Object.entries(bands).map(([k,[name,hue]])=>`<button type="button" data-band="${k}" style="--hue:${hue}" title="${name}" aria-label="${name}"></button>`).join('')}</div>
    ${field('hue','色相',-100,100,'°')}${field('sat','饱和度')}${field('light','明度')}
    <button type="button" data-neutral="hsl">还原此颜色</button></section>
    <section data-grade-view="wheel" hidden><select name="zone" aria-label="明暗范围">${Object.entries(wheels).map(([k,t])=>option(k,t)).join('')}</select>
    <div class="color-wheel" aria-label="拖动色轮控制色偏"><i></i></div>
    ${field('exposure','亮度')}<button type="button" data-neutral="wheel">还原此色轮</button></section>
    <section data-grade-view="key" hidden>
      <div class="key-actions"><button type="button" data-key="pick">画面取色</button><button type="button" data-key="matte">查看选区</button>
        <button type="button" data-key="invert">反选</button><button type="button" data-key="clear">清除</button></div>
      <div class="key-strip"></div>
      ${keyFields.map(([k,t,max])=>field(k,t,0,max,max>100?'°':'%')).join('')}
      <small data-key-note></small>
    </section>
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
      let picking=false,ready=false,matte=false;
      const hsl=['hue','sat','light'];
      let band='red',anchor=0,tab='curve',preset=initial??null;
      const curveKey=()=>fields.channel.value,zone=()=>fields.zone.value;
      const curves=()=>look.curves?.[curveKey()]||identity;
      const cast=()=>look.wheels?.[zone()]||[0,0,0];
      const value=(k,v)=>{const n=fields[k];n.value=v;const out=n.nextElementSibling;out.value=n.value+out.dataset.unit;};
      surface=draftSurface({p,clip,image,status:f.querySelector('.color-frame small'),frame,signal,loaded:()=>{ready=true;scopes();}});
      const show=()=>{
        toggle.textContent=compare?'查看调整后':'查看调整前';toggle.setAttribute('aria-pressed',String(compare));
        const preview=resolve();
        const inspectGrade=picking?'sample':matte&&preview.look?.qualifier?'mask':undefined;
        ready=false;
        surface.show(compare?{}:{pictureAdjust:preview,inspectGrade});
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
        const key=look.qualifier||defaultKey;
        for(const [k] of keyFields)value(k,key[k]);
        for(const n of f.querySelectorAll('[data-key]')){
          const k=n.dataset.key;
          n.disabled=k!=='pick'&&!look.qualifier;
          n.setAttribute('aria-pressed',String(k==='pick'?picking:k==='matte'?matte:k==='invert'&&key.invert));
        }
        image.classList.toggle('key-target',picking);
        f.querySelector('.key-strip').style.setProperty('--center',key.center/3.6+'%');
        f.querySelector('[data-key-note]').textContent=picking?'从本层基础校正后的画面取色。上方图层、文字和本层 LUT 已暂时隐藏。':
          matte?'白色为选中色域。此处暂不叠加空间蒙版和透明度。':
          look.qualifier?'选区已生效，预设、曲线、色轮和 LUT 会一起受限。':'在画面取色或拖动滑块建立二级选区。';
        fields.lut.value=look.lut||'';value('strength',look.strength??100);
        hsl.forEach((k,i)=>value(k,look.bands?.[band]?.[i]??0));
        const [r,g,b]=cast(),exp=(r+g+b)/3;
        const x=(g-b)/(Math.sqrt(3)*50),y=(exp-r)/50;
        const dot=wheel.firstElementChild;
        dot.style.left=sat(.5+x/2)*100+'%';dot.style.top=sat(.5+y/2)*100+'%';
        value('exposure',Math.round(exp));graph();
      }
      const edit=()=>{preset=null;picking=compare=false;paint();show();};
      for(const [name] of keyFields)fields[name].oninput=()=>{
        const key=look.qualifier??={...defaultKey};
        key[name]=Number(fields[name].value);
        if(name.endsWith('Min')||name.endsWith('Max')){
          const low=name[0]+'Min',high=name[0]+'Max';
          if(key[low]>key[high])key[name===low?high:low]=key[name];
        }
        edit();
      };
      image.onclick=e=>{
        if(!picking||!ready)return;
        const rgb=sampleColor(image,e);
        if(rgb){look.qualifier=keySample(rgb);matte=true;edit();}
      };
      for(const n of f.querySelectorAll('[data-key]'))n.onclick=()=>{
        const k=n.dataset.key;
        compare=false;matte=k==='matte'?!matte:k==='invert'&&matte;
        picking=k==='pick'&&!picking;
        if(k==='clear')delete look.qualifier;
        if(k==='invert')look.qualifier.invert=!look.qualifier.invert;
        paint();show();
      };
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
      toggle.onclick=()=>{compare=!compare;picking=matte=false;paint();show();};
      fields.lut.onchange=()=>{if(fields.lut.value)look.lut=fields.lut.value;else delete look.lut;edit();};
      fields.strength.oninput=()=>{look.strength=Number(fields.strength.value);compare=picking=false;paint();show();};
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
          preset=name;withPreset(name);
          compare=picking=matte=false;paint();show();
        }else if(chosen){band=chosen;paint();}
        else if(grade){
          const changed=grade!=='key'&&(picking||matte);
          if(changed)picking=matte=false;
          tab=grade;paint();if(changed)show();
        }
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
