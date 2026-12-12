import {defaultMask,maskLayers,maskOperations,validateMask,combineMasks} from './clip-automation.js';
import {sample,localKeys} from './envelopes.js';
import {contentStage} from './motion-clock.js';
import {sheet} from './track-panel.js';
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
export function maskEditor({p,view,commit,signal},clip){
  const frame=clamp(view.frame,clip.start,clip.start+clip.duration-1);
  const {width:fullW,height:fullH}=p.profile,area=contentStage(p.profile,p.style);
  const value=key=>sample(localKeys(clip,key),frame-clip.start);
  const viewport=clip.viewport||{x:0,y:0,width:1,height:1};
  const left=area.width*(viewport.x+value('offsetX')/100),top=(fullH-area.height)/2+area.height*(viewport.y+value('offsetY')/100);
  const w=area.width*viewport.width,h=area.height*viewport.height;
  let layers=structuredClone(maskLayers(clip.mask)),active=0,vertex=-1,surface;
  const current=()=>layers[active],mask=()=>combineMasks(layers);
  const content=`<div class="mask-tools"><span>添加</span>${Object.entries(shapes).map(([k,t])=>`<button type="button" data-shape="${k}">${t}</button>`).join('')}
    <button type="button" data-mask="delete">删除一层</button><button type="button" data-mask="clear">全部清除</button></div>
    <div class="mask-board" style="--ar:${fullW/fullH}"><img alt="合成预览"><svg viewBox="0 0 ${fullW} ${fullH}" preserveAspectRatio="none"><g></g></svg><small></small></div>
    <div class="mask-layers" role="group" aria-label="蒙版图层"></div>
    <fieldset><div class="mask-tools"><select name="operation" aria-label="图层运算">${Object.entries(maskOperations).map(([k,t])=>option(k,t)).join('')}</select>
    <label class="desk-toggle"><input type="checkbox" name="inverse">反选</label>
    <button type="button" data-mask="point">删除所选顶点</button>
    <button type="button" data-mask="up">上一层</button><button type="button" data-mask="down">下一层</button></div>
    <div class="mask-inputs">${number('x','水平 %',0,100,'any')}${number('y','垂直 %',0,100,'any')}${number('width','宽度 %',.1,200,'any')}
    ${number('height','高度 %',.1,200,'any')}${number('angle','旋转 °',-360,360,'any')}${number('feather','羽化 %',0,50,'any')}</div></fieldset>
    <p class="help">拖动轮廓移动蒙版。使用钢笔时拖动圆点改形，单击边线可加点。下方按从左到右的顺序合成各层。</p>`;
  const d=sheet({signal,title:'蒙版与钢笔',content,confirm:'应用蒙版',
    init(f){
      const fields=f.elements,board=f.querySelector('.mask-board'),svg=board.querySelector('svg'),g=svg.firstElementChild;
      const list=f.querySelector('.mask-layers'),numbers=['x','y','width','height','angle','feather'];
      const button=k=>f.querySelector('[data-mask="'+k+'"]');
      const angle=value('rotation');
      g.setAttribute('transform',`translate(${left} ${top}) rotate(${angle} ${w/2} ${h/2})`);
      const pt=e=>{
        const point=svg.createSVGPoint();point.x=e.clientX;point.y=e.clientY;
        const r=point.matrixTransform(g.getScreenCTM().inverse());return [r.x,r.y];
      };
      surface=draftSurface({p,clip,frame,image:board.querySelector('img'),status:board.querySelector('small'),signal});
      const update=()=>{
        g.innerHTML=layers.map((m,i)=>{
          const {poly}=shapePoints(m,w,h),selected=i===active,custom=selected&&m.shape==='polygon';
          return `<g data-layer="${i}" class="${selected?'chosen':''}"><polygon points="${poly.map(coordinates).join(' ')}"/>
            ${custom?poly.map(([x,y],j)=>`<line data-edge="${j}" x1="${x}" y1="${y}" x2="${poly[(j+1)%poly.length][0]}" y2="${poly[(j+1)%poly.length][1]}"/>`).join('')+
                poly.map(([x,y],j)=>`<circle data-vertex="${j}" class="${vertex===j?'chosen':''}" cx="${x}" cy="${y}" r="${fullW/95}"/>`).join(''):''}</g>`;
        }).join('');
        button('point').disabled=vertex<0||!(current()?.points?.length>3);
        for(const name of numbers)fields[name].value=unit((current()?.[name]||0)*(name==='angle'?1:100));
        surface.show({mask:mask()});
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
      f.onclick=e=>{
        const {shape,mask:command,pick}=e.target.dataset;
        if(shape&&layers.length<8){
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
        const layer=e.target.closest('[data-layer]');if(e.button!==0||!layer)return;
        e.preventDefault();active=Number(layer.dataset.layer);
        const m=current(),xy=pt(e),{local}=shapePoints(m,w,h);
        const {vertex:index,edge}=e.target.dataset;
        vertex=index==null?-1:Number(index);
        if(edge!=null&&m.points.length<32){
          vertex=Number(edge)+1;m.points.splice(vertex,0,local(xy).map(n=>unit(clamp(n))));
        }
        drag={id:e.pointerId,x:m.x,y:m.y,at:xy,local};draw();
        try{svg.setPointerCapture(e.pointerId);}catch{}
      };
      svg.onpointermove=e=>{
        if(drag?.id!==e.pointerId)return;
        const m=current(),xy=pt(e);
        if(vertex>=0)m.points[vertex]=drag.local(xy).map(n=>unit(clamp(n)));
        else{m.x=unit(clamp(drag.x+(xy[0]-drag.at[0])/w));m.y=unit(clamp(drag.y+(xy[1]-drag.at[1])/h));}
        update();
      };
      svg.onlostpointercapture=svg.onpointerup=svg.onpointercancel=()=>{drag=null;};
      draw();
    },
    submit(){const next=mask();validateMask(next);return commit([{op:'update',id:clip.id,changes:{mask:next}}],p.revision);}});
  d.classList.add('mask-sheet');d.addEventListener('close',surface.dispose,{once:true});
}
