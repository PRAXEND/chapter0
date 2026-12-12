import {sheet,escapeText as esc} from './track-panel.js';
import {icon} from './desk.js';
import {folders,filterMedia} from './library-tools.js';
import {lanesOf,audioRole,soundEffect} from './tracks.js';
import {endFrame} from './export-model.js';

const u=encodeURIComponent;
const kind={video:'视频',image:'图片',audio:'音频'};
const clock=sec=>Math.floor(sec/60)+':'+String(Math.floor(sec)%60).padStart(2,'0');
const stamp=sec=>clock(sec)+'.'+String(Math.floor(sec*10)%10);
const thumb=(id,a,large=false)=>`<span class="asset-image ${a.kind==='audio'?'asset-wave':''}"><img alt="" loading="lazy"
  src="/api/projects/${u(id)}/assets/${u(a.id)}/${a.kind==='audio'?'waveform':(large?'poster':'thumb')+'?ms='+Math.floor(Math.min(1,(a.duration||0)*.2)*1000)}"></span>`;
const choice=(items,first)=>`<option value="">${first}</option>`+items.map(([key,name])=>`<option value="${esc(key)}">${esc(name)}</option>`).join('');
const action=(key,name,id)=>`<button type="button" data-act="${key}" data-id="${esc(id)}">${name}</button>`;
const count=n=>`<small>${n}</small>`;

export function assetPage(p,rows,tools,other){
  return `<div class="media-layout">
    <section class="card project-files">
      <nav aria-label="项目素材与转录">
        <button type="button" aria-pressed="true" data-scope="files">工程素材 ${count(p.assets.length)}</button>
        <button type="button" aria-pressed="false" data-scope="lines">转录原句 ${count(rows.length)}</button>
      </nav>
      <div class="media-filters">
        <input type="search" data-media-query aria-label="查找素材或原句" placeholder="找文件名、分箱或标签">
        <select data-file-scope aria-label="按文件类型或分箱筛选">${choice([
          ['starred','收藏'],['unused','未使用'],...Object.entries(kind),...folders(p).map(n=>['folder:'+n,'分箱 · '+n])],'全部素材')}</select>
        <select data-quote-scope hidden aria-label="原句来源">${choice(p.assets.filter(a=>p.transcript?.[a.id]?.length).map(a=>[a.id,a.name]),'全部来源')}</select>
      </div>
      <div class="asset-wall"></div><div class="quote-list" hidden></div>
      <div class="media-pages"><output></output><button data-page="-1" aria-label="上一页">‹</button><span></span><button data-page="1" aria-label="下一页">›</button></div>
    </section>
    <section class="card media-import"><h2>导入素材</h2>
      ${tools.local}
      <div class="media-picks"><button type="button" data-reuse ${other?'':'disabled title="资料库里暂时没有其他工程"'}>${icon('layers')} 其他工程</button>
      ${action('legacy','从历史工程导入','')}</div>
      ${tools.sources}</section>
    <section class="card paper-cut" hidden>
      <div class="hrow space"><h2>按句组接</h2><button type="button" data-clear>清空选择</button></div>
      <p class="help">勾选原句，按选择顺序组接到全片末尾。每条原句保留原声和原片位置。</p>
      ${lanesOf(p).some(l=>l.solo&&audioRole(l.role))?'<p role="status">其他轨道正在独听。取消独听后，新增的原声才会出现在混音和导出里。</p>':''}
      <div class="quote-order"></div>
      <label class="check"><input type="checkbox" data-subtitles checked>同时生成字幕</label>
      <label class="check"><input type="checkbox" data-audio-only>只取声音</label>
      <div class="paper-summary"><small></small><button type="button" class="primary" data-join>追加到片尾</button></div>
      <div role="alert" hidden></div>
    </section>
  </div>`;
}

export function assembleQuotes(p,rows,{audioOnly=false,subtitles=true}={}){
  if(!rows.length||rows.length>240)throw Error('一次选择 1–240 句。');
  const fps=p.profile.fps,lanes=new Map(),ops=[],media=new Map(p.assets.map(a=>[a.id,a]));
  const start=endFrame(p);
  let next=start;
  function track(role){
    if(!lanes.has(role)){
      const id=crypto.randomUUID(),name={narration:'原句声音',video:'原句画面',caption:'原句字幕'}[role];
      ops.push({op:'lane-add',lane:{role,id,name},index:0});lanes.set(role,id);
    }
    return lanes.get(role);
  }
  for(const row of rows){
    const a=media.get(row.assetId),text=row.text?.trim();
    if(!a?.hasAudio||!['audio','video'].includes(a.kind)||!text||!Number.isFinite(row.start)||!Number.isFinite(row.end)||
      row.start<0||row.end<=row.start||row.start>=a.duration)throw Error('有原句的素材、文本或时间码无效。');
    const sourceIn=Math.round(row.start*fps);
    const end=Math.min(Math.ceil(a.duration*fps),Math.round(row.end*fps));
    const duration=end-sourceIn;
    if(duration<1||next+duration>86400*fps)throw Error('保留的内容不足一帧或超出时间线上限。');
    const role=audioOnly||a.kind==='audio'?'narration':'video';
    const clip={id:crypto.randomUUID(),assetId:a.id,track:role,laneId:track(role),sourceIn,start:next,duration};
    ops.push({op:'add',clip});
    if(subtitles){
      const caption={id:crypto.randomUUID(),track:'caption',laneId:track('caption'),start:next,text,duration};
      ops.push({op:'add',clip:caption},{op:'group',group:{kind:'link',name:'原句与字幕',id:crypto.randomUUID(),members:[clip.id,caption.id]}});
    }
    next+=duration;
  }
  if(lanesOf(p).length+lanes.size>128)throw Error('请先移除不使用的空轨。');
  return {ops,start,duration:next-start};
}

// Keep unsaved work through an editor redraw, within this window only.
// Re-transcription must not select another phrase that reused an array index.
const drafts=new Map();
const rowKey=r=>JSON.stringify([r.assetId,r.id??null,r.start,r.end,r.text]);
export function recoverQuotes(draft,rows){
  const byKey=new Map();
  rows.forEach((r,i)=>{const key=rowKey(r);if(!byKey.has(key))byKey.set(key,[]);byKey.get(key).push(i);});
  return new Set(draft.map(r=>byKey.get(rowKey(r))?.shift()).filter(i=>i!=null));
}
export function bindAssetPage({root,p,rows,reuse,join,sync}){
  const q=key=>root.querySelector(key);
  const wall=q('.asset-wall'),list=q('.quote-list'),query=q('[data-media-query]'),type=q('[data-file-scope]');
  const source=q('[data-quote-scope]'),order=q('.quote-order'),apply=q('[data-join]'),alert=q('[role=alert]');
  const saved=drafts.get(p.id),indexed=new Map(p.assets.map(a=>[a.id,a])),selection=recoverQuotes(saved?.items||[],rows);
  const subs=q('[data-subtitles]'),audio=q('[data-audio-only]');
  if(saved){subs.checked=saved.subtitles;audio.checked=saved.audioOnly;}
  const limit=48;
  let showQuotes=!!saved,page=0;
  function save(){
    if(!selection.size)return drafts.delete(p.id);
    drafts.set(p.id,{items:[...selection].map(i=>rows[i]),subtitles:subs.checked,audioOnly:audio.checked});
  }
  subs.onchange=audio.onchange=save;
  function update(){
    save();
    const queue=[...selection],secs=queue.reduce((n,i)=>n+rows[i].end-rows[i].start,0);
    order.innerHTML=queue.map((i,n)=>`<article>
      <small>${n+1}</small><span title="${esc(rows[i].text)}">${esc(rows[i].text)}</span>
      <button type="button" data-order="${n}" data-offset="-1" aria-label="提前一句" ${n?'':'disabled'}>↑</button>
      <button type="button" data-order="${n}" data-offset="1" aria-label="推后一句" ${n+1<queue.length?'':'disabled'}>↓</button>
      <button type="button" data-drop="${i}" aria-label="移出此句">×</button></article>`).join('');
    for(const b of list.querySelectorAll('[data-line]'))b.checked=selection.has(Number(b.dataset.line));
    q('.paper-summary small').textContent=queue.length+' 句 · 约 '+secs.toFixed(1)+' 秒';
    for(const b of [apply,q('[data-clear]')])b.disabled=!queue.length;
    alert.hidden=true;
  }
  function draw(){
    wall.hidden=q('.media-import').hidden=type.hidden=showQuotes;
    list.hidden=q('.paper-cut').hidden=source.hidden=!showQuotes;
    for(const b of root.querySelectorAll('[data-scope]'))b.setAttribute('aria-pressed',String(showQuotes===(b.dataset.scope==='lines')));
    query.placeholder=showQuotes?'找说过的词句':'找文件名、分箱或标签';
    const first=page*limit;
    let total=0;
    if(showQuotes){
      const needle=query.value.trim().toLowerCase();
      const hits=rows.map((r,i)=>[r,i]).filter(([r])=>(!source.value||source.value===r.assetId)&&r.text?.toLowerCase().includes(needle));
      total=hits.length;
      list.innerHTML=hits.slice(first,first+limit).map(([r,i])=>`<article><label>
         <input type="checkbox" data-line="${i}" ${selection.has(i)?'checked':''}><span><strong>${esc(r.text)}</strong>
         <small>${stamp(r.start)} – ${stamp(r.end)} · ${esc(indexed.get(r.assetId)?.name)}</small></span></label>
         <div>${action('play-line','听原句',i)}${action('restore-line','恢复',i)}</div></article>`).join('')||
        `<div class="media-none">${icon('caption')}<p>${rows.length?'没有匹配的原句':'先在工程素材里转录一段带声音的录像或录音。'}</p></div>`;
      update();
    }else{
      const {matches,index}=filterMedia(p,{query:query.value,kind:type.value});total=matches.length;
      wall.innerHTML=matches.slice(first,first+limit).map(a=>{
        const info=index.get(a.id),author=a.source?.credit||a.source?.author;
        const credit=a.source?.url||author;
        return `<article><button type="button" class="asset-open" data-act="asset-play" data-id="${esc(a.id)}" aria-label="预览 ${esc(a.name)}">
          ${thumb(p.id,a,true)}<small>${a.kind==='image'?'图片':clock(a.duration)}</small>${info?.favorite?'<b>★</b>':''}</button>
          <strong title="${esc(a.name)}">${esc(a.name)}</strong><small>${[soundEffect(a)&&'音效',info?.folder,...info?.tags||[]].filter(Boolean).map(esc).join(' · ')||kind[a.kind]}</small>
          <div>${action('add-asset-clip','加入时间线',a.id)}${a.hasAudio?action('transcribe','转录',a.id):''}
          ${credit?`<details><summary>来源</summary><p>${esc(author)} ${esc(a.source.url)}</p></details>`:''}</div></article>`;
      }).join('')||`<div class="media-none">${icon('assets')}<p>${p.assets.length?'没有匹配的素材':'在「导入素材」添加视频、录音或图片。'}</p></div>`;
    }
    const pages=Math.max(1,Math.ceil(total/limit));
    q('.media-pages output').textContent=total+(showQuotes?' 句':' 份素材');
    q('.media-pages span').textContent=(page+1)+' / '+pages;
    q('[data-page="-1"]').disabled=page===0;q('[data-page="1"]').disabled=page+1>=pages;
    sync();
  }
  function filter(){page=0;draw();}
  query.oninput=filter;source.onchange=type.onchange=filter;
  root.addEventListener('click',e=>{
    const b=e.target.closest('button')?.dataset;if(!b)return;
    if(b.scope){showQuotes=b.scope==='lines';query.value='';filter();}
    if(b.page){page+=Number(b.page);draw();root.scrollIntoView({block:'start'});}
    if(b.drop){selection.delete(Number(b.drop));update();}
    if(b.order){
      const i=Number(b.order),j=i+Number(b.offset),items=[...selection];
      [items[i],items[j]]=[items[j],items[i]];selection.clear();items.forEach(k=>selection.add(k));update();
    }
  });
  list.onchange=e=>{
    if(e.target.dataset.line!=null){
      const i=Number(e.target.dataset.line);
      if(e.target.checked)selection.add(i);else selection.delete(i);
      update();
    }
  };
  q('[data-clear]').onclick=()=>{selection.clear();update();};
  q('[data-reuse]').onclick=reuse;
  apply.onclick=async()=>{
    const area=q('.paper-cut');
    if(area.inert)return;
    area.inert=list.inert=true;alert.hidden=true;
    try{
      const spec=assembleQuotes(p,[...selection].map(i=>rows[i]),{audioOnly:q('[data-audio-only]').checked,subtitles:q('[data-subtitles]').checked});
      const submitted=drafts.get(p.id);
      await join(spec);
      if(drafts.get(p.id)===submitted)drafts.delete(p.id);
    }catch(e){alert.hidden=false;alert.textContent=e.message;}
    finally{area.inert=list.inert=false;}
  };
  draw();
  if(saved&&selection.size!==saved.items.length){
    alert.hidden=false;alert.textContent='转录内容有变动，已移除 '+(saved.items.length-selection.size)+' 句。请确认保留的顺序。';
  }
}

// Browse one project only after an explicit choice. The request contains
// registered identifiers and digests, never client-supplied paths.
export function reuseMedia({p,projects,request,apply,signal}){
  const others=projects.filter(k=>k.id!==p.id);
  if(!others.length)return;
  const known=new Set(p.assets.map(a=>a.sha256));
  const content=`<label>原工程<select name="origin">
      ${choice(others.map(k=>[k.id,k.title+' · v'+k.revision]),'选择来源工程')}</select></label>
    <input name="query" type="search" aria-label="查找其他工程的文件" placeholder="搜索文件名">
    <section class="reuse-list"></section>
    <output role="status"></output>
    <small class="help">将所选原文件复制到本工程，保留出处与授权说明。不会复制时间线、音色样本和分享设置。
    加入后适用当前工程的转录与画面分享设置。</small>`;
  let submit;
  const dialog=sheet({signal,title:'复用其他工程的素材',content,confirm:'复制进工程',submit:()=>submit(),init(f){
    const q=s=>f.querySelector(s),status=q('output'),list=q('.reuse-list'),button=q('.primary');
    const {origin,query}=f.elements;
    let token=0,src;
    const selected=new Set();
    const update=()=>{
      button.disabled=!src||!selected.size;
      const mb=(src?.assets||[]).reduce((n,a)=>n+(selected.has(a.id)?a.size||0:0),0)/1048576;
      status.textContent=src?`已选 ${selected.size} 份 · ${mb.toFixed(1)} MB`:'请选择来源工程。';
    };
    function render(){
      const terms=query.value.trim().toLowerCase();
      list.innerHTML=src?.assets.filter(a=>a.name.toLowerCase().includes(terms)).map(a=>`<label class="desk-toggle">
        <input type="checkbox" value="${esc(a.id)}" ${known.has(a.sha256)?'disabled':selected.has(a.id)?'checked':''}>
        ${thumb(src.id,a)} <span>${esc(a.name)}</span><small>${known.has(a.sha256)?'已在工程中':a.sfx?'音效':kind[a.kind]}</small></label>`).join('')
        ||(src?'<p class="help">没有匹配的素材。</p>':'');
      update();
    }
    list.onchange=e=>{const n=e.target;if(n.checked)selected.add(n.value);else selected.delete(n.value);update();};
    query.oninput=render;
    origin.onchange=async()=>{
      const seq=++token;
      src=null;query.value='';selected.clear();render();
      if(!origin.value)return;
      status.textContent='正在读取素材列表…';
      try{
        const page=await request(origin.value,'/media-shelf');
        if(seq!==token||!f.isConnected)return;
        src=page;render();
      }catch(e){if(seq===token)status.textContent=e.message;}
    };
    submit=async()=>{
      if(!src||!selected.size)return false;
      const items=src.assets.filter(a=>selected.has(a.id)).map(({id,sha256})=>({id,sha256}));
      status.textContent='正在核对原片指纹并复制…';
      try{
        const result=await request(p.id,'/reuse',{from:src.id,baseRevision:p.revision,sourceRevision:src.revision,items});
        apply(result);
      }catch(e){update();throw e;}
    };
    render();
  }});
  dialog.classList.add('reuse-media');
}
