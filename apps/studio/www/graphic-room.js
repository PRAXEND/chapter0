import {typeControls,fillType,inputType} from './type-panel.js';
import {animationNames} from './clip-automation.js';
import {editableKeys,graphicDefaults,layerValues,compileGraphic,layerPoint,graphicStage,titleLooks,shapeLooks,faces} from './graphic-layer.js';
import {sheet,escapeText as esc} from './track-panel.js';
import {laneOf,lanesOf,targetLane,isLocked} from './tracks.js';
import {draftSurface} from './frame-tools.js';

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const round=x=>Math.round(x*1000)/1000;
const options=o=>Object.entries(o).map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('');
const num=(key,title,lo,hi,unit='',step='any')=>`<label>${title}${unit&&' · '+unit}<input name="${key}" type="number" min="${lo}" max="${hi}" step="${step}" required></label>`;
const color=(field,label)=>`<label class="swatch">${label}<input type="color" name="${field}"></label>`;
const check=(key,label)=>`<label class="desk-toggle"><input type="checkbox" name="${key}">${label}</label>`;
const pill=(key,label,title=label)=>`<button type="button" data-layer="${key}" title="${title}" aria-label="${title}">${label}</button>`;
function vectorTile([name,,,points],id){
  const path=points?`<polygon points="${points.map(([x,y])=>[x*100,y*100].join(',')).join(' ')}"/>`:
    `<rect x="4" y="14" width="92" height="72" rx="3" ${id==='outline'?'stroke="currentColor" stroke-width="6" fill="none"':''}/>`;
  return `<button type="button" data-look="${id}" aria-label="${name}" title="${name}"><svg viewBox="0 0 100 100">${path}</svg></button>`;
}
function content(p,existing,lanes){
  const {height}=graphicStage(p);
  return `<div class="graphic-room">
    <div class="draw-desk">
      <header><small class="draw-status"></small>${pill('grid','参考线')}${pill('hide','隐藏手柄')}</header>
      <div class="draw-bed"><div class="draw-frame"><img alt="图层合成预览" draggable="false"><svg class="draw-stage" aria-label="拖动图层、角点和旋转手柄"></svg></div></div>
      <div class="draw-controls">
        <div class="point-track"><div></div><input type="range" name="local" aria-label="图层内预览帧" min="0" step="1"></div>
        <div class="draw-nav"><output></output>${pill('back','‹','上一个关键帧')}${pill('key','◇','记录或移除当前帧的变换')}${pill('next','›','下一个关键帧')}
          <select name="animation" aria-label="图层动画">${options({none:'静止',...animationNames,hand:'编辑关键帧'})}</select></div>
      </div>
      <div class="look-book">
        <div class="letter-styles">${Object.entries(titleLooks).map(([id,[name]])=>`<button type="button" data-look="${id}"><b>${name}</b></button>`).join('')}</div>
        <div class="vector-styles">${Object.entries(shapeLooks).map(([id,desc])=>vectorTile(desc,id)).join('')}</div>
      </div>
    </div>
    <div class="draw-fields">
      <div class="draw-row"><label>动效轨<select name="destination" ${existing?'disabled':''}>${options(Object.fromEntries(lanes.map(l=>[l.id,l.name])))}</select></label>
        ${num('length','时长',1,p.profile.fps*86400,'帧','1')}</div>
      <fieldset data-kind="type">
        <textarea rows="2" name="copy" aria-label="图层文字" maxlength="4000"></textarea>
        <div class="draw-row"><label>字体<select name="face">${options(Object.fromEntries(faces.map((f,i)=>[f,['苹方','宋体','楷体','黑体','Helvetica'][i]])))}</select></label>
          ${num('font','字号',1,height,'px')}${num('spacing','字距',-5,30)}</div>
        <div class="draw-row">${check('bold','粗体')}${check('italic','斜体')}${check('boxed','衬底')}</div>
        ${typeControls}
      </fieldset>
      <fieldset data-kind="vector">
        <div class="draw-row">${num('w','宽度',.001,200,'%')}${num('h','高度',.001,200,'%')}${num('stroke','线宽',1,4096,'px')}</div>
        <div class="draw-row" data-points>${pill('nodes','编辑顶点')}${pill('insert','加一点')}${pill('delete','删一点')}</div>
      </fieldset>
      <div class="draw-row">${color('ink','颜色')}${color('backdrop','描边')}${num('edge','描边',0,20,'px')}${num('alpha','不透明度',0,100,'%')}</div>
      <div class="draw-row">${num('x','横向',-400,500,'%')}${num('y','纵向',-400,500,'%')}</div>
      <div class="draw-row">${num('scale','缩放',1,1000,'%')}${num('angle','旋转',-36000,36000,'°')}</div>
      <div class="draw-row">${pill('midX','水平居中')}${pill('midY','垂直居中')}${pill('reset','还原')}</div>
      <p class="help draw-tip"></p>
    </div>
  </div>`;
}

export function graphicRoom({p,view,commit,signal},prior,format,select,template){
  const lanes=lanesOf(p).filter(l=>l.role==='graphic'&&!l.hidden&&!l.locked);
  if(!lanes.length||prior&&(isLocked(p,prior)||prior.hidden||prior.enabled===false||!lanes.some(l=>l.id===laneOf(prior))))
    throw Error('请先显示并解锁动效轨和图层。');
  const target=targetLane(p,'graphic',view.targets?.graphic),fps=p.profile.fps;
  const start=prior?prior.start:view.frame;
  const {width,height,top}=graphicStage(p);
  const id=prior?.id??crypto.randomUUID();
  let spec,local,surface,observer,update;
  const d=sheet({title:prior?'编辑图文':'添加图文',signal,confirm:prior?'应用到图层':'加入时间线',
    content:content(p,prior,lanes),
    submit:async()=>{
      if(!update())return false;
      const {command}=compileGraphic(p,spec);
      await commit([command],p.revision,()=>{
        view.selected=id;view.ids=[id];view.frame=start+local;
      });
      await select(id,false);
    },
    init:f=>{
      const q=s=>f.querySelector(s),at=k=>f.elements.namedItem(k),control=k=>q('[data-layer="'+k+'"]');
      const room=q('.graphic-room'),bed=q('.draw-bed'),box=q('.draw-frame'),svg=q('.draw-stage'),dots=q('.point-track div');
      const v=k=>at(k).valueAsNumber,set=(key,n)=>{at(key).value=round(n);};
      const status=q('.draw-status'),type=q('[data-kind="type"]'),vector=q('[data-kind="vector"]');
      const meter=document.createElement('canvas').getContext('2d');
      let grid=false,nodes=false,hidden=false,active=0,drag,clip,current,lastText;
      const manual=()=>spec.animation==='hand';
      const pointNow=()=>manual()?layerPoint({track:'graphic',duration:spec.duration,geometry:spec.values,keyframes:spec.waypoints},local):
        {x:spec.values.x,y:spec.values.y,rotation:spec.angle,scale:spec.scale,opacity:spec.opacity};
      const pointAtKey=()=>manual()&&spec.waypoints.find(k=>k.frame===local);
      const setPoint=patch=>{
        if(manual()){
          const key=pointAtKey();
          if(key)Object.assign(key,patch);
          else{
            spec.waypoints.push({...pointNow(),frame:local,...patch});
            spec.waypoints.sort((a,b)=>a.frame-b.frame);
          }
        }else{
          for(const [k,value] of Object.entries(patch)){
            if(k==='x'||k==='y')spec.values[k]=value;
            else spec[k==='rotation'?'angle':k]=value;
          }
        }
      };
      function coordinates(){
        const a=pointNow();
        for(const k of ['x','y','scale'])set(k,a[k]*100);
        set('angle',a.rotation);set('alpha',a.opacity*100);
        set('w',(spec.values.width??.2)*100);set('h',(spec.values.height??.2)*100);
        at('length').disabled=!!prior||manual();
        at('local').max=spec.duration-1;
        at('local').value=local;
        q('output').value=format(start+local);
      }
      function fill(){
        const g=spec.values,s=g.style,text=Object.hasOwn(titleLooks,g.look);
        for(const n of room.querySelectorAll('[data-look]'))n.setAttribute('aria-pressed',n.dataset.look===g.look);
        type.disabled=type.hidden=!text;vector.disabled=vector.hidden=text;
        q('[data-points]').hidden=!g.points;
        at('stroke').disabled=at('stroke').parentNode.hidden=g.look!=='outline';
        set('stroke',s.strokeWidth??Math.max(1,height/240));
        fillType(f,s);
        at('copy').value=g.text;at('face').value=s.fontFamily||faces[0];
        set('font',s.fontSize??40);set('spacing',s.letterSpacing||0);
        at('bold').checked=s.bold!==false;at('italic').checked=!!s.italic;at('boxed').checked=!!s.backgroundColor;
        at('ink').value=s.color.slice(0,7);
        at('backdrop').disabled=at('backdrop').parentNode.hidden=!text;
        at('backdrop').parentNode.firstChild.textContent=s.backgroundColor?'衬底':'描边色';
        at('backdrop').value=(s.backgroundColor||s.outlineColor||'#12151b').slice(0,7);
        at('edge').disabled=at('edge').parentNode.hidden=!text||!!s.backgroundColor;
        set('edge',s.outlineWidth??Math.max(1,height/380));
        at('length').value=spec.duration;at('animation').value=spec.animation;at('destination').value=spec.laneId;
        coordinates();
      }
      function reset(){
        lastText=null;nodes=hidden=false;active=0;
        const duration=prior?.duration??Math.max(1,Math.min(fps*3,fps*86400-start));
        spec={id,start,duration,edit:!!prior,angle:0,scale:1,opacity:1,
          laneId:prior?laneOf(prior):lanes.find(l=>l.id===target)?.id||lanes[0].id,
          values:prior?layerValues(p,prior):graphicDefaults(p,template),animation:'none'};
        if(prior?.keyframes?.length){
          spec.animation='hand';spec.waypoints=editableKeys(prior);
        }
        local=prior?clamp(view.frame-start,0,duration-1):0;
        fill();
      }
      const shot=q('.draw-frame img');
      surface=draftSurface({p,signal,image:shot,status,route:'graphic-frame'});
      function fit(){
        const w=Math.max(1,Math.min(bed.clientWidth,bed.clientHeight*width/p.profile.height));
        box.style.width=w+'px';box.style.height=w*p.profile.height/width+'px';
        svg.setAttribute('viewBox',`0 0 ${width} ${p.profile.height}`);
        if(clip)draw();
      }
      const line=(x,y,x2,y2)=>`<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}"/>`;
      function draw(){
        if(!clip)return;
        const point=layerPoint(clip,local),scale=point.scale,pix=width/Math.max(1,box.clientWidth);
        const g=clip.geometry,s=clip.style,points=g.points||[];
        let w=width*g.width,h=height*g.height;
        if(clip.text){
          meter.font=(s.italic?'italic ':'')+(s.bold?'600 ':'400 ')+s.fontSize+'px "'+s.fontFamily+'"';
          const lines=clip.text.split('\n');
          w=Math.max(...lines.map(t=>meter.measureText(t).width+t.length*(s.letterSpacing||0)),20)+s.fontSize*.33;
          h=lines.length*s.fontSize*1.25;
        }
        w*=scale;h*=scale;
        const cx=point.x*width,cy=point.y*height+top;
        current={w,h,cx,cy,pix,rotation:point.rotation};
        const handle=(x,y,kind,index='',r=4)=>`<circle class="drag-handle ${kind}" data-handle="${kind}" data-index="${index}" cx="${x}" cy="${y}" r="${r*pix}" />`;
        const guide=(x,y)=>`<path d="M${x*width} ${top}v${height} M0 ${top+y*height}h${width}"/>`;
        const path=points.map(([x,y])=>[(x-.5)*w,(y-.5)*h].join(',')).join(' ');
        const knob=cy-(h/2+22*pix)<0?h/2+22*pix:-h/2-22*pix;
        svg.innerHTML=hidden?'':`
          ${top?`<rect class="graphic-limit" x="0" y="${top}" width="${width}" height="${height}"/>`:''}
          ${grid?'<g class="graphic-limit">'+guide(1/3,1/3)+guide(2/3,2/3)+'</g>':''}
          ${drag&&Math.abs(point.x-.5)<.0003?line(width/2,top,width/2,top+height):''}
          ${drag&&Math.abs(point.y-.5)<.0003?line(0,top+height/2,width,top+height/2):''}
          <g transform="translate(${cx} ${cy}) rotate(${point.rotation})">
            <rect class="draw-outline" data-handle="move" x="${-w/2}" y="${-h/2}" width="${w}" height="${h}"/>
            ${nodes&&points.length?`<polygon points="${path}"/>${points.map(([u,v],i)=>handle((u-.5)*w,(v-.5)*h,'vertex',i,i===active?6:3.5)).join('')}`:
              `${line(0,Math.sign(knob)*h/2,0,knob)}${handle(0,knob,'turn','',5)}
               ${[-1,1].flatMap(u=>[-1,1].map(v=>handle(u*w/2,v*h/2,'size'))).join('')}`}
          </g>`;
      }
      function indicators(){
        const points=spec.waypoints??(clip.keyframes?.length?editableKeys(clip):[]);
        const keys=points.filter(k=>k.frame<clip.duration);
        dots.innerHTML=keys.map(k=>`<i style="left:${100*k.frame/Math.max(1,clip.duration-1)}%" ${k.frame===local?'class="current"':''}></i>`).join('');
        control('back').disabled=!keys.some(k=>k.frame<local);
        control('next').disabled=!keys.some(k=>k.frame>local);
        control('key').textContent=pointAtKey()?'◆':'◇';
        control('key').setAttribute('aria-pressed',!!pointAtKey());
        control('key').title=pointAtKey()?'删除当前关键帧':'在这里记录变换';
        control('nodes').setAttribute('aria-pressed',nodes);
        control('insert').disabled=!nodes||spec.values.points?.length>=128;
        control('delete').disabled=!nodes||spec.values.points?.length<=3;
        control('grid').setAttribute('aria-pressed',grid);
        control('hide').setAttribute('aria-pressed',hidden);
        control('hide').textContent=hidden?'显示手柄':'隐藏手柄';
        q('.draw-tip').textContent=manual()?'当前帧会记录移动、旋转、缩放和不透明度。切换动画会替换关键帧。':
          nodes?'拖动圆点改形，选中一个顶点可在其后加点。':'拖动画面定位，拉角点等比缩放。按 ◇ 可逐帧记录变换。';
      }
      update=(preview=true)=>{
        try{
          clip=compileGraphic(p,spec).clip;
          q('[role=alert]').hidden=true;
          draw();indicators();
          if(preview)surface.show({graphic:structuredClone(spec),frame:start+local},shot.src?150:20);
          return true;
        }catch(e){
          clip=null;svg.innerHTML='';status.textContent='待调整';
          const note=q('[role=alert]');note.textContent=e.message;note.hidden=false;return false;
        }
      };
      function hand(){
        if(manual()||!clip)return;
        spec.waypoints=editableKeys(clip);
        spec.animation='hand';spec.angle=0;spec.scale=spec.opacity=1;
        at('animation').value='hand';
      }
      function seek(n){
        local=n;coordinates();update();
      }
      f.addEventListener('click',e=>{
        const b=e.target.closest('[data-look],[data-layer]');if(!b)return;
        const key=b.dataset.layer,look=b.dataset.look;
        if(look){
          if(spec.values.text)lastText=spec.values.text;
          const v=graphicDefaults(p,look);
          if(v.text&&lastText&&!['输入标题','01'].includes(lastText))v.text=lastText;
          if(spec.edit||manual()||spec.values.x!==.5||![.5,.73].includes(spec.values.y))Object.assign(v,{x:spec.values.x,y:spec.values.y});
          spec.values=v;nodes=hidden=false;active=0;
          fill();update();return;
        }
        if(key==='reset'){reset();update();return;}
        if(!clip&&!['hide','grid','insert','delete','nodes'].includes(key))return;
        if(key==='grid')grid=!grid;
        if(key==='hide')hidden=!hidden;
        if(key==='nodes'){nodes=!nodes;hidden=false;}
        if(key==='insert'||key==='delete'){
          const points=spec.values.points,n=points[active],next=points[(active+1)%points.length];
          if(key==='delete'){points.splice(active,1);active=Math.min(active,points.length-1);}
          else points.splice(++active,0,n.map((v,i)=>(v+next[i])/2));
        }
        if(key==='back'||key==='next'){
          const points=spec.waypoints||editableKeys(clip);
          const k=key==='back'?points.findLast(k=>k.frame<local):points.find(k=>k.frame>local);
          if(k)return seek(Math.min(clip.duration-1,k.frame));
        }
        if(key==='key'){
          const old=pointAtKey();hand();
          if(old){
            if(spec.waypoints.length>1)spec.waypoints=spec.waypoints.filter(k=>k!==old);
            else{
              spec.animation='none';delete spec.waypoints;at('animation').value='none';
              const {frame,...value}=old;setPoint(value);
            }
          }else setPoint({});
        }
        if(key==='midX')setPoint({x:.5});
        if(key==='midY')setPoint({y:.5});
        coordinates();update(!['hide','grid','nodes'].includes(key));
      });
      f.addEventListener('input',e=>{
        const k=e.target.name,g=spec.values,s=g.style;
        if(!k||!e.target.validity.valid)return;
        if(k==='local')return seek(v(k));
        if(k==='length'){spec.duration=v(k);local=Math.min(local,spec.duration-1);coordinates();}
        if(k==='destination')spec.laneId=e.target.value;
        if(k==='animation'){
          const mode=e.target.value;
          if(mode==='hand'&&!clip){e.target.value=spec.animation;return;}
          if(mode==='hand')hand();
          else{delete spec.waypoints;spec.animation=mode;}
          if(!['hand','none'].includes(mode))local=Math.floor((spec.duration-1)/2);
          coordinates();
        }
        if(k==='x'||k==='y'||k==='scale')setPoint({[k]:v(k)/100});
        if(k==='angle')setPoint({rotation:v(k)});
        if(k==='alpha')setPoint({opacity:v(k)/100});
        if(k==='w'||k==='h')g[k==='w'?'width':'height']=v(k)/100;
        if(k==='stroke')s.strokeWidth=v(k);
        if(k==='copy')g.text=e.target.value;
        inputType(s,e.target);
        if(k==='font')s.fontSize=v(k);
        if(k==='spacing')s.letterSpacing=v(k);
        if(k==='face')s.fontFamily=e.target.value;
        if(k==='bold'||k==='italic')s[k]=e.target.checked;
        if(k==='edge')s.outlineWidth=v(k);
        if(k==='boxed'){
          if(e.target.checked)s.backgroundColor=s.outlineColor||'#15191dda';
          else delete s.backgroundColor;
          fill();
        }
        if(k==='ink'||k==='backdrop'){
          const field=k==='ink'?'color':s.backgroundColor?'backgroundColor':'outlineColor';
          s[field]=e.target.value+(s[field]?.slice(7)||'');
        }
        update();
      });
      function pos(e){
        const b=svg.getBoundingClientRect();
        return [(e.clientX-b.left)*width/b.width,(e.clientY-b.top)*p.profile.height/b.height];
      }
      svg.addEventListener('pointerdown',e=>{
        if(!clip||e.button!==0||drag||hidden)return;
        const b=e.target.closest('[data-handle]'),kind=b?.dataset.handle||'move';
        const [x,y]=pos(e);
        e.preventDefault();
        try{svg.setPointerCapture(e.pointerId);}catch{}
        const state=pointNow();
        drag={...current,x,y,kind,state,initial:structuredClone(spec),pointer:e.pointerId,direct:!b};
        if(kind==='vertex')active=Number(b.dataset.index);
        if(!b)move(e);
        else draw();
      });
      function move(e){
        const d=drag;if(!d||e.pointerId!==d.pointer)return;
        const [x,y]=pos(e),dx=x-d.cx,dy=y-d.cy;
        const snap=(n,size)=>!e.altKey&&Math.abs(n-.5)*size<d.pix*4?.5:clamp(n,-2,3);
        const degrees=n=>n*180/Math.PI;
        if(d.kind==='move'){
          setPoint({x:snap(d.state.x+(x-(d.direct?d.cx:d.x))/width,width),
            y:snap(d.state.y+(y-(d.direct?d.cy:d.y))/height,height)});
        }else if(d.kind==='turn'){
          let delta=degrees(Math.atan2(dy,dx)-Math.atan2(d.y-d.cy,d.x-d.cx));
          const angle=d.state.rotation+((delta+540)%360-180);
          setPoint({rotation:e.shiftKey?Math.round(angle/15)*15:Math.round(angle*10)/10});
        }else if(d.kind==='size'){
          const ratio=Math.hypot(dx,dy)/Math.max(1,Math.hypot(d.x-d.cx,d.y-d.cy));
          setPoint({scale:clamp(d.state.scale*ratio,.01,10)});
        }else{
          const r=-d.rotation*Math.PI/180;
          spec.values.points[active]=[clamp((dx*Math.cos(r)-dy*Math.sin(r))/d.w+.5,0,1),clamp((dx*Math.sin(r)+dy*Math.cos(r))/d.h+.5,0,1)];
        }
        coordinates();update(false);
      }
      svg.addEventListener('pointermove',move);
      const release=e=>{
        const d=drag;if(!d||e.pointerId!==d.pointer)return;
        if(e.type==='pointercancel'||!clip)spec=d.initial;
        drag=null;
        coordinates();update();
      };
      for(const key of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(key,release);
      reset();
      observer=new ResizeObserver(fit);observer.observe(bed);update();
    }});
  d.addEventListener('close',()=>{observer?.disconnect();surface?.dispose();},{once:true});
}
