import {sheet} from './track-panel.js';
import {draftSurface} from './frame-tools.js';
import {curveEdit,sourceAt,timeKeys,validateTimeMap} from './clip-automation.js';
import {addKnot,moveKnot,clamp,fitHandle,presetEase,eases,straight} from './retime.js';

const num=n=>Number(n.toFixed(3));
const rate=(a,b)=>(b.sourceFrame-a.sourceFrame)/(b.frame-a.frame);
const button=(key,label)=>`<button type="button" data-ramp="${key}">${label}</button>`;
const x0=24,y0=16,w=592,h=275;
export function speedRoom({p,view,commit,signal},c,format){
  const asset=p.assets.find(a=>a.id===c?.assetId);
  if(!c||c.track!=='video'||asset?.kind!=='video'||c.duration<6||c.hidden||c.enabled===false)
    throw Error('请先选择一段至少 6 帧的可见录像。');
  const {duration}=c,original=timeKeys(c),span=original.at(-1).sourceFrame;
  let knots,section,local=clamp(view.frame-c.start,0,duration-1),dirty=false,drag,surface;
  const replacing=original.length>10&&!c.timeMap?.ramp;
  function reset(){
    const start=replacing?[original[0],original.at(-1)]:original;
    knots=c.timeMap?.ramp?structuredClone(c.timeMap.ramp):start.map((pt,i)=>i<start.length-1?{...pt,curve:[...straight]}:pt);
    section=clamp(knots.findLastIndex(k=>k.frame<=local),0,knots.length-2);
    dirty=false;
  }
  reset();
  const content=`<div class="speed-desk">
    <div class="ramp-desk"><div class="hrow space"><b>原片位置</b><output data-rate></output></div>
      <svg viewBox="0 0 640 366" class="ramp-graph" aria-label="时间重映射曲线，向右推进工程时间，向上推进原片时间"></svg>
      <div class="ramp-templates">${Object.entries(eases).map(([k,v])=>button(k,v)).join('')}</div>
      <p class="help" data-summary></p>
    </div>
    <aside class="ramp-side">
      <div class="ramp-frame"><img alt="变速后合成帧" draggable="false"><small></small></div>
      <input type="range" min="0" max="${duration-1}" value="${local}" step="1" name="cursor" aria-label="变速预览帧">
      <div class="hrow space"><output data-time></output><small data-sample></small></div>
      <div class="draw-row"><label>调整区间<select name="section"></select></label>${button('add','在此分段')}${button('remove','合并下段')}</div>
      <div class="pane-dimensions">
        ${['起点手柄 X','起点手柄 Y','终点手柄 X','终点手柄 Y'].map((label,i)=>`<label>${label} %<input type="number" min="0" max="100" name="t${i}" required step="any"></label>`).join('')}
      </div>
      <div class="draw-row">${button('flat','整段匀速')}${button('restore','还原')}</div>
    </aside></div>`;
  const d=sheet({title:'变速曲线',signal,content,confirm:'应用时间曲线',
    submit:()=>dirty&&commit([{op:'time-map',id:c.id,ramp:knots}],p.revision),
    init:f=>{
      const q=s=>f.querySelector(s),btn=k=>q('[data-ramp="'+k+'"]'),graph=q('.ramp-graph'),entries=f.elements;
      const x=k=>x0+k.frame/duration*w,y=k=>y0+h-k.sourceFrame/span*h;
      const dot=(a,b,index=0,r=5)=>`<circle data-node="${index}" r="${r}" cx="${a}" cy="${b}"/>`;
      const from=idx=>knots[idx],length=()=>knots.length-1;
      surface=draftSurface({p,clip:c,signal,frame:c.start,image:q('.ramp-frame img'),status:q('.ramp-frame small')});
      function draw(render=true){
        const ramp=dirty?structuredClone(knots):null;
        const change=dirty?curveEdit(c,ramp):{};
        const draft={...c,...change};
        validateTimeMap(draft,asset,p.profile.fps);
        const points=timeKeys(draft);
        const speeds=points.slice(1).map((k,i)=>rate(points[i],k));
        const a=from(section),b=from(section+1);
        const axes=[0,.25,.5,.75,1].map(t=>`M${x0} ${y0+t*h}h${w}M${x0+w*t} ${y0}v${h}`).join('');
        let lines='',handles='',nodes='';
        for(let i=0;i<length();i++){
          const l=from(i),r=from(i+1),dx=x(r)-x(l),dy=y(r)-y(l);
          const [ax,ay,bx,by]=l.curve.map((t,j)=>j%2?y(l)+t*dy:x(l)+t*dx);
          lines+=`<path data-segment="${i}" class="ramp-path${i===section?' focus':''}" d="M${x(l)} ${y(l)} C${ax} ${ay} ${bx} ${by} ${x(r)} ${y(r)}"/>`;
          if(i===section)handles=`<path class="tangent" d="M${x(l)} ${y(l)}L${ax} ${ay} M${x(r)} ${y(r)}L${bx} ${by}"/>
            ${dot(ax,ay,-1,7)}${dot(bx,by,-2,7)}`;
          nodes+=dot(x(l),y(l),i);
        }
        const profile=speeds.map((v,i)=>`<path d="M${x(points[i])} 360v-${41*v/Math.max(...speeds)}h${x(points[i+1])-x(points[i])}V360Z"/>`).join('');
        const at=sourceAt(draft,local),cursor=x({frame:local}),location=y({sourceFrame:at-(c.sourceIn||0)});
        const slope=sourceAt(draft,local+1)-at;
        graph.innerHTML=`<rect x="${x(a)}" y="${y0}" width="${x(b)-x(a)}" height="${h}" fill="var(--highlight)"/>
          <path class="env-grid" d="${axes} M${x0} ${y0+h}L${x0+w} ${y0}"/>
          <g class="ramp-bars">${profile}</g>
          <polyline class="ramp-steps" points="${points.map(k=>x(k)+','+y(k)).join(' ')}"/>
          ${lines}<path class="ramp-position" d="M${cursor} ${y0}V360"/><circle class="ramp-bead" cx="${cursor}" cy="${location}" r="4"/>
          ${nodes}${dot(x(knots.at(-1)),y(knots.at(-1)),length())}${handles}`;
        q('[data-rate]').value='当前 '+num(slope)+'×　·　'+num(Math.min(...speeds))+' – '+num(Math.max(...speeds))+'×';
        q('[data-time]').value=format(c.start+local);
        q('[data-sample]').textContent='原片第 '+num(at)+' 帧';
        q('[data-summary]').textContent=replacing&&!dirty?'原曲线超过 10 个点。图中虚线是实际采样，拖动新手柄或选择预设后替换。':
          '向右推进时间，曲线越陡播放越快。拖动金色手柄调整缓动，下方显示实际分段速度。片长和原片首尾保持不变。';
        entries.cursor.value=local;
        if(!drag){
          entries.section.innerHTML=knots.slice(0,-1).map((l,i)=>`<option value="${i}">${l.frame}–${from(i+1).frame} 帧</option>`).join('');
          entries.section.value=section;
        }
        a.curve.forEach((v,i)=>entries['t'+i].value=num(v*100));
        btn('remove').disabled=section>=knots.length-2;
        btn('add').disabled=knots.length>=10||knots.some(k=>k.frame===local);
        q('button.primary').disabled=!dirty;
        if(render)surface.show({frame:c.start+local,...dirty&&{ramp}},120);
      }
      function knob(i,x,y){
        const a=from(section),b=from(section+1);
        a.curve=fitHandle(a.curve,i,x,y,rate(a,b));
      }
      entries.cursor.oninput=()=>{local=Number(entries.cursor.value);draw();};
      entries.section.onchange=()=>{section=Number(entries.section.value);local=from(section).frame;draw();};
      for(let i=0;i<4;i++)entries['t'+i].onchange=e=>{
        if(e.target.validity.valid){
          const values=from(section).curve.slice();values[i]=e.target.valueAsNumber/100;
          const j=i<2?0:2;
          knob(j>0,values[j],values[j+1]);dirty=true;
        }
        draw();
      };
      f.addEventListener('click',e=>{
        const k=e.target.closest('[data-ramp]')?.dataset.ramp;if(!k)return;
        if(k==='restore'){reset();draw();return;}
        if(k==='flat'){knots=[{...original[0],curve:[...straight]},original.at(-1)];section=0;}
        if(k==='add'){
          const at=addKnot(knots,local);if(at<0)return;
          section=at;
        }
        if(k==='remove'){
          if(section>=knots.length-2)return;
          knots.splice(section+1,1);from(section).curve=[...straight];
        }
        if(Object.hasOwn(eases,k)){
          from(section).curve=presetEase(k,rate(from(section),from(section+1)));
          local=Math.floor((from(section).frame+from(section+1).frame)/2);
        }
        dirty=true;draw();
      });
      const position=e=>{
        const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(graph.getScreenCTM().inverse());
        return [(p.x-x0)/w*duration,(1-(p.y-y0)/h)*span];
      };
      graph.onpointerdown=e=>{
        if(e.button||drag)return;
        e.preventDefault();
        const node=e.target.dataset.node==null?null:Number(e.target.dataset.node);
        if(e.target.dataset.segment!=null)section=Number(e.target.dataset.segment);
        if(node!=null&&node>=0){section=Math.min(node,length()-1);local=Math.min(duration-1,from(node).frame);}
        if(node===0||node===length()){draw();return;}
        drag={pointer:e.pointerId,node,previous:structuredClone(knots),dirty};
        try{graph.setPointerCapture(e.pointerId);}catch{}
        if(node==null)graph.onpointermove(e);
      };
      graph.onpointermove=e=>{
        if(e.pointerId!==drag?.pointer)return;
        const [frame,source]=position(e),i=drag.node;
        if(i!=null){
          knots=structuredClone(drag.previous);
          const a=from(section),b=from(section+1);
          if(i<0)knob(i===-2,(frame-a.frame)/(b.frame-a.frame),(source-a.sourceFrame)/(b.sourceFrame-a.sourceFrame));
          else moveKnot(knots,i,frame,source);
          dirty=true;
        }
        local=clamp(Math.round(frame),0,duration-1);draw(false);
      };
      graph.onpointerup=graph.onpointercancel=graph.onlostpointercapture=e=>{
        if(e.pointerId!==drag?.pointer)return;
        if(e.type==='pointercancel'){knots=drag.previous;dirty=drag.dirty;}
        drag=null;draw();
      };
      draw();
    }});
  d.addEventListener('close',()=>surface.dispose(),{once:true});
}
