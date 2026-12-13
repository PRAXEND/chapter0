import {icon} from './desk.js';
import {sheet,escapeText} from './track-panel.js';
import {draftSurface} from './frame-tools.js';

const sec=({frames,profile})=>Math.ceil(frames/profile.fps);
const two=n=>String(n).padStart(2,'0');
const duration=s=>(s>=3600?Math.floor(s/3600)+':':'')+two(Math.floor(s/60)%60)+':'+two(s%60);
function updated(value){
  const d=new Date(value);
  return Number.isNaN(+d)?'':(d.getMonth()+1)+'月'+d.getDate()+'日 '+two(d.getHours())+':'+two(d.getMinutes());
}
const url=id=>'/api/projects/'+encodeURIComponent(id);
let observer;
export function updatePosters(open){
  observer?.disconnect();
  if(!open)return;
  const visible=new IntersectionObserver(entries=>{
    for(const item of entries)if(item.isIntersecting){
      const img=item.target;
      visible.unobserve(img);
      img.onload=()=>img.classList.add('ready');
      img.onerror=()=>img.remove();
      img.src=img.dataset.still;delete img.dataset.still;
    }
  },{root:document.getElementById('projects'),rootMargin:'60px'});
  observer=visible;
  for(const img of document.querySelectorAll('#projects img[data-still]'))visible.observe(img);
}
export function projectMenu(rows,current){
  const box=document.getElementById('projects'),field=document.getElementById('project-query');
  const query=field.value.toLocaleLowerCase().trim();
  const matches=rows.filter(p=>p.title.toLocaleLowerCase().includes(query));
  document.getElementById('project-count').textContent=matches.length;
  const scroll=box.scrollTop;
  box.innerHTML=matches.map(p=>{
    const id=escapeText(p.id),title=escapeText(p.title);
    const still=p.cover?url(p.id)+'/assets/'+encodeURIComponent(p.cover.id)+'/thumb?ms='+p.cover.ms:null;
    return `<div class="project-entry ${p.id===current?'active':''}">
      <button type="button" data-act="open-project" data-id="${id}" title="${title} · ${updated(p.updatedAt)}"
        aria-label="打开工程 · ${title}" ${p.id===current?'aria-current="page"':''}>
        <span class="project-thumb">${icon(p.frames?'picture':'layers')}${still?`<img alt="" data-still="${escapeText(still)}">`:''}</span>
        <span><b>${title}</b><small>v${p.revision}　${p.frames?duration(sec(p)):'空时间线'}</small></span></button>
      <button type="button" data-act="versions" data-id="${id}" title="查看版本、另存副本或用作子序列" aria-label="${title} · 历史版本">${icon('history')}</button></div>`;
  }).join('')||`<p class="help">${rows.length?'没有匹配的工程':'新建工程后，它会出现在这里。'}</p>`;
  box.scrollTop=scroll;updatePosters(document.body.classList.contains('drawer-open'));
}

export function versionBrowser(id,{api,refresh,choose,notify,target}){
  const events=new AbortController(),signal=events.signal,requests=new Map();
  let newest,current,surface,controller,loading=false,stop=false,latest=false;
  const change=target?.clip,from=change?.source;
  let a=0,b=0;
  const actions=target?`<label class="history-use">将所选版本<select name="use">
    ${change?'<option value="swap">替换当前子序列 · 保留剪点</option>':`<option value="copy">另存为独立工程</option>
    <option value="append" ${target.sequence?'selected':''}>作为子序列 · 接在片尾</option>
    <option value="overlay">作为子序列 · 叠到播放头</option>`}
    </select>
    <select name="subtitles" aria-label="子序列的字幕" hidden><option value="yes">合成字幕</option><option value="no">不带字幕</option></select></label>`:'';
  const content=`<div class="history-layout">
    <div class="history-list" aria-label="选择历史版本"></div>
    <section class="history-stage">
      <header><h3>正在读取历史…</h3><small></small></header>
      <div class="history-preview"><img alt="所选版本合成帧" hidden/><span role="status"></span></div>
      <div class="history-time"><button type="button" name="focusChange">改动处</button><button type="button" name="compare" aria-pressed="false">对照最新</button><input type="range" name="cursor" min="0" max="0" value="0" disabled aria-label="历史版本预览帧"><output></output></div>
      ${actions}
      <div class="history-range" hidden>
        <button type="button" name="setIn">设入点</button>
        <button type="button" name="setOut">设出点</button>
        <button type="button" name="full">全片</button><small></small>
      </div>
      <p class="help history-cost" hidden></p>
      <label class="history-copy">新副本的名称<input name="copyName" maxlength="160" required disabled autocomplete="off"></label>
      <p class="help history-copy">保留此版本的时间线和素材。副本有独立的创作会话，云预算与画面、转录分享默认关闭，专用音色参考不复制。</p>
    </section></div>`;
  const d=sheet({title:change?'更新子序列':'历史版本',signal,content,confirm:'另存并打开',extra:'<small class="history-note"></small>',
    init(f){
      const list=f.querySelector('.history-list'),image=f.querySelector('.history-preview img');
      const status=f.querySelector('.history-preview span'),note=f.querySelector('.history-note'),save=f.querySelector('.primary');
      const {cursor,copyName,focusChange,compare,use,subtitles,setIn,setOut,full}=f.elements;
      if(subtitles)subtitles.value=from?.burnCaptions===false?'no':'yes';
      const capture=()=>use&&use.value!=='copy'?{burnCaptions:subtitles.value==='yes'}:{};
      const range=f.querySelector('.history-range'),cost=f.querySelector('.history-cost');
      const changeMode=()=>{
        if(!current)return;
        const placing=use&&use.value!=='copy';
        range.hidden=cost.hidden=!placing;
        for(const field of f.querySelectorAll('.history-copy'))field.hidden=!!placing;
        copyName.disabled=!!placing;
        if(use){use.disabled=latest;subtitles.hidden=!placing;subtitles.disabled=latest;}
        save.textContent=placing?(change?'更新此段':'放入时间线'):'另存并打开';
        const unchanged=from&&current.revision===from.revision&&a===from.fromFrame&&b===from.toFrame&&(from.burnCaptions!==false)===(subtitles.value==='yes');
        save.disabled=latest||(placing?!current.frames||unchanged:!copyName.value.trim());
        note.textContent=latest?'对照中，请先返回所选版本':placing?(unchanged?'已在使用所选版本和区间':'仅引用所选版本，更新须手动确认'):'原工程保留在当前版本';
        if(!placing)return;
        const {width,height,fps}=current.profile;
        const code=t=>duration(Math.floor(t/fps))+':'+two(t%fps);
        setIn.disabled=setOut.disabled=full.disabled=latest||!current.frames;
        range.querySelector('small').textContent=current.frames?code(a)+' – '+code(b-1)+' · '+(b-a)+' 帧':'无可用区间';
        const space=Math.ceil((width*height*(b-a)*.85+(b-a)/fps*1500000)/1024**2);
        cost.textContent='放入「'+target.p.title+'」。本地合成画面和混音，'+(subtitles.value==='yes'?'把字幕印入画面':'不带字幕轨')+'，首次生成约需 '+space+' MB 工作空间。'+
          (target.p.settings.shareFrames?'目标工程允许与 Codex 分享抽帧。':'')+(change?'保留现有入点和时长。':'');
      };
      if(use)use.onchange=subtitles.onchange=()=>{changeMode();preview();};
      setIn.onclick=()=>{a=+cursor.value;if(b<=a)b=current.frames;changeMode();};
      setOut.onclick=()=>{b=+cursor.value+1;if(b<=a)a=0;changeMode();};
      full.onclick=()=>{a=0;b=current.frames;changeMode();};
      let edited=false;
      save.disabled=true;
      copyName.oninput=()=>{edited=true;changeMode();};
      const preview=()=>{
        const frame=+cursor.value,fps=current.profile.fps;
        f.querySelector('output').textContent=duration(Math.floor(frame/fps))+':'+two(frame%fps);
        if(!current.frames){status.textContent='此版本尚无片段';return;}
        const n=Math.round(frame*newest.profile.fps/fps);
        compare.disabled=current.revision===newest.revision||n>=newest.frames;
        if(compare.disabled)latest=false;
        compare.textContent=latest?'返回所选':'对照最新';compare.setAttribute('aria-pressed',String(latest));
        changeMode();
        image.hidden=true;surface.show({...capture(),revision:latest?newest.revision:current.revision,frame:latest?n:frame},120);
      };
      cursor.oninput=preview;
      compare.onclick=()=>{latest=!latest;preview();};
      focusChange.onclick=()=>{cursor.value=current.change.frame;latest=false;preview();};
      function select(row,button){
        for(const n of list.querySelectorAll('[aria-pressed]'))n.setAttribute('aria-pressed',String(n===button));
        const after=current?Math.round(+cursor.value*row.profile.fps/current.profile.fps):(row.change?.frame??row.cover?.frame??0);
        newest??=row;current=row;latest=false;
        a=from?Math.round(from.fromFrame*row.profile.fps/from.fps):0;
        b=from?Math.min(row.frames,Math.round(from.toFrame*row.profile.fps/from.fps)):row.frames;
        if(!Number.isFinite(a)||!Number.isFinite(b)||a>=b){a=0;b=row.frames;}
        compare.disabled=true;compare.textContent='对照最新';compare.setAttribute('aria-pressed','false');
        focusChange.disabled=!(row.change?.frame<row.frames);
        const {width,height,fps}=row.profile;
        f.querySelector('h3').textContent=row.title;
        f.querySelector('.history-stage header small').textContent=width+' × '+height+'  ·  '+fps+' 帧/秒';
        cursor.disabled=row.frames<2;cursor.max=Math.max(0,row.frames-1);
        cursor.value=Math.min(after,+cursor.max);
        if(!edited)copyName.value=row.title.slice(0,136)+' · v'+row.revision+' 副本';
        changeMode();
        surface?.dispose();image.hidden=true;
        surface=draftSurface({p:row,frame:+cursor.value,image,status,signal,route:'version-frame',loaded:()=>{
          status.textContent=(latest?'最新 · v'+newest.revision:'v'+row.revision);image.hidden=false;
        }});
        preview();
      }
      async function load(before,button){
        if(loading)return;
        loading=true;
        if(button)button.disabled=true;
        try{
          const data=await api(url(id)+'/versions'+(before?'?before='+before:''),undefined,{signal});
          if(signal.aborted)return;
          button?.remove();
          for(const row of data.rows){
            const b=document.createElement('button');b.type='button';
            b.dataset.version=row.revision;b.setAttribute('aria-pressed','false');
            b.innerHTML=`<span><b>v${row.revision}</b>${!current?'<em>最新</em>':''}<small>${escapeText(row.change?.label||'')}</small></span>
              <span>${updated(row.updatedAt)}<small>${duration(sec(row))}</small></span>`;
            b.onclick=()=>select(row,b);list.append(b);
            if(!current)select(row,b);
          }
          if(data.before){
            const more=document.createElement('button');more.type='button';more.textContent='查看更早版本';
            more.onclick=()=>load(data.before,more);list.append(more);
          }
        }catch(e){if(!signal.aborted)note.textContent=e.message;if(button)button.disabled=false;}
        finally{loading=false;}
      }
      load();
    },
    async submit(f,_,close){
      if(!current||controller||latest)return false;
      const title=f.elements.copyName.value.trim(),revision=current.revision;
      const position=f.elements.use?.value,placing=target&&position&&position!=='copy';
      if(!placing&&!title)throw Error('请填写副本名称。');
      const fingerprint=JSON.stringify([revision,title]);
      if(!requests.has(fingerprint))requests.set(fingerprint,crypto.randomUUID());
      controller=new AbortController();
      const note=f.querySelector('.history-note');note.textContent=placing?'正在合成子序列…':'正在核对并复制本机素材…';
      const cancel=d.querySelector('[data-stop-copy]');cancel.hidden=false;
      cancel.textContent=placing?'取消合成':'取消复制';
      let created;
      try{
        if(placing)created=await api(url(target.p.id)+'/sequence',{baseRevision:target.p.revision,from:id,revision,fromFrame:a,toFrame:b,
          position,start:target.frame,clipId:change?.id,burnCaptions:f.elements.subtitles.value==='yes'},{signal:controller.signal});
        else created=await api(url(id)+'/fork',{title,revision,requestId:requests.get(fingerprint)},{signal:controller.signal});
      }catch(error){
        note.textContent='';
        if(stop){stop=false;await refresh();throw Error(placing?'已停止等待，请确认目标工程状态。':'已停止等待，请在工程抽屉确认副本状态。');}
        throw error;
      }finally{cancel.hidden=true;controller=null;}
      close();
      if(placing){
        await target.placed(created);
        notify(change?'已更新所选子序列，父工程剪点不变。':created.reused?'已复用本机子序列。':'已放入子序列，可在片段属性中更新。');
        return false;
      }
      await refresh();await choose(created.id);notify('已另存为独立工程，原工程未改动。');
      return false;
    }});
  d.classList.add('version-browser');
  d.insertAdjacentHTML('beforeend','<button type="button" data-stop-copy hidden>取消复制</button>');
  d.querySelector('[data-stop-copy]').onclick=()=>{stop=true;controller?.abort();};
  d.addEventListener('cancel',e=>{if(controller){e.preventDefault();stop=true;controller.abort();}});
  d.addEventListener('close',()=>{surface?.dispose();events.abort();controller?.abort();},{once:true});
}
