import {sheet,escapeText as esc} from './track-panel.js';
import {sourceTimestamp} from './frame-clock.js';
import {commonRange,cameraPlan} from './angles.js';
import {endFrame} from './export-model.js';

const button=(name,label)=>`<button data-angle="${name}" type="button">${label}</button>`;
const option=(id,name,selected=false)=>`<option value="${esc(id)}" ${selected?'selected':''}>${esc(name)}</option>`;
export function cameraRoom({p,view,commit,signal},format){
  const media=p.assets.filter(a=>a.kind==='video');
  if(media.length<2)throw Error('请先导入至少两份不同机位的录像。');
  const {fps}=p.profile,url='/api/projects/'+encodeURIComponent(p.id);
  const content=`<div class="cam-settings"><label>机位数<select name="size">${Array.from({length:Math.min(media.length,4)-1},(_,i)=>option(i+2,i+2+' 机位')).join('')}</select></label>
    <label>保留声音<select name="sound"></select></label>${button('sync','按同期声对齐')}
    <label>放入位置<select name="where">${option('end','片尾追加')+option('here','播放头上方')}</select></label></div>
    <div class="cam-grid"></div>
    <div class="cam-transport">${button('play','播放')}<output class="mono"></output>
      <input type="range" name="cursor" min="0" step="1" aria-label="同步位置">
      ${button('in','入点')}${button('out','出点')}${button('reset','全部重置')}</div>
    <div class="cam-sequence"></div>
    <div class="cam-data"><span></span>${button('restore','恢复上次对齐')}${button('manual','已手动核对偏移')}${button('undo','撤销切换')}${button('clear','清空切换')}</div>
    <small>第一机位为时间基准。偏移为正表示该机位多录了开头。点击画面或按 1–4 切换，空格播放或暂停。创建独立画面轨，原有声音保留。</small>
    <small class="cam-status" role="status"></small>`;
  let submit,stop;
  const controller=new AbortController();
  const d=sheet({title:'多机位剪辑',content,confirm:'放入时间线',signal,submit:()=>submit(),init(f){
    const q=s=>f.querySelector(s),all=s=>[...f.querySelectorAll(s)],control=k=>q('[data-angle="'+k+'"]');
    const audio=q('[name=sound]'),size=q('[name=size]'),grid=q('.cam-grid'),note=q('.cam-status');
    const scrub=q('[name=cursor]'),save=q('button.primary'),state=q('.cam-data span');
    let clips=[],offsets=[],lo=0,hi=1,cursor=0,cuts=[],history=[],playing=false,run=0,raf,request;
    let last,confirmAlignment=false;
    const count=()=>Number(size.value);
    function updateSave(){
      control('restore').hidden=!last;
      control('manual').hidden=!confirmAlignment||!cuts.length;
      save.disabled=!!request||!cuts.length||confirmAlignment;
    }
    function snapshot(){
      if(cuts.length)last={clips:[...clips],offsets:[...offsets],audio:audio.value,lo,hi,cursor,cuts,history:[...history],confirmAlignment};
    }
    const angles=()=>clips.map((c,i)=>({id:c.id,offset:offsets[i]}));
    const videos=()=>all('.cam-grid video');
    const current=()=>cuts.findLast(c=>c.frame<=cursor)?.id;
    function paint(){
      const active=current();
      for(const [i,el] of all('[data-camera]').entries())el.setAttribute('aria-pressed',String(active===clips[i].id));
      q('output').textContent=format(cursor);
      scrub.value=cursor;
      grid.dataset.count=count();
    }
    function strip(){
      q('.cam-sequence').innerHTML=cuts.map((cut,i)=>{
        const length=(cuts[i+1]?.frame??hi)-cut.frame;
        const n=clips.findIndex(a=>a.id===cut.id)+1;
        return `<button type="button" data-camera-index="${n}" data-cut="${cut.frame}" title="机位 ${n} · ${format(cut.frame)}" style="flex:${length}">${n}</button>`;
      }).join('');
      updateSave();
      state.textContent=!cuts.length?'没有共同区间':`${format(lo)} — ${format(hi-1)}　·　${cuts.length} 段　·　${hi-lo} 帧`;
      control('undo').disabled=!history.length;
      control('clear').disabled=!cuts.length||cuts.length===1&&cuts[0].id===clips[0]?.id;
      for(const el of [scrub,...['play','in','out'].map(control)])el.disabled=!cuts.length;
      paint();
    }
    function show(frame,force=false){
      if(!cuts.length)return;
      cursor=Math.max(lo,Math.min(hi-1,Number(frame)));
      for(const [i,v] of videos().entries()){
        const time=sourceTimestamp(clips[i],(cursor+offsets[i]+(playing?0:.15))/fps);
        if(force||!playing||Math.abs(v.currentTime-time)>2/fps)v.currentTime=Math.max(0,time);
      }
      paint();
    }
    function pause(){
      ++run;playing=false;cancelAnimationFrame(raf);
      for(const v of videos())v.pause();
      control('play').textContent='播放';
    }
    function choose(index){
      if(index>=count()||request||!cuts.length)return;
      const id=clips[index].id;
      if(current()===id)return;
      history.push(cuts);if(history.length>60)history.shift();
      cuts=[...cuts.filter(c=>c.frame!==cursor),{id,frame:cursor}].sort((a,b)=>a.frame-b.frame);
      cuts=cuts.filter((c,i)=>i===0||cuts[i-1].id!==c.id);
      strip();
    }
    async function toggle(){
      if(playing){pause();return;}
      if(!cuts.length||request)return;
      if(cursor>=hi-1)show(lo);
      const group=videos(),lead=group.find((_,i)=>clips[i].id===audio.value)||group[0];
      const base=offsets[group.indexOf(lead)];
      playing=true;control('play').textContent='暂停';const token=++run;
      try{
        show(cursor,true);
        await Promise.all(group.map((v,i)=>{v.muted=clips[i].id!==audio.value;return v.play();}));
        const tick=()=>{
          if(!playing||token!==run)return;
          const now=Math.floor((lead.currentTime-sourceTimestamp(clips[group.indexOf(lead)],0))*fps+.0001)-base;
          if(lead.ended||now>=hi){pause();show(hi-1);return;}
          if(now>=lo&&now!==cursor)show(now);
          raf=requestAnimationFrame(tick);
        };
        tick();
      }catch{if(token===run){pause();note.textContent='系统播放器无法同时打开这些机位，请检查原片格式。';}}
    }
    function align(keep=false){
      pause();history=[];cuts=[];save.disabled=true;
      try{
        if(offsets.some(n=>!Number.isSafeInteger(n)))throw Error('偏移量应为整数帧。');
        const available=commonRange(p,angles());lo=available.start;hi=available.stop;
        if(keep&&last&&last.hi>lo&&last.lo<hi){
          const old=commonRange(p,last.clips.map((c,i)=>({id:c.id,offset:last.offsets[i]})));
          if(old.start!==last.lo)lo=Math.max(lo,last.lo);
          if(old.stop!==last.hi)hi=Math.min(hi,last.hi);
          const previous=last.cuts.findLast(k=>k.frame<=lo)||last.cuts[0];
          cuts=[{frame:lo,id:previous.id},...last.cuts.filter(k=>k.frame>lo&&k.frame<hi)];
          if(last.lo===lo&&last.hi===hi)history=[...last.history];
        }else cuts=[{frame:lo,id:clips[0].id}];
        scrub.min=lo;scrub.max=hi-1;
        note.textContent=confirmAlignment?'机位已变更。请重新按同期声对齐，或预览并确认各机位偏移。':'共同区间 '+(hi-lo)+' 帧。切换机位前请回放确认同步。';
        show(keep&&last?last.cursor:lo,true);
      }catch(e){note.textContent=e.message;}
      strip();
    }
    function sources(){
      const previous=audio.options.length?audio.value:null;
      audio.innerHTML=clips.map((a,i)=>a.hasAudio?option(a.id,'机位 '+(i+1),a.id===previous):'').join('')+option('','不导入声音',previous==='');
      for(const [i,v] of videos().entries()){
        v.muted=true;
        const target=url+'/assets/'+encodeURIComponent(clips[i].id);
        v.onloadedmetadata=()=>{if(!playing&&cuts.length)v.currentTime=Math.max(0,sourceTimestamp(clips[i],(cursor+offsets[i]+.15)/fps));};
        v.onerror=()=>{if(v.isConnected)note.textContent='机位 '+(i+1)+' 预览加载失败。请检查文件或使用浏览器可解码的副本。';};
        if(v.getAttribute('src')!==target)v.src=target;
      }
    }
    function reset(saved){
      pause();
      clips=saved?.clips||media.slice(0,count());offsets=saved?.offsets||clips.map(()=>0);
      grid.innerHTML=clips.map((c,i)=>`<article><div>
        <select data-cam-asset="${i}" aria-label="机位 ${i+1} 录像">${media.map(a=>option(a.id,a.name,a.id===c.id)).join('')}</select>
        <label>偏移 <input data-cam-offset="${i}" type="number" step="1" value="${offsets[i]}" aria-label="机位 ${i+1} 偏移帧" ${i?'':'disabled'}></label></div>
        <button type="button" data-camera="${i}" title="切换到机位 ${i+1}"><video muted playsinline preload="auto"></video><b>${i+1}</b></button></article>`).join('');
      sources();
      if(!saved)return align();
      ({lo,hi,cuts,history,confirmAlignment}=saved);audio.value=saved.audio;
      scrub.min=lo;scrub.max=hi-1;show(saved.cursor,true);strip();note.textContent='已恢复机位、偏移与切换点。';
    }
    control('restore').onclick=()=>{
      const saved=last;last=null;size.value=saved.clips.length;reset(saved);
    };
    control('manual').onclick=()=>{confirmAlignment=false;updateSave();note.textContent='已确认当前偏移。';};
    size.onchange=()=>{snapshot();confirmAlignment=!!last?.offsets.some(Boolean);reset();};audio.onchange=pause;
    grid.onchange=e=>{
      if(request)return;
      if(e.target.matches('[data-cam-asset]')){
        const i=Number(e.target.dataset.camAsset);
        snapshot();confirmAlignment=true;
        clips[i]=media.find(a=>a.id===e.target.value);
        offsets[i]=0;
        if(i===0)offsets.fill(0);
        for(const input of all('[data-cam-offset]'))input.value=offsets[input.dataset.camOffset];
        sources();align();
      }else if(e.target.matches('[data-cam-offset]')){
        snapshot();
        offsets[Number(e.target.dataset.camOffset)]=e.target.valueAsNumber;align(true);
      }
    };
    grid.onclick=e=>{const b=e.target.closest('[data-camera]');if(b)choose(Number(b.dataset.camera));};
    scrub.oninput=()=>{pause();show(Number(scrub.value));};
    control('play').onclick=toggle;
    q('.cam-sequence').onclick=e=>{if(e.target.dataset.cut!=null){pause();show(Number(e.target.dataset.cut));}};
    control('in').onclick=()=>{if(!cuts.length)return;pause();lo=cursor;scrub.min=lo;cuts=[{frame:lo,id:current()},...cuts.filter(k=>k.frame>lo)];history=[];strip();};
    control('out').onclick=()=>{if(!cuts.length)return;pause();hi=cursor+1;scrub.max=cursor;cuts=cuts.filter(k=>k.frame<hi);history=[];strip();};
    control('reset').onclick=()=>{snapshot();align();};
    control('undo').onclick=()=>{if(history.length){pause();cuts=history.pop();strip();}};
    control('clear').onclick=()=>{pause();history.push(cuts);cuts=[{frame:lo,id:clips[0].id}];strip();};
    control('sync').onclick=async()=>{
      if(request){request.abort();return;}
      pause();const baseline=JSON.stringify(angles());
      const operation=request=new AbortController(),abort=()=>operation.abort();
      controller.signal.addEventListener('abort',abort,{once:true});
      control('sync').textContent='停止对齐';note.textContent='正在本机比对前 75 秒的声音，查找 ±30 秒内的共同事件…';
      for(const el of [grid,q('.cam-transport'),q('.cam-data'),q('.cam-sequence')])el.inert=true;size.disabled=save.disabled=true;
      try{
        const result=await fetch(url+'/sync-angles',{method:'POST',signal:operation.signal,headers:{'Content-Type':'application/json'},
          body:JSON.stringify({baseRevision:p.revision,ids:clips.map(c=>c.id)})});
        const data=await result.json();
        if(!result.ok)throw Error(data.error||'对齐失败。');
        if(baseline!==JSON.stringify(angles())||operation.signal.aborted)return;
        const lines=[];
        const change=data.angles.some(a=>a.matched&&offsets[clips.findIndex(c=>c.id===a.id)]!==a.offset);
        if(change)snapshot();
        for(const a of data.angles){
          const index=clips.findIndex(c=>c.id===a.id);
          if(a.matched){offsets[index]=a.offset;q('[data-cam-offset="'+index+'"]').value=a.offset;}
          lines.push('机位 '+(index+1)+' '+(a.matched?a.offset+' 帧 · 相关系数 '+a.correlation:a.reason));
        }
        confirmAlignment=data.angles.some(a=>!a.matched);
        if(change)align(true);
        note.textContent=lines.join('　')+' 请回放核对。';
      }catch(e){note.textContent=operation.signal.aborted?'已停止。':e.message;}
      finally{
        controller.signal.removeEventListener('abort',abort);request=null;
        for(const el of [grid,q('.cam-transport'),q('.cam-data'),q('.cam-sequence')])el.inert=false;
        size.disabled=false;updateSave();control('sync').textContent='按同期声对齐';
      }
    };
    function key(event){
      if(request||event.isComposing||event.metaKey||event.ctrlKey||event.altKey||event.target.closest('input:not([type=range]),select'))return;
      const k=event.key;
      if(k===' '){event.preventDefault();if(!event.repeat)toggle();}
      else if(/^[1-4]$/.test(k)){event.preventDefault();if(!event.repeat)choose(Number(k)-1);}
      else if(k==='ArrowLeft'||k==='ArrowRight'){event.preventDefault();pause();show(cursor+(k==='ArrowLeft'?-1:1));}
    }
    f.addEventListener('keydown',key);reset();
    submit=()=>{
      if(request)throw Error('请先等待对齐完成。');
      if(confirmAlignment)throw Error('请先重新同步或确认偏移。');
      pause();
      const at=q('[name=where]').value==='here'?view.frame||0:endFrame(p);
      const ops=cameraPlan(p,{angles:angles(),audio:audio.value,cuts,start:lo,stop:hi,at});
      return commit(ops,p.revision);
    };
    stop=()=>{pause();controller.abort();for(const v of videos()){v.removeAttribute('src');v.load();}};
  }});
  d.classList.add('camera-room');d.addEventListener('close',stop,{once:true});
}
