import {sheet,escapeText} from './track-panel.js';
import {followLayer} from './motion-anchor.js';
import {activeClips,isLocked} from './tracks.js';

export function followPanel({p,signal,commit,view},layer,format){
  if(!layer||!['caption','graphic'].includes(layer.track)||layer.adjustment||isLocked(p,layer))
    throw Error('请选择未锁定的字幕、图形或动效。');
  const assets=new Map(p.assets.map(a=>[a.id,a]));
  const clips=activeClips(p).filter(c=>c.track==='video'&&!c.hidden&&c.enabled!==false&&assets.get(c.assetId)?.kind==='video'&&
    layer.start<c.start+c.duration&&c.start<layer.start+layer.duration);
  if(!clips.length&&!layer.followPath)throw Error('请把图文放在需要跟随的录像上方。');
  const content=`<p>选一个容易辨认的细节，工作台会把它的位移叠加在图文已有的动画上。单次跟随最多 20 秒。</p>
    <label>参考录像<select name="source">${clips.map((c,i)=>`<option value="${i}">${format(c.start)} · ${escapeText(assets.get(c.assetId).name)}</option>`).join('')}</select></label>
    <div class="follow-frame"><img alt="参考录像当前帧"><i hidden></i></div>
    <div class="draw-row"><label>定位帧<input type="range" name="at" step="1"></label>
    <label>采样范围<input type="range" min=".06" max=".4" value=".12" step=".01" name="size"></label></div>
    <small role="status"></small><label class="desk-toggle" hidden data-partial><input type="checkbox" name="accept">保留成功跟踪的部分</label>`;
  let apply;
  const d=sheet({title:'图文跟随主体',signal,content,confirm:'保存跟随',
    extra:layer.followPath?'<button type="submit" class="danger" name="clear">移除跟随</button>':'',
    submit:(_,key)=>apply(key),init(f){
      const el=f.elements,image=f.querySelector('img'),note=f.querySelector('small'),reticle=f.querySelector('.follow-frame i'),
        submit=f.querySelector('.primary'),partial=f.querySelector('[data-partial]');
      const source=()=>clips[Number(el.source.value)];
      let info,ctrl,url,timer;
      const cancel=()=>{ctrl?.abort();clearTimeout(timer);if(url)URL.revokeObjectURL(url);url=null;};
      signal.addEventListener('abort',cancel,{once:true});f.closest('dialog').addEventListener('close',cancel,{once:true});
      function reset(){submit.disabled=true;info=null;reticle.hidden=true;el.accept.checked=false;partial.hidden=true;}
      async function api(route,req,params={}){
        const r=await fetch('/api/projects/'+encodeURIComponent(p.id)+'/'+route,{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({baseRevision:p.revision,clipId:source().id,frame:el.at.valueAsNumber,...params}),signal:req.signal});
        if(!r.ok)throw Error((await r.json()).error||'请重试。');
        return r;
      }
      function load(){
        cancel();reset();image.removeAttribute('src');
        if(!source()){note.textContent='已没有重叠的录像，可以移除现有跟随。';return;}
        note.textContent='读取第 '+el.at.value+' 帧…';
        const req=ctrl=new AbortController();
        timer=setTimeout(async()=>{
          try{
            const blob=await (await api('follow-still',req)).blob();
            if(req.signal.aborted)return;
            image.src=url=URL.createObjectURL(blob);await image.decode();
            if(!req.signal.aborted)note.textContent=format(el.at.valueAsNumber)+' · 在画面中点选跟踪位置。';
          }catch(e){if(!req.signal.aborted)note.textContent=e.message;}
        },110);
      }
      function select(){
        if(source()){
          el.at.min=Math.max(layer.start,source().start);
          el.at.max=Math.min(layer.start+layer.duration,source().start+source().duration)-1;
          el.at.value=view.frame;
        }
        load();
      }
      el.source.onchange=select;el.at.oninput=load;el.size.oninput=()=>{ctrl?.abort();reset();note.textContent='请重新选点。';};
      el.accept.onchange=()=>{submit.disabled=!info||!el.accept.checked;};
      image.onclick=async e=>{
        if(!image.naturalWidth)return;
        const b=image.getBoundingClientRect(),x=(e.clientX-b.left)/b.width,y=(e.clientY-b.top)/b.height;
        ctrl?.abort();reset();reticle.hidden=false;reticle.style.left=x*100+'%';reticle.style.top=y*100+'%';
        const req=ctrl=new AbortController();note.textContent='向前和向后跟踪…';
        try{
          const v=await (await api('track-mask',req,{x,y,size:el.size.valueAsNumber,recover:true})).json();
          if(req.signal.aborted)return;
          info=v;submit.disabled=!!v.stops.length;partial.hidden=!v.stops.length;
          note.textContent='采样 '+v.samples+' 帧，生成 '+v.points.length+' 个位移点。'+
            (v.stops.length?'遇到遮挡或失配，请换一个位置或仅保留成功部分。':'')+
            (v.recoveries?.length?'短暂遮挡后恢复 '+v.recoveries.length+' 次，请复看。':'');
        }catch(e){if(!req.signal.aborted)note.textContent=e.message;}
      };
      apply=key=>{
        if(key==='clear')return commit([{op:'update',id:layer.id,changes:{followPath:null}}],p.revision);
        if(!info||info.stops.length&&!el.accept.checked)throw Error('请先跟踪主体。');
        return commit([followLayer(p,source(),layer,info,el.at.valueAsNumber)],p.revision);
      };
      select();
    }});
  d.classList.add('follow-sheet');
}
