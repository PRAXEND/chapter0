import {activeClips,laneFor} from './tracks.js';
import {icon} from './desk.js';

const url=encodeURIComponent;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const visible=p=>activeClips(p).filter(c=>c.track==='video'&&!c.hidden&&c.enabled!==false).sort((a,b)=>a.start-b.start);
const news=s=>s.id==='henry-hot-news';
const same=(a,b)=>a.id===b.id&&a.version===b.version;
const positions={tl:{x:.2,y:.2},tr:{x:.8,y:.2},bl:{x:.2,y:.8},br:{x:.8,y:.8}};
function signature(isNews){
  // Vector studies for the two different rhythms. No reference frames included.
  const paths=Array.from({length:23},(_,i)=>{
    const k=i/22;
    return isNews?`<path d="M${90+k*45} -26 L${k*81+22} 122 M${144+k*57} -25 L${k*66+105} 116"/>`:
      `<ellipse cx="113" cy="50" rx="${74-i*.6}" ry="${14+i*1.19}" transform="rotate(${-64+4.05*i} 113 50)"/>`;
  }).join('');
  return `<svg viewBox="0 0 221 100" aria-hidden="true" fill="none" stroke="currentColor" stroke-width=".8">${paths}</svg>`;
}

function artwork(st,ref,clock){
  const source='/api/styles/'+url(st.id)+'/'+url(st.version)+'/references/'+url(ref.id)+'?view=poster';
  const lead=st.baseline?.id===ref.id;
  const title=esc(ref.title||ref.id);
  return `<button type="button" class="ref-art${lead?' reference-lead':''}" data-act="style-ref" data-id="${esc(ref.id)}"
      title="${title}" aria-label="查看${lead?'基准片':'参考'} · ${title}">
      <span><img src="${esc(source)}" loading="lazy" alt="">${icon('preview')}${lead?'<b>基准片</b>':''}
      ${ref.duration?'<time>'+clock(ref.duration)+'</time>':''}</span><strong>${title}</strong></button>`;
}
function referencePanel(st,refs,clock){
  const videos=refs.filter(r=>r.kind==='video'||r.kind==='image').sort((a,b)=>
    Number(b.id===st.baseline?.id)-Number(a.id===st.baseline?.id));
  const extras=refs.filter(r=>!videos.includes(r));
  return `<section class="card style-examples">
    <h2>参考素材 <small>${refs.length}</small></h2>
    <div class="ref-grid">${videos.map(r=>artwork(st,r,clock)).join('')}</div>
    ${extras.map(r=>`<button class="ref-script" data-act="style-ref" data-id="${esc(r.id)}">${icon(r.kind==='audio'?'sound':'caption')}
      <span>${esc(r.title||r.id)}</span><small>${r.kind==='audio'?'试听':'查看文字'}</small></button>`).join('')}
    <details class="fold"><summary>风格说明与本机资源</summary>
      <p>${esc(st.description)}</p>${st.readiness?'<p>'+esc(st.readiness.ready?'基准片指纹已核对 · 可用原动效 '+st.readiness.executable+' / '+st.readiness.expected:st.readiness.problems.join('，'))+'</p>':''}</details>
  </section>`;
}

const defaultOffset=(c,fps)=>Math.min(fps,Math.floor(c.duration*.4));
const seconds=(f,fps)=>Number((f/fps).toFixed(4));
export function styleDesk({p,st,styles,available,refs,selected,frame,clock,field,select,input,check,btn}){
  const fps=p.profile.fps,clips=visible(p);
  const focus=clips.find(c=>c.id===selected)||clips.find(c=>frame>=c.start&&frame<c.start+c.duration)||clips[0];
  const offset=focus&&frame>focus.start&&frame<focus.start+focus.duration?frame-focus.start:focus?defaultOffset(focus,fps):0;
  const duration=focus?Math.min(focus.duration,Math.max(fps*4,offset+fps*2)):0;
  const asset=id=>p.assets.find(k=>k.id===id);
  const subjects=[['','居中'],['tl','主体在左上'],['tr','主体在右上'],['bl','主体在左下'],['br','主体在右下']];
  const theme=news(st),applied=same(st,p.style);
  const projectBadge=applied?'<span class="applied">'+icon('save')+' 本工程正在使用</span>':btn('pin-style','用于本工程','primary');
  const template=st.templates?.length&&focus;
  const tools=template?`<div class="form-grid">
    ${field('选取镜头',select('scene-source',clips.map((c,i)=>[c.id,(i+1)+' · '+(laneFor(p,c)?.name||'画面')+' '+clock(c.start/fps)+' · '+(asset(c.assetId)?.name||'画面')]),focus.id))}
    ${field('模板',select('scene-template',st.templates.map(t=>[t.id,t.name||t.id]),''))}</div>
    <div class="style-screen">
      <img alt="工程合成帧" hidden>
      <output aria-live="polite"></output>
    </div>
    <div class="scene-stages" aria-label="预览模板">
      <button type="button" data-stage="source" aria-pressed="true">动作帧</button>
      <button type="button" data-stage="start">${theme?'反应字':'提问'}</button>
      <button type="button" data-stage="end">${theme?'结果':'解释'}</button>
    </div>
    <div class="scene-scrub">
      <button type="button" data-nudge="-1" aria-label="动作提前一帧">‹</button>
      <input type="range" aria-label="选择动作落点帧" data-impact min="0" max="${focus.duration-1}" value="${offset}">
      <button type="button" data-nudge="1" aria-label="动作推迟一帧">›</button>
      <output data-clock></output>
    </div>
    <div class="scene-times">
      ${field('落点（秒）',input('scene-action',seconds(offset,fps),'number','min="0" step="any"'))}
      ${field('时长（秒）',input('scene-duration',seconds(duration,fps),'number','min="0" step="any"'))}
      ${field('主体避让',select('scene-subject',subjects,''))}</div>
    <div class="scene-copy">
      ${field(theme?'反应字':'提问',input('scene-text','','text','placeholder="'+(theme?'画面发生了什么？':'画面里的问题')+'"'))}
      ${field(theme?'结果（可选）':'解释',input('scene-followup','','text','placeholder="'+(theme?'结果证据':'用下一步画面解答')+'"'))}</div>
    <details class="fold"><summary>动作音效</summary>
      <div data-sound-options>${check('scene-sound','在动作帧上加入音效',p.settings.sceneSound??(p.mode!=='interview'))}
        ${field('落点音效来源',select('scene-sound-asset',[['','模板自带'],...p.assets.filter(a=>a.kind==='audio'&&!a.source?.sourceVoice&&a.source?.role!=='voice-reference'&&a.id!==p.settings.voiceReferenceAssetId&&a.sha256!==p.settings.referenceHash).map(a=>[a.id,a.name])],''))}</div>
      <small data-sound-info></small>
    </details>
    <small class="scene-hint" role="status"></small>${btn('add-scene','在选区加入可编辑模板','primary')}`:
    `<div class="scene-blank">${icon('picture')}<h3>先在时间线上放一个镜头</h3><p>加入可见画面后，在这里按帧选择动作落点，试排文字与动效。</p>${btn('tab','前往剪辑台','','edit')}</div>`;
  return `<div hidden>${select('browse-style',available,st.id+'@'+st.version,'浏览风格')}</div>
   <nav class="style-tabs" aria-label="浏览风格">${styles.map(k=>`<button type="button" data-style-choice="${esc(k.id+'@'+k.version)}"
      data-kind="${news(k)?'event':'step'}" aria-pressed="${same(k,st)}" ${k.available===false?'disabled':''}>
        ${signature(news(k))}<strong>${esc(k.name)} <em>v${esc(k.version)}</em></strong>
        <small>${k.available===false?'资源待恢复':news(k)?'动作发生  /  现场反应  /  结果证据':'提出疑问  /  分步揭示  /  实拍验证'}</small>
      </button>`).join('')}</nav>
   <div class="two-col style-layout">${referencePanel(st,refs,clock)}
    <section class="card style-scenes"><div class="hrow space"><h2>场景模板</h2>${projectBadge}</div>${tools}</section></div>`;
}

export function readScene(doc,p){
  const el=id=>doc.getElementById(id);
  const v=id=>el(id)?.value?.trim()||'';
  const {fps}=p.profile,c=p.timeline.clips.find(k=>k.id===v('scene-source')),start=c?.start??0;
  const frame=id=>v(id)?Math.round(Number(v(id))*fps):NaN;
  const soundEnabled=!!el('scene-sound')?.checked&&p.settings.sceneSound!==false&&p.assets.some(a=>a.id===c?.assetId&&a.kind==='video');
  return {baseRevision:p.revision,clipId:c?.id,template:v('scene-template'),start,duration:frame('scene-duration'),
    actionFrame:start+frame('scene-action'),subject:positions[v('scene-subject')],text:v('scene-text'),followup:v('scene-followup'),
    soundEnabled,soundAssetId:soundEnabled?v('scene-sound-asset')||undefined:undefined};
}
export function sceneProblem(p,b,source=false){
  const c=visible(p).find(k=>k.id===b.clipId);
  if(!c)return '请先选择可见镜头。';
  if(!Number.isInteger(b.actionFrame)||b.actionFrame<c.start||b.actionFrame>=c.start+c.duration)return '动作落点须在所选镜头内。';
  if(source)return '';
  if(!b.template)return '这个风格没有可加入的模板。';
  if(!Number.isInteger(b.duration)||b.duration<2||b.start+b.duration>p.profile.fps*86400||b.actionFrame>=b.start+b.duration)return '场景至少两帧，动作落点须在场景内。';
  const tech=b.template==='step-reveal';
  if(!b.text||tech&&!b.followup)return tech?'写下提问和解释，可分别预览两段文字。':'填写反应字后可以预览。';
  return [...b.text].length>(tech?24:13)||[...b.followup].length>30?'第一段最多 '+(tech?24:13)+' 字，第二段最多 30 字。':'';
}

export function mountStyles({p,st,sync,timecode}){
  const q=s=>document.querySelector('.style-page '+s),panel=q('.style-scenes');
  const owner=new AbortController(),options={signal:owner.signal};
  const id=s=>q('#scene-'+s),fps=p.profile.fps;
  for(const b of document.querySelectorAll('[data-style-choice]'))b.addEventListener('click',()=>{
    const menu=q('#browse-style');
    if(menu.value!==b.dataset.styleChoice){
      menu.value=b.dataset.styleChoice;
      menu.dispatchEvent(new Event('change',{bubbles:true}));
    }
  },options);
  for(const img of document.querySelectorAll('.ref-art img')){
    const fail=()=>{img.hidden=true;img.closest('button').classList.add('unavailable');};
    if(img.complete&&!img.naturalWidth)fail();else img.addEventListener('error',fail,options);
  }
  if(!id('source'))return ()=>owner.abort();
  const scrub=q('[data-impact]'),img=q('.style-screen img'),label=q('.style-screen output');
  let stage='source',timer,work,link,previous;
  function stop(){
    clearTimeout(timer);work?.abort();
    if(link){URL.revokeObjectURL(link);link=null;}
  }
  const selected=()=>p.timeline.clips.find(c=>c.id===id('source').value);
  async function still(b){
    const active=work=new AbortController();
    try{
      const res=await fetch('/api/projects/'+url(p.id)+'/scene/preview',{method:'POST',
        headers:{'Content-Type':'application/json'},signal:active.signal,
        body:JSON.stringify({...b,stage,previewStyle:{id:st.id,version:st.version}})});
      if(!res.ok)throw Error((await res.json()).error||'暂时无法预览。');
      const data=await res.blob(),frame=Number(res.headers.get('X-Frame'));
      if(active.signal.aborted)return;
      img.src=link=URL.createObjectURL(data);await img.decode();
      if(active.signal.aborted)return;
      img.hidden=false;label.textContent=timecode(frame,fps)+' · 工程合成';
    }catch(e){if(!active.signal.aborted){label.textContent=e.message;previous=null;}}
  }
  function refresh(){
    const b=readScene(document,p),c=selected();
    const hasVideo=p.assets.find(a=>a.id===c?.assetId)?.kind==='video',allowed=hasVideo&&p.settings.sceneSound!==false;
    q('[data-sound-options]').hidden=!allowed;
    q('[data-sound-info]').textContent=allowed?'只在正式加入镜头时生成音效。':!hasVideo?'选中的静态图片没有动作音效。':'本片的动作音效已在工程设置关闭。';
    id('sound-asset').disabled=!b.soundEnabled;
    scrub.max=Math.max(0,(c?.duration||1)-1);
    const offset=b.actionFrame-b.start;
    if(Number.isFinite(offset))scrub.value=offset;
    q('[data-clock]').textContent=Number.isFinite(offset)?offset+' 帧':'—';
    for(const btn of panel.querySelectorAll('[data-nudge]'))btn.disabled=btn.dataset.nudge==='1'?scrub.value===scrub.max:scrub.value==='0';
    if(stage==='end'&&news(st)&&!b.followup)stage='start';
    for(const btn of panel.querySelectorAll('[data-stage]')){
      btn.setAttribute('aria-pressed',String(stage===btn.dataset.stage));
      btn.disabled=btn.dataset.stage==='end'&&news(st)&&!b.followup;
    }
    q('.scene-hint').textContent=sceneProblem(p,b)||(!same(p.style,st)?'先将该风格用于工程再加入模板。':
      b.duration>c.duration?'文字将延伸到所选镜头之后。':'');
    const match=JSON.stringify(stage==='source'?[stage,b.clipId,b.actionFrame]:[stage,b]);
    if(match===previous)return;
    previous=match;stop();img.hidden=true;
    const reason=sceneProblem(p,b,stage==='source');
    label.textContent=reason||'正在合成…';
    if(!reason)timer=setTimeout(()=>still(b),180);
  }
  function move(value){
    scrub.value=value;stage='source';
    id('action').value=seconds(Number(scrub.value),fps);
    id('action').dispatchEvent(new Event('input',{bubbles:true}));
  }
  panel.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(b?.dataset.stage){stage=b.dataset.stage;refresh();}
    if(b?.dataset.nudge)move(Number(scrub.value)+Number(b.dataset.nudge));
  },options);
  panel.addEventListener('input',e=>{
    if(e.target===scrub)return move(scrub.value);
    if(e.target===id('action'))stage='source';
    if(e.target===id('text'))stage='start';
    if(e.target===id('followup'))stage='end';
    if(e.target===id('source')){
      const c=selected();stage='source';
      id('action').value=seconds(defaultOffset(c,fps),fps);
      id('duration').value=seconds(Math.min(c.duration,fps*4),fps);
    }
    refresh();
  },options);
  panel.addEventListener('change',refresh,options);
  refresh();sync();
  return ()=>{owner.abort();stop();};
}
