import {atPath,pathPoint,hasPath,polygonAt} from './mask-path.js';
import {trackedMask} from './plane-track.js';
import {defaultMask,maskLayers,maskOperations,validateMask,combineMasks} from './clip-automation.js';
import {sample,localKeys,editEnvelope} from './envelopes.js';
import {contentStage} from './motion-clock.js';
import {sheet} from './track-panel.js';
import {layerPlan,localEffects} from './effect-plans.js';
import {draftSurface} from './frame-tools.js';

const shapes={ellipse:'椭圆',rectangle:'矩形',polygon:'钢笔'};
const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n));
const unit=n=>Math.round(n*1e5)/1e5;
const coordinates=([x,y])=>x+','+y;
const number=(name,label,min,max,step)=>`<label>${label}<input name="${name}" type="number" min="${min}" max="${max}" step="${step}" required></label>`;
const option=(v,t)=>`<option value="${v}">${t}</option>`;

function shapePoints(mask,w,h){
  const {x,y,width,height,angle=0}=mask;
  const a=angle*Math.PI/180,s=Math.sin(a),c=Math.cos(a);
  const xy=([px,py])=>{const dx=(px-.5)*width*w,dy=(py-.5)*height*h;return [w*x+c*dx-s*dy,h*y+s*dx+c*dy];};
  const local=([u,v])=>{
    const dx=u-x*w,dy=v-y*h;
    return [.5+(dx*c+dy*s)/(width*w),.5+(dy*c-dx*s)/(height*h)];
  };
  const poly=mask.shape==='polygon'?mask.points:mask.shape==='rectangle'?[[0,0],[1,0],[1,1],[0,1]]:
    Array.from({length:96},(_,i)=>[.5+.5*Math.cos(i*Math.PI/48),.5+.5*Math.sin(i*Math.PI/48)]);
  return {poly:poly.map(xy),xy,local};
}
export function maskEditor({p,view,commit,signal,select},clip,format=String,newLayer){
  let frame=clamp(view.frame,clip.start,clip.start+clip.duration-1);
  const {width:fullW,height:fullH}=p.profile,area=contentStage(p.profile,p.style);
  const local=()=>frame-clip.start;
  const value=key=>sample(localKeys(clip,key),local());
  const axes=['maskX','maskY'],paths=axes.map(key=>localKeys(clip,key));
  let anchors=[],request,tracking=false,proposal,original,recording=paths.some(a=>a.length),pictureAdjust=structuredClone(clip.pictureAdjust||{});
  const offset=()=>paths.map(a=>sample(a,local()));
  const envelope=()=>axes.reduce((env,key,i)=>editEnvelope({envelope:env},key,layers.length?paths[i]:[]),clip.envelope);
  const hasPoint=()=>paths.some(a=>a.some(pt=>pt.frame===local()));
  const full=()=>paths.some(a=>a.length>=48&&!a.some(pt=>pt.frame===local()));
  const keyPositions=()=>Array.from(new Set([...paths.flatMap(a=>a.map(k=>k.frame)),...(current()?.path||[]).map(k=>k.frame-(current().pathOffset||0))])).filter(v=>v>=0&&v<clip.duration).sort((a,b)=>a-b);
  function record(values){
    if(full())return;
    for(const [i,path] of paths.entries()){
      const existing=path.find(p=>p.frame===local());
      const value=unit(clamp(values[i],-100,100));
      if(existing)existing.value=value;
      else{path.push({frame:local(),value,ease:'linear'});path.sort((a,b)=>a.frame-b.frame);}
    }
  }
  const viewport=clip.viewport||{x:0,y:0,width:1,height:1};
  const w=area.width*viewport.width,h=area.height*viewport.height;
  let layers=structuredClone(maskLayers(clip.mask)),active=0,vertex=-1,surface;
  const current=()=>layers[active],mask=()=>combineMasks(layers);
  const content=`<div class="mask-tools"><span>添加</span>${Object.entries(shapes).map(([k,t])=>`<button type="button" data-shape="${k}">${t}</button>`).join('')}
    <button type="button" data-mask="delete">删除一层</button><button type="button" data-mask="clear">全部清除</button></div>
    <div class="mask-board" style="--ar:${fullW/fullH}"><img alt="合成预览"><svg viewBox="0 0 ${fullW} ${fullH}" preserveAspectRatio="none"><g></g></svg><small></small></div>
    <div class="mask-transport">
      <button type="button" data-mask="record" title="拖动轮廓时，把整个蒙版组的位移写入当前帧">记录位移</button>
      <button type="button" data-mask="follow" title="以选中层的中心为跟踪区域">跟随纹理</button>
      <button type="button" data-mask="prev" aria-label="上一关键帧">‹</button>
      <button type="button" data-mask="key" aria-label="添加或移除位置关键帧">◇</button>
      <button type="button" data-mask="next" aria-label="下一关键帧">›</button>
      <div><input aria-label="蒙版预览位置" type="range" name="when" step="1" min="0" max="${clip.duration-1}" value="${local()}"><span data-key-marks></span></div>
      <output data-at></output>
    </div>
    <section hidden class="track-mask">
      <div class="mask-tools">
        <label>跟踪<select name="model"><option value="point">中心位移</option><option value="plane">多点平面</option></select></label>
        <button type="button" data-mask="clearPoints" hidden>清空纹理点</button>
        <label>取样范围<select name="patch">${[.08,.12,.16,.22,.3].map(n=>`<option value="${n}" ${n===.16?'selected':''}>${Math.round(n*100)} %</option>`).join('')}</select></label>
        <button type="button" data-mask="analyze">从此帧跟随</button><button type="button" data-mask="accept" hidden>采用新轨迹</button>
        <button type="button" data-mask="discard" hidden>还原位移</button>
      </div>
      <small role="status" data-trace></small>
    </section>
    ${clip.adjustment?`<div class="mask-tools matte-fx"><span>局部处理</span><button type="button" data-mask="blur">模糊</button><button type="button" data-mask="mosaic">马赛克</button>
      <button type="button" data-mask="plain">清除两项</button><input type="range" name="power" aria-label="模糊或马赛克强度" min="1" max="100"><output data-size></output></div>`:''}
    <div class="mask-layers" role="group" aria-label="蒙版图层"></div>
    <fieldset><div class="mask-tools"><select name="operation" aria-label="图层运算">${Object.entries(maskOperations).map(([k,t])=>option(k,t)).join('')}</select>
    <label class="desk-toggle"><input type="checkbox" name="inverse">反选</label>
    <button type="button" data-mask="point">删除所选顶点</button>
    <button type="button" data-mask="up">上一层</button><button type="button" data-mask="down">下一层</button></div>
    <div class="mask-tools" data-pen-tools hidden>
      <button type="button" data-mask="shapeKey">◇ 添加形状帧</button>
      <label>曲线<input name="smoothing" aria-label="钢笔轮廓平滑度" type="range" min="0" max="1" step=".05"></label>
      <select name="shapeEase" aria-label="形状帧缓动"><option value="linear">线性</option><option value="smooth">平滑</option><option value="hold">保持</option></select>
      <output data-pen-count></output>
    </div>
    <div class="mask-inputs">${number('x','水平 %',0,100,'any')}${number('y','垂直 %',0,100,'any')}${number('width','宽度 %',.1,200,'any')}
    ${number('height','高度 %',.1,200,'any')}${number('angle','旋转 °',-360,360,'any')}${number('feather','羽化 %',0,50,'any')}</div></fieldset>
    <p class="help" data-mask-note></p>`;
  const d=sheet({signal,title:newLayer?localEffects[newLayer.mode]+' · '+format(clip.start)+' – '+format(clip.start+clip.duration-1):'蒙版与钢笔',content,confirm:newLayer?'添加调节层':'应用蒙版',
    init(f){
      const fields=f.elements,board=f.querySelector('.mask-board'),svg=board.querySelector('svg'),g=svg.firstElementChild;
      const list=f.querySelector('.mask-layers'),numbers=['x','y','width','height','angle','feather'];
      const button=k=>f.querySelector('[data-mask="'+k+'"]');
      const keys=f.querySelector('[data-key-marks]'),note=f.querySelector('[data-mask-note]');
      const trace=f.querySelector('[data-trace]'),follow=f.querySelector('.track-mask');
      const pending=()=>{
        for(const n of [...f.children])if(!n.matches('.track-mask,.sheet-head'))n.inert=!!request;
        button('analyze').textContent=request?'停止':proposal?'重新跟随':'从此帧跟随';
        button('discard').hidden=!original;
        button('accept').hidden=!proposal;
        f.querySelector('.primary').disabled=!!(request||proposal);
        fields.patch.disabled=fields.model.disabled=!!request||!!proposal;
        button('clearPoints').disabled=!!request||!!proposal;
        button('clearPoints').hidden=fields.model.value!=='plane';
        button('discard').disabled=button('accept').disabled=!!request;
      };
      const restore=()=>{
        if(original){
          paths.splice(0,2,...original.paths);recording=original.recording;
          if(original.layers){layers=original.layers;active=original.active;}
          original=proposal=null;
        }
        trace.textContent=fields.model.value==='plane'?'在同一平面选择 2–4 处纹理。两点跟随旋转和缩放，三点仿射，四点透视。':'将选中蒙版中心对准纹理明显的位置。单次最多 20 秒，只替换蒙版组的位移。';
        pending();
      };
      async function analyze(){
        if(request){request.abort();return;}
        const c=current();if(!c)return;
        const [dx,dy]=offset(),x=c.x+dx/100,y=c.y+dy/100,size=Number(fields.patch.value);
        const plane=fields.model.value==='plane';
        if(plane&&paths.some(path=>path.length)){trace.textContent='已有整组位移，请先移除位移或另加一个局部处理层。';return;}
        if(plane&&anchors.length<2){trace.textContent='请在画面上选择至少两个纹理点。';return;}
        const req=request=new AbortController();
        trace.textContent='本机正在从这一帧向前、向后匹配纹理…';pending();
        try{
          const result=await fetch('/api/projects/'+encodeURIComponent(p.id)+'/track-mask',{method:'POST',
            headers:{'Content-Type':'application/json'},signal:req.signal,
            body:JSON.stringify({newLayer,clipId:clip.id,baseRevision:p.revision,x,y,size,frame,...plane&&{anchors}})});
          const info=await result.json();
          if(!result.ok)throw Error(info.error||'跟踪失败');
          if(!f.isConnected||req.signal.aborted||req!==request)return;
          if(plane){
            const next=trackedMask(mask(),active,info,local());
            original??={paths:structuredClone(paths),recording,layers:structuredClone(layers),active};
            layers=maskLayers(next);proposal=info;
            trace.textContent=info.plane.length+' 个形状帧 · '+info.uncertain.length+' 处估算 · '+info.recoveries.length+
              ' 次找回。'+(info.stops.length?'跟踪有中断，检查未覆盖区间。':'拖动滑块核对后采用。');
            draw();return;
          }
          const anchor=info.points.find(k=>k.frame===local());
          if(!anchor)throw Error('无法确认起始帧。请重新选择。');
          const positions=['x','y'].map((key,i)=>info.points.map(k=>({
            frame:k.frame,value:unit([dx,dy][i]+100*(k[key]-anchor[key])),ease:'linear'
          })));
          if(positions.some(path=>path.some(k=>Math.abs(k.value)>100)))throw Error('位移超出画面范围。请换一个起点。');
          original??={paths:structuredClone(paths),recording};
          paths.splice(0,2,...positions);recording=true;proposal=info;
          const interval=format(clip.start+info.points[0].frame)+' 至 '+format(clip.start+info.points.at(-1).frame);
          trace.textContent=interval+' · '+info.points.length+' 个位置。'+(info.recoveries?.length?'遮挡后找回 '+info.recoveries.length+' 次，期间为推算。':'')+(info.stops.length?
            '部分区间丢失目标，端点以外保持原位。请回看并补点。':'请拖动滑块核对后采用。');
          draw();
        }catch(e){trace.textContent=req.signal.aborted?'已停止本次跟随。':e.message;}
        finally{request=null;pending();}
      }
      const effect=()=>pictureAdjust.mosaic?'mosaic':pictureAdjust.blur?'blur':null;
      function motion(){
        const angle=value('rotation'),[dx,dy]=offset();
        const left=area.width*(viewport.x+value('offsetX')/100),top=(fullH-area.height)/2+area.height*(viewport.y+value('offsetY')/100);
        g.setAttribute('transform',`translate(${left} ${top}) rotate(${angle} ${w/2} ${h/2}) translate(${dx*w/100} ${dy*h/100})`);
        const available=keyPositions();
        fields.when.value=local();
        button('follow').disabled=!layers.length;
        if(!layers.length&&tracking){tracking=false;restore();}
        button('follow').setAttribute('aria-pressed',String(tracking));
        follow.hidden=!tracking;
        if(tracking&&current()){
          const side=Number(fields.patch.value)*Math.min(w,h),x=current().x*w,y=current().y*h;
          const spots=fields.model.value==='plane'?anchors.map(([x,y])=>[x*w,y*h]):[[x,y]];
          for(const [u,v] of spots)g.insertAdjacentHTML('beforeend',`<rect class="track-reticle" x="${u-side/2}" y="${v-side/2}" width="${side}" height="${side}"/>`);
        }
        f.querySelector('[data-at]').textContent=format(frame);
        keys.innerHTML=available.map(k=>`<i style="left:${100*k/Math.max(1,clip.duration-1)}%"></i>`).join('');
        button('record').setAttribute('aria-pressed',String(recording));
        button('record').disabled=!layers.length;
        button('prev').disabled=!available.some(n=>n<local());
        button('next').disabled=!available.some(n=>n>local());
        button('key').textContent=hasPoint()?'◆':'◇';
        button('key').title=hasPoint()?'删除当前帧位移':'在当前帧记录位置';
        button('key').disabled=!layers.length||full()&&!hasPoint();
        note.textContent=!layers.length?(clip.adjustment?'添加蒙版以限定范围。不使用蒙版时，效果作用于整幅画面。':'选一种形状添加蒙版。'):
          full()?'每个方向最多 48 个关键帧。可在关键帧面板中精简。':recording?'拖动轮廓记录整组位置。移动滑块到下一帧再拖动，系统会补齐中间运动。':
          '拖动轮廓移动本层。钢笔可拖顶点，点边线可加点。开启记录位移可让蒙版跟随画面移动。';
        if(clip.adjustment){
          const k=effect();
          for(const name of ['blur','mosaic'])button(name).setAttribute('aria-pressed',String(name===k));
          fields.power.disabled=!k;fields.power.max=k==='blur'?40:100;
          fields.power.value=k?pictureAdjust[k]:1;
          f.querySelector('[data-size]').value=k?pictureAdjust[k]+' px':'';
        }
      }
      const pt=(e,inverse=g.getScreenCTM().inverse())=>{
        const point=svg.createSVGPoint();point.x=e.clientX;point.y=e.clientY;
        const r=point.matrixTransform(inverse);return [r.x,r.y];
      };
      surface=draftSurface({p,clip,frame,image:board.querySelector('img'),status:board.querySelector('small'),signal});
      const update=()=>{
        g.innerHTML=layers.map((m,i)=>{
          const {poly,xy}=shapePoints(m.shape==='polygon'?{...m,points:atPath(m,local())}:m,w,h),selected=i===active,custom=selected&&m.shape==='polygon';
          return `<g data-layer="${i}" class="${selected?'chosen':''}"><polygon points="${(m.smooth?polygonAt(m,local()).map(xy):poly).map(coordinates).join(' ')}"/>
            ${custom?poly.map(([x,y],j)=>`<line data-edge="${j}" x1="${x}" y1="${y}" x2="${poly[(j+1)%poly.length][0]}" y2="${poly[(j+1)%poly.length][1]}"/>`).join('')+
                poly.map(([x,y],j)=>`<circle data-vertex="${j}" class="${vertex===j?'chosen':''}" cx="${x}" cy="${y}" r="${fullW/95}"/>`).join(''):''}</g>`;
        }).join('');
        const pen=current()?.shape==='polygon'?current():null;
        const cut=pen?.path?.find(k=>k.frame===local()+(pen.pathOffset||0));
        f.querySelector('[data-pen-tools]').hidden=!pen;
        fields.smoothing.value=pen?.smooth??0;
        fields.shapeEase.disabled=!cut;fields.shapeEase.value=cut?.ease||'linear';
        f.querySelector('[data-pen-count]').textContent=(pen?.path?.length||0)+' 个形状帧';
        button('shapeKey').textContent=cut?'◆ 移除此帧':'◇ 添加形状帧';
        button('shapeKey').disabled=!cut&&pen?.path?.length>=120;
        button('point').disabled=hasPath(pen)||vertex<0||!(current()?.points?.length>3);
        for(const name of numbers)fields[name].value=unit((current()?.[name]||0)*(name==='angle'?1:100));
        motion();surface.show({newLayer,frame,mask:mask(),envelope:envelope(),pictureAdjust});
      };
      function draw(){
        list.innerHTML=layers.map((m,i)=>`<button type="button" data-pick="${i}" aria-pressed="${i===active}">${i+1} · ${shapes[m.shape]}${i?' '+maskOperations[m.op]:''}</button>`).join('');
        button('delete').disabled=button('clear').disabled=!layers.length;
        f.querySelector('fieldset').disabled=!layers.length;
        fields.operation.disabled=active===0;fields.operation.value=current()?.op||'add';
        fields.inverse.checked=!!current()?.invert;button('up').disabled=active===0;
        button('down').disabled=active===layers.length-1;
        for(const n of f.querySelectorAll('[data-shape]'))n.disabled=layers.length>=8;
        update();
      }
      const reorder=index=>{
        const operations=layers.map(m=>m.op||'add');
        layers.splice(index,0,...layers.splice(active,1));active=index;
        layers.forEach((m,i)=>{if(i)m.op=operations[i];else delete m.op;});
      };
      fields.smoothing.oninput=()=>{current().smooth=Number(fields.smoothing.value);update();};
      fields.model.onchange=()=>{anchors=[];restore();update();};
      fields.shapeEase.onchange=()=>{
        const m=current(),k=m.path?.find(k=>k.frame===local()+(m.pathOffset||0));
        if(k)k.ease=fields.shapeEase.value;update();
      };
      fields.patch.onchange=()=>update();
      fields.when.oninput=()=>{frame=clip.start+Number(fields.when.value);update();};
      if(fields.power)fields.power.oninput=()=>{if(effect())pictureAdjust[effect()]=Number(fields.power.value);update();};
      f.onclick=e=>{
        const {shape,mask:command,pick}=e.target.dataset;
        if(command==='analyze'){void analyze();return;}
        if(command==='shapeKey'){
          const m=current();
          pathPoint(m,local(),m.path?.some(k=>k.frame===local()+(m.pathOffset||0)));
        }else if(command==='clearPoints'){anchors=[];restore();}
        else if(command==='follow'){
          tracking=!tracking;restore();
        }else if(command==='discard')restore();
        else if(command==='accept'){
          original=proposal=null;tracking=false;pending();
        }else if(['mosaic','blur','plain'].includes(command)){
          const power=pictureAdjust[command];delete pictureAdjust.mosaic;delete pictureAdjust.blur;
          if(command!=='plain')pictureAdjust[command]=power||(command==='blur'?18:38);
        }else if(command==='record'){
          recording=!recording;
          if(recording&&!hasPoint())record(offset());
        }else if(command==='key'){
          if(hasPoint())for(const path of paths){const at=path.findIndex(p=>p.frame===local());if(at>=0)path.splice(at,1);}
          else record(offset());
        }else if(command==='prev'||command==='next'){
          const positions=keyPositions();
          const dest=command==='prev'?positions.findLast(n=>n<local()):positions.find(n=>n>local());
          if(dest!=null)frame=clip.start+dest;
        }else if(shape&&layers.length<8){
          const m={...defaultMask,shape,...layers.length&&{op:'add'}};
          if(shape==='polygon')Object.assign(m,{width:1,height:1,points:[[.25,.25],[.75,.25],[.75,.75],[.25,.75]]});
          active=layers.push(m)-1;
        }else if(pick!=null)active=Number(pick);
        else if(command==='delete'){
          layers.splice(active,1);if(layers[0])delete layers[0].op;
          active=Math.max(0,Math.min(layers.length-1,active));
        }else if(command==='clear'){active=0;layers=[];}
        else if(command==='point')current().points.splice(vertex,1);
        else if(command==='up')reorder(active-1);
        else if(command==='down')reorder(active+1);
        else return;
        if(!layers.length){paths.forEach(a=>a.splice(0));recording=false;}
        vertex=-1;draw();
      };
      fields.inverse.onchange=()=>{current().invert=fields.inverse.checked;update();};
      fields.operation.onchange=()=>{current().op=fields.operation.value;draw();};
      for(const name of numbers)fields[name].onchange=()=>{
        if(!fields[name].checkValidity())return;
        current()[name]=Number(fields[name].value)/(name==='angle'?1:100);update();
      };
      let drag;
      svg.onpointerdown=e=>{
        if(tracking&&fields.model.value==='plane'&&!proposal&&e.button===0){
          e.preventDefault();const [u,v]=pt(e);
          if(anchors.length<4)anchors.push([unit(clamp(u/w)),unit(clamp(v/h))]);
          trace.textContent='已选 '+anchors.length+' / 4 点。'+(anchors.length>=2?'可开始跟随。':'请继续选择。');update();return;
        }
        const layer=e.target.closest('[data-layer]');if(e.button!==0||!layer)return;
        e.preventDefault();active=Number(layer.dataset.layer);
        const m=current(),xy=pt(e),{local}=shapePoints(m,w,h);
        const {vertex:index,edge}=e.target.dataset;
        vertex=index==null?-1:Number(index);
        const before=structuredClone(m);
        if(edge!=null&&hasPath(m))return;
        if(edge!=null&&m.points.length<32){
          vertex=Number(edge)+1;m.points.splice(vertex,0,local(xy).map(n=>unit(clamp(n))));
        }
        drag={before,id:e.pointerId,x:m.x,y:m.y,at:xy,local,xy:offset(),inverse:g.getScreenCTM().inverse(),
          snapshot:structuredClone(paths)};draw();
        try{svg.setPointerCapture(e.pointerId);}catch{}
      };
      svg.onpointermove=e=>{
        if(drag?.id!==e.pointerId)return;
        const m=current(),xy=pt(e,drag.inverse);
        if(vertex>=0){
          if(hasPath(m)&&button('shapeKey').disabled)return;
          const points=hasPath(m)?pathPoint(m,local()):m.points;
          points[vertex]=drag.local(xy).map(n=>unit(clamp(n)));
        }
        else if(recording)record([drag.xy[0]+100*(xy[0]-drag.at[0])/w,drag.xy[1]+100*(xy[1]-drag.at[1])/h]);
        else{m.x=unit(clamp(drag.x+(xy[0]-drag.at[0])/w));m.y=unit(clamp(drag.y+(xy[1]-drag.at[1])/h));}
        update();
      };
      svg.onlostpointercapture=svg.onpointerup=svg.onpointercancel=e=>{
        if(e.type==='pointercancel'&&drag){
          paths.splice(0,2,...drag.snapshot);layers[active]=drag.before;update();
        }
        drag=null;
      };
      draw();
    },
    async submit(){
      if(request||proposal)throw Error('请先确认或还原跟随轨迹。');
      const next=mask();validateMask(next);
      const changes={mask:next};
      if(axes.some((key,i)=>clip.envelope?.[key]||paths[i].length))changes.envelope=envelope();
      if(clip.adjustment)changes.pictureAdjust=pictureAdjust;
      if(newLayer){
        if(!next||!pictureAdjust.mosaic&&!pictureAdjust.blur)throw Error('请保留至少一个蒙版和一种局部效果。');
        const ops=layerPlan(p,newLayer);
        Object.assign(ops[1].clip,changes);
        await commit(ops,p.revision);await select(clip.id,false);return;
      }
      return commit([{op:'update',id:clip.id,changes}],p.revision);
    }});
  d.classList.add('mask-sheet');d.addEventListener('close',()=>{request?.abort();surface.dispose();},{once:true});
}
