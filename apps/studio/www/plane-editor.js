import {sheet} from './track-panel.js';
import {rectangleCorners,validCorners} from './adjustments.js';
import {framingFor,blendKeys} from './clip-automation.js';
import {draftSurface} from './frame-tools.js';

const config={
  perspective:['透视校正','按左上、右上、右下、左下的顺序摆放四角。选区会拉正至原画幅，适合斜拍的屏幕、文件和白板。'],
  chroma:['吸管抠色','在左图点击背景取色，微调范围和边缘后查看合成结果。原片颜色不变。'],
  follow:['跟随主体','从当前帧向前后匹配纹理。跟踪 20 秒以内的片段，应用后替换镜头取景关键帧。遮挡或误配时请分段重试。'],
};
const slider=(label,id,min,max,value,step=1)=>`<label class="mix-row"><span>${label}</span>
  <input name="${id}" type="range" step="${step}" min="${min}" max="${max}" value="${value}"><output></output></label>`;
const clamp=n=>Math.round(Math.min(1,Math.max(0,n))*100000)/100000;
const pairs=points=>points.map(p=>p.map(x=>x*1000).join(',')).join(' ');

export function planeEditor({p,view,commit,signal},clip,mode){
  const [title,intro]=config[mode];
  const follow=mode==='follow',straight=mode==='perspective';
  const original=clip.pictureAdjust||{};
  const frame=Math.min(clip.start+clip.duration-1,Math.max(clip.start,view.frame??0));
  const buttons=(group,names)=>names.map((t,i)=>`<button type="button" data-${group}="${i}">${t}</button>`).join('');
  const settings=straight?`<div class="plane-picker">${buttons('corner',['左上','右上','右下','左下'])}</div>
    ${slider('水平 %','x',0,100,0,.1)}${slider('垂直 %','y',0,100,0,.1)}`:
    follow?`${slider('目标大小 %','patch',6,40,18)}${slider('放大倍数','zoom',1,4,1.5,.05)}
      <button type="button" data-analyze>查找轨迹</button>
      <label class="desk-toggle" hidden><input name="accept" type="checkbox">仅采用可靠区间，两端固定</label>`:
    `<label class="sample-swatch">抠去颜色 <input type="color" name="color" value="${original.keyColor||'#00ff00'}"></label>
      ${slider('范围 %','range',1,100,original.similarity??12)}${slider('边缘 %','edge',0,100,original.softness??6)}`;
  const content=`<div class="plane-controls">
    <div class="plane-column">
      <div class="tool-heading"><b>${straight?'裁剪与旋转后的原片':'调色前的原片'}</b><small>片段第 ${frame-clip.start+1} 帧</small></div>
      <div class="plane-background"><div class="plane-source">
        <img alt="选区源帧" draggable="false"><svg viewBox="0 0 1000 1000" preserveAspectRatio="none"></svg></div></div>
      <p class="help">${intro}</p>
    </div>
    <div class="plane-column"><div class="tool-heading"><b>工程监看</b><small class="plane-status"></small></div>
      <div class="plane-preview"><img alt="实时效果"></div>
      <input type="range" name="seek" min="0" max="${clip.duration-1}" value="${frame-clip.start}" aria-label="预览片段帧">
      ${settings}
    </div></div><small class="plane-note" role="status">正在读取原片…</small>`;
  let submit,dispose;
  const d=sheet({title,content,signal,confirm:follow?'写入关键帧':'应用到片段',
    extra:'<button type="button" data-reset-plane>重设</button>',submit:()=>submit(),init:f=>{
      const q=s=>f.querySelector(s),all=s=>[...f.querySelectorAll(s)];
      const controller=new AbortController(),sel=q('.plane-source'),image=q('.plane-source img'),svg=q('.plane-source svg');
      const note=q('.plane-note'),save=q('.primary'),reset=q('[data-reset-plane]'),analyze=q('[data-analyze]');
      const val=k=>Number(f.elements[k].value),at=()=>clip.start+val('seek');
      const url='/api/projects/'+encodeURIComponent(p.id)+'/';
      const send=(route,payload,signal)=>fetch(url+route,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({baseRevision:p.revision,frame,clipId:clip.id,...payload}),signal});
      let corners=structuredClone(original.perspective||rectangleCorners()),point=[.5,.5],corner=0,drag=null,source;
      let job,tracking,surface,ready=false,remove=false;
      const enable=()=>save.disabled=!ready||!!job||(follow?(!tracking||tracking.stops.length&&!f.elements.accept.checked):straight&&!validCorners(corners));
      const text=()=>{for(const range of all('.mix-row input'))range.nextElementSibling.value=range.value;};
      function patch(){
        if(follow){
          if(!tracking)return {};
          const zoom=val('zoom'),points=tracking.points.map(k=>({...k,zoom}));
          return {framing:framingFor(points,clip.duration)};
        }
        const a={...original};
        if(straight){
          if(remove)delete a.perspective;else a.perspective=corners;
        }else if(remove){delete a.keyColor;delete a.similarity;delete a.softness;}
        else Object.assign(a,{keyColor:f.elements.color.value,similarity:val('range'),softness:val('edge')});
        return {pictureAdjust:a};
      }
      function preview(){
        text();enable();
        if(!ready||straight&&!validCorners(corners))return;
        surface?.dispose();
        surface=draftSurface({p,clip,frame:at(),image:q('.plane-preview img'),status:q('.plane-status'),signal:controller.signal});
        surface.show(patch(),140);
      }
      function draw(){
        if(!ready)return;
        let path='';
        if(straight){
          path=`<polygon class="plane-box" points="${pairs(corners)}"/>`;
          corners.forEach(([x,y],i)=>{path+=`<circle data-dot="${i}" class="${i===corner?'chosen':''}" cx="${x*1000}" cy="${y*1000}" r="11"/>`;});
          f.elements.x.value=corners[corner][0]*100;f.elements.y.value=corners[corner][1]*100;
          for(const b of all('[data-corner]'))b.setAttribute('aria-pressed',String(Number(b.dataset.corner)===corner));
          note.textContent=!validCorners(corners)?'四角相交或距离太近，请调整选区。':remove?'已恢复未校正的画面。':'当前选角可以用方向键微调。';
        }else{
          const [x,y]=point;
          if(follow){
            const scale=val('patch')*10*Math.min(image.naturalWidth,image.naturalHeight),w=scale/image.naturalWidth,h=scale/image.naturalHeight;
            path=`<rect class="plane-box" x="${x*1000-w/2}" y="${y*1000-h/2}" width="${w}" height="${h}"/>`;
            if(tracking){
              const markers=tracking.points;
              const current=blendKeys(markers,val('seek'));
              path+=`<polyline points="${pairs(markers.map(k=>[k.x,k.y]))}"/><circle class="chosen" cx="${current.x*1000}" cy="${current.y*1000}" r="10"/>`;
            }
          }
          path+=`<path d="M${1000*x-14} ${1000*y}h28 M${1000*x} ${1000*y-14}v28"/>`;
        }
        svg.innerHTML=path;text();
      }
      function changed(){
        if(job){job.abort();job=null;analyze.textContent='查找轨迹';}
        if(follow){
          tracking=null;f.elements.accept.checked=false;f.elements.accept.parentElement.hidden=true;
          note.textContent='点击查找轨迹。';
        }
      }
      function setPoint(x,y){
        remove=false;
        point=[clamp(x),clamp(y)];changed();
        if(straight)corners[corner]=point;
        if(mode==='chroma'){
          const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
          const ctx=canvas.getContext('2d');
          ctx.drawImage(image,Math.round(point[0]*(image.naturalWidth-1)),Math.round(point[1]*(image.naturalHeight-1)),1,1,0,0,1,1);
          const rgb=Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3));
          f.elements.color.value='#'+rgb.map(x=>x.toString(16).padStart(2,'0')).join('');
          note.textContent='当前取色 '+f.elements.color.value;
        }
        draw();preview();
      }
      const coords=e=>{
        const r=sel.getBoundingClientRect();
        return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height];
      };
      sel.onpointerdown=e=>{
        if(!ready||e.button!==0)return;
        const [x,y]=coords(e);
        if(straight){
          const distance=([u,v])=>Math.hypot(u-x,v-y);
          const nearest=corners.reduce((n,p,i)=>distance(p)<distance(corners[n])?i:n,0);
          if(distance(corners[nearest])<.16)corner=nearest;
        }
        drag=e.pointerId;sel.setPointerCapture(drag);setPoint(x,y);
      };
      sel.onpointermove=e=>{if(e.pointerId===drag)setPoint(...coords(e));};
      sel.onlostpointercapture=()=>{drag=null;};
      sel.tabIndex=0;
      sel.setAttribute('aria-label','选择原片坐标，方向键微调');
      sel.onkeydown=e=>{
        if(!ready||!e.key.startsWith('Arrow'))return;
        const [x,y]=straight?corners[corner]:point,step=e.shiftKey?10:1;
        const dx=(e.key==='ArrowRight')-(e.key==='ArrowLeft'),dy=(e.key==='ArrowDown')-(e.key==='ArrowUp');
        e.preventDefault();setPoint(x+dx*step/image.naturalWidth,y+dy*step/image.naturalHeight);
      };
      for(const b of all('[data-corner]'))b.onclick=()=>{corner=Number(b.dataset.corner);draw();sel.focus();};
      reset.onclick=()=>{
        corners=rectangleCorners();point=[.5,.5];corner=0;changed();remove=true;
        if(follow){f.elements.zoom.value=1.5;f.elements.patch.value=18;}
        if(mode==='chroma')note.textContent='已关闭抠色。';
        draw();preview();
      };
      f.oninput=e=>{
        if(!ready)return;
        const key=e.target.name;
        if(key==='patch')changed();
        if(['x','y'].includes(key)){
          corners[corner]=[val('x')/100,val('y')/100];remove=false;
        }
        if(['color','range','edge'].includes(key)){
          remove=false;note.textContent='当前取色 '+f.elements.color.value;
        }
        draw();preview();
      };
      if(analyze)analyze.onclick=async()=>{
        if(!ready)return;
        if(job){job.abort();return;}
        changed();
        const op=job=new AbortController();enable();analyze.textContent='停止查找';
        note.textContent='本机比对目标纹理…';
        try{
          const result=await send('track-point',{x:point[0],y:point[1],size:val('patch')/100},op.signal);
          const data=await result.json();
          if(!result.ok)throw Error(data.error||'跟踪失败');
          if(!sel.isConnected||op.signal.aborted||job!==op)return;
          tracking=data;
          f.elements.accept.parentElement.hidden=!data.stops.length;
          note.textContent=data.samples+' 个样本 · '+data.points.length+' 个锚点 · 最小相关系数 '+data.minCorrelation+
            (data.stops.length?' · 匹配在片段第 '+data.stops.map(n=>n+1).join('、')+' 帧中断。':'　拖动监看下方滑块核对主体位置。');
        }catch(e){if(job===op)note.textContent=op.signal.aborted?'已停止。':e.message;}
        finally{if(job===op){job=null;analyze.textContent='查找轨迹';draw();preview();}}
      };
      const observer=new ResizeObserver(()=>{
        if(!ready)return;
        const parent=sel.parentElement,scale=Math.min(parent.clientWidth/image.naturalWidth,parent.clientHeight/image.naturalHeight);
        sel.style.width=image.naturalWidth*scale+'px';sel.style.height=image.naturalHeight*scale+'px';
      });
      enable();text();
      (async()=>{
        try{
          const res=await send('plane-image',{rectify:!straight},controller.signal);
          if(!res.ok)throw Error((await res.json()).error||'无法加载原片。');
          const blob=await res.blob();if(controller.signal.aborted)return;
          image.src=source=URL.createObjectURL(blob);await image.decode();if(controller.signal.aborted)return;
          ready=true;observer.observe(sel.parentElement);note.textContent='';
          draw();preview();
        }catch(e){if(!controller.signal.aborted)note.textContent=e.message;}
      })();
      submit=()=>{
        if(enable())throw Error('请先检查选区和匹配结果。');
        return commit([{op:'update',id:clip.id,changes:patch()}],p.revision);
      };
      dispose=()=>{job?.abort();controller.abort();observer.disconnect();if(source)URL.revokeObjectURL(source);};
    }});
  d.classList.add('plane-room');
  d.addEventListener('close',dispose,{once:true});
}
