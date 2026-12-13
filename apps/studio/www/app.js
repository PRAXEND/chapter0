import {creativePanel} from './kit-lab.js';
import {settingsDesk,bindSettings,settingsState} from './settings-desk.js';
import {activeClips,lanesOf,laneOf,groupOf,targetLane,isLocked} from './tracks.js';
import {monitorTools,bindMonitorTools} from './monitor-tools.js';
import {meterFrame} from './audio-meter.js';
import {voiceRoom} from './voice-room.js';
import {mountMixer,sheet} from './track-panel.js';
import {displayOptions,changeDisplay,workspaceMenu,initDisplay} from './workspace.js';
import {switchAngle} from './angles.js';
import {presetType} from './library-tools.js';
import {parseCaptions} from './captions.js';
import {panels} from './workbench-links.js';
import {quickFind} from './quick-find.js';
import {projectMenu,updatePosters,versionBrowser} from './version-browser.js';
import {effectShelf} from './effect-gallery.js';
import {icon,adjustmentPanel,readAdjustments,refreshAdjustments,bindWorkspace,showPane,mediaShelf,addMedia,placeMedia,detachPlan} from './desk.js';
import {actionGate,activeJob,formDrafts,syncControls,musicOrderReason,submitMusic} from './control-state.js';
import {motionCues,defaultMotionGeometry,motionGeometry,hasMotionText,contentStage} from './motion-clock.js';
import {mountClipInspector} from './advanced-inspector.js';
import {sourceAt,storyboardSourceRange} from './clip-automation.js';
import {endFrame} from './export-model.js';
import {exportRoom,watchExports} from './export-room.js';
import {assetPage,bindAssetPage,reuseMedia} from './media-page.js';
import {styleDesk,mountStyles,readScene,sceneProblem} from './style-desk.js';
import {frameRates,rateLabel,sourceTimestamp} from './frame-clock.js';
import {timecode,timelineView} from './timeline.js';
import {createTimelinePlayer} from './timeline-player.js';
let timeline,transport,advanced,editorView,editorProject,openingProject=0,viewEpoch=0,styleEpoch=0,dialogEpoch=0;
let unbindMedia,unbindStyles,unbindDesk,unbindMonitor,trialRequest,trialDelay,trialUrl;
function clearTrial(){
  clearTimeout(trialDelay);trialDelay=null;trialRequest?.abort();trialRequest=null;
  if(trialUrl)URL.revokeObjectURL(trialUrl);
  trialUrl=null;el('trial-frame')?.remove();el('trial-label')?.remove();
}
function previewChanges(){
  clearTrial();
  const p=s.p,c=p?.timeline.clips.find(c=>c.id===s.clip),frame=playhead();
  if(c?.track!=='video'&&!c?.adjustment||isLocked(p,c)||frame<c.start||frame>=c.start+c.duration||transport?.playing)return;
  const diff=readAdjustments(c,k=>drafts.changed(el(k)));
  if(!diff.pictureAdjust&&diff.layer==null)return;
  const screen=el('player').closest('.screen');
  trialDelay=setTimeout(async()=>{
    const controller=trialRequest=new AbortController();
    try{
      const response=await fetch('/api/projects/'+urlPart(p.id)+'/adjust-frame',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({baseRevision:p.revision,clipId:c.id,frame,pictureAdjust:diff.pictureAdjust??c.pictureAdjust,layer:diff.layer??c.layer}),signal:controller.signal});
      if(!response.ok)throw Error((await response.json()).error);
      const blob=await response.blob();
      if(controller!==trialRequest||s.p?.id!==p.id||s.p.revision!==p.revision||s.clip!==c.id||playhead()!==frame||transport?.playing||!screen.isConnected)return;
      trialUrl=URL.createObjectURL(blob);
      const img=document.createElement('img');img.id='trial-frame';img.alt='当前帧 · 未保存的画面调整';img.src=trialUrl;
      const label=document.createElement('button');label.id='trial-label';label.textContent='试调中 · 查看原帧';label.onclick=clearTrial;
      screen.append(img,label);
    }catch(error){if(controller===trialRequest&&!controller.signal.aborted)notice(error.message);}
  },230);
}
function releaseEditor(){
  unbindMedia?.();unbindMedia=null;
  unbindStyles?.();unbindStyles=null;
  editorView?.meterController?.abort();
  clearTimeout(sampleDelay);clearTrial();unbindDesk?.();unbindDesk=null;unbindMonitor?.();unbindMonitor=null;
  const pane=el('inspect');
  if(pane&&editorView)editorView.inspectState={clip:pane.dataset.id,scroll:pane.scrollTop,
    opened:[...pane.querySelectorAll('details[open]')].map(n=>n.querySelector('summary')?.textContent)};
  const log=document.querySelector('#activity .log');
  if(log&&editorView)editorView.progress=logPosition(log);
  if(el('project-monitor')?.classList.contains('expanded'))expandMonitor(false);
  advanced?.dispose();advanced=null;timeline?.destroy();timeline=null;transport?.destroy();transport=null;
}
const playhead=()=>transport?.frame??editorView?.frame??0;
const el=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const urlPart=encodeURIComponent;
const btn=(act,label,cls='',id='')=>`<button type="button" data-act="${esc(act)}" data-id="${esc(id)}" class="${esc(cls)}">${({render:icon("render"),preview:icon("preview"),"save-clip":icon("save"),"insert-caption":icon("caption")})[act]||""}${esc(label)}</button>`;
const field=(label,control)=>`<label class="field">${label}${control}</label>`;
const input=(id,value='',kind='text',extra='')=>`<input id="${id}" type="${kind}" value="${esc(value)}" ${extra}>`;
const area=(id,value='',rows=3,ph='')=>`<textarea id="${id}" rows="${rows}" placeholder="${esc(ph)}">${esc(value)}</textarea>`;
const select=(id,rows,chosen,label)=>`<select id="${id}"${label?' aria-label="'+esc(label)+'"':''}>${rows.map(([v,l,unavailable])=>`<option ${unavailable?'disabled':''} value="${esc(v)}" ${String(v)===String(chosen)?'selected':''}>${esc(l)}</option>`).join('')}</select>`;
const check=(id,label,selected)=>`<label class="check"><input id="${id}" type="checkbox" ${selected?'checked':''}>${esc(label)}</label>`;
const fileInput=(id,multiple=true)=>`<input id="${id}" type="file" ${id==='asset-upload'?'aria-label="选择本地素材"':''} accept="video/*,audio/*,image/*" ${multiple?'multiple':''}>`;
const val=id=>el(id)?.value||'';
const tracks={video:'画面',narration:'人声',music:'配乐',caption:'字幕',graphic:'动效'};
const modeLabels={topic:'从选题开始',script:'脚本与素材',interview:'精剪原片'};
const statusLabels={'awaiting-plan':'等待确认分镜',queued:'等待中',running:'制作中',pausing:'正在暂停',paused:'已暂停',done:'已完成',failed:'需要处理'};
const s={projects:[],styles:[],voices:[],p:null,mode:'topic',tab:'edit',clip:null,jobs:[],form:{},style:null,notice:0,polling:false,newFiles:[]};
const gate=actionGate();
const formScope=(tab,clip=s.clip,style=s.style)=>JSON.stringify([s.p?.id||'new',tab,tab==='clip'?clip:tab==='style'?style?.id+'@'+style?.version:null]);
const drafts=formDrafts(document,n=>{
  if(!s.p||!n.closest('#view')||n.closest('.timeline,.monitor,#activity,#clip-automation,.bin-search'))return null;
  if(n.id==='direction-target')return null;
  if(n.id==='instruction')return formScope('direction');
  if(n.closest('#inspect'))return formScope('clip');
  if(n.id==='choose-delivery'||n.id==='browse-style'||n.id==='placement'||n.id==='clip-picker')return null;
  if(n.closest('#source-choices'))return formScope('sources|'+(resultChoices.get(s.p.id)?.query||''));
  return formScope(s.tab);
});
const actionScope=act=>['install','login','cloud-key','cloud-disconnect'].includes(act)?'device':s.p?.id||'new';
const paidRequests=new Map(),pendingRequests=new Map(),pendingCreation=new Map(),styleSelection=new Map(),resultChoices=new Map(),voiceDrafts=new Map();
let styleByMode={},lastList=0,searchToken=0;
function sync(clicked){
  const note=el('settings-review-mode');let plan;
  if(note){
    plan=reviewSettings({shareFrames:el('share-frames').checked,autoReview:el('auto-review').checked,finalReview:el('final-review').checked});
    const message='保存后生效 · '+reviewSummary(plan);
    if(note.textContent!==message)note.textContent=message;
  }
  syncControls({doc:document,project:s.p,jobs:s.p?s.jobs:[],selected:s.clip,gate,scope:actionScope,files:s.newFiles,mode:s.mode,style:s.style,system:s.system,frame:playhead(),drafts,clicked});
  if(note)settingsState(note.closest('.settings-page'),drafts,plan);
}
function mounted(container=document){
  drafts.mount(container);refreshAdjustments();
  const reference=el('voice-reference');
  if(reference&&reference.dataset.activeRef===undefined)reference.dataset.activeRef=reference.value;
  sync();
}
const projectPage=p=>Boolean(p&&s.p?.id===p.id);
const sameView=(projectId,epoch)=>s.p?.id===projectId&&viewEpoch===epoch;
function storeResult(result,redraw=true){
  if(!currentResult(result))return false;
  s.p=result;if(redraw)draw();return true;
}
const clock=v=>{const n=Math.max(0,Math.floor(Number(v)||0));return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');};
const assetName=id=>s.p?.assets.find(a=>a.id===id)?.name||'';
const aid=id=>'/api/projects/'+s.p.id+'/assets/'+urlPart(id);
async function api(route,body,opts={}){
  const res=await fetch(route,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),...opts});
  const data=await res.json();if(!res.ok){const e=new Error(data.error||'请求失败');e.status=res.status;throw e;}return data;
}
const projectApi=(projectId,suffix='',body)=>api('/api/projects/'+urlPart(projectId)+suffix,body);
const proj=(suffix='',body)=>projectApi(s.p.id,suffix,body);
function notice(m){if(!m)return;el('notice').textContent=m;el('notice').hidden=false;clearTimeout(s.notice);s.notice=setTimeout(()=>el('notice').hidden=true,6000);}
function modal(title,html){dialogEpoch++;el('dialog-title').textContent=title;el('dialog-body').innerHTML=html;if(!el('dialog').open)el('dialog').showModal();sync();}
function dismiss(){dialogEpoch++;el('dialog').close();}
function safeAction(action){return async(...args)=>{const project=s.p?.id;try{await action(...args);}catch(e){if(s.p?.id!==project&&e.project!==s.p?.id)return;notice(e.message);if(e.status===409&&s.p)await reload().catch(()=>{});}};}
const renderNav=()=>projectMenu(s.projects,s.p?.id);
el('project-query').oninput=renderNav;
el('project-query').parentElement.insertAdjacentHTML('afterbegin',icon('search'));
function currentResult(project){return s.p?.id===project.id&&project.revision>=s.p.revision;}
async function refreshList(){const token=++lastList,rows=await api('/api/projects');if(token===lastList){s.projects=rows;renderNav();}}
async function choose(id,tab='edit'){
  drafts.capture();if(!s.p)captureNew();
  const request=++openingProject;viewEpoch++;
  if(s.p?.id!==id){stopRevisions();releaseEditor();}
  const [project,jobs]=await Promise.all([api('/api/projects/'+urlPart(id)),api('/api/projects/'+urlPart(id)+'/jobs')]);
  if(request!==openingProject)return;
  if(s.p?.id!==project.id||currentResult(project))s.p=project;
  s.jobs=jobs;s.tab=tab;s.clip=s.p.selection?.clipId||null;s.style=null;
  await refreshList();if(request===openingProject){draw();watchRevisions(id);}
}
async function reload(){if(s.p)await choose(s.p.id,s.tab);}
const frameRate=()=>s.p.profile.fps;
function captureNew(){
  if(!el('new-title'))return;
  const fields={title:'new-title',brief:'brief',script:'script',style:'new-style',ratio:'ratio',resolution:'new-resolution',fps:'new-fps',videoMbps:'new-bitrate',targetDuration:'new-duration',captionDisplay:'new-captions',minimum:'new-min',maximum:'new-max',sourceScope:'new-source-scope',sourceUrls:'new-urls',factUrls:'new-facts',voice:'new-voice'};
  const switches={confirmSequence:'new-confirm-sequence',finalReview:'new-final-review',autoReview:'new-auto-review',shareFrames:'new-share-frames',shareTranscript:'new-share-text'};
  for(const [key,id] of Object.entries(fields))if(el(id))s.form[key]=el(id).value;
  for(const [key,id] of Object.entries(switches))if(el(id)&&!el(id).disabled)s.form[key]=el(id).checked;
  if(el('new-style'))styleByMode[s.mode]=el('new-style').value;
}
function leaveNewMode(mode){
  captureNew();s.mode=mode;s.form.style=styleByMode[mode]||'';
  return newPage(false);
}
// A still waveform drawn in vector paths, not a decorative video. It is
// absent on the editing surface so it cannot be confused with track audio.
function studioPrint(){
  const strands=Array.from({length:22},(_,i)=>{
    const d=i/21;
    return `<path d="M-20 70 C132 ${22+d*105},203 ${164-d*77},327 ${64+d*12} S481 ${-37+d*192},604 ${62-d*9} S751 ${157-d*176},920 ${52+d*25}" opacity="${.27+d*.32}"/>`;
  }).join('');
  return `<svg aria-hidden="true" class="studio-print" viewBox="0 0 900 136" preserveAspectRatio="none">
    <defs><linearGradient id="flex-tone"><stop stop-color="currentColor" stop-opacity="0"/><stop offset=".23" stop-color="currentColor" stop-opacity=".34"/><stop offset=".5" stop-color="currentColor"/><stop offset=".72" stop-color="var(--attention)" stop-opacity=".7"/><stop offset=".96" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <g stroke="url(#flex-tone)" stroke-width=".76" fill="none">${strands}</g></svg>`;
}
function pageHeading(title,description,topic){
  return '<div class="page-heading">'+(topic==='new'?studioPrint():'')+'<div><h1>'+title+'</h1><p>'+description+'</p></div><button type="button" class="guide-link" data-guide="'+topic+'">操作说明</button></div>';
}
const toggleDrawer=open=>{
  document.body.classList.toggle('drawer-open',open);
  if(open)refreshList().catch(e=>notice(e.message));
  updatePosters(open);
  el('library-toggle').setAttribute('aria-expanded',String(open));
};
el('quick-find').innerHTML=icon('search')+'<kbd>⌘ K</kbd>';
function browseVersions(id,sequence=false,clipId){
  transport?.pause();
  const p=s.p,clip=p?.timeline.clips.find(c=>c.id===clipId);
  const source=clip&&p.assets.find(a=>a.id===clip.assetId)?.source;
  const target=p&&s.tab==='edit'&&id!==p.id?{
    p,sequence,frame:playhead(),clip:clip&&{id:clip.id,source},
    async placed({project,clipId}){
      if(s.p?.id===p.id&&s.tab==='edit'){
        drafts.capture();
        if(currentResult(project))s.p=project;
        s.clip=clipId;draw();await pickClip(clipId,true);
      }
      await refreshList();
    }
  }:null;
  return versionBrowser(id,{api,choose,refresh:refreshList,notify:notice,target});
}
function findTool(query=''){
  if(document.querySelector('dialog[open]')||document.documentElement.classList.contains('preview-expanded'))return;
  toggleDrawer(false);transport?.pause();
  const {p,tab,clip}=s;
  const editing=!!(p&&tab==='edit'&&timeline);
  quickFind({p,id:clip,editing,view:editorView,notice,query:typeof query==='string'?query:'',
    length:editing?activeClips(p).reduce((n,c)=>c.hidden||c.enabled===false?n:Math.max(n,c.start+c.duration),0):0,
    command:(id,spec)=>timeline?.command(id,spec),jump:n=>timeline?.jump(n),
    open:()=>{toggleDrawer(true);requestAnimationFrame(()=>el('project-query').focus());},
    project:browseVersions,projects:s.projects,
    current:()=>s.p?.id===p?.id&&s.p?.revision===p?.revision&&s.tab===tab&&s.clip===clip,
    help:()=>document.querySelector('.help-entry').click(),edit:()=>choose(p.id)});
}
el('quick-find').onclick=findTool;
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||e.altKey||e.shiftKey||!e.metaKey||e.key.toLowerCase()!=='k')return;
  e.preventDefault();findTool();
});
el('library-toggle').innerHTML=icon('menu');
el('layout-control').innerHTML=workspaceMenu(icon);
el('library-toggle').onclick=()=>toggleDrawer(!document.body.classList.contains('drawer-open'));
document.addEventListener('click',e=>{
  if(!e.target.closest('#library-toggle')&&(!e.target.closest('#drawer')||e.target.closest('button,a')))toggleDrawer(false);
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&document.body.classList.contains('drawer-open')){toggleDrawer(false);el('library-toggle').focus();}
});
function shell(tab){
  document.body.dataset.view=tab;toggleDrawer(false);
  document.querySelector('.topbar .tabs')?.remove();
}
const videoRate=(id,rate)=>field('导出视频目标码率',select(id,[[0,'自动 · 恒定质量'],...[4,8,12,16,24,35,50,80].map(n=>[n,n+' Mbps'])],rate||0));
function newPage(fresh=true){
  shell('new');
  if(fresh){drafts.capture();captureNew();openingProject++;viewEpoch++;stopRevisions();releaseEditor();editorProject=null;s.p=null;s.jobs=[];s.tab='new';}
  renderNav();el('current-title').textContent='Video Studio';el('top-actions').innerHTML=btn('import-folder','打开工程文件夹');
  const f=s.form;
  el('content').innerHTML=`<section class="page new-page">${pageHeading('新建工程','从一个选题、一份脚本或一段原片开始。','new')}
  <p id="creation-progress" role="status" class="help" hidden>正在创建工程并导入所选素材…</p><fieldset id="new-project-fields" aria-label="新建工程参数"><div class="modes">${Object.entries(modeLabels).map(([k,v],n)=>`<button data-act="mode" data-id="${k}" aria-pressed="${s.mode===k}" class="mode ${s.mode===k?'chosen':''}"><span aria-hidden="true" class="mode-icon mode-${k}">${icon('start-'+k)}</span><strong>${v}</strong><small>${['找来源、写稿并组接画面','按原稿匹配镜头与旁白','保留同期声，按原句精剪'][n]}</small></button>`).join('')}</div>
  <div class="card project-setup"><div class="brief-section"><h2>${icon('edit')}创作内容</h2>${field('工程名称',input('new-title',f.title,'text','placeholder="例如，岛上的第一场雨" maxlength="160"'))}
  ${field(s.mode==='topic'?'选题与制作要求':'制作要求',area('brief',f.brief,3,s.mode==='interview'?'保留哪些观点，想剪成多长？':'想让观众看懂什么？'))}
  ${s.mode==='script'?field('脚本',area('script',f.script,5,'粘贴准备好的旁白或分镜稿')):''}
  ${'<details class="fold"><summary>素材来源<span id="new-scope-label"></span></summary>'+field('素材范围',select('new-source-scope',[['search','自动采集公开网络素材'],['project','仅使用工程已有素材']],f.sourceScope||'search'))+field('出处网页（每行一个，可选）',area('new-facts',f.factUrls,2))+field('可用的媒体文件直链（可选）',area('new-urls',f.sourceUrls,2))+'</details>'}
  <div class="form-grid basic-specs">${field('画幅',select('ratio',[['16:9','16:9 横屏'],['9:16','9:16 竖屏'],['1:1','1:1 方形']],f.ratio||'16:9'))}${field('风格',select('new-style',styleOptions(),f.style||styleOptions().find(row=>!row[2])?.[0]))}${field('目标片长（秒）',input('new-duration',f.targetDuration||'','number','placeholder="自动" min="1"'))}</div>
  <details class="fold"><summary>分辨率、帧率与导出</summary>
  <div class="form-grid">${field('画幅短边',select('new-resolution',[[720,'720 px'],[1080,'1080 px'],[2160,'2160 px · 横竖屏 4K']],f.resolution||1080))}
  ${field('工程帧率',select('new-fps',frameRates.map(n=>[n,rateLabel(n)+' fps']),f.fps||30))}</div>
  ${videoRate('new-bitrate',f.videoMbps)}
  <small>时间线和导出共用画幅和帧率。建好工程后可在工程设置里改导出码率。</small></details>
  <details class="fold"><summary>片长范围、旁白与字幕</summary><div class="form-grid">${field('最短片长（秒）',input('new-min',f.minimum||'','number','min=".01" step="any"'))}${field('最大片长（秒）',input('new-max',f.maximum||'','number','min=".01" step="any"'))}</div>
  ${s.voices.length?field('本期音色',select('new-voice',[['','跟随所选风格'],...s.voices.map(v=>[v.id,v.name])],f.voice||'')):''}
  ${field('字幕',select('new-captions',[['burned-in','画面字幕和 SRT'],['sidecar','只导出 SRT']],f.captionDisplay||'burned-in'))}</details></div><div class="setup-side"><h2>${icon('assets')}素材和审片</h2><div class="outline"><label class="file-well">${icon('plus')}${s.mode==='interview'?'选择原片':'添加本地素材'}${fileInput('new-files')}</label><small id="selected-files">${s.newFiles.length?esc(s.newFiles.map(f=>f.name).join('、')):'支持视频、音频和图片，可在工程中继续添加。'}</small></div>
  <details class="fold"><summary>分镜确认与转录文字</summary>${check('new-confirm-sequence','制作前由我确认正式分镜与台词',f.confirmSequence===true)}${check('new-share-text','分享语音转录文字',f.shareTranscript!==false)}</details>
  <fieldset class="review-options"><legend>画面分享与审片</legend>${check('new-share-frames','与 Codex 分享选取的素材、风格和成片帧（含画面字幕）',f.shareFrames===true)}${check('new-auto-review','导演自动回看首版，保留首版与回看版',f.autoReview!==false)}${check('new-final-review','让独立审片人终审最终候选',f.finalReview!==false)}<p id="review-mode" role="status" aria-live="polite"></p></fieldset>
  <div class="actions">${btn('create','仅创建工程')}${btn('create-run','创建并开始制作','primary')}</div></div></div>
  </fieldset><input type="file" id="folder-picker" webkitdirectory multiple hidden></section>`;reviewMode();mounted();
}
function reviewSettings({shareFrames,autoReview,finalReview}){
  const review=shareFrames===true&&autoReview===true;
  return {shareFrames:shareFrames===true,autoReview:review,finalReviewMaxTurns:review&&finalReview?1:0};
}
function reviewMode(){
  const node=el('review-mode');if(!node)return;
  const plan=reviewSettings({shareFrames:el('new-share-frames').checked,autoReview:s.form.autoReview!==false,finalReview:s.form.finalReview!==false});
  el('new-auto-review').checked=plan.autoReview;
  el('new-final-review').checked=Boolean(plan.finalReviewMaxTurns);
  node.textContent=reviewSummary(plan);
}
function reviewSummary(plan){
  return plan.finalReviewMaxTurns?'本片已开启独立终审。Codex 自动制作完成并生成可播放的回看版后，终审最多使用 1 个额外回合。':
    '本片未开启独立终审（0 个额外回合）。'+(!plan.shareFrames?'画面留在本机，成片执行本地检测。':!plan.autoReview?'已分享画面，导演自动回看已关闭。':'导演会自动回看首版。');
}
document.addEventListener('change', e=>{
  const key={'new-share-frames':'shareFrames','new-auto-review':'autoReview','new-final-review':'finalReview'}[e.target.id];
  if(key){s.form[key]=e.target.checked;reviewMode();sync();}
});
async function updatePersonalDefaults(){s.styles=await api('/api/styles');}
function styleOptions(){return s.styles.map(item=>[item.id+'@'+item.version,item.name+' · v'+item.version+(item.personal?' · '+item.personal.name+' v'+item.personal.version:'')+(item.available===false?'（资源待恢复）':''),item.available===false]);}
function styleSelector(value){
  const item=s.styles.find(st=>st.id+'@'+st.version===value);
  if(!item||item.available===false)throw Error('所选风格尚未载入，请查看风格库或重新打开工作台。');
  return {id:item.id,version:item.version};
}
async function postIntent(route,body,intent=body){
  const key=JSON.stringify([route,intent]),saved=pendingRequests.get(key)||{...body,requestId:crypto.randomUUID()};
  pendingRequests.set(key,saved);
  try{const result=await api(route,saved);pendingRequests.delete(key);return result;}
  catch(error){if(error.status>=400&&error.status<500)pendingRequests.delete(key);throw error;}
}
async function finishCreation(id,entry){
  while(entry.files.length){await uploadFiles(id,[entry.files[0]]);entry.files.shift();}
  if(entry.voice){
    const p=await projectApi(id);
    if(p.settings.voiceLibraryId!==entry.voice)await projectApi(id,'/voices/use',{id:entry.voice,baseRevision:p.revision});
    entry.voice=null;
  }
  if(entry.run){
    if(!entry.job){const p=await projectApi(id);entry.job={kind:'produce',engine:'codex',baseRevision:p.revision,message:entry.message};}
    await postIntent('/api/projects/'+id+'/jobs',entry.job);
  }
  pendingCreation.delete(id);
}
function showPendingCreation(){
  const entry=s.p&&pendingCreation.get(s.p.id),host=el('view');
  if(entry&&host&&!el('continue-imports')){
    const box=document.createElement('div');box.id='continue-imports';box.className='feedback';
    const words=document.createElement('p');words.textContent=entry.files.length?'还有 '+entry.files.length+' 份所选素材待导入。':'工程已建立，本次设置或制作请求尚未完成。';
    const retry=document.createElement('button');retry.type='button';retry.dataset.act='continue-create';retry.textContent='继续这次创建';box.append(words,retry);host.prepend(box);
  }
}
async function uploadFiles(projectId,files){
  for(const [n,file] of [...files].entries()){
    notice('导入 '+(n+1)+' / '+files.length+' · '+file.name);
    await api('/api/projects/'+projectId+'/assets',undefined,{method:'POST',headers:{'X-File-Name':encodeURIComponent(file.name)},body:file});
  }
}
async function create(run){
  captureNew();const f=structuredClone(s.form),mode=s.mode,files=[...s.newFiles],epoch=viewEpoch;
  const side=Number(f.resolution||1080),wide=side*16/9;
  const ratio=f.ratio==='9:16'?[side,wide]:f.ratio==='1:1'?[side,side]:[wide,side];
  if(!f.title?.trim()&&!f.brief?.trim()&&!f.script?.trim()&&!s.newFiles.length)throw Error('请填写选题、脚本或选择原片。');
  const p=await postIntent('/api/projects',{mode,title:f.title||f.brief?.slice(0,36)||s.newFiles[0]?.name||'新工程',brief:f.brief,script:mode==='script'?f.script:'',style:styleSelector(f.style),profile:{width:ratio[0],height:ratio[1],fps:Number(f.fps||30)},settings:{videoMbps:Number(f.videoMbps||0),captionDisplay:f.captionDisplay,confirmSequence:f.confirmSequence,...reviewSettings(f),...(f.minimum&&{durationMinSeconds:Number(f.minimum)}),...(f.maximum&&{durationMaxSeconds:Number(f.maximum)}),sourceScope:f.sourceScope||'search',targetDuration:f.targetDuration?Number(f.targetDuration):null,shareTranscript:f.shareTranscript!==false,factUrls:(f.sourceScope!=='project'?f.factUrls||'':'').split('\n').map(v=>v.trim()).filter(Boolean),sourceUrls:(f.sourceScope!=='project'?f.sourceUrls||'':'').split('\n').map(v=>v.trim()).filter(Boolean)}});
  const entry={files,voice:f.voice||null,run,message:f.brief||''};pendingCreation.set(p.id,entry);
  let failed=false;
  try{await finishCreation(p.id,entry);}
  catch(error){failed=true;error.project=p.id;error.message='工程已创建。'+error.message;throw error;}
  finally{
    if(!s.p&&viewEpoch===epoch){await choose(p.id,failed?'assets':'edit');s.form={};s.newFiles=[];styleByMode={};s.mode='topic';}
    else await refreshList();
  }
}

function drawProjectActions(){
  el('top-actions').innerHTML=(activeJob(s.jobs)?btn('draft','预览当前片段'):btn('preview','生成预览'))+`<div class="export-group">${btn('render','导出成片','accent')}<button type="button" class="export-menu" aria-label="自定义导出与记录" title="区间、批量、分轨导出与任务记录">${icon('down')}</button></div>`;
  watchExports(s.p.id,projectApi);
}
function draw(){
  drafts.capture();releaseEditor();
  if(!s.p)return newPage(false);
  shell(s.tab);const p=s.p;el('current-title').textContent=p.title;drawProjectActions();
  const tabs={edit:'剪辑台',assets:'素材与原句',style:'风格库',deliver:'交付',settings:'工程设置'};
  el('content').innerHTML=`<nav class="tabs" aria-label="工程分区">${Object.entries(tabs).map(([k,v])=>btn('tab',v,s.tab===k?'selected':'',k)).join('')}</nav><div id="view"></div>`;
  const nav=el('content').querySelector('.tabs');
  for(const b of nav.querySelectorAll('button')){
    b.insertAdjacentHTML('afterbegin',icon(b.dataset.id));
    if(b.dataset.id===s.tab)b.setAttribute('aria-current','page');
  }
  el('top-actions').before(nav);
  if(s.tab==='edit')drawEdit();else if(s.tab==='assets')drawAssets();else if(s.tab==='style')loadStyle().catch(e=>notice(e.message));else if(s.tab==='deliver')drawDeliver();else drawSettings();
  showPendingCreation();mounted();
}
const componentById=id=>s.components?.find(c=>c.id===id);
function clipTitle(c){if(c.adjustment)return c.mask?'局部调节层':'画面调节层';const a=s.p?.assets.find(a=>a.id===c.assetId);return componentById(c.motion?.componentId)?.name||c.text||(c.track==='narration'&&a?.source?.text)||(c.shape==='outline'?'证据指示框':c.shape==='polygon'?'矢量轮廓':'')||assetName(c.assetId)||tracks[c.track];}
function cutLabel(job) {
  if(job?.cutRole==='first')return 'Codex 首版';
  if(job?.cutRole==='self-review')return job.creativeResult?.changed===false?'Codex 回看版（保留原剪）':'Codex 回看版';
  const engine=job?.creativeEngine;
  const mode=engine==='local'?'本地粗剪':engine==='codex'?'Codex 剪辑':'';
  return [mode,job?.kind==='preview'?'预览':job?.kind==='render'?'导出':''].filter(Boolean).join(' · ')||'工程成片';
}
function framingFields(c) {
  const point=(key,label)=>{
    const v=c.framing?.[key]||c.framing?.from||{x:.5,y:.5,zoom:1};
    return '<p>'+label+'</p><div class="three">'+[['x','水平中心',0,1],['y','垂直中心',0,1],['zoom','放大倍率',1,4]].map(([k,name,min,max])=>field(name,input('view-'+key+'-'+k,v[k],'number','min="'+min+'" max="'+max+'" step=".01"'))).join('')+'</div>';
  };
  return '<details><summary>原素材取景</summary>'+check('clip-framing','按原图位置取景',Boolean(c.framing))+point('from','首帧')+point('to','末帧')+'</details>';
}
const newText={label:'',lab:'来源一',hardware:'来源二',a:'第一步',b:'第二步',c:'第三步',left:'左侧画面',right:'右侧画面'};
function componentFields(c){
  const spec=componentById(c.motion.componentId);
  const cues=c.motion.cueFrames??motionCues(spec,c.duration,frameRate(),c.motion.props);
  const props=spec.fields.filter(f=>!['second','third'].includes(f.key)).map(f=>{
    const key='motion-'+f.key,value=c.motion.props?.[f.key]??f.defaultValue;
    if(f.type==='boolean')return check(key,f.label,value);
    return field(f.label,input(key,value,f.type==='number'?'number':'text'));
  }).join('');
  const g=motionGeometry(spec,contentStage(s.p.profile,s.p.style),c);
  const sameStyle=spec.styleId===s.p.style?.id&&spec.styleVersion===s.p.style?.version;
  const design=c.soundDesign||{};
  const sound=sameStyle?'<details><summary>动作音效</summary>'+check('motion-sound-on','在动作落点加入音效',design.enabled??Boolean(spec.soundEvents?.length))+field('声音素材',select('motion-sound-id',[['','按风格事件'],...(spec.soundResources||[]).map(r=>[r.id,r.name])],design.resourceId||''))+
    (design.assetId?'<small>保留本片自选音频</small>':'')+'</details>':'';
  return sound+'<div class="form-grid">'+props+'</div>'+ (cues.length?'<fieldset><legend>出场时刻（片段内）</legend>'+cues.map((at,i)=>field((spec.id==='source-label'?'切换 ':'第 '+(i+1)+' 步 ')+(spec.id==='source-label'?(i+1):'')+' <output id="cue-read-'+i+'">'+at+' 帧</output>',
    input('cue-'+i,at,'range','data-cue="'+i+'" min="0" max="'+(c.duration-1)+'" step="1" '+(i===0?'disabled':'')))).join('')+
    (spec.id==='source-label'?btn('add-cue','增加切换')+(cues.length>1?btn('drop-cue','移除末次切换'):''):'')+'</fieldset>':'')+
    '<details><summary>动效位置和尺寸</summary>'+(hasMotionText(spec)?check('motion-lock-aspect','锁定原稿宽高比（'+spec.width+' × '+spec.height+'）',c.motion.lockAspect!==false):'')+rectFields('motion-rect',g,true)+'</details>';
}
function shakeRow(effect,index){
  const fields=[['offsetFrames','动作落点（帧）',0],['duration','时长（帧）',7],['strength','强度',.35],['speed','频率（Hz）',6],
    ['zoom','画面放大',1.015],['rotation','旋转幅度（度）',.1],['breathe','缩放起伏',0]];
  return '<fieldset data-shake="'+index+'" data-phase="'+Number(effect.phaseFrames||0)+'"><legend>动作震动</legend><div class="form-grid">'+
    fields.map(([key,label,fallback])=>field(label,input('shake-'+index+'-'+key,effect[key]??fallback,'number','step="any"'))).join('')+
    '</div>'+btn('remove-shake','移除该效果','',String(index))+'</fieldset>';
}
function shakeInspector(c){
  return '<details><summary>画面震动</summary><div id="picture-shakes">'+(c.pictureEffects||[]).map(shakeRow).join('')+'</div>'+
    btn('add-shake','在播放头加震屏','',c.id)+'</details>';
}
function readShakes(){
  return [...el('picture-shakes').querySelectorAll('[data-shake]')].map(row=>{
    const effect={type:'camera-shake'},phase=Number(row.dataset.phase);
    if(phase)effect.phaseFrames=phase;
    for(const key of ['offsetFrames','duration','strength','speed','zoom','rotation','breathe'])
      effect[key]=Number(val('shake-'+row.dataset.shake+'-'+key));
    return effect;
  });
}
const rectKeys=['x','y','width','height'];
function rectFields(prefix,r,center=false){
  const names=center?['水平中心','垂直中心','宽度','高度']:['距左','距顶','宽度','高度'];
  return '<div class="form-grid">'+rectKeys.map((k,i)=>field(names[i]+'（画布比例）',input(prefix+'-'+k,r[k],'number','step="any"'))).join('')+'</div>';
}
const readRect=prefix=>Object.fromEntries(rectKeys.map(k=>[k,Number(val(prefix+'-'+k))]));
const fullRect={x:0,y:0,width:1,height:1};
function viewportFields(c){
  const candidates=s.p.assets.filter(a=>a.kind==='video'||a.kind==='image');
  return '<details><summary>画面窗口与分屏</summary>'+check('use-viewport','使用独立画面窗口',Boolean(c.viewport))+
    rectFields('viewport',c.viewport||fullRect)+field('窗口内取景',select('clip-fit',[['contain','显示完整画面'],['cover','裁满窗口']],c.fit||'contain'))+
    field('右窗素材',select('right-asset',candidates.map(a=>[a.id,a.name]),candidates.find(a=>a.id!==c.assetId)?.id))+
    btn('pair-shots','将所选镜头与右窗素材并排','',c.id)+'</details>';
}
function mountAdvanced(p,clip){
  advanced?.dispose();advanced=null;
  if(!clip||clip.adjustment||isLocked(p,clip))return;
  advanced=mountClipInspector({element:el('clip-automation'),project:p,clip,frame:playhead(),
    commit:commands=>{if(s.p?.id!==p.id||s.clip!==clip.id)throw Error('选区已改变，请重新选择要编辑的片段。');return edit(commands,JSON.stringify(s.p.timeline.clips.find(c=>c.id===clip.id))===JSON.stringify(clip)?s.p.revision:p.revision);},
    seek:frame=>transport?.seek(frame),getFrameSurface:f=>transport?.currentImage(f)});
}
function insertTools(p){
  const clips=p.timeline.clips,fps=p.profile.fps;
  return `<details><summary>精确插入与片段列表</summary><div class="actions">
  ${select('insert-asset',p.assets.map(a=>[a.id,a.name]),undefined,'选择要插入的素材')}${btn('insert-asset','在播放头插入素材')}
  </div>${clips.length?field('选中片段',select('clip-picker',[['','选择时间线片段'],...clips.map(c=>[c.id,tracks[c.track]+' · '+clock(c.start/fps)+' · '+clipTitle(c)])],s.clip)):''}</details>
  <details><summary>文字动效</summary><div class="actions">${select('new-component',[...s.components].sort((a,b)=>Number(b.styleId===p.style?.id)-Number(a.styleId===p.style?.id)).map(c=>[c.id,(c.styleId==='henry-hot-news'?'热点 · ':'科普 · ')+c.name]),undefined,'选择动效组件')}${btn('add-component','插入动效')}
  </div></details>`;
}
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-property-mode]');
  if(button){
    const host=button.closest('.inspector'),key=button.dataset.propertyMode;
    (editorView.propertyPages??={})[host.dataset.propertyRole]=key;
    for(const tab of host.querySelectorAll('[data-property-mode]'))tab.setAttribute('aria-pressed',String(tab===button));
    for(const part of host.querySelectorAll('[data-property-section]'))part.hidden=part.dataset.propertySection!==key;
    el('inspect').scrollTop=0;
    if(key==='motion'){
      const controls=host.querySelector('.advanced-inspector');
      if(controls)controls.open=true;
    }
    return;
  }
  if(e.target.closest('.clip-paired'))timeline?.command('transition');
  if(e.target.closest('.clip-rhythm'))timeline?.command('rhythm');
  if(e.target.closest('.open-graphics'))timeline?.command('graphics');
  if(e.target.closest('.clip-graphics'))timeline?.command('editGraphic');
  if(e.target.closest('.open-bus-mixer'))timeline?.command('bus-mixer');
  if(e.target.closest('.open-recorder'))timeline?.command('voice');
  if(e.target.closest('.clip-envelope'))timeline?.command('keyframes');
  if(e.target.closest('.export-menu')&&s.p){
    transport?.pause();
    return exportRoom(s.p,editorProject===s.p.id&&editorView||{},s.clip,projectApi);
  }
  if(e.target.closest('#camera-switch'))timeline?.command('cameras');
  if(e.target.closest('.open-creative'))timeline?.command('creative',{
    components:s.components,onDefaults:updatePersonalDefaults,reload:async info=>{
      if(info?.ids?.[0])s.clip=info.ids[0];
      await reload();
    }});
  if(e.target.closest('.open-library'))timeline?.command('library',{reload});
  if(e.target.closest('.open-presets'))timeline?.command('presets');
  if(e.target.closest('.open-captions'))timeline?.command('captions');
  if(e.target.closest('.clip-speed-graph'))timeline?.command('speed-graph');
  if(e.target.closest('.clip-canvas'))timeline?.command('canvas');
  if(e.target.closest('.clip-grade'))timeline?.command('grade');
  const plane=e.target.closest('[data-plane]');
  if(plane)timeline?.command(plane.dataset.plane);
  if(e.target.closest('.clip-mask'))timeline?.command('mask');});
function mountTimeline(p){
  const onError=e=>{notice(e?.message||String(e));if(e?.status===409&&s.p?.id===p.id)reload().catch(e=>notice(e.message));};
  mountMixer(el('mixer'),p,editorView,edit,onError);
  const seek=(frame,scrub=false)=>{timeline?.frame(frame);return Promise.resolve(transport?.seek(frame,{scrub})).catch(onError);};
  timeline=timelineView({record:signal=>{
      const owner=p.id;
      transport?.pause();
      return voiceRoom({p,view:editorView,signal,player:()=>transport,get:()=>projectApi(owner),
        save:async(blob,base,start,requestId)=>{
          if(signal.aborted||s.p?.id!==owner)throw Error('录音工程已改变。');
          const project=await commitTimeline(p,()=>api('/api/projects/'+urlPart(owner)+'/recordings',undefined,
            {method:'POST',body:blob,headers:{'Content-Type':'audio/wav','X-Project-Revision':String(base),
              'X-Take-Frame':String(start),'X-Take-Id':requestId}}));
          if(!currentResult(project))return;
          s.p=project;s.clip='take-'+requestId;draw();await pickClip(s.clip,false);notice('旁白已放入独立录音轨。');
        }});
    },root:document.querySelector('section.timeline'),p,view:editorView,title:clipTitle,
    seek,select:(id,focus)=>s.p?.id===p.id&&s.tab==='edit'?pickClip(id,focus).catch(onError):null,commit:edit,action:timelineAction,player:()=>transport,
    rangeChanged:marked=>{editorView.targetMode=marked?'range':null;updateTarget();},
    report:onError,history:()=>proj('/history')});
  updateTarget();
}
function updateTarget(){
  const select=el('direction-target'),p=s.p;
  if(!select||!p||!editorView)return;
  const clip=p.timeline.clips.find(c=>c.id===s.clip),{inFrame,outFrame}=editorView;
  const range=inFrame!=null&&outFrame!=null,mode=editorView.targetMode||(clip?'clip':range?'range':'project');
  const tc=n=>timecode(n,p.profile.fps).replace(/^00:/,'');
  const name=clip?clipTitle(clip).slice(0,54):'';
  const entries=[['project','整个工程',true],['clip',clip?'片段 · '+name:'先选一个片段',!!clip],
    ['range',range?'入出点 · '+tc(inFrame)+' – '+tc(outFrame):'先标入点和出点',range]];
  const signature=JSON.stringify([entries,mode]);
  if(select.signature!==signature){
    select.replaceChildren(...entries.map(([value,label,ok])=>{
      const item=new Option(label,value);item.disabled=!ok;return item;
    }));
    select.value=mode;select.signature=signature;
  }
  const target=mode==='clip'?clip&&{scope:mode,clipId:clip.id,fromFrame:clip.start,toFrame:clip.start+clip.duration}:
    mode==='range'?range&&{scope:mode,fromFrame:inFrame,toFrame:outFrame+1}:{scope:'project'};
  select.onchange=()=>{editorView.targetMode=select.value;updateTarget();};
  select.title=target?(mode==='clip'?name+' · '+tc(clip.start)+' – '+tc(clip.start+clip.duration-1)+'。':'')+
    '向 Codex 说明改稿位置。需要保护的片段请另行锁定。':'原选区已改变，请重新选择改稿位置。';
  select.parentElement.classList.toggle('missing',!target);
  select.parentElement.hidden=!p.timeline.clips.length&&!!target;
  return target?{...target,revision:p.revision}:null;
}
function directorActions(active,clips){
  return `<div class="actions"><kbd title="发送本次要求">⌘ ↵</kbd>${btn('direct',active?'告诉 Codex 新的方向':clips.length?'用 Codex 改稿':'用 Codex 剪辑','primary')}</div>
  ${active?'':'<details><summary>本地粗剪</summary><p class="help">按素材与脚本生成草稿。需要按风格选镜、设计强调或检查画面时，请用 Codex 剪辑。</p>'+btn('local','生成本地草稿')+'</details>'}`;
}
function setMonitorProfile(profile){
  const monitor=el('project-monitor');
  monitor.style.setProperty('--project-ratio',String(profile.width/profile.height));
  monitor.classList.toggle('portrait',profile.height>profile.width);
  el('monitor-format').textContent=profile.width+' × '+profile.height+' · '+rateLabel(profile.fps)+' fps';
}
let monitorBackground=[];
function expandMonitor(expanded){
  const monitor=el('project-monitor'),toggle=el('monitor-size');
  monitor.classList.toggle('expanded',expanded);
  document.documentElement.classList.toggle('preview-expanded',expanded);
  toggle.textContent=expanded?'还原预览':'放大预览';toggle.setAttribute('aria-expanded',String(expanded));
  if(expanded){
    monitor.setAttribute('role','dialog');monitor.setAttribute('aria-modal','true');
    monitorBackground=[...document.querySelectorAll('.sidebar,.topbar,.tabs,.editor-intro,.workspace > :not(.monitor)')].filter(n=>!n.inert);
    for(const n of monitorBackground)n.inert=true;
  }else{
    monitor.setAttribute('role','region');monitor.removeAttribute('aria-modal');
    for(const n of monitorBackground)n.inert=false;
    monitorBackground=[];
  }
  toggle.focus({preventScroll:true});
}
function monitorPreferences(p){
  unbindMonitor?.();
  unbindMonitor=bindMonitorTools(el('project-monitor'),p,api,e=>notice(e.message),()=>{
    if(s.p?.id!==p.id||s.tab!=='edit')return;
    if(displayOptions().preview!=='proxy')changeDisplay({preview:'proxy'});else draw();
  },editorView,()=>transport);
}
function bindMonitor(){
  monitorPreferences(s.p);
  const monitor=el('project-monitor'),range=el('monitor-seek');
  el('monitor-size').onclick=()=>expandMonitor(!monitor.classList.contains('expanded'));
  el('monitor-play').onclick=safeAction(()=>transport.toggle());
  range.oninput=safeAction(()=>transport.seek(Number(range.value),{scrub:true}));
  range.onchange=safeAction(()=>transport.seek(Number(range.value)));
  monitor.onkeydown=e=>{
    if(el('viewer-menu')?.matches(':popover-open')){e.stopPropagation();return;}
    if(!monitor.classList.contains('expanded'))return;
    e.stopPropagation();
    if(e.key==='Escape'){e.preventDefault();expandMonitor(false);}
    else if(e.key==='Tab'){
      const buttons=[...monitor.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)')].filter(n=>n.offsetWidth>0);
      const edge=e.shiftKey?buttons[0]:buttons.at(-1);
      if(e.target===edge){e.preventDefault();(e.shiftKey?buttons.at(-1):buttons[0]).focus();}
    }else if(e.target.tagName==='SELECT')return;
    else if(!e.altKey&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&['j','k','l'].includes(e.key.toLowerCase())){
      e.preventDefault();if(!e.repeat)safeAction(()=>transport.shuttle(e.key.toLowerCase()))();
    }
    else if(e.target!==range&&['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();safeAction(()=>transport.step(e.key==='ArrowLeft'?-1:1))();
    }
  };
}
let sampleDelay;
function sampleAfterScrub(){
  clearTimeout(sampleDelay);
  if(editorView.shelf==='effects')sampleDelay=setTimeout(()=>{
    if(s.tab==='edit'&&s.p&&editorView.shelf==='effects')bindEffects();
  },210);
}
function bindEffects(){
  effectShelf(s.p,editorView,s.clip,spec=>timeline?.command('effect',spec));
}
function drawEdit(){
  const p=s.p,clips=p.timeline.clips,fps=p.profile.fps;
  const active=s.jobs.find(j=>['running','queued','pausing'].includes(j.status));
  const chosen=clips.find(c=>c.id===s.clip);
  if(editorProject!==p.id){editorProject=p.id;editorView={pane:displayOptions().layout==='mix'?'mixer':'conversation',frame:0,zoom:1,scroll:0,snap:true,clipboard:null};}
  editorView.selected=s.clip;
  el('view').innerHTML=`<div class="edit-layout workspace">
  <aside class="media-bin glass" aria-label="工程素材">
  <div class="bin-head"><div class="bin-tabs" role="group" aria-label="素材与效果">
    <button type="button" data-bin-tab="media">素材<small id="media-count"></small></button>
    <button type="button" data-bin-tab="effects">效果</button><button type="button" class="open-creative" title="动效模板、效果、素材集与偏好" aria-label="个人创作库">个人库</button></div><button type="button" id="camera-switch" aria-label="多机位剪辑">${icon("cameras")}</button><button type="button" class="open-library" title="分箱、收藏与素材重连" aria-label="素材管理">${icon('assets')}</button><label class="import-pick" title="导入素材">${icon('plus')}<span>导入</span>${fileInput('asset-upload')}</label></div>
  <div class="bin-search">${icon('search')}<input type="search" id="media-query" placeholder="搜索素材" aria-label="搜索工程素材">
  ${select('media-filter',[['','全部'],['video','视频'],['image','图片'],['audio','音频']],'','筛选素材类型')}</div>
  <div id="media-list"></div>
  <div class="add-row">
    <button type="button" class="open-graphics" title="添加标题、箭头或指示框">${icon('fx')}图文</button>
    <div class="caption-split">${btn('insert-caption','字幕')}<button type="button" popovertarget="cue-options" aria-label="字幕表与导入字幕" title="字幕表与导入字幕">${icon('down')}</button></div>
    <div id="cue-options" popover><button type="button" class="open-captions" title="批量编辑字幕、查找替换、合并与断句">${icon('caption')}打开字幕表</button>
      <label class="import-pick" title="导入 SRT、VTT、ASS 或 SSA">${icon('plus')}导入字幕<input id="subtitle-import" type="file" accept=".srt,.vtt,.ass,.ssa"></label></div>
    ${btn('insert-adjustment','调节层')}</div>
  <div class="placement"><label for="placement">放入方式</label>${select('placement',[['overlay','叠加'],['insert','插入并后移同轨'],['insertAll','插入并后移全轨'],['overwrite','覆盖同轨']],editorView.placement||'overlay')}</div>
  <div class="insert-tools">${insertTools(p)}</div><div class="effect-shelf" hidden></div></aside>
  <div class="monitor" id="project-monitor" role="region" aria-label="工程预览"><div class="monitor-viewport"><div class="screen"><video id="player" playsinline preload="metadata"></video>
  ${!clips.length?'<div class="empty"><p>时间线为空</p>'+btn('tab','添加素材','','assets')+'</div>':''}</div>
  </div><div class="monitor-foot"><span id="monitor-status" role="status"></span><span class="mono" id="monitor-format"></span>
  <div class="monitor-transport"><button type="button" id="monitor-play">播放</button><input id="monitor-seek" type="range" min="0" max="0" value="0" step="1" aria-label="预览播放头（帧）"></div>
  ${monitorTools()}<button type="button" id="monitor-size" aria-expanded="false">放大预览</button></div></div>
  <aside class="right-deck glass">
  <div class="panel-tabs"><button type="button" data-pane="conversation">${icon('codex')}Codex</button>
  <button type="button" data-pane="properties">${icon('settings')}片段属性</button>
  <button type="button" data-pane="mixer">${icon('sound')}混音</button>
  <button class="guide-link" aria-label="剪辑台操作说明" title="剪辑台操作说明" data-guide="edit">?</button></div>
  <div class="card director" data-panel="conversation">
  <div class="compose">
    <label class="direction-scope">${icon('target')}<select id="direction-target" aria-label="随指令发送的改稿位置"></select></label>
    <textarea id="instruction" rows="3" maxlength="10000" aria-label="本次要求" placeholder="${clips.length?'告诉 Codex 要怎么改…':'描述这条片的内容和节奏…'}"></textarea>
    <div id="director-actions">${directorActions(active,clips)}</div>
  </div>
  <div id="activity"></div></div>
  <div id="mixer" data-panel="mixer"></div><div id="inspect" data-id="${esc(chosen?.id)}" data-panel="properties">${inspector(chosen)}</div></aside>
  <div id="deck-grip" tabindex="0" role="separator" aria-label="调整时间线高度，双击还原" aria-orientation="horizontal"></div>
  <section class="timeline" aria-label="工程时间线"></section></div>`;
  unbindDesk=bindWorkspace(editorView);mediaShelf(p,editorView,esc);bindEffects();
  setMonitorProfile(p.profile);bindMonitor();updateActivity(active||s.jobs[0]);
  const cueMenu=el('cue-options'),cueButton=document.querySelector('[popovertarget=cue-options]');
  cueMenu.addEventListener('beforetoggle',e=>{
    if(e.newState!=='open')return;
    const r=cueButton.getBoundingClientRect();
    const top=r.top>innerHeight-120?r.top-94:r.bottom+5;
    Object.assign(cueMenu.style,{top:Math.max(8,Math.min(innerHeight-110,top))+'px',
      left:Math.max(8,Math.min(innerWidth-164,r.right-124))+'px'});
  });
  cueMenu.addEventListener('click',e=>{
    if(e.target.closest('.open-captions')||e.target.id==='subtitle-import'){
      if(cueMenu.matches(':popover-open'))cueMenu.hidePopover();
    }
  });
  mountTimeline(p);
  el('instruction').onkeydown=e=>{
    if(!e.isComposing&&!e.repeat&&e.key==='Enter'&&(e.metaKey||e.ctrlKey)){
      e.preventDefault();el('director-actions').querySelector('[data-act=direct]')?.click();
    }
  };
  transport=createTimelinePlayer({project:p,jobs:s.jobs,quality:displayOptions().preview,
    range:()=>editorView.loop?[editorView.inFrame??0,editorView.outFrame]:null,video:el('player'),frame:editorView.frame,
    onFrame:f=>{sampleAfterScrub();if(editorView?.pane==='mixer')meterFrame(el('mixer'),f);if(trialRequest||trialDelay){clearTrial();trialDelay=null;}el('monitor-seek').value=f;
      const freeze=el('inspect')?.querySelector('[data-act=freeze]');
      if(freeze){const c=s.p.timeline.clips.find(k=>k.id===s.clip);if(c&&(freeze.getAttribute('aria-disabled')==='true')!==Boolean(isLocked(s.p,c)||f<c.start||f>=c.start+c.duration))sync(freeze);}timeline?.frame(f,true);advanced?.setFrame(f);const button=el('inspect')?.querySelector('[data-act="split-clip"]');if(button&&s.clip){const c=s.p?.timeline.clips.find(c=>c.id===s.clip);if(c){const disabled=isLocked(s.p,c)||f<=c.start||f>=c.start+c.duration;if((button.getAttribute('aria-disabled')==='true')!==disabled)sync(button);}}},onState:state=>{
      if(state.playing)clearTrial();
      timeline?.setPlaying(state.playing);
      const play=el('monitor-play'),range=el('monitor-seek');
      const empty=!state.length;
      if(play.disabled!==empty)play.disabled=empty;
      if(range.disabled!==empty)range.disabled=empty;
      const label=state.playing?'暂停':'播放';if(play.textContent!==label)play.textContent=label;
      range.max=Math.max(0,state.length-1);range.value=state.frame;
      if(state.displayedFrame!=null)advanced?.setFrame(state.displayedFrame);
      if(state.output?.width)el('monitor-quality').title='播放 '+state.output.width+' × '+state.output.height+
        (state.output.proxyCount?' · '+state.output.proxyCount+' 份代理':'')+'，导出为工程原尺寸';
      const node=el('monitor-status');
      if(node&&state.status==='playing'){
        const perf=state.counts?.total?' · 丢帧 '+state.counts.dropped+'/'+state.counts.total:'';
        node.textContent=state.rate<0?'倒看 '+(-state.rate)+'× · 无声':'播放 '+state.rate+'×'+perf;
        node.title=node.textContent+'　J 倒看 · K 暂停 · L 顺放 · 连按加速';
      }else if(node)node.textContent=state.error?.message||state.error||(state.status==='loading'?'正在准备当前帧…':state.status==='buffering'?'正在准备下一段…':s.p.timeline.clips.length?'工程预览 · v'+s.p.revision:'工程预览');
    }});
  mountAdvanced(p,chosen);
  const state=editorView.inspectState;
  if(state&&state.clip===chosen?.id){
    for(const d of el('inspect').querySelectorAll('details'))if(state.opened.includes(d.querySelector('summary')?.textContent))d.open=true;
    el('inspect').scrollTop=state.scroll;
  }
}
function routeClip(p,clip,laneId){
  if(s.tab!=='edit'||editorProject!==p.id)return clip;
  const chosen=targetLane(p,clip.track,laneId||editorView.targets?.[clip.track]);
  if(chosen!==clip.track)clip.laneId=chosen;
  return clip;
}
async function insertAt(p,id,frame,track,range,laneId){
  const a=p.assets.find(a=>a.id===id);if(!a||p.id!==s.p?.id)throw Error('这份素材已不可用。');
  const clip=routeClip(p,addMedia(a,frame,p.profile.fps,track),laneId);
  if(range)Object.assign(clip,range);
  // The assets page always appends to its target track. Only use the
  // placement selector while it is visible in this project's editor.
  const mode=s.tab==='edit'&&editorProject===p.id?editorView.placement||'overlay':'overlay';
  await edit(placeMedia(p,clip,mode),p.revision);
  if(s.p?.id===p.id&&s.tab==='edit')await pickClip(clip.id,true);
}
async function timelineAction(act,id){
  if(act==='expand'){draw();return pickClip(id,false);}
  if(act==='drop')return insertAt(s.p,id.id,id.frame,id.track,null,id.laneId);
  if(act==='detach')return runAction('detach',id);
  if(act==='undo'||act==='redo'){
    const p=s.p,result=await commitTimeline(p,()=>projectApi(p.id,'/'+act,{baseRevision:p.revision}));if(currentResult(result)){s.p=result;s.clip=result.timeline.clips.some(c=>c.id===s.clip)?s.clip:null;draw();}return;
  }
  if(act==='paste'){
    const {clips,groups}=id;
    await edit([...clips.map(clip=>({op:'add',clip})),...groups.map(group=>({op:'group',group}))],s.p.revision,()=>{
      s.clip=clips[0].id;editorView.ids=clips.map(k=>k.id);
    });
    return pickClip(clips[0].id,false);
  }
  if(act==='split')return runAction('split-clip',id);
  if(act==='ripple')return edit([{op:'ripple-remove',id}]);
  if(act==='remove')return runAction(act,id);
}
function activity(j){
  const mark=`<span class="session-signal" aria-hidden="true">${'<i></i>'.repeat(5)}</span>`;
  if(!j){
    const cfg=s.p?.settings||{},text=cfg.shareFrames?'已开启抽帧分享':'画面保留在本机';
    return `<div class="session-welcome">${mark}<strong>${s.p?.timeline.clips.length?'从当前时间线继续':'准备开始剪辑'}</strong>
      <p>${text} · ${cfg.shareTranscript?'允许分享转录':'转录不分享'}</p>
      <button type="button" data-act="tab" data-id="settings">查看工程设置 ${icon('settings')}</button></div>`;
  }
  const title=['produce','revise'].includes(j.kind)?(j.creativeEngine==='local'?'本地粗剪进度':j.creativeEngine==='codex'?'Codex 剪辑进度':'剪辑进度'):j.kind==='preview'?'预览进度':'导出进度';
  const toggle=['running','queued'].includes(j.status)?btn('pause','暂停','',j.id):'';
  return `<div class="session-heading" data-phase="${esc(j.status)}">${mark}<strong>${title.startsWith('Codex ')?'<span>Codex </span>'+title.slice(6):title}</strong><span class="pill">${esc(statusLabels[j.status]||j.status)}</span>${toggle}</div>
  <div class="log-wrap"><ul class="log" tabindex="0" aria-label="剪辑进度记录"></ul>
    <button type="button" class="latest-event" hidden>${icon('down')}最新消息</button></div>${j.error?'<p class="feedback">'+esc(j.error)+'</p>':''}
  ${j.status==='awaiting-plan'&&j.approval?'<ol>'+j.approval.beats.map(b=>'<li>'+esc(s.p.assets.find(a=>a.id===b.assetId)?.name||b.assetId||'')+' · '+esc(String(b.sourceStart??0))+' 至 '+esc(String(b.sourceEnd??'由实际片长决定'))+' 秒 · '+esc(b.narration||'')+'</li>').join('')+'</ol><details><summary>查看完整分镜、源区间和动效</summary><pre>'+esc(JSON.stringify(j.approval.beats,null,2))+'</pre></details>'+btn('approve-plan','确认这版分镜并继续','primary',j.id)+btn('replan','重新拟定分镜','',j.id):''}
  ${['paused','failed'].includes(j.status)?btn('resume','检查后续作','',j.id):''}`;
}
function logPosition(log){
  const end=log.scrollHeight-log.clientHeight-log.scrollTop<=2;
  const top=log.getBoundingClientRect().top;
  const row=end?null:[...log.children].find(li=>li.getBoundingClientRect().bottom>top);
  return {job:log.dataset.job,end,row,key:row?.eventKey,offset:row?row.getBoundingClientRect().top-top:0,top:log.scrollTop};
}
function restoreLogPosition(log,position){
  if(!position||position.job!==log.dataset.job||position.end){log.scrollTop=log.scrollHeight;return;}
  const row=position.row?.parentNode===log?position.row:[...log.children].find(li=>li.eventKey===position.key);
  log.scrollTop=row?log.scrollTop+row.getBoundingClientRect().top-log.getBoundingClientRect().top-position.offset:
    position.key?0:position.top;
}
function updateActivity(job){
  const host=el('activity');if(!host)return;
  const shell=activity(job),changedJob=host.dataset.job!==(job?.id||'');
  let log=host.querySelector('.log'),position;
  if(changedJob||host.activityShell!==shell){
    position=!changedJob&&log?logPosition(log):editorView?.progress;
    if(editorView)delete editorView.progress;
    const previous=!changedJob&&log;
    host.innerHTML=shell;host.activityShell=shell;host.dataset.job=job?.id||'';
    log=host.querySelector('.log');if(!log)return;
    if(previous){log.replaceWith(previous);log=previous;}
    log.dataset.job=job.id;
    const latest=host.querySelector('.latest-event');
    latest.onclick=()=>{
      log.scrollTop=log.scrollHeight;latest.hidden=true;log.focus({preventScroll:true});
    };
    log.onscroll=()=>{latest.hidden=log.scrollHeight-log.scrollTop-log.clientHeight<=2;};
  }
  if(!log)return;
  const events=job.events||[],old=log.events||[];
  let shared=0;
  while(shared<old.length&&shared<events.length&&old[shared].at===events[shared].at&&old[shared].message===events[shared].message&&old[shared].panel===events[shared].panel)shared++;
  if(shared===old.length&&shared===events.length&&!position)return;
  position??=logPosition(log);
  while(log.children.length>shared)log.lastElementChild.remove();
  const added=document.createDocumentFragment();
  for(const event of events.slice(shared)){
    const row=document.createElement('li');row.textContent=event.message;
    if(typeof event.panel==='string'&&Object.hasOwn(panels,event.panel)){
      const project=s.p.id,button=document.createElement('button');
      button.type='button';button.textContent=panels[event.panel];button.className='panel-link';
      button.onclick=safeAction(async()=>{
        if(!row.isConnected||s.p?.id!==project||host.dataset.job!==job.id)return;
        return openStudioPanel(event.panel);
      });
      row.append(button);
    }
    row.eventKey=JSON.stringify([event.at,event.message,event.panel]);added.append(row);
  }
  log.append(added);log.events=events;restoreLogPosition(log,position);log.onscroll?.();
}
function inspector(c){
  if(!c)return '<p class="help">选择片段可修剪、锁定或调整声音。拖动时间线上的片段可移动起点。</p>';
  const fps=frameRate(),asset=s.p.assets.find(a=>a.id===c.assetId),timed=asset&&asset.kind!=='image';
  const ref=asset?.source?.kind==='sequence'&&c.track==='video'?asset.source:null;
  const origin=ref&&s.projects.find(project=>project.id===ref.projectId&&project.id!==s.p.id);
  const canSwitchAudioTrack=['narration','music'].includes(c.track)&&!c.soundBinding&&!c.speechGroup;
  const choices=lanesOf(s.p).filter(l=>l.role===c.track||canSwitchAudioTrack&&['music','narration'].includes(l.role));
  const video=c.track==='video',text=!c.motion&&!c.adjustment&&['caption','graphic'].includes(c.track),sound=asset?.hasAudio;
  const modes=[['time','基础'],...(video?[['picture','画面'],['color','调色']]:c.adjustment?[['color','调色']]:[]),...(sound?[['audio','声音']]:[]),...(text?[['text','样式']]:[]),
    ...(video||text&&!(c.track==='caption'&&s.p.settings?.captionDisplay==='sidecar')?[['motion','动画']]:[])];
  const active=modes.some(([key])=>editorView?.propertyPages?.[c.track]===key)?editorView.propertyPages[c.track]:'time';
  const section=(key,content)=>content?`<div data-property-section="${key}" ${active===key?'':'hidden'}>${content}</div>`:'';
  const shortcut=(type,label,title,svg)=>`<button type="button" title="${title}" class="clip-${type}">${icon(svg)}${label}</button>`;
  return `<section class="card inspector" data-property-role="${c.track}"><div class="hrow space"><h3 title="${esc(clipTitle(c))}">${icon(({video:'picture',narration:'sound',music:'music',caption:'caption',graphic:'fx'})[c.track])}${esc(clipTitle(c))}</h3>${btn('lock',c.locked?'解锁片段':'锁定片段','',c.id)}</div>
  ${modes.length>1?`<nav class="property-tabs" aria-label="片段属性分类">${modes.map(([k,v])=>`<button type="button" data-property-mode="${k}" aria-pressed="${k===active}">${v}</button>`).join('')}</nav>`:''}
  ${c.track==='graphic'&&text&&!isLocked(s.p,c)?`<div class="clip-launch graphic-edit">${shortcut('graphics','画面上编辑','拖拽图文、轮廓与关键帧','fx')}</div>`:''}
  ${c.adjustment?`<div class="clip-launch">${shortcut('grade','调色台','色轮、分色和曲线','grade')+shortcut('mask','局部蒙版','指定调节区域','layers')+(c.mask?shortcut('envelope','关键帧','蒙版位置关键帧','keyframes'):'')}</div>
    <p class="help">对时间范围内的合成画面生效，保留上方字幕和图文原色。用蒙版限制作用区域。</p>`:''}
  ${(video||sound)&&!c.soundBinding?`<div class="clip-launch">
    ${shortcut('envelope','关键帧',video?'画面与声音关键帧':'音量关键帧','keyframes')}
    ${video?shortcut('mask','蒙版','蒙版与钢笔','layers')+shortcut('grade','调色台','调色与示波器','grade'):''}</div>`:''}
  ${section('time',`
  ${ref?`<div class="sequence-inspect">
    <small>${icon('layers')} 子序列 · v${esc(ref.revision)}${origin&&origin.revision!==ref.revision?'　源工程 v'+esc(origin.revision):''}</small>
    ${origin?`<div class="actions">${btn('open-project','打开源工程','',ref.projectId)}${!isLocked(s.p,c)?btn('sequence-version','选择版本','',c.id):''}</div>`:
      '<span>源工程未在本机找到，仍可剪辑已合成的区间。</span>'}
  </div>`:''}
  ${c.motion?componentFields(c):text?`<div ${!c.text&&c.geometry?.width?'hidden':''}>${field('文字',area('clip-text',c.text,2))}</div>`:''}
  <div class="three">${[['起点（秒）','at',c.start/fps],['长度（秒）','len',c.duration/fps],['原片入点（秒）','in',(c.sourceIn||0)/fps],[c.timeMap?'改为固定速率（当前为时间曲线）':'速率','speed',c.speed??1],['音量','gain',c.gain??1]].filter((_,i)=>i<2||(i<4?timed:asset?.hasAudio)).map(([label,id,v])=>field(label,input('clip-'+id,Number(v.toFixed(4)),'number','step="any" min="0"'))).join('')}</div>
  ${c.cameraAngles&&video&&!c.timeMap&&(c.speed??1)===1?field('切换机位 · 保留同期声',select('clip-camera',c.cameraAngles.map((a,i)=>[a.id,(i+1)+' · '+assetName(a.id)]),c.assetId)):''}
  ${choices.length>1&&!c.soundBinding?field(canSwitchAudioTrack?'音频轨道':'所在轨道',select('clip-audio-track',choices.map(l=>[l.id,l.name+(l.locked?' · 已锁定':'')]),laneOf(c))):''}
  ${['music','narration'].includes(c.track)&&!c.soundBinding&&asset?.hasAudio?`<div class="actions clip-special"><button type="button" class="clip-speed-graph">变速曲线与试听</button></div>`:''}
  ${c.track==='video'&&asset?.kind==='video'?`<div class="actions clip-special"><button type="button" class="clip-speed-graph">变速曲线</button>${btn('freeze','定格…','',c.id)}${btn('reverse','片段倒放','',c.id)}${asset.hasAudio?btn('detach','分离音频','',c.id):''}</div>`:''}
  <div class="actions">${!c.motion?btn('split-clip','在播放头处分割','',c.id):''}${c.assetId?btn('clip-source','查看原片区间','',c.id):''}${btn('remove',groupOf(s.p,c.id)&&groupOf(s.p,c.id).id!==editorView?.isolated?'移除整组':'移除片段','',c.id)}${c.motion?btn('save-preview-cue','保存并预览落点','',c.id):''}</div>`)}
  ${section('picture',video?`<div class="plane-entry">
    <button type="button" class="clip-canvas">${icon('picture')}构图与分屏</button>
    <button type="button" data-plane="perspective">透视校正</button>
    <button type="button" data-plane="chroma">吸管抠色</button>
    ${asset?.kind==='video'?'<button type="button" data-plane="follow">跟随主体</button>'+btn('process-motion','防抖与补帧…','',c.id):''}
    </div>`+adjustmentPanel(c,asset,'picture')+viewportFields(c)+framingFields(c):'')}
  ${section('color',video||c.adjustment?`<div class="lut-pick"><span>3D 查找表</span><label class="import-pick">${icon('plus')} 导入 LUT<input type="file" id="lut-import" accept=".cube"></label></div>${adjustmentPanel(c,asset,'color').replace('<details ','<details open ')}`:'')}
  ${section('audio',sound?'<div class="clip-sound-tools">'+btn('clip-mute',c.muted?'恢复原声':'静音片段','',c.id)+(!c.soundBinding&&!c.muted&&c.enabled!==false&&!c.hidden&&(c.gain??1)>0?shortcut('rhythm','停顿与节拍','在本机查找停顿、试听接缝或为音乐打点','sound'):'')+'</div>'+adjustmentPanel(c,asset,'audio').replace('<details>','<details open>'):'')}
  ${section('text',text?`${adjustmentPanel(c,asset,'text')}
  ${c.shape==='polygon'?`<details><summary>轮廓顶点数据</summary>${field('图层内 x、y，范围 0–1',area('clip-points',JSON.stringify(c.geometry.points),3))}</details>`:''}
  ${text?`<details><summary>图层位置与关键帧</summary><div class="three">${field('水平位置 0–1',input('clip-x',c.geometry?.x??.5,'number','step=".01"'))}${field('垂直位置 0–1',input('clip-y',c.geometry?.y??(c.track==='caption'?.86:.28),'number','step=".01"'))}${field('字号（像素）',input('clip-font',c.style?.fontSize||48,'number','min="1"'))}</div>${field('关键帧（帧、位置、缩放、透明度及顺时针角度 rotation）',area('clip-keys',JSON.stringify(c.keyframes||[]),2))}</details>`:''}`:'')}
  ${section('motion',`<div id="clip-automation"></div>
  ${c.track==='video'?`<div class="form-grid">${field('替换画面素材',select('replace-asset',s.p.assets.filter(a=>['image','video'].includes(a.kind)).map(a=>[a.id,a.name]),c.assetId))}${c.cutPair?shortcut('paired','修改双镜头转场','调整长度、试播或还原硬切','fx'):`${field('入场方式',select('clip-transition',[['fade','叠化'],['wipe-right','向右擦除'],['wipe-left','向左擦除'],['wipe-up','向上擦除'],['wipe-down','向下擦除'],['iris','圆形展开'],['curtain','中间开幕'],['whip-pan','热点 · 甩镜'],['organic-dissolve','热点 · 纹理溶解']],['wipe-right','wipe-left','wipe-up','wipe-down','iris','curtain','whip-pan','organic-dissolve'].includes(c.transition?.type)?c.transition.type:'fade'))}${field('转场时长（帧）',input('clip-fade',c.transition?.duration||0,'number','min="0"'))}`}</div>${shakeInspector(c)}`:''}`)}
  <div class="clip-apply">${presetType(c)?`<button type="button" class="open-presets" title="新建或应用本工程预设">预设</button>`:''}${btn('save-clip','保存片段','primary',c.id)}</div></section>`;
}
const timelineRequests=new Set();
async function commitTimeline(p,operation){
  if(timelineRequests.has(p.id))throw Error('上一项时间线修改正在保存。');
  timelineRequests.add(p.id);try{return await operation();}finally{timelineRequests.delete(p.id);}
}
async function edit(commands,baseRevision=s.p.revision,accepted){
  const previous=s.p,result=await commitTimeline(previous,()=>projectApi(previous.id,'/edits',{baseRevision,commands}));
  accepted?.();
  if(!currentResult(result))return;
  const changed=commands.find(cmd=>cmd.op!=='lock');
  if(changed)s.lastEdit={projectId:previous.id,clipId:changed.id||changed.clip?.id,previous:previous.revision,revision:result.revision};
  if(s.tab==='edit'&&timeline&&commands.every(cmd=>['marker','marker-remove','lane-update','lane-move','lane-remove','lane-add','master','group-update','group','ungroup'].includes(cmd.op))){
    updateEditingProject(result);return;
  }
  s.p=result;draw();
}
let selectionWrite=Promise.resolve();
async function pickClip(id,seek=true){
  const projectId=s.p.id,c=s.p.timeline.clips.find(c=>c.id===id);if(!c&&id!==null)return;
  clearTrial();drafts.capture();s.clip=id;
  if(id&&editorView?.targetMode==='clip')editorView.targetMode=null;
  updateTarget();
  timeline?.choose(id);
  if(el('inspect')){
    if(c)showPane(editorView,'properties');
    if(el('inspect').dataset.id!==(id||'')){
      advanced?.dispose();advanced=null;el('inspect').dataset.id=id||'';el('inspect').innerHTML=inspector(c);
      el('inspect').scrollTop=0;mountAdvanced(s.p,c);mounted(el('inspect'));
    }
  }
  if(el('clip-picker'))el('clip-picker').value=id||'';
  if(seek&&c)transport?.seek(c.start);
  if(el('inspect'))bindEffects();
  const write=selectionWrite.then(()=>{
    if(s.p?.id===projectId&&s.clip===id)return api('/api/projects/'+urlPart(projectId)+'/select',c?{clipId:id,fromFrame:c.start,toFrame:c.start+c.duration}:{});
  });
  selectionWrite=write.catch(()=>{});await write;
}
document.addEventListener('input',e=>{
  if(e.target.closest('#guide-dialog'))return;
  if(e.target.closest('.fader'))refreshAdjustments();
  if(e.target.id.startsWith('fx-'))safeAction(previewChanges)();
  if(['motion-rect-width','motion-rect-height','motion-lock-aspect'].includes(e.target.id)&&el('motion-lock-aspect')?.checked){
    const spec=componentById(s.p.timeline.clips.find(c=>c.id===s.clip)?.motion?.componentId);
    const axis=e.target.id==='motion-rect-height'?'height':'width',other=axis==='width'?'height':'width';
    const geometry=readRect('motion-rect');
    if(spec&&geometry[axis]>0&&geometry[axis]<=2){
      const box=motionGeometry(spec,contentStage(s.p.profile,s.p.style),{geometry},axis);
      el('motion-rect-'+other).value=box[other];
    }
  }
  if(e.target.dataset.cue!==undefined){
    s.cueFocus={id:s.clip,index:e.target.dataset.cue};
    el('cue-read-'+e.target.dataset.cue).value=e.target.value+' 帧';
  }
});
document.addEventListener('change',e=>{
  if(e.target.closest('#guide-dialog'))return;
  const id=e.target.id;
  if(id==='placement')editorView.placement=e.target.value;
  if(id==='clip-picker'&&e.target.value)safeAction(pickClip)(e.target.value);
  if(id==='voice-reference'&&el('reference-text')&&el('consent')){
    const node=e.target,previous=node.dataset.activeRef||'',current=node.value;
    if(previous!==current){
      const key=ref=>JSON.stringify([s.p.id,ref]);
      if(previous)voiceDrafts.set(key(previous),{text:val('reference-text'),consent:el('consent').checked});
      const known=voiceDrafts.get(key(current))||(current&&current===s.p.settings.voiceReferenceAssetId
        ?{text:s.p.settings.voiceReferenceText,consent:s.p.settings.voiceConsent}:{text:previous?'':val('reference-text'),consent:false});
      el('reference-text').value=known.text||'';el('consent').checked=known.consent===true;node.dataset.activeRef=current;
    }
  }
  if(['voice-mode','voice-reference','narration'].includes(id)&&el('voice-selection')&&val('voice-selection')!=='preview')el('voice-selection').value='user';
  if(['music-mode','bgm'].includes(id)&&el('music-selection'))el('music-selection').value='user';
  if(id==='voice-selection'&&e.target.value==='style'&&s.p?.mode!=='interview'&&Number(s.p?.style?.version)===8&&el('voice-mode'))el('voice-mode').value='preset';
  if(id==='music-selection'&&e.target.value==='style'&&el('music-mode'))el('music-mode').value='library';
  sync();
});
async function startJob(kind,engine,extra={}){
  const p=s.p,active=activeJob(s.jobs),typed=val('instruction').trim();
  const message=active?typed:typed||p.brief;
  const directing=['revise','produce'].includes(kind)&&engine==='codex';
  const selection=directing?updateTarget():undefined;
  if(directing&&selection===null)throw Error('原选区已改变，请重新选择改稿位置。');
  const accepted=directing&&typed?drafts.submitted(formScope('direction')):null;
  if(active&&['revise','produce'].includes(kind)){
    if(!typed)throw Error('输入这次新的剪辑要求。');
    if(active.status==='pausing')throw Error('正在保存暂停进度。');
    const result=await api('/api/jobs/'+active.id+'/direction',{engine,message,selection,baseRevision:p.revision});
    accepted?.();
    const jobs=await projectApi(p.id,'/jobs').catch(()=>[result,...s.jobs.filter(j=>j.id!==active.id&&j.id!==result.id)]);
    if(projectPage(p)){s.jobs=jobs;draw();notice('已保存新的制作方向');}return;
  }
  const intent={kind,engine,message,...(selection&&{selection}),...extra};
  const j=await postIntent('/api/projects/'+p.id+'/jobs',{...intent,baseRevision:p.revision},intent);
  accepted?.();
  if(projectPage(p)){s.jobs=[j,...s.jobs.filter(job=>job.id!==j.id)];draw();notice('已加入制作队列');}
}
function factList(p){
  const facts=p.facts||[];
  if(!facts.length)return '';
  const entries=facts.map((f,i)=>{
    const asset=p.assets.find(a=>a.id===f.assetId);
    const context=f.visualRole==='illustration'?'配图':'来源画面';
    const position=Number.isFinite(f.start)?clock(f.start/p.profile.fps)+' · ':'';
    const controls=btn('fact-source','打开出处','',i)+(asset?btn('fact-shot','查看原素材','',i):'');
    return `<div class="entry"><div><strong>${esc(f.text)}</strong><small>${position}${context} · ${esc(asset?.name||'')}</small>${f.sourceExcerpt?'<p>'+esc(f.sourceExcerpt)+'</p>':''}<small class="wrap">${esc(f.url)}</small></div><div class="hrow">${controls}</div></div>`;
  });
  return '<section class="card"><h2>事实与出处</h2>'+entries.join('')+'</section>';
}
function previewOriginal(asset,{fromFrame=0,toFrame}={}){
  const source=aid(asset.id);
  if(asset.kind==='image')return modal(asset.name,`<img class="wide-video" src="${source}" alt="${esc(asset.name)}">`);
  const type=asset.kind==='audio'?'audio':'video';
  const range=Number.isFinite(toFrame)&&toFrame>fromFrame, fps=frameRate();
  const bounds=range?`<p class="help" id="source-range" data-from="${fromFrame}" data-to="${toFrame}">原片区间 ${(fromFrame/fps).toFixed(2)} 至 ${(toFrame/fps).toFixed(2)} 秒</p>`:'';
  const markup=`<${type} id="source-preview" class="wide-video" controls playsinline src="${source}"></${type}>`;
  const mark=asset.kind==='video'?field('当前帧发生了什么',input('event-label'))+btn('mark-action','将当前帧标为动作落点','',asset.id):'';
  const max=Math.max(1,Math.ceil(asset.duration*fps-1e-8));
  const picks=`<fieldset class="source-cut"><legend>原片区间 · ${rateLabel(fps)} fps</legend>
    ${field('入点（帧）',input('source-in',Math.floor(fromFrame),'number','min="0" max="'+(max-1)+'"'))}
    ${field('出点（不含此帧）',input('source-out',Math.min(max,Math.ceil(toFrame??max)),'number','min="1" max="'+max+'"'))}
    ${btn('src-in','取当前入点')}${btn('src-out','取当前出点')}${btn('src-play','试听区间')}
    ${btn('src-add',s.tab==='edit'?'放到播放头':'追加到轨尾','primary',asset.id)}
  </fieldset>`;
  modal(asset.name,markup+bounds+picks+mark);
  const player=el('source-preview');
  const origin=sourceTimestamp(asset,0);
  player.dataset.origin=origin;
  const first=origin+Math.max(0,fromFrame/fps);
  // Set the pending start as soon as the element exists. On WebKit the
  // readyState can cross HAVE_METADATA ahead of the corresponding event.
  if(first&&player.readyState===0)player.currentTime=first;
  const start=()=>{
    if(el('source-preview')!==player)return;
    if(Math.abs(player.currentTime-first)>.0001)player.currentTime=first;
    player.play().catch(()=>{});
  };
  if(player.readyState>=1)start();else player.addEventListener('loadedmetadata',start,{once:true});
  player.addEventListener('timeupdate',()=>{
    const end=Number(val('source-out'));
    if(el('source-preview')===player&&end>0&&player.currentTime>=origin+end/fps)player.pause();
  });
}
function showSources(rows){
  const target=el('source-choices');if(!target)return;
  target.innerHTML=rows.map(r=>'<div class="entry"><div>'+check('pick-'+r.key,r.title,false)+'<small>'+esc([({video:'视频',audio:'音频',image:'图片'})[r.kind],r.provider,r.credit!==r.provider&&r.credit,r.date,r.license].filter(Boolean).join(' · '))+'</small>'+(r.hasWindow?field('原片入点（秒）',input('in-'+r.key,'0','number'))+field('原片出点（秒）',input('out-'+r.key,'10','number')):'')+'</div></div>').join('')+(rows.length?btn('pick-assets','导入选中素材'):'没找到可导入的媒体。可换用英文词、发布者网页或媒体直链。');
  mounted(target);
}
function drawAssets(){
 const p=s.p;const utterances=Object.entries(p.transcript||{}).flatMap(([assetId,arr])=>Array.isArray(arr)?arr.map(u=>({...u,assetId})):[]);
 const local=`<label class="file-well">${icon('plus')}添加本地素材${fileInput('asset-upload')}</label>`;
 const sources=p.settings.sourceScope==='project'?'<p class="help">本工程只用已有素材。可在工程设置中切换来源。</p>':`<details class="source-picker" open><summary>按来源导入</summary>
   ${field('关键词、公开网页或媒体直链',input('asset-query','','text','placeholder="例如 机器人 或 https://…"'))+field('查找类型',select('asset-query-kind',[['any','视频与图片'],['video','视频'],['image','图片'],['audio','音频']],'any'))+btn('search-assets','查找候选')+'<div id="source-choices"></div>'}
   ${field('媒体文件直链',input('asset-url','','url','placeholder="https://…"'))}
   ${field('来源与授权说明（可选）',input('asset-rights'))}${btn('add-url','导入工程')}</details>`;
 el('view').innerHTML=`<section class="page media-page">${pageHeading('素材与原句','预览和导入原片，按转录内容选择要保留的原声。','assets')}
   ${assetPage(p,utterances,{local,sources},s.projects.some(k=>k.id!==p.id))}${factList(p)}</section>`;
 s.utterances=utterances;
 const root=document.querySelector('.media-page'),owner=new AbortController();
 unbindMedia=()=>owner.abort();
 bindAssetPage({root,p,rows:utterances,sync,
   reuse:()=>reuseMedia({p,projects:s.projects,request:projectApi,signal:owner.signal,
     apply:project=>{if(root.isConnected&&storeResult(project))notice('已复制 '+(project.assets.length-p.assets.length)+' 份素材。');}}),
   join:async({ops,start})=>{
     const result=await commitTimeline(p,()=>projectApi(p.id,'/edits',{baseRevision:p.revision,commands:ops}));
     if(!root.isConnected||!currentResult(result))return;
     if(editorProject===p.id&&editorView)editorView.frame=start;
     s.p=result;s.clip=ops.find(c=>c.op==='add')?.clip.id;s.tab='edit';draw();notice('已按选择顺序组接原句。');
   }});
 if(p.settings.sourceScope!=='project'&&resultChoices.has(p.id))showSources(resultChoices.get(p.id).rows);
}
async function loadStyle(selector=styleSelection.get(s.p.id)||s.p.style){
 drafts.capture();const request=++styleEpoch,selected=s.p.id,available=styleOptions();
 if(!available.length){el('view').innerHTML='<section class="page">'+pageHeading('风格库','本机风格包尚未载入。','style')+'</section>';return;}
 const fallback=available.find(row=>!row[2]);
 if(!fallback){el('view').innerHTML='<section class="page">'+pageHeading('风格库','两套风格资源都需要恢复。','style')+'</section>';return;}
 const requested=available.some(([key])=>key===selector?.id+'@'+selector?.version)?selector:styleSelector(fallback[0]);
 let st;
 try{st=await api('/api/styles/'+urlPart(requested.id)+'/'+urlPart(requested.version));}
 catch(error){
   if(request!==styleEpoch||s.p?.id!==selected||s.tab!=='style')return;
   el('view').innerHTML='<section class="page">'+pageHeading('风格库','可在本机资源恢复后继续使用所选风格。','style')+field('浏览风格',select('browse-style',available,requested.id+'@'+requested.version))+'<p role="status">'+esc(error.message)+'</p></section>';return;
 }
 if(request!==styleEpoch||s.p?.id!==selected||s.tab!=='style')return;
 styleSelection.set(selected,{id:st.id,version:st.version});s.style=st;const ref=(st.references||[]).filter(r=>r.available!==false&&r.locator&&r.sha256);
 const body=styleDesk({p:s.p,st,styles:s.styles,available,refs:ref,selected:s.clip,frame:editorProject===s.p.id?playhead():0,clock,field,select,input,check,btn});
 unbindStyles?.();
 el('view').innerHTML=`<section class="page style-page">${pageHeading('风格库','浏览参考片，按动作帧试排文字。应用前不会改动时间线。','style')}<div class="kit-style-bar">${btn('personal-style','风格偏好')}<span>${s.p.creativeProfile?'本片固定 · '+esc(s.p.creativeProfile.name)+' v'+s.p.creativeProfile.version:'只在确认后沿用到后续创作'}</span></div>${body}</section>`;
 mounted();const owner=new AbortController(),dispose=mountStyles({p:s.p,st,timecode,sync});
 unbindStyles=()=>{owner.abort();dispose?.();};s.styleSignal=owner.signal;

}
function pictureEvidence(qa){
 const visual=qa.evidence?.visual,coverage=visual?.motionCoverage;
 if(!coverage?.totalFrames)return '';
 const seconds=n=>((n||0)/(qa.frameRate||frameRate())).toFixed(1)+' 秒';
 const videoFrames=coverage.videoFrames??(visual.sourceWindows||[]).filter(w=>w.kind==='video').reduce((n,w)=>n+w.toFrame-w.fromFrame+1,0);
 const rows=['画面总长 '+seconds(coverage.totalFrames),'源录像 '+seconds(videoFrames),'照片底图 '+seconds(coverage.stillFrames)];
 const measured=videoFrames?'按最长 4 秒分段抽帧，源片和成片均检出局部变化的区间约 '+seconds(coverage.changingFrames)+'。':'';
 if(coverage.unverifiedFrames)rows.push('未核实 '+seconds(coverage.unverifiedFrames));
 const diagram=visual.explanatoryAnimation;
 const explained=diagram?.diagramFrames?'已核实图解 '+seconds(diagram.diagramFrames)+'，其中关键帧动作 '+seconds(diagram.actionFrames)+'。':'';
 const policy={met:'运动画面承担了主要讲解。',partial:'已用部分运动镜头，风格要求的运动画面占比仍有差距。',unmet:'所选风格要求用运动画面讲解，此版没有核实到相应镜头。',unverified:'运动镜头的作用仍待核实。','photo-adaptation':'按本期要求以照片讲解。'};
 return '<div class="entry"><div><strong>实际画面构成</strong><p>'+esc(rows.join(' · '))+'</p><small>'+esc(measured+explained+(policy[visual.styleExecution?.motionStatus]||''))+'</small></div></div>';
}
function independentEvidence(qa){
 const r=qa.evidence?.independentReview;
 if(!r)return '';
 const reason={'budget-disabled':'本工程关闭了独立终审','frames-disabled':'本工程没有授权分享帧','auto-review-disabled':'自动回看已关闭',superseded:'工程已有较新编辑','permission-changed':'工程分享授权已改变','candidate-integrity':'候选文件指纹与回执不符','reference-changed':'基准片版本已经改变','reference-unavailable':'基准片当前不可读取','source-changed':'原片已改变','time-budget-exhausted':'已到本轮时间上限','ambiguous-turn-receipt':'上次终审的回执尚不能确认','receipt-mismatch':'回执不属于当前候选'};
 const state={completed:'已完成',skipped:'已跳过',unavailable:'待复核'};
 return '<div class="entry"><div><strong>独立终审 · '+esc(state[r.status]||r.status)+'</strong><p>'+esc(reason[r.reason]||r.reason||'')+'</p>'+((r.comparisons||[]).map(c=>'<small>'+esc([Number.isFinite(c.fromFrame)?clock(c.fromFrame/(qa.frameRate||frameRate())):'',c.observation,c.comparison].filter(Boolean).join(' · '))+'</small>').join(' '))+'</div></div>';
}
function parityEvidence(qa){
 const p=qa.evidence?.compositeParity;
 if(!p)return '';
 const matches=p.checks.filter(c=>c.matches===true).length,failed=p.checks.filter(c=>c.matches===false).length;
 return '<p>预览与导出抽检 · v'+p.revision+' · '+matches+' / '+p.requested+' 处在像素容差内'+(failed?' · '+failed+' 处需复核':'')+(p.requested>matches+failed?' · 部分帧未能读取':'')+'</p>';
}
function issuePlayback(q,job,index,rate){
 const key=job+'|'+index;
 if(q.locations?.length)return q.locations.map(({frame},i)=>btn('review-issue','播放 '+(frame/rate).toFixed(2)+' 秒','',key+'|'+i)).join(' ');
 return '<small>'+clock((q.fromFrame||0)/rate)+'</small> '+btn('review-issue','播放该段','',key);
}
function drawDeliver(){
 const p=s.p,ready=s.jobs.filter(j=>j.files?.includes('video')),head=p.profile;
 const clips=activeClips(p).filter(c=>c.track==='video'&&!c.hidden&&c.enabled!==false).sort((a,b)=>a.start-b.start);
 const strip=clips.filter((_,i)=>i===0||Math.floor((i-1)*5/clips.length)!==Math.floor(i*5/clips.length)).slice(0,5);
 const images=strip.map(c=>`<img src="${aid(c.assetId)}/thumb?ms=${Math.max(0,Math.round(sourceAt(c,Math.floor(c.duration*.35))*1000/head.fps))}" alt="">`).join('');
 const cards=ready.map((j,i)=>{const qa=j.qa||{};return `<section data-delivery="${i}" class="card" ${i?'hidden':''}><div class="hrow space"><h2>${esc(cutLabel(j))} · v${j.revision}</h2><span class="pill ${qa.status==='repair'?'bad':qa.status==='unverified'?'warn':''}">${esc(qa.label||'验收中')}</span></div>
 <video class="wide-video" data-review="${esc(j.id)}" controls preload="${i?'none':'metadata'}" src="/api/jobs/${j.id}/file/video"></video>${parityEvidence(qa)}${pictureEvidence(qa)}${independentEvidence(qa)}
 <div class="actions">${(j.files||[]).filter(k=>['video','subtitle','project','cover34','cover43','copy','credits','review'].includes(k)).map(k=>btn('reveal',({video:'MP4',subtitle:'SRT',project:'可编辑工程',cover34:'3:4 封面',cover43:'4:3 封面',copy:'发布文案',credits:'素材与事实来源',review:'验收记录'})[k],'',j.id+'|'+k)).join('')}</div>
 ${(qa.issues||[]).map((q,i)=>`<div class="feedback"><strong>${esc(q.message||q.reason)}</strong> ${issuePlayback(q,j.id,i,qa.frameRate||frameRate())} ${btn('fix-issue','按意见修改','',j.id+'|'+i)}<br><small>${esc(q.fix||'')}</small></div>`).join('')}<p class="help">${esc((qa.limitations||[]).join('　'))}</p></section>`;}).join('');
 const picker=ready.length>1?select('choose-delivery',ready.map((j,i)=>[i,cutLabel(j)+' · v'+j.revision+' · '+(j.qa?.label||'验收中')]),0,'查看交付版本'):'';
 const empty=`<section class="card delivery-blank">
    <div class="delivery-strip" aria-hidden="true">${images||icon('deliver')}</div>
    <h2>还没有送审或交付的版本</h2>
    <p>${endFrame(p)?'用上方「导出成片」生成可回看的版本。':'先放入画面、声音或字幕。'}</p>
    ${btn('tab','返回剪辑台','','edit')}</section>`;
 el('view').innerHTML=`<section class="page delivery-page">${pageHeading('交付记录','回看成片和审片意见，或在访达中查看导出的文件。','deliver')}
   <div class="delivery-layout"><div class="delivery-review"><div class="hrow space">
    <h2>成片与审片 <small>${ready.length}</small></h2>${picker}</div>
    ${cards||empty}</div>
   <section class="card manual-tasks">
    <div class="hrow space"><h2>手动导出</h2><button type="button" class="export-menu">${icon('deliver')} 自定义导出</button></div>
    <div class="delivery-spec"><b>${head.width} × ${head.height}</b><span>${rateLabel(head.fps)} fps</span>
    <time>${timecode(endFrame(p),head.fps)}</time><span>v${p.revision}</span></div>
    <p class="help">可按区间或标记批量输出。手动导出不经过独立终审。</p>
    <div class="export-jobs" data-project="${esc(p.id)}"></div><p role="alert" hidden></p></section></div></section>`;
 if(picker)el('choose-delivery').onchange=e=>{
   for(const node of document.querySelectorAll('[data-delivery]')){
     node.hidden=node.dataset.delivery!==e.target.value;
     if(node.hidden)node.querySelector('video')?.pause();
   }
 };
}
function drawSettings(){
  const host=el('view');
  host.innerHTML=settingsDesk(s.p,s.voices,{btn,select,check,field,input,area,pageHeading,videoRate});
  bindSettings(s.p,host.querySelector('.settings-page'));
}
async function openLegacy(){
 const doc=s.p?.id,ui=viewEpoch,nonce=dialogEpoch;const list=await api('/api/legacy');if(!sameView(doc,ui)||nonce!==dialogEpoch)return;s.legacy=list;
 modal('历史素材与成片',list.length?list.map(p=>`<h3>${esc(p.title)}</h3>${p.editor?btn('legacy-editor','打开原编辑工程','',p.id):''}${p.media.map(a=>`<div class="entry"><div><strong>${esc(a.name)}</strong><small>${esc(a.role)} ${esc(a.status||'')}</small></div>${btn('migrate',s.p?'导入当前工程':'建工程并导入','',p.id+'|'+a.id)}</div>`).join('')}`).join(''):'<p>尚未发现旧工作台的登记记录。</p>');
}
async function environment(){
 modal('本机与账号','<p>正在检查本机组件…</p>');
 const nonce=dialogEpoch;const [v,account]=await Promise.all([api('/api/status'),api('/api/account').catch(e=>({reason:e.message}))]);s.system=v;if(nonce!==dialogEpoch||!el('dialog').open)return;
 const capability=name=>{const a={...v.media,...v.audio};const b=a[name];if(typeof b==='object')return b?.available===false?'待准备':b?'可用':'待准备';return b?'可用':'待准备';};
 modal('本机与账号',`<div class="entry"><div><strong>Codex</strong><small>${account.connected?'已连接':esc(account.message||account.reason||'尚未登录')}</small></div>${btn('login','连接账号')}</div>
 ${[['render','本地渲染','melt'],['speech','语音转录','transcription'],['clone','中文音色克隆','clone'],['preset','Qwen 本地预置男声 Dylan','preset']].map(([key,label,cap])=>`<div class="entry"><div><strong>${label}</strong><small>${capability(cap)}</small></div>${btn('install',key==='preset'?'准备本地预置男声':'准备组件','',key)}</div>`).join('')}
 ${v.install?'<p class="help">'+esc(v.install.state+' · '+v.install.message)+'</p>':''}
 <h3>云配乐账号</h3>${field('ElevenLabs API 密钥（仅在本次打开期间使用）',input('cloud-key','','password','autocomplete="off"'))}${btn('cloud-key','保存本次连接')}${v.cloudMusic?btn('cloud-disconnect','断开本次连接'):''} <span class="help">${v.cloudMusic?'已连接':''}</span>`);
}
async function showDraft(project,fromFrame,focusFrame){
  const epoch=viewEpoch,nonce=dialogEpoch;notice('正在合成此处的工程草稿');
  const draft=await api('/api/projects/'+project.id+'/draft',{fromFrame});
  if(!sameView(project.id,epoch)||dialogEpoch!==nonce||draft.revision!==s.p.revision)return;
  const fps=project.profile.fps;
  modal('当前草稿 · v'+draft.revision+' · '+clock(draft.fromFrame/fps)+'–'+clock(draft.toFrame/fps),
    '<video class="wide-video" autoplay controls playsinline src="'+esc(draft.url)+'"></video>');
  if(Number.isInteger(focusFrame)){
    const player=el('dialog-body').querySelector('video');
    player.addEventListener('loadedmetadata',()=>{player.currentTime=Math.max(0,(focusFrame-draft.fromFrame)/fps-.5);},{once:true});
  }
}
function processMotion(p,clip){
  return new Promise(resolve=>{
    const content=`<label>处理方式<select name="effect">
      <option value="stabilize">画面防抖</option><option value="flow">运动估计补帧</option>
      <option value="blend">相邻帧混合</option></select></label>
      <label>平滑半径（帧）<input type="number" name="smoothing" value="15" step="1" min="1" max="100" required></label>
      <small class="help" role="status"></small>
      <small class="help">按当前片段的 ${clip.duration} 帧和速度曲线生成工程副本，保留同期声。完成后可撤销回原片。</small>`;
    const d=sheet({title:'防抖与补帧',content,confirm:'生成并替换',init:f=>{
      const radius=f.elements.smoothing;
      const describe=()=>{
        const kind=f.elements.effect.value;
        radius.disabled=kind!=='stabilize';radius.parentElement.hidden=radius.disabled;
        f.querySelector('[role=status]').textContent={
          stabilize:'先分析运动，再平滑抖动，边缘会自动裁切。平滑半径越大，保留的快速运镜越少。',
          flow:'适合已经减速或帧率低于 '+rateLabel(p.profile.fps)+' fps 的镜头。计算较慢，快速遮挡可能出现重影或形变。',
          blend:'通过叠合相邻帧平滑慢动作。速度较快，运动边缘可能出现重影。'
        }[kind];
      };
      f.oninput=describe;describe();
    },submit:f=>resolve({kind:f.elements.effect.value,smoothing:f.elements.smoothing.valueAsNumber})});
    d.addEventListener('close',()=>resolve(null),{once:true});
  });
}
function holdFrame(p,clip,frame){
  return new Promise(resolve=>{
    const fps=p.profile.fps,max=fps*86400-frame;
    const content=`<label>放入方式<select name="placement"><option value="overlay">叠加 · 原声继续</option>
      <option value="insert">插入 · 仅当前轨道</option><option value="insertAll">插入 · 所有联动轨道</option></select></label>
      <label>停留帧数<input type="number" name="lengthFrames" min="1" step="1" max="${max}" required
       value="${Math.min(Math.round(2*fps),clip.start+clip.duration-frame)}"></label>
      <small class="help" role="status"></small>`;
    const d=sheet({title:'定格画面',content,confirm:'放入时间线',init:f=>{
      const change=()=>{
        const value=f.elements.lengthFrames.valueAsNumber,at=f.elements.placement.value;
        f.querySelector('.help').textContent=Number.isInteger(value)&&value>0?
          (value/fps).toFixed(3)+' 秒 · '+(at==='overlay'?'覆盖同轨下方画面，不移动后续片段。':at==='insert'?
            '当前轨从这一帧起后移。其他轨道保持原位。':'所有开启联动的轨道从这一帧起后移，空出的声音区间静音。'):'请输入正整数帧数。';
      };f.oninput=change;change();
    },submit:f=>{resolve({length:f.elements.lengthFrames.valueAsNumber,placement:f.elements.placement.value});}});
    d.addEventListener('close',()=>resolve(null),{once:true});
  });
}
function openStudioPanel(panel){
  // These are local UI shortcuts only. No model-controlled action dispatch.
  if(panel==='record')return timeline?.command('voice');
  if(panel==='relink')return timeline?.command('library',{reload});
  if(panel==='versions')return browseVersions(s.p.id);
  if(panel==='sequence')return findTool('子序列');
  if(panel==='lut'){
    const input=el('lut-import')||document.createElement('input');
    if(!input.isConnected){
      input.type='file';input.accept='.cube';input.hidden=true;input.id='lut-import';
      el('activity').append(input);
    }
    return input.click();
  }
  const tab=({style:'style',delivery:'deliver',local:'assets',reuse:'assets'})[panel]||'settings';
  const pending=runAction('tab',tab);
  const preference=({voice:'voice',music:'score',settings:'review'})[panel];
  if(preference)el('pref-'+preference)?.click();
  const target=({local:'#asset-upload',reuse:'[data-reuse]',voice:'#voice-mode',music:'#music-mode',settings:'#share-frames'})[panel];
  if(!target)return pending;
  const field=document.querySelector(target);
  if(!field)return pending;
  if(panel==='local'||panel==='reuse'){
    if(field.disabled)notice('当前没有可用的其他工程。');
    else field.click();
  }else{
    for(const details of document.querySelectorAll('details'))if(details.contains(field))details.open=true;
    field.scrollIntoView({block:'center'});field.focus({preventScroll:true});
  }
  return pending;
}
async function runAction(act,id){
 const p=s.p,epoch=viewEpoch,nonce=dialogEpoch,styleNonce=styleEpoch,tab=s.tab,stillHere=()=>sameView(p?.id,epoch)&&(tab!=='style'||styleNonce===styleEpoch);
 const proj=(suffix='',body)=>projectApi(p.id,suffix,body);
 const again=()=>projectPage(p)?reload():undefined;
 const go=(pid,tab)=>stillHere()?choose(pid,tab):refreshList();
 const display=(name,html)=>{if(stillHere()&&nonce===dialogEpoch)modal(name,html);};
 switch(act){
 case 'versions':return browseVersions(id);
 case 'sequence-version':{
   const clip=p.timeline.clips.find(c=>c.id===id),src=p.assets.find(a=>a.id===clip?.assetId)?.source;
   if(src?.kind==='sequence'&&!isLocked(p,clip))return browseVersions(src.projectId,true,id);
   return;
 }
 case 'open-project':return choose(id);
 case 'mode':return leaveNewMode(id);
 case 'create':case 'create-run':return create(act==='create-run');
 case 'continue-create':{const entry=pendingCreation.get(p.id);if(!entry)return;await finishCreation(p.id,entry);if(stillHere())await choose(p.id,entry.run?'edit':s.tab);return;}
 case 'drop-file':s.newFiles.splice(Number(id),1);el('new-files').value='';return sync();
 case 'keep-draft':drafts.resolve(el('view'),true);return sync();
 case 'use-current':drafts.resolve(el('view'),false);return draw();
 case 'import-folder':return el('folder-picker').click();
 case 'tab':drafts.capture();viewEpoch++;s.tab=id;draw();return flushRevision();
 case 'direct':return startJob(p.timeline.clips.length?'revise':'produce','codex');
 case 'local':return startJob(p.timeline.clips.length&&val('instruction').trim()?'revise':'produce','local');
 case 'draft':{
   const at=playhead();
   const selected=p.timeline.clips.find(c=>c.id===s.clip);
   return showDraft(p,selected?.start??at);
 }
 case 'save-preview-cue':{
   const index=s.cueFocus?.id===id?s.cueFocus.index:0;
   const focusFrame=Math.round(Number(val('clip-at'))*p.profile.fps)+Number(val('cue-'+index));
   await runAction('save-clip',id);
   if(stillHere()&&s.clip===id)return showDraft(s.p,Math.max(0,focusFrame-Math.round(p.profile.fps)),focusFrame);
   return;
 }
 case 'preview':case 'render':return startJob(act,'local');
 case 'pause':await api('/api/jobs/'+id+'/pause',{});return again();
 case 'replan':return startJob('produce','codex');
 case 'approve-plan':{
   const j=s.jobs.find(job=>job.id===id);
   await api('/api/jobs/'+id+'/resume',{approvedSequenceHash:j.approval.hash});return again();}
 case 'resume':await api('/api/jobs/'+id+'/resume',{confirmRetry:true});return again();
 case 'reverse':case 'freeze':case 'process-motion':{
    const controller=new AbortController(),frame=playhead();
    transport?.pause?.();
    const clip=p.timeline.clips.find(c=>c.id===id);
    const options=act==='freeze'?await holdFrame(p,clip,frame):act==='process-motion'?await processMotion(p,clip):{};
    if(!options||!stillHere())return;
    const box=document.createElement('div');box.className='derive-status';
    const cancel=document.createElement('button');cancel.type='button';cancel.textContent='取消';cancel.onclick=()=>controller.abort();
    const effect=({stabilize:'画面防抖',flow:'运动补帧',blend:'帧混合'})[options.kind];
    box.append(effect?'正在处理'+effect+'…':act==='reverse'?'正在分段倒放画面与原声…':'正在提取定格画面…',cancel);document.body.append(box);
    try{
      const result=await commitTimeline(p,()=>api('/api/projects/'+urlPart(p.id)+'/derive',
        {baseRevision:p.revision,clipId:id,frame,kind:act,...options},{signal:controller.signal}));
      if(!stillHere()||!currentResult(result.project))return;
      s.p=result.project;s.clip=result.clipId;draw();await pickClip(s.clip,false);
      notice(effect?effect+'已完成。已保留原素材，可撤销。':act==='reverse'?'已倒放所选区间，保留原素材。':options.placement==='overlay'?'已叠加定格画面，原声继续。':'已插入定格并移动后续片段。');
    }catch(error){if(controller.signal.aborted){if(stillHere())notice('已取消本次处理。');return;}throw error;}
    finally{box.remove();}
    return;
 }
 case 'detach':{
    const c=p.timeline.clips.find(c=>c.id===id),target=targetLane(p,'narration',editorView.targets?.narration);
    const {plan,selected,ownTrack,muted}=detachPlan(p,c,target);
    await edit(plan);
    if(stillHere()){
      await pickClip(selected,false);
      if(ownTrack)notice(muted?'已分离到独立同期声轨，保留静音。':'目标轨混音设置不同，已分离到独立同期声轨，保留原轨混音。');
    }
    return;
 }
 case 'insert-here':return insertAt(p,id,playhead());
 case 'clip-mute':{const c=p.timeline.clips.find(c=>c.id===id);return edit([{op:'update',id,changes:{muted:!c.muted}}]);}
 case 'lock':{const c=p.timeline.clips.find(c=>c.id===id);return edit([{op:'lock',id,locked:!c.locked}]);}
 case 'remove':{
   const g=groupOf(p,id),individual=!!g&&g.id===editorView?.isolated;
   const ids=new Set(g&&!individual?g.members:[id]);
   const ops=p.timeline.clips.filter(c=>ids.has(c.id)&&!ids.has(c.soundBinding?.ownerId))
     .map(c=>({op:'remove',id:c.id,...individual&&{individual}}));
   return edit(ops,p.revision,()=>{s.clip=null;});
 }
 case 'split-clip':{
  const c=p.timeline.clips.find(c=>c.id===id), at=playhead();
  if(!c||at<=c.start||at>=c.start+c.duration)throw Error('将播放头放在所选片段的两个端点之间。');
  return edit([{op:'split',id,newId:crypto.randomUUID(),atFrame:at}]);}
 case 'add-component':{
   const spec=componentById(val('new-component')),shot=p.timeline.clips.find(c=>c.id===s.clip&&c.track==='video');
   const start=shot?.start??playhead(),duration=shot?.duration??frameRate()*4;
   const props=Object.fromEntries(spec.fields.filter(f=>f.type==='text').map(f=>[f.key,newText[f.key]??p.title]));
   const clip={id:crypto.randomUUID(),track:'graphic',start,duration,geometry:defaultMotionGeometry(spec,contentStage(p.profile,p.style)),
     motion:{componentId:spec.id,version:spec.version,props,cueFrames:motionCues(spec,duration,frameRate())}};
   await edit([{op:'add',clip:routeClip(p,clip)}]);return pickClip(clip.id);
 }
 case 'add-cue':case 'drop-cue':{
   const box=el('cue-0').closest('fieldset'),sliders=box.querySelectorAll('[data-cue]'),i=sliders.length;
   if(act==='drop-cue'){if(i>1){sliders[i-1].closest('label').remove();if(i===2)box.querySelector('[data-act="drop-cue"]').remove();}return;}
   const max=Number(sliders[0].max),at=Math.min(max,Number(sliders[i-1].value)+frameRate());
   if(at<=Number(sliders[i-1].value))throw Error('已经到达片段末帧。');
   const add=box.querySelector('[data-act="add-cue"]');
   add.insertAdjacentHTML('beforebegin',field('切换 '+(i+1)+' <output id="cue-read-'+i+'">'+at+' 帧</output>',input('cue-'+i,at,'range','data-cue="'+i+'" min="0" max="'+max+'" step="1"')));
   if(i===1)add.insertAdjacentHTML('afterend',btn('drop-cue','移除末次切换'));return;
 }
 case 'pair-shots':{
   const c=p.timeline.clips.find(c=>c.id===id),asset=p.assets.find(a=>a.id===val('right-asset'));
   const duration=asset.kind==='image'?c.duration:Math.min(c.duration,Math.floor(asset.duration*frameRate()));
   if(duration<1)throw Error('右侧素材缺少可用帧。');
   const clip={id:crypto.randomUUID(),assetId:asset.id,track:'video',start:c.start,duration,sourceIn:0,gain:0,fit:'cover',viewport:{x:.5,y:0,width:.5,height:1}};
   await edit([{op:'update',id,changes:{fit:'cover',viewport:{x:0,y:0,width:.5,height:1}}},{op:'add',clip}]);return pickClip(clip.id);
 }
 case 'add-shake':{
   const c=p.timeline.clips.find(c=>c.id===id),offsetFrames=Math.max(0,Math.min(c.duration-1,playhead()-c.start));
   const box=el('picture-shakes'),rows=[...box.querySelectorAll('[data-shake]')],index=Math.max(-1,...rows.map(r=>Number(r.dataset.shake)))+1;
   if(rows.length>=16)throw Error('每个镜头最多可放 16 个震屏。');
   box.insertAdjacentHTML('beforeend',shakeRow({offsetFrames,duration:Math.min(c.duration-offsetFrames,Math.max(1,Math.round(frameRate()*7/30)))},index));return;
 }
 case 'remove-shake':{el('picture-shakes').querySelector('[data-shake="'+Number(id)+'"]')?.remove();return;}
 case 'save-clip':{
  const accepted=drafts.submitted(formScope('clip',id)),save=commands=>edit(commands,p.revision,accepted);
  const c=p.timeline.clips.find(c=>c.id===id),f=frameRate();
  const changed=key=>drafts.changed(el(key)),changes=readAdjustments(c,changed),commands=[];
  const move=changed('clip-at'),resize=changed('clip-len');
  const start=Math.round(Number(val('clip-at'))*f),duration=Math.round(Number(val('clip-len'))*f);
  if(changed('clip-audio-track')){
    const next=lanesOf(p).find(l=>l.id===val('clip-audio-track'));
    if(!next||next.locked)throw Error('目标轨道不可用或已锁定。');
    changes.track=next.role;changes.laneId=next.id;
  }
  if(changed('clip-in'))changes.sourceIn=Number((Number(val('clip-in'))*f).toFixed(8));
  if(changed('clip-gain'))changes.gain=Number(val('clip-gain'));
  if(c.motion){
    if(resize)changes.duration=duration;
    if(move)commands.push({op:'move',id,start});
    const spec=componentById(c.motion.componentId),props={...c.motion.props};
    const fields=spec.fields.filter(f=>!['second','third'].includes(f.key)&&changed('motion-'+f.key));
    for(const f of fields){
      const node=el('motion-'+f.key);
      props[f.key]=f.type==='number'?Number(node.value):f.type==='boolean'?node.checked:node.value;
    }
    const cuesChanged=drafts.changed(el('cue-0')?.closest('fieldset'));
    const lockChanged=changed('motion-lock-aspect');
    if(fields.length||cuesChanged||lockChanged){
      changes.motion={...c.motion,...(lockChanged&&{lockAspect:el('motion-lock-aspect').checked}),...(fields.length&&{props})};
      if(cuesChanged)changes.motion.cueFrames=Array.from(document.querySelectorAll('[data-cue]'),n=>Number(n.value));
    }
    if(rectKeys.some(key=>changed('motion-rect-'+key)))changes.geometry={...c.geometry,...readRect('motion-rect')};
    if(changed('motion-sound-on')||changed('motion-sound-id')){
      const soundDesign={...c.soundDesign};
      if(changed('motion-sound-on'))soundDesign.enabled=el('motion-sound-on').checked;
      if(changed('motion-sound-id')){
        const selected=val('motion-sound-id');
        if(selected)soundDesign.resourceId=selected;else delete soundDesign.resourceId;
        delete soundDesign.assetId;
      }
      changes.soundDesign=soundDesign;
    }
  }else{
    if(['caption','graphic'].includes(c.track)){
      if(changed('clip-text'))changes.text=val('clip-text');
      const position=['x','y'].filter(k=>changed('clip-'+k)),manualKeys=changed('clip-keys');
      if(position.length||changed('clip-points')){
        const geometry={...c.geometry};
        for(const k of position)geometry[k]=Number(val('clip-'+k));
        if(changed('clip-points'))geometry.points=JSON.parse(val('clip-points'));
        changes.geometry=geometry;
        if(position.length&&!manualKeys&&c.keyframes?.length){
          const dx=(geometry.x??.5)-(c.geometry?.x??.5),baseY=c.track==='caption'?.86:.28;
          const dy=(geometry.y??baseY)-(c.geometry?.y??baseY);
          const keyframes=c.keyframes.map(k=>({...k,...(Number.isFinite(k.x)&&{x:k.x+dx}),...(Number.isFinite(k.y)&&{y:k.y+dy})}));
          // Trim the translated animation on its original clock.
          commands.push({op:'update',id,changes:{geometry,keyframes}});delete changes.geometry;
        }
      }
      if(changed('clip-font')){
        changes.style={...(changes.style||c.style),fontSize:Number(val('clip-font'))};
        if(c.track==='caption')changes.portraitPlacement='free';
      }
      if(manualKeys)changes.keyframes=JSON.parse(val('clip-keys')||'[]');
    }
    if(c.track==='video'){
      if(changed('use-viewport')||rectKeys.some(k=>changed('viewport-'+k)))changes.viewport=el('use-viewport').checked?readRect('viewport'):null;
      if(changed('clip-fit'))changes.fit=val('clip-fit');
      const point=key=>Object.fromEntries(['x','y','zoom'].map(k=>[k,Number(val('view-'+key+'-'+k))]));
      const changedPoints=['from','to'].some(key=>['x','y','zoom'].some(k=>changed('view-'+key+'-'+k)));
      if(changed('clip-framing')||changedPoints&&!c.framing?.keys?.length)
        changes.framing=el('clip-framing').checked?{from:point('from'),to:point('to')}:null;
      if(drafts.changed(el('picture-shakes')))changes.pictureEffects=readShakes();
      if(changed('clip-camera')){
        if(changed('clip-in')||changed('replace-asset')||changed('clip-speed'))throw Error('请先保存机位选择，再修改速度或原片入点。');
        Object.assign(changes,switchAngle(c,val('clip-camera')).changes);
      }
      if(changed('replace-asset')){
        changes.assetId=val('replace-asset');
        const replacement=p.assets.find(a=>a.id===changes.assetId);
        if(replacement?.kind!=='image'&&!changed('clip-in'))changes.sourceIn=0;
      }
      if(!c.cutPair&&(changed('clip-fade')||changed('clip-transition'))){
        const fade=Number(val('clip-fade'));changes.transition=fade?{type:val('clip-transition'),duration:fade}:null;
      }
    }
    if(resize)commands.push({op:'trim',id,edge:'end',atFrame:c.start+duration});
    if(changed('clip-speed'))commands.push({op:'speed',id,speed:Number(val('clip-speed'))});
    if(move)commands.push({op:'move',id,start});
  }
  if(Object.keys(changes).length)commands.push({op:'update',id,changes});
  if(commands.length)return save(commands);
  accepted();return;}
 case 'fact-source':await proj('/facts/'+Number(id)+'/open',{});return;
 case 'fact-shot':{
    const f=p.facts?.[Number(id)],asset=p.assets.find(a=>a.id===f?.assetId);
    if(!asset)throw Error('原素材未载入工程。');
    const shot=(p.storyboard||[]).find(shot=>shot.start===f.start&&shot.assetId===asset.id);
    return previewOriginal(asset,storyboardSourceRange(shot,p.profile.fps));
 }
 case 'src-in':case 'src-out':{
   const player=el('source-preview');player.pause();
   const frame=Math.floor(Math.max(0,player.currentTime-Number(player.dataset.origin||0))*frameRate()+1e-6);
   const node=el(act==='src-in'?'source-in':'source-out');
   node.value=Math.min(Number(node.max),frame+(act==='src-out'?1:0));return;
 }
 case 'src-play':case 'src-add':{
   const player=el('source-preview'),sourceIn=Number(val('source-in')),out=Number(val('source-out'));
   player.pause();
   if(!val('source-in')||!val('source-out')||!Number.isSafeInteger(sourceIn)||!Number.isSafeInteger(out)||sourceIn<0||out<=sourceIn||out>Number(el('source-out').max)){
     el('source-out').setCustomValidity('请设置原片内的有效区间，出点需大于入点。');el('source-out').reportValidity();el('source-out').setCustomValidity('');return;
   }
   if(act==='src-play'){player.currentTime=Number(player.dataset.origin||0)+sourceIn/frameRate();return player.play();}
   const track=p.assets.find(a=>a.id===id)?.kind==='audio'?'music':'video';
   const start=tab==='edit'?playhead():Math.max(0,...p.timeline.clips.filter(c=>c.track===track).map(c=>c.start+c.duration));
   dismiss();return insertAt(p,id,start,track,{sourceIn,duration:out-sourceIn});
 }
 case 'asset-play':transport?.pause();return previewOriginal(p.assets.find(a=>a.id===id));
 case 'clip-source':{
    const c=p.timeline.clips.find(c=>c.id===id),asset=p.assets.find(a=>a.id===c?.assetId);
    if(!asset)throw Error('找不到此片段的原素材。');
    return previewOriginal(asset,{fromFrame:sourceAt(c,0),toFrame:sourceAt(c,c.duration)});
 }
 case 'insert-adjustment':{
   const shots=activeClips(p).filter(c=>c.track==='video'&&!c.hidden&&c.enabled!==false);
   if(!shots.length)throw Error('请先把画面放入时间线。');
   const start=editorView.inFrame??Math.min(...shots.map(c=>c.start));
   const stop=editorView.outFrame!=null?editorView.outFrame+1:Math.max(...shots.map(c=>c.start+c.duration));
   if(stop<=start||!shots.some(c=>c.start<stop&&c.start+c.duration>start))throw Error('请在有画面的区域设置入出点。');
   const id=crypto.randomUUID(),lane={id:crypto.randomUUID(),role:'graphic',name:'调节层',color:'#aebba0'};
   const clip={id,adjustment:true,track:'graphic',laneId:lane.id,start,duration:stop-start};
   editorView.propertyPages??={};editorView.propertyPages.graphic='color';
   await edit([{op:'lane-add',lane,index:0},{op:'add',clip}]);await pickClip(id,true);
   notice('已添加调节层，可调色、指定局部蒙版或拖动边缘。');return;
 }
 case 'insert-caption':{
   const clip={id:crypto.randomUUID(),track:'caption',start:playhead(),duration:frameRate()*2,text:'新字幕'};
   s.clip=clip.id;await edit([{op:'add',clip:routeClip(p,clip)}]);await pickClip(clip.id,false);el('clip-text')?.select();return;
 }
 case 'insert-asset':return insertAt(p,val('insert-asset'),playhead());
 case 'add-asset-clip':{
  const a=p.assets.find(a=>a.id===id);if(!a)throw Error('请先导入素材。');const track=a.kind==='audio'?'music':'video';
  const start=Math.max(0,...p.timeline.clips.filter(c=>c.track===track).map(c=>c.start+c.duration));
  const clip=addMedia(a,start,frameRate(),track);s.clip=clip.id;await edit([{op:'add',clip}]);notice('已加入'+tracks[track]+'轨');return;}
 case 'search-assets':{
   const token=++searchToken,query=val('asset-query'),rows=await proj('/source-options',{query,kind:val('asset-query-kind')});
   if(token!==searchToken)return;
   if(stillHere()&&el('source-choices')){drafts.capture(el('source-choices'));resultChoices.set(p.id,{query,rows});showSources(rows);}
   else if(!resultChoices.has(p.id))resultChoices.set(p.id,{query,rows});
   return;}
 case 'pick-assets':{
   const items=Array.from(el('source-choices').querySelectorAll('input[id^="pick-"]:checked')).map(e=>{const key=e.id.slice(5);return {key,...(el('in-'+key)&&{window:{start:Number(val('in-'+key)),end:Number(val('out-'+key))}})};});
   await proj('/source-options/pick',{items});resultChoices.delete(p.id);return go(p.id,'assets');}
 case 'add-url':await proj('/url',{url:val('asset-url'),rights:val('asset-rights')});return again();
 case 'transcribe':notice('正在本地转录');await proj('/transcript',{assetId:id});return again();
 case 'play-line':{
   const u=s.utterances[Number(id)],asset=p.assets.find(a=>a.id===u.assetId);
   modal('原句试听',`<audio id="line-audio" controls src="${aid(u.assetId)}"></audio><p>${esc(u.text)}</p>`);
   const a=el('line-audio'),end=sourceTimestamp(asset,u.end);
   a.addEventListener('loadedmetadata',()=>{a.currentTime=sourceTimestamp(asset,u.start);a.play().catch(()=>{});},{once:true});
   a.ontimeupdate=()=>{if(a.currentTime>=end)a.pause();};return;
 }
 case 'restore-line':{const u=s.utterances[Number(id)];await proj('/restore-sentence',{assetId:u.assetId,utteranceId:u.id,baseRevision:p.revision});notice('已将原句恢复到时间线');return again();}
 case 'personal-style':{
   const selected=p.timeline.clips.filter(c=>c.id===s.clip);
   creativePanel({p,view:{frame:editorProject===p.id?playhead():0},signal:s.styleSignal},selected,{
     kind:'style',components:s.components,onDefaults:updatePersonalDefaults,reload});
   return;
 }
 case 'pin-style':{const applied=await proj('/configure',{baseRevision:p.revision,changes:{style:{id:s.style.id,version:s.style.version}}});if(storeResult(applied))notice('已固定到该风格版本');return;}
 case 'style-ref':{
   const ref=(s.style.references||[]).find(r=>r.id===id);if(!ref)throw Error('找不到这份参考。');
   const url='/api/styles/'+urlPart(s.style.id)+'/'+urlPart(s.style.version)+'/references/'+urlPart(id);
   if(/script|direction|text/i.test(ref.kind)){
     const response=await fetch(url);if(!response.ok)throw Error('参考文字尚未载入。');
     return display(ref.title||'参考文字','<pre class="source-text">'+esc((await response.text()).slice(0,120000))+'</pre>');
   }
   const preview=ref.kind==='image'?`<img class="wide-video" alt="${esc(ref.title)}" src="${url}">`:ref.kind==='audio'?`<audio controls autoplay src="${url}"></audio>`:`<video class="wide-video" controls autoplay src="${url}"></video>`;
   return modal(ref.title||'风格参考',preview);
 }
 case 'add-scene':{
   if(p.style.id!==s.style.id||p.style.version!==s.style.version)throw Error('请先把该风格用于本工程。');
   const scene=readScene(document,p),problem=sceneProblem(p,scene);
   if(problem)throw Error(problem);
   await proj('/scene',scene);notice('已生成可编辑图层');return go(p.id,'edit');}
 case 'settings-save':{
   const accepted=drafts.submitted(formScope('settings'));
   const changes={title:val('set-title'),brief:val('set-brief'),script:val('set-script'),publication:{title:val('pub-title'),emphasis:val('pub-emphasis'),body:val('pub-body'),tags:val('pub-tags').split(/\s+/).filter(Boolean)},settings:{videoMbps:Number(val('set-bitrate')),captionDisplay:val('set-captions'),sourceScope:val('set-scope'),confirmSequence:el('confirm-plan').checked,...reviewSettings({shareFrames:el('share-frames').checked,autoReview:el('auto-review').checked,finalReview:el('final-review').checked}),durationMinSeconds:val('set-min')?Number(val('set-min')):null,durationMaxSeconds:val('set-max')?Number(val('set-max')):null,voiceSelection:val('voice-selection'),musicSelection:val('music-selection'),targetDuration:val('target-length')?Number(val('target-length')):null,voiceMode:val('voice-mode'),narrationAssetId:val('narration'),voiceReferenceAssetId:val('voice-reference'),voiceReferenceText:val('reference-text'),voiceConsent:el('consent').checked,musicAssetId:val('bgm'),musicMode:val('music-mode'),musicEnabled:val('music-mode')!=='none',requireMusic:val('music-mode')==='asset'||val('music-mode')==='original',publishPackage:el('pack').checked,sceneSound:el('project-scene-sound').checked,shareTranscript:el('share-text').checked,cloudEnabled:el('cloud').checked,cloudBudget:Number(val('budget'))}};
   const applied=await proj('/configure',{baseRevision:p.revision,changes});accepted();if(storeResult(applied))notice('已保存工程设置');await refreshList();return;}
 case 'enroll-voice':{
    const r=await proj('/voices/enroll',{name:val('voice-label'),assetId:val('voice-reference'),referenceText:val('reference-text'),consent:el('consent').checked});
    s.voices=await api('/api/voices');const applied=await proj('/voices/use',{id:r.id,baseRevision:p.revision});if(!storeResult(applied)||!stillHere())return;notice('音色已登记，正在生成专名和数字试听');const audition=await proj('/audition',{});if(!stillHere())return;return display('新音色试听',`<audio controls autoplay src="${aid(audition.id)}"></audio>`);}
 case 'use-voice':{const applied=await proj('/voices/use',{id:val('saved-voice'),baseRevision:p.revision});if(storeResult(applied))notice('已使用个人音色');return;}
 case 'mark-action':{
    const v=el('source-preview');if(!v)throw Error('请打开视频素材。');await proj('/anchor',{baseRevision:p.revision,assetId:id,sourceFrame:Math.round(Math.max(0,v.currentTime-Number(v.dataset.origin||0))*frameRate()),label:val('event-label')});if(stillHere()&&dialogEpoch===nonce){dismiss();notice('已在原片登记动作帧');}return again();}
 case 'audition':{await runAction('settings-save');if(!stillHere())return;notice('正在本地生成试听');const a=await proj('/audition',{});if(!stillHere())return;display('音色试听',`<audio controls autoplay src="${aid(a.id)}"></audio>`);return;}
 case 'compose-music':{
   const reason=musicOrderReason(p,document,s.system,drafts);
   if(reason)throw Error(reason);
   const recovered=await submitMusic(p,val('music-prompt'),Number(val('music-length')),paidRequests,proj);
   if(stillHere())notice(recovered?'已按回执和文件指纹找回配乐，无需再次提交。':'配乐已加入项目素材');
   return go(p.id,'assets');}
 case 'reconcile':{
    const receipt=await proj('/music-receipt/'+urlPart(id));
    if(receipt.status==='done'){notice('已按文件指纹找回这次生成的配乐。');return again();}
    return display('核对服务商账单',`<p>请核对 ${esc(receipt.at)} 的 ${esc(receipt.seconds)} 秒配乐。${receipt.songId?'曲目编号 '+esc(receipt.songId)+'。':''}${receipt.providerRequestId?'服务商请求编号 '+esc(receipt.providerRequestId)+'。':''}确认后将更新本项目的剩余时长。</p>${btn('charged','已计费','',id)} ${btn('not-charged','未计费','',id)}`);
 }
 case 'charged':case 'not-charged':await proj('/reconcile-music',{requestId:id,charged:act==='charged'});for(const [k,request] of paidRequests)if(request===id)paidRequests.delete(k);if(stillHere()&&dialogEpoch===nonce)dismiss();return again();
 case 'reveal':{const [job,key]=id.split('|');await api('/api/jobs/'+job+'/reveal/'+key,{});return;}
 case 'review-issue':case 'fix-issue':{
  const [job,n,at]=id.split('|'),j=s.jobs.find(j=>j.id===job),q=j.qa.issues[Number(n)];
  const f=j.qa.frameRate||frameRate(),location=at===undefined?undefined:q.locations?.[Number(at)]?.frame,from=location??q.fromFrame??0,to=location??q.toFrame??from;
  if(act==='fix-issue'){
    const times=q.locations?.length?q.locations.map(p=>(p.frame/f).toFixed(2)+' 秒').join('、'):clock(from/f);
    viewEpoch++;s.tab='edit';draw();const pending=val('instruction').trim();el('instruction').value=[pending,'修改 '+times+' 附近：'+q.message+' '+(q.fix||'')].filter(Boolean).join('\n');el('instruction').focus();return;
  }
  const v=document.querySelector(`video[data-review="${CSS.escape(job)}"]`);v.currentTime=Math.max(0,from/f-.8);v.ontimeupdate=()=>{if(v.currentTime>to/f+1){v.pause();v.ontimeupdate=null;}};return v.play();}
 case 'legacy':return openLegacy();
 case 'legacy-editor':return api('/api/legacy-editor/'+id,{});
 case 'migrate':{const [old,item]=id.split('|');const h=s.legacy.find(h=>h.id===old);let pid=p?.id;if(!pid)pid=(await api('/api/projects',{mode:'script',title:h.title+' · 新剪辑'})).id;await api('/api/projects/'+pid+'/legacy',{projectId:old,itemId:item});if(stillHere()&&nonce===dialogEpoch){dismiss();notice('已核对指纹并导入');}return go(pid,'assets');}
 case 'login':{const v=await api('/api/login',{});notice(v.message||'已打开官方账号登录');return;}
 case 'install':{const x=await api('/api/prepare',{feature:id});if(stillHere()&&nonce===dialogEpoch){notice(x.message);return environment();}return;}
 case 'cloud-disconnect':await api('/api/music/connection',{key:''});if(stillHere()&&nonce===dialogEpoch)return environment();return;
 case 'cloud-key':await api('/api/music/connection',{key:val('cloud-key')});if(stillHere()&&nonce===dialogEpoch)return environment();return;
 }
}
document.addEventListener('click',safeAction(async e=>{
 const n=e.target.closest('[data-act]');if(!n||n.closest('#guide-dialog'))return;
 sync(n);if(n.dataset.controlReason){notice(n.dataset.controlReason);return;}
 const act=n.dataset.act,id=n.dataset.id,unlock=gate.begin(actionScope(act),act,id);if(!unlock)return;
 try{sync();await runAction(act,id);}finally{unlock();mounted();}
}));
document.addEventListener('input',e=>{if(e.target.closest('#guide-dialog'))return;sync();});
document.addEventListener('change',safeAction(async e=>{
 if(e.target.closest('#guide-dialog'))return;
 if(e.target.id==='new-files'){
   const key=f=>JSON.stringify([f.name,f.size,f.lastModified]);
   s.newFiles=[...new Map([...s.newFiles,...e.target.files].map(f=>[key(f),f])).values()];sync();
 }
 if(e.target.id==='subtitle-import'){
   const p=s.p,file=e.target.files[0];e.target.value='';
   if(!file)return;
   if(file.size>4*1024*1024)throw Error('请选择不超过 4 MB 的 UTF-8 字幕文件。');
   const ops=parseCaptions(await file.text(),p.profile.fps,file.name);for(const op of ops)routeClip(p,op.clip);
   if(p.id!==s.p?.id||s.tab!=='edit')return;
   await edit(ops,p.revision);if(s.p?.id===p.id)notice('已按工程时间码导入 '+ops.length+' 条字幕。');
 }
 if(e.target.id==='lut-import'){
   const p=s.p,file=e.target.files?.[0];if(!file)return;
   e.target.value='';
   if(file.size>20*1024*1024)throw Error('调色表不应超过 20 MB。');
   const result=await commitTimeline(p,()=>api('/api/projects/'+urlPart(p.id)+'/luts',undefined,{method:'POST',
     headers:{'X-File-Name':encodeURIComponent(file.name),'X-Project-Revision':String(p.revision)},body:file}));
   if(!currentResult(result))return;
   s.p=result;draw();
   notice('已导入工程调色表。可在「调色与示波器」选择工程 LUT。');
   return;
 }
 if(e.target.id==='asset-upload'){const p=s.p,list=[...e.target.files];await uploadFiles(p.id,list);if(projectPage(p))await reload();}
 if(e.target.id==='browse-style')await loadStyle(styleSelector(e.target.value));
 if(e.target.id==='folder-picker'){
   const epoch=viewEpoch,project=s.p?.id;const files=[...e.target.files],manifest=files.find(f=>f.name==='project.vstudio.json');
   if(!manifest)throw Error('请选择含 project.vstudio.json 和 assets 子目录的工程。');
   const {id}=await api('/api/imports',{});const folder=manifest.webkitRelativePath.slice(0,-manifest.name.length);
   for(const file of files.filter(f=>f===manifest||f.webkitRelativePath.startsWith(folder+'assets/')||f.webkitRelativePath.startsWith(folder+'style/'))){
     const name=file.webkitRelativePath.slice(folder.length);
     if(name.split('/').some(piece=>piece.startsWith('.')))continue;
     await api('/api/imports/'+id+'/file',undefined,{method:'POST',headers:{'X-Project-Path':encodeURIComponent(name)},body:file});
   }
   const p=await api('/api/imports/'+id+'/open',{});if(sameView(project,epoch))await choose(p.id);else await refreshList();
 }
}));
el('new').onclick=()=>newPage(true);el('legacy').onclick=safeAction(openLegacy);el('environment').onclick=safeAction(environment);el('dismiss').onclick=dismiss;
el('dialog').addEventListener('close',()=>{dialogEpoch++;el('dialog-body').innerHTML='';});
let subscription;
function stopRevisions(){subscription?.stream.close();subscription=null;}
function watchRevisions(id){
  if(subscription?.id===id)return;
  stopRevisions();
  const stream=new EventSource('/api/projects/'+urlPart(id)+'/revisions');
  const sub={id,stream,latest:0,reading:false};subscription=sub;
  stream.onmessage=event=>{
    const rev=Number(event.data);
    if(sub===subscription&&Number.isSafeInteger(rev)){
      sub.latest=Math.max(sub.latest,rev);flushRevision();
    }
  };
}
document.addEventListener('sheet-closed',()=>queueMicrotask(flushRevision));
function editingGesture(){return !!document.querySelector('dialog.editor-sheet[open]')||timeline?.dragging||advanced?.dragging||timelineRequests.has(s.p?.id);}
async function flushRevision(){
  const sub=subscription;
  if(!sub||sub.id!==s.p?.id||sub.reading||s.tab!=='edit'||editingGesture()||sub.latest<=s.p.revision)return;
  sub.reading=true;
  try{
    while(sub===subscription&&sub.id===s.p?.id&&s.tab==='edit'&&!editingGesture()&&sub.latest>s.p.revision){
      const project=await projectApi(sub.id);
      if(sub!==subscription||!currentResult(project)||s.tab!=='edit'||editingGesture())return;
      if(project.revision===s.p.revision)return;
      updateEditingProject(project);
    }
  }catch{/* The next poll or reconnect retries the newest announced revision. */}
  finally{sub.reading=false;}
}
// Only the revision-bound editor surfaces are replaced. Keep the user's conversation,
// monitor element and advanced drafts mounted across unrelated director commits.
function updateEditingProject(project){
  clearTrial();const previous=s.p,playing=transport?.playing,position=playhead();
  const selected=p=>p.timeline.clips.find(c=>c.id===s.clip);
  const before=selected(previous),after=selected(project);
  const inspect=el('inspect'),tools=document.querySelector('.insert-tools');
  const inspectChanged=JSON.stringify(previous.timeline.lanes)!==JSON.stringify(project.timeline.lanes)||JSON.stringify(before)!==JSON.stringify(after)||JSON.stringify(previous.style)!==JSON.stringify(project.style)||
    (after?.track==='video'&&previous.assets.length!==project.assets.length)||
    (after?.track==='caption'&&previous.settings.captionDisplay!==project.settings.captionDisplay);
  drafts.capture(tools);if(inspectChanged)drafts.capture(inspect);
  const focused=document.activeElement;
  let focusSelector;
  if(focused.id)focusSelector='#'+CSS.escape(focused.id);
  else if(focused.matches('.tl-time'))focusSelector='.tl-time';
  else if(focused.dataset.tl)focusSelector='[data-tl="'+CSS.escape(focused.dataset.tl)+'"]';
  else if(focused.dataset.clip)focusSelector='[data-clip="'+CSS.escape(focused.dataset.clip)+'"]';
  const timeDraft=focused.matches('.tl-time')?focused.value:null,caret=focused.selectionStart,caretEnd=focused.selectionEnd;
  const opened=[...inspect.querySelectorAll('details[open]')].map(n=>n.querySelector('summary')?.textContent);
  const insertOpen=[...tools.querySelectorAll('details')].map(d=>d.open);
  s.p=project;if(!after)s.clip=null;editorView.selected=s.clip;
  if(!activeJob(s.jobs)&&Boolean(previous.timeline.clips.length)!==Boolean(project.timeline.clips.length))
    el('director-actions').innerHTML=directorActions(null,project.timeline.clips);
  el('current-title').textContent=project.title;
  setMonitorProfile(project.profile);monitorPreferences(project);timeline.destroy();mountTimeline(project);
  const screen=el('player').closest('.screen');
  if(project.timeline.clips.length)screen.querySelector('.empty')?.remove();
  else if(!screen.querySelector('.empty'))screen.insertAdjacentHTML('beforeend','<div class="empty"><p>时间线为空</p>'+btn('tab','添加素材','','assets')+'</div>');
  tools.innerHTML=insertTools(project);[...tools.querySelectorAll('details')].forEach((d,i)=>d.open=insertOpen[i]);mounted(tools);
  if(editorView.kind==='unused'||JSON.stringify(previous.timeline.catalog)!==JSON.stringify(project.timeline.catalog)||JSON.stringify(previous.assets)!==JSON.stringify(project.assets))mediaShelf(project,editorView,esc);
  bindEffects();
  if(inspectChanged){
    advanced?.dispose();advanced=null;inspect.dataset.id=after?.id||'';inspect.innerHTML=inspector(after);
    mountAdvanced(project,after);
    for(const d of inspect.querySelectorAll('details'))if(opened.includes(d.querySelector('summary')?.textContent))d.open=true;
    mounted(inspect);
  }
  if(focusSelector&&!focused.isConnected){
    const n=document.querySelector(focusSelector);n?.focus({preventScroll:true});
    if(n&&timeDraft!==null)n.value=timeDraft;
    if(n&&caret!=null&&typeof n.setSelectionRange==='function')n.setSelectionRange(caret,caretEnd);
  }
  transport.setProject(project,s.jobs,position);
  if(playing)transport.play();
  sync();
}
document.addEventListener('pointerup',()=>queueMicrotask(flushRevision));
document.addEventListener('pointercancel',()=>queueMicrotask(flushRevision));
async function refreshJobs(){
 void flushRevision();
 if(s.polling||!s.p||editingGesture())return;s.polling=true;
 try{
  const id=s.p.id,previous=s.jobs,next=await proj('/jobs');
  if(s.p?.id!==id||timeline?.dragging)return;
  // Revision notifications own timeline edits. Avoid rewalking every
  // inspector and touching its form controls when there is no job activity.
  if(!previous.length&&!next.length)return;
  const activeChanged=activeJob(previous)?.id!==activeJob(next)?.id;
  const changed=previous.some(a=>['queued','running','pausing'].includes(a.status)&&next.some(b=>a.id===b.id&&['done','paused','failed','awaiting-plan'].includes(b.status)));
  if(changed){
    const project=await proj();
    if(s.p?.id!==id||editingGesture())return;
    s.jobs=next;
    if(currentResult(project)){
      if(s.tab==='edit'&&transport){
        if(project.revision>s.p.revision)updateEditingProject(project);
        else{s.p=project;transport.setProject(project,next);}
        drawProjectActions();el('director-actions').innerHTML=directorActions(activeJob(next),project.timeline.clips);
        updateActivity(activeJob(next)||next[0]);sync();
      }else{s.p=project;draw();}
    }
    await refreshList();
  }else{
    s.jobs=next;
    if(activeChanged){drawProjectActions();if(el('director-actions'))el('director-actions').innerHTML=directorActions(activeJob(next),s.p.timeline.clips);}
    updateActivity(activeJob(next)||next[0]);sync();
  }
 }catch{}finally{s.polling=false;}
}
async function init(){const epoch=viewEpoch;
  await initDisplay(api,e=>notice(e.message),patch=>{
    if(editorView&&patch.layout)editorView.pane=patch.layout==='mix'?'mixer':editorView.pane==='mixer'?'conversation':editorView.pane;
    if(s.p&&s.tab==='edit'&&('layout' in patch||'density' in patch||'preview' in patch))draw();
  });
  [s.styles,s.voices,s.components]=await Promise.all([api('/api/styles'),api('/api/voices'),api('/api/motion-components')]);await refreshList();if(viewEpoch===epoch){if(s.projects.length)await choose(s.projects[0].id);else newPage();}setInterval(refreshJobs,1800);}
window.addEventListener('pagehide',()=>{stopRevisions();releaseEditor();});
window.addEventListener('pageshow',e=>{if(e.persisted&&s.p){draw();watchRevisions(s.p.id);}});
safeAction(init)();
