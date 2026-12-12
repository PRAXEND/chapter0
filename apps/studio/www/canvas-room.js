import {draftSurface} from './frame-tools.js';
import {sheet,escapeText as esc} from './track-panel.js';
import {graphicStage} from './graphic-layer.js';
import {laneFor} from './tracks.js';
import {icon} from './desk.js';
import {applyCanvas,overlapBounds,canvasLayers,clamp,resizeWindow,positions,tiling,full,viewportRect} from './canvas-tools.js';

const fields={x:'左边距',y:'上边距',width:'宽度',height:'高度'};
const pct=v=>Math.round(v*10000)/100;
const command=(kind,key,name,label=name)=>`<button type="button" title="${esc(label)}" aria-label="${esc(label)}" data-${kind}="${esc(key)}">${name}</button>`;
function board(n){
  return `<div class="canvas-room">
    <section class="layout-stage">
      <header><small></small><span></span>${command('grid','snap','吸附')}${command('grid','guides','参考线')}${command('grid','hide','隐藏手柄')}</header>
      <div class="draw-bed"><div class="draw-frame"><img alt="当前帧的窗口合成" draggable="false">
        <div class="position-layers" tabindex="0" aria-label="构图工具，方向键逐像素微调"></div>
      </div></div>
      <div class="layout-picks">
        ${Object.entries(positions).map(([id,[name,r]])=>command('rect',id,`<span><i style="inset:${r.y*100}% auto auto ${r.x*100}%;width:${r.width*100}%;height:${r.height*100}%"></i></span>${name}`,name)).join('')}
      </div>
    </section>
    <aside class="layout-fields">
      <div class="hrow space"><b>画面层</b><small>前景在上 · ${n} 层</small></div>
      <div class="pane-stack"></div>
      <div class="pane-controls">
        <div class="draw-row"><label>窗口填充<select name="fit"><option value="contain">显示全部</option><option value="cover">裁满窗口</option></select></label>
          ${command('grid','ratio','锁定比例','缩放时保持窗口比例')}${command('grid','restore','还原')}</div>
        <div class="pane-dimensions">${Object.entries(fields).map(([key,label])=>`<label>${label} %<input type="number" min="0" max="100" step="any" required name="${key}"></label>`).join('')}</div>
        <div class="draw-row">${command('grid','mx','水平居中')}${command('grid','my','垂直居中')}</div>
      </div>
      <div class="pane-layouts"><b>同时排布</b><div class="draw-row">${Object.entries({columns:'左右',stack:'上下',wall:'拼格',inset:'画中画'}).map(([k,name])=>command('tile',k,name)).join('')}</div></div>
      <p class="help"></p>
    </aside>
  </div>`;
}
export function canvasRoom({p,view,commit,select,signal},selected,format){
  const frame=selected?clamp(view.frame,selected.start,selected.start+selected.duration-1):view.frame;
  const layers=canvasLayers(p,frame);
  if(selected&&!layers.some(c=>c.id===selected.id&&!c.locked))throw Error('当前镜头不可编辑，请先显示并解锁它，或明确选中其他画面。');
  if(!layers.some(c=>!c.locked))throw Error('当前所有画面都已锁定，请先解锁需要调整的镜头。');
  const stage=graphicStage(p),imageHeight=p.profile.height;
  const assets=new Map(p.assets.map(a=>[a.id,a]));
  const read=c=>({id:c.id,viewport:{...(c.viewport||full)},fit:c.fit||'contain'});
  const items=new Map(layers.map(c=>[c.id,read(c)]));
  const windows=()=>layers.filter(c=>!c.locked&&JSON.stringify(items.get(c.id))!==JSON.stringify(read(c))).map(c=>structuredClone(items.get(c.id)));
  let current=layers.find(c=>c.id===selected?.id&&!c.locked)||layers.find(c=>!c.locked);
  let surface,observer,drag,snap=true,grid=true,hidden=false,ratio=true;
  const item=()=>items.get(current.id);
  const {start,end,partial}=overlapBounds(layers);
  const extra=partial?`<label class="desk-toggle layout-scope"><input name="overlap" type="checkbox" checked>
    <span>仅改重叠段 <output data-bounds></output></span></label>`:'';
  const d=sheet({title:'构图与分屏 · '+format(frame),signal,content:board(layers.length),confirm:'应用构图',extra,
    submit:async f=>{
      const changes=applyCanvas(p,frame,windows(),!!f.elements.overlap?.checked);
      if(changes.length){
        const moved=changes.find(k=>k.op==='split'&&k.id===current.id&&k.atFrame===start);
        await commit(changes,p.revision);
        if(moved||current.id!==selected?.id)await select?.(moved?.newId||current.id,false);
      }
    },
    init:f=>{
      const q=s=>f.querySelector(s),key=k=>q('[data-grid="'+k+'"]');
      const bed=q('.draw-bed'),box=q('.draw-frame'),overlay=q('.position-layers'),list=q('.pane-stack'),hint=q('.layout-fields .help');
      const stageBounds=()=>({w:overlay.clientWidth,h:overlay.clientHeight});
      surface=draftSurface({p,frame,image:q('.draw-frame img'),status:q('.layout-stage small'),signal,route:'canvas-frame'});
      list.innerHTML=layers.map((c,i)=>{
        const title=assets.get(c.assetId)?.name||'原片',name=laneFor(p,c)?.name||'画面';
        return `<button type="button" data-pane-index="${i}" ${c.locked?'disabled':''} title="${esc(title)}">
          <span>${i+1}</span><strong>${esc(title)}</strong>${c.locked?icon('locked'):'<small>'+esc(name)+'</small>'}</button>`;
      }).join('');
      const unlocked=layers.filter(c=>!c.locked);
      for(const n of f.querySelectorAll('[data-tile]'))n.disabled=unlocked.length<2||unlocked.length>(n.dataset.tile==='inset'?5:9)||unlocked.length!==layers.length;
      function scope(){
        const changed=windows();
        q('button.primary').disabled=!changed.length;
        if(!partial)return;
        q('[data-bounds]').textContent=f.elements.overlap.checked?format(start)+' – '+format(end-1)+' · 自动分割':'所有改动覆盖各自完整镜头';
      }
      if(partial)f.elements.overlap.onchange=scope;
      function preview(){
        scope();
        surface.show({windows:windows()},110);
      }
      function outline(){
        const r=item().viewport;
        const {x,y,width,height}=r;
        const style=`top:${100*y}%;left:${100*x}%;width:${100*width}%;height:${100*height}%;`;
        const handles=['nw','n','ne','e','se','s','sw','w'].map(key=>`<i data-size="${key}"></i>`).join('');
        overlay.innerHTML=hidden?'':`<div class="layout-box" style="${style}" data-size="move">${handles}</div>`;
        overlay.classList.toggle('grid-on',grid&&!hidden);
        const px=viewportRect(r,stage);
        q('.layout-stage header span').textContent=px.width+' × '+px.height;
      }
      function paint(refresh=true){
        outline();
        for(const [i,b] of [...list.children].entries())b.setAttribute('aria-pressed',String(layers[i]===current));
        for(const [k,value] of Object.entries({snap,guides:grid,hide:hidden,ratio}))key(k).setAttribute('aria-pressed',String(value));
        key('hide').textContent=hidden?'显示手柄':'隐藏手柄';
        key('ratio').textContent=ratio?'等比缩放':'自由缩放';
        f.elements.fit.value=item().fit;
        f.elements.fit.disabled=!!current.framing;
        f.elements.fit.title=current.framing?'当前的取景轨迹控制裁切方式。':'';
        scope();
        for(const k of Object.keys(fields))f.elements[k].value=pct(item().viewport[k]);
        const hasTop=layers.slice(0,layers.indexOf(current)).some(c=>{const r=items.get(c.id).viewport;return r.width===1&&r.height===1;});
        hint.textContent=current.framing?'当前镜头已有取景轨迹。保留原取景，仍可移动和缩放窗口。':layers.length===1?'叠放多个镜头后可一键分屏。按 Shift 临时切换等比，按 Option 暂停吸附。':
          unlocked.length!==layers.length?'部分画面已锁定，批量布局暂不可用。':hasTop?'前景可能挡住当前镜头。先缩小上方画面，或选择一组排布方式。':
          '拖动窗口和边缘。按 Shift 临时切换等比，按 Option 暂停吸附。';
        if(refresh)preview();
      }
      function update(r,refresh=true){
        item().viewport=r;paint(refresh);
      }
      function fit(){
        const w=Math.max(1,Math.min(bed.clientWidth,bed.clientHeight*stage.width/imageHeight));
        box.style.width=w+'px';box.style.height=w*imageHeight/stage.width+'px';
        overlay.style.top=stage.top/imageHeight*100+'%';overlay.style.height=stage.height/imageHeight*100+'%';
        outline();
      }
      const limits={minX:Math.min(1,Math.max(.01,4/stage.width)),minY:Math.min(1,Math.max(.01,4/stage.height))};
      const transform=(origin,handle,x,y,options={})=>resizeWindow(origin,handle,x,y,{...limits,...options});
      for(const k of Object.keys(fields)){
        f.elements[k].onchange=e=>{
          const r=item().viewport,value=e.target.valueAsNumber/100;
          if(!e.target.validity.valid)return paint(false);
          if(k==='x'||k==='y')update({...r,[k]:clamp(value,0,1-r[k==='x'?'width':'height'])});
          else update(transform(r,k==='width'?'e':'s',value-r.width,value-r.height,{ratio}));
        };
      }
      f.elements.fit.onchange=e=>{item().fit=e.target.value;preview();};
      f.addEventListener('click',e=>{
        const b=e.target.closest('button');if(!b||b.disabled)return;
        const {grid:opt,paneIndex,rect,tile}=b.dataset;
        if(paneIndex!=null){current=layers[Number(paneIndex)];hidden=false;paint(false);return;}
        if(rect){if(!current.framing)item().fit='cover';hidden=false;update({...positions[rect][1]});return;}
        if(tile){
          tiling(tile,unlocked.length).forEach((r,i)=>Object.assign(items.get(unlocked[i].id),{viewport:r,...(!unlocked[i].framing&&{fit:'cover'})}));
          hidden=false;paint();return;
        }
        if(!opt)return;
        if(opt==='restore'){items.set(current.id,read(current));paint();return;}
        if(opt==='ratio')ratio=!ratio;
        if(opt==='snap')snap=!snap;
        if(opt==='hide')hidden=!hidden;
        if(opt==='guides')grid=!grid;
        const r=item().viewport;
        if(opt==='mx'||opt==='my'){
          update({...r,...opt==='mx'?{x:(1-r.width)/2}:{y:(1-r.height)/2}});return;
        }
        paint(false);
      });
      overlay.onkeydown=e=>{
        const steps={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,1],ArrowUp:[0,-1]};
        if(!Object.hasOwn(steps,e.key)||hidden)return;
        e.preventDefault();
        const [dx,dy]=steps[e.key],n=e.shiftKey?10:1;
        update(transform(item().viewport,'move',dx*n/stage.width,dy*n/stage.height));
      };
      overlay.onpointerdown=e=>{
        if(e.button!==0||hidden||drag)return;
        e.preventDefault();overlay.focus({preventScroll:true});
        const handle=e.target.closest('[data-size]')?.dataset.size;
        if(!handle){
          const b=overlay.getBoundingClientRect(),x=(e.clientX-b.x)/b.width,y=(e.clientY-b.y)/b.height;
          const next=layers.find(c=>{const r=items.get(c.id).viewport;return r.x<=x&&r.x+r.width>=x&&r.y<=y&&r.y+r.height>=y;});
          if(!next||next.locked)return;
          current=next;paint(false);
        }
        const other=layers.filter(c=>c!==current).map(c=>items.get(c.id).viewport);
        drag={pointer:e.pointerId,handle:handle||'move',x:e.clientX,y:e.clientY,origin:item().viewport,other};
        try{overlay.setPointerCapture(e.pointerId);}catch{}
      };
      overlay.onpointermove=e=>{
        if(e.pointerId!==drag?.pointer)return;
        const {w,h}=stageBounds(),{origin,handle,x,y,other}=drag;
        const grid=snap&&!e.altKey?5/Math.max(w,h):0;
        update(transform(origin,handle,(e.clientX-x)/w,(e.clientY-y)/h,{grid,ratio:e.shiftKey!==ratio,other}),false);
      };
      overlay.onpointerup=overlay.onpointercancel=overlay.onlostpointercapture=e=>{
        if(e.pointerId!==drag?.pointer)return;
        if(e.type==='pointercancel')item().viewport=drag.origin;
        drag=null;paint();
      };
      observer=new ResizeObserver(fit);observer.observe(bed);paint();
    }});
  d.addEventListener('close',()=>{observer.disconnect();surface.dispose();},{once:true});
}
