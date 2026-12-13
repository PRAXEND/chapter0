import {bezierHandles,channels,easing,editEnvelope,localKeys,moveAnchor,sample} from './envelopes.js';
import {sheet} from './track-panel.js';

const round=n=>Math.round(n*100)/100;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
export function envelopeEditor({p,view,commit,signal},clip,format,first){
  const sound=p.assets.find(a=>a.id===clip.assetId)?.hasAudio;
  const allowed=Object.keys(channels).filter(k=>k.startsWith('mask')?!!clip.mask:k==='volume'?sound:clip.track==='video');
  if(!allowed.length)throw Error('请选择有原声、画面或音频的片段。');
  const end=clip.duration-1,at=clamp(view.frame-clip.start,0,end),series=Object.fromEntries(allowed.map(k=>[k,localKeys(clip,k)]));
  const previous=view.channel?.[clip.id];
  let key=allowed.includes(first)?first:allowed.includes(previous)?previous:clip.track==='video'?'opacity':allowed[0];
  const points=()=>series[key];
  const coords=(frame,value)=>{
    const [,lo,hi]=channels[key];return [16+568*frame/Math.max(1,end),12+146*(hi-value)/(hi-lo)];
  };
  const option=(k,text)=>`<option value="${k}">${text}</option>`;
  const title=clip.adjustment?'调节层蒙版关键帧':clip.track==='video'?'画面与声音关键帧':'音量关键帧';
  const content=`<div class="env-top"><select name="lane" aria-label="关键帧属性">${allowed.map(k=>option(k,channels[k][0])).join('')}</select>
    <button type="button" data-node="add">在播放头添加</button><button type="button" data-node="remove">删除此点</button><button type="button" data-node="reset">重置此项</button></div>
    <p class="help">单击曲线区加点，拖动菱形调整时间和值。选中一个点，拖两侧小圆点改变到下一点的缓动。</p>
    <div class="env-graph"><svg viewBox="0 0 600 170" preserveAspectRatio="none" aria-label="关键帧曲线"></svg></div>
    <div class="env-scale"><small></small><output name="readout"></output><small></small></div>
    <fieldset class="env-fields">
    <label>片段内帧号<input type="number" min="0" max="${end}" name="frame" step="1"></label>
    <label><span data-value-title></span><input type="number" name="amount" step=".01"></label>
    <label>缓动<select name="ease">${Object.entries(easing).map(([k,v])=>option(k,v)).join('')}</select></label>
    <div class="env-handles" hidden><label>起点控制<input type="range" name="startHandle" min="0" max="1" step=".01"></label>
    <label>终点控制<input type="range" name="endHandle" min="0" max="1" step=".01"></label></div></fieldset>
    <div class="env-preview" hidden><img alt="关键帧合成预览"><small>正在准备…</small></div>`;
  let index=-1,previewUrl,timer,controller;
  const envelope=()=>allowed.reduce((out,k)=>editEnvelope({...clip,envelope:out},k,series[k]),clip.envelope);
  const dispose=()=>{
    clearTimeout(timer);controller?.abort();
    if(previewUrl)URL.revokeObjectURL(previewUrl);
  };
  const d=sheet({title,content,confirm:'应用关键帧',signal,
    init(f){
      const fields=f.elements,svg=f.querySelector('svg'),fieldsBox=f.querySelector('.env-fields');
      const preview=f.querySelector('.env-preview'),text=preview.querySelector('small'),image=preview.querySelector('img');
      const button=k=>f.querySelector('[data-node="'+k+'"]');
      const offset=idx=>points()[idx]?.frame??at;
      const scope=frame=>frame>=0&&frame<=end;
      const frameFor=()=>clamp(offset(index),0,end);
      const [left,right]=f.querySelectorAll('.env-scale small');
      left.textContent=format(clip.start);right.textContent=format(clip.start+end);
      let drag=null;
      function sampleFrame(){
        clearTimeout(timer);controller?.abort();
        if(!clip.adjustment&&clip.track!=='video'||key==='volume'){preview.hidden=true;return;}
        preview.hidden=false;
        const frame=clip.start+frameFor();
        text.textContent='正在预览 '+format(frame);
        timer=setTimeout(async()=>{
          if(!f.isConnected)return;
          const req=controller=new AbortController();
          try{
            const response=await fetch('/api/projects/'+encodeURIComponent(p.id)+'/adjust-frame',{
              method:'POST',headers:{'Content-Type':'application/json'},signal:req.signal,
              body:JSON.stringify({baseRevision:p.revision,clipId:clip.id,pictureAdjust:clip.pictureAdjust,layer:clip.layer,frame,envelope:envelope()})});
            if(!response.ok)throw Error((await response.json()).error||'预览失败');
            const blob=await response.blob();
            if(controller!==req||!f.isConnected)return;
            if(previewUrl)URL.revokeObjectURL(previewUrl);
            image.src=previewUrl=URL.createObjectURL(blob);text.textContent='未保存 · '+format(frame);
          }catch(e){if(!req.signal.aborted)text.textContent=e.message;}
        },175);
      }
      function draw(){
        const list=points(),k=list[index],[name,min,max,base,unit]=channels[key],where=frameFor();
        const line=Array.from({length:281},(_,i)=>{
          const t=i*end/280;
          return coords(t,sample(list,t,base)).map(round).join(',');
        }).join(' ');
        const x=coords(where,0)[0],next=list[index+1];
        let links='';
        if(k&&next&&k.value!==next.value&&k.ease!=='hold'){
          const [x1,y1,x2,y2]=bezierHandles(k);
          links=[[x1,y1],[x2,y2]].map(([u,v],i)=>{
            const [cx,cy]=coords(k.frame+u*(next.frame-k.frame),k.value+v*(next.value-k.value));
            const pin=i?next:k,[px,py]=coords(pin.frame,pin.value);
            return `<line class="env-arm" x1="${px}" y1="${py}" x2="${cx}" y2="${cy}"/><circle class="env-knob" data-handle="${i}" cx="${cx}" cy="${cy}" r="5"/>`;
          }).join('');
        }
        svg.innerHTML=`<path d="M16 12V158H584V12Z M16 85H584 M300 12V158" class="env-grid"/>
          <line class="env-pointer" x1="${x}" x2="${x}" y1="4" y2="166"/>
          <polyline points="${line}" class="env-curve"/>`+links+
          list.map((node,i)=>{
            if(!scope(node.frame))return '';
            const [x,y]=coords(node.frame,node.value);
            return `<g data-anchor="${i}" transform="translate(${x} ${y})"><circle r="12" fill="transparent"/>
              <path class="env-node ${index===i?'on':''}" d="M0,-6 L6,0 0,6 -6,0 Z"/></g>`;
          }).join('');
        button('remove').disabled=!k;button('reset').disabled=!list.length;
        button('add').disabled=list.length>=48&&!list.some(v=>v.frame===at);
        fieldsBox.disabled=!k;fields.lane.value=key;
        fields.amount.min=min;fields.amount.max=max;
        fields.frame.value=where;fields.amount.value=round(k?.value??sample(list,where,base));
        fields.ease.value=k?.ease||'linear';fields.ease.disabled=!k||index===list.length-1;
        f.querySelector('[data-value-title]').textContent=name+' ('+unit+')';
        f.querySelector('.env-handles').hidden=k?.ease!=='custom'||index===list.length-1;
        const handles=k?bezierHandles(k):[1/3,0,2/3,1];
        fields.startHandle.value=handles[1];fields.endHandle.value=handles[3];
        fields.readout.value=where+' 帧　·　'+fields.amount.value+' '+unit;
        sampleFrame();
      }
      function select(){
        index=points().reduce((best,k,i)=>scope(k.frame)&&(best<0||Math.abs(k.frame-at)<Math.abs(offset(best)-at))?i:best,-1);
        draw();
      }
      function add(frame,value){
        const list=points(),item=list.find(k=>k.frame===frame);
        if(item)index=list.indexOf(item);
        else if(list.length<48){
          const k={frame,value:round(value??sample(list,frame,channels[key][3])),ease:'linear'};
          list.push(k);list.sort((a,b)=>a.frame-b.frame);index=list.indexOf(k);
        }else throw Error('同一属性最多 48 个点。');
        draw();
      }
      const push=(frame,value)=>{
        moveAnchor(points(),index,frame,value,channels[key][1],channels[key][2],end+1);
        draw();
      };
      const pointer=e=>{
        const bounds=svg.getBoundingClientRect(),[,min,max]=channels[key];
        const x=(e.clientX-bounds.left)*600/bounds.width,y=(e.clientY-bounds.top)*170/bounds.height;
        return [clamp(Math.round(end*(x-16)/568),0,end),clamp(max-(y-12)/146*(max-min),min,max)];
      };
      svg.onpointerdown=e=>{
        if(e.button!==0||drag)return;
        const hit=e.target.closest('[data-anchor]');
        e.preventDefault();drag={id:e.pointerId,series:structuredClone(points())};
        const knob=e.target.closest('[data-handle]');
        if(knob)drag.handle=Number(knob.dataset.handle);
        else if(hit){index=Number(hit.dataset.anchor);draw();}
        else if(points().length<48)add(...pointer(e));
        else {drag=null;return;}
        try{svg.setPointerCapture(e.pointerId);}catch{}
      };
      svg.onpointermove=e=>{
        if(drag?.id!==e.pointerId)return;
        if(drag.handle==null)return push(...pointer(e));
        const a=points()[index],b=points()[index+1];
        const [l,t]=coords(a.frame,a.value),[r,u]=coords(b.frame,b.value);
        const rect=svg.getBoundingClientRect(),h=bezierHandles(a).slice();
        const dx=((e.clientX-rect.left)*600/rect.width-l)/(r-l),dy=((e.clientY-rect.top)*170/rect.height-t)/(u-t);
        const i=drag.handle*2;
        h[i]=clamp(dx,i?h[0]:0,i?1:h[2]);h[i+1]=clamp(dy,0,1);
        a.ease='custom';a.handles=h.map(v=>Math.round(v*1000)/1000);draw();
      };
      svg.onpointerup=svg.onlostpointercapture=()=>{drag=null;};
      svg.onpointercancel=()=>{if(drag){series[key]=drag.series;drag=null;select();}};
      fields.lane.onchange=()=>{key=fields.lane.value;select();};
      fields.frame.onchange=fields.amount.onchange=()=>push(Number(fields.frame.value),Number(fields.amount.value));
      fields.ease.onchange=fields.startHandle.oninput=fields.endHandle.oninput=()=>{
        const k=points()[index];if(!k)return;
        const [x1,,x2]=bezierHandles(k);
        k.ease=fields.ease.value;
        if(k.ease==='custom')k.handles=[x1,Number(fields.startHandle.value),x2,Number(fields.endHandle.value)];else delete k.handles;
        draw();
      };
      button('add').onclick=()=>add(at);
      button('remove').onclick=()=>{points().splice(index,1);select();};
      button('reset').onclick=()=>{series[key]=[];select();};
      select();
    },
    submit(){
      const next=envelope();
      if(JSON.stringify(next)===JSON.stringify(clip.envelope??null))return;
      return commit([{op:'update',id:clip.id,changes:{envelope:next}}],p.revision,()=>{
        view.channel??={};view.channel[clip.id]=key;
      });
    }});
  d.classList.add('env-sheet');d.addEventListener('close',dispose,{once:true});signal.addEventListener('abort',dispose,{once:true});
}
