import {rateLabel} from './frame-clock.js';
import {remainingMusic} from './control-state.js';
import {icon} from './desk.js';
import {escapeText as esc} from './track-panel.js';

const tabs=[
  ['script','edit','内容与时长'],
  ['review','eye','分享与审片'],
  ['voice','sound','旁白与音色'],
  ['score','music','配乐与音效'],
  ['publish','deliver','导出与发布'],
  ['cloud','codex','云端配乐'],
];
const lastTab=new Map();
const transient=new Set(['voice-label','saved-voice','music-prompt','music-length']);
const setting=(key,body)=>`<section id="setting-${key}" role="tabpanel" aria-labelledby="pref-${key}" data-setting="${key}" hidden>
  <h2>${tabs.find(t=>t[0]===key)[2]}</h2>${body}</section>`;
const grid=(...items)=>`<div class="pref-grid">${items.join('')}</div>`;
const only=(name,html)=>`<div data-pref="${name}">${html}</div>`;
const note=text=>`<p class="pref-hint">${text}</p>`;
const segment=title=>`<h3>${title}</h3>`;
function badge(profile){
  const {width,height,fps}=profile;
  return `<div class="pref-format"><i style="aspect-ratio:${width}/${height};${width>height?'width':'height'}:27px"></i>
    <span>${width} × ${height} <small>${rateLabel(fps)} 帧 / 秒</small></span></div>`;
}

export function settingsDesk(p,voices,{btn,select,check,field,input,area,pageHeading,videoRate}){
  const t=p.settings,options=[['','请选择'],...p.assets.filter(a=>a.hasAudio||a.kind==='audio').map(a=>[a.id,a.name])];
  const voice=t.voiceSelection||p.styleAudio?.voice?.selection||(['import','clone','original'].includes(t.voiceMode)?'user':'style');
  const music=t.musicSelection||p.styleAudio?.music?.selection||(['asset','original'].includes(t.musicMode)||p.mode==='interview'?'user':'style');
  const duration=(id,name,n)=>field(name,input(id,n||'','number','min=".01" step="any" placeholder="自动"'));
  const receipt=r=>`<div class="entry"><small>${esc(r.seconds)} 秒 · ${esc(r.status)}</small>
    ${['sent','unknown'].includes(r.status)?btn('reconcile','核对回执','',r.id):''}</div>`;
  return `<section class="page settings-page">
    ${pageHeading('工程设置','只影响当前工程。多个分区的改动可以一起保存。','settings')}
    <div class="pref-split">
      <aside class="pref-index glass">${badge(p.profile)}
        <div role="tablist" aria-label="工程设置分区" aria-orientation="vertical">
          ${tabs.map(([k,i,label])=>`<button type="button" role="tab" id="pref-${k}" data-pref-tab="${k}" aria-controls="setting-${k}">${icon(i)}${label}<i hidden aria-label="未保存"></i></button>`).join('')}
        </div>
        <div class="pref-review" data-pref-summary></div>
      </aside>
      <div class="pref-content glass">
        <div class="pref-body">
          ${setting('script',
            grid(field('工程名称',input('set-title',p.title)),field('素材范围',select('set-scope',[['search','自动采集公开网络素材'],['project','只用工程内的素材']],t.sourceScope||'search')))+
            field('制作要求',area('set-brief',p.brief,2))+field('原始脚本',area('set-script',p.script,4))+
            grid(duration('set-min','最短片长（秒）',t.durationMinSeconds),duration('target-length','目标片长（秒）',t.targetDuration),duration('set-max','最大片长（秒）',t.durationMaxSeconds))+
            check('confirm-plan','制作前由我确认分镜与台词',t.confirmSequence===true))}
          ${setting('review',
            note('Codex 会收到创作要求、脚本和剪辑结构。源文件保存在本机。')+
            check('share-text','允许将转录文字发给 Codex',t.shareTranscript)+
            check('share-frames','分享选取的参考帧、素材帧和成片帧（含画面上的字幕）',t.shareFrames)+
            segment('制作完成后')+
            check('auto-review','自动回看首版并保留修改前后两版',t.autoReview===true)+
            check('final-review','开启独立终审，最多使用 1 个额外 Codex 回合',t.finalReviewMaxTurns!==0)+
            '<p id="settings-review-mode" role="status"></p>')}
          ${setting('voice',
            (p.styleAudio?.voice?.status==='preview-only'?note('本期旁白为试听候选。请确认采用当前声音，或选择已授权的音色。'):'')+
            grid(field('旁白偏好',select('voice-selection',[['style','跟随所选风格'],['user','为本片指定'],['preview','仅用于试听候选']],voice)),
              field('声音',select('voice-mode',[['original','保留同期声'],['system','系统中文配音'],['preset','本地男声 Dylan · Qwen'],['import','导入旁白'],['clone','本地克隆']],t.voiceMode)))+
            only('import',field('导入旁白',select('narration',options,t.narrationAssetId)))+
            only('clone',field('参考录音',select('voice-reference',options,t.voiceReferenceAssetId))+
              field('参考录音的准确原文',area('reference-text',t.voiceReferenceText,2))+
              check('consent','我已获准用该录音建立音色',t.voiceConsent)+
              grid(field('给参考音色取名',input('voice-label')),btn('enroll-voice','登记参考录音'))) +
            '<div class="pref-action">'+btn('audition','保存并试听当前音色')+'</div>'+
            segment('个人音色库')+
            (voices.length?grid(field('使用已登记的音色',select('saved-voice',[['','请选择'],...voices.map(v=>[v.id,v.name])],t.voiceLibraryId)),btn('use-voice','用于本工程')):
              note('选择「本地克隆」，可用已获授权的录音登记个人音色。')))}
          ${setting('score',
            grid(field('配乐偏好',select('music-selection',[['style','跟随所选风格'],['user','为本片指定']],music)),
              field('配乐方式',select('music-mode',[['library','本地曲库'],['asset','指定素材'],['original','原创配乐'],['none','无需配乐']],t.musicEnabled===false?'none':t.musicMode||'library'))) +
            only('track',field('配乐素材',select('bgm',options,t.musicAssetId)))+
            only('original',note('可选择已生成的原创曲目。需要新配乐时，前往「云端配乐」设置授权和时长预算。'))+
            segment('模板音效')+check('project-scene-sound','在画面动作发生时加入落点音效',t.sceneSound??(p.mode!=='interview'))+
            note('此项控制场景模板的自动配音效。已有音效可在时间线上单独调整。'))}
          ${setting('publish',
            grid(videoRate('set-bitrate',t.videoMbps),field('字幕',select('set-captions',[['burned-in','画面字幕和 SRT'],['sidecar','只导出 SRT']],t.captionDisplay||'burned-in')))+
            note('码率用于正式视频导出。自定义导出格式和区间在「交付」页选择。')+
            segment('发布包')+check('pack','附两种封面和发布文案',t.publishPackage)+
            grid(field('发布标题',input('pub-title',p.publication?.title)),field('标题中的黄色重点',input('pub-emphasis',p.publication?.emphasis)))+
            field('给观众的正文',area('pub-body',p.publication?.body,3))+field('话题',input('pub-tags',p.publication?.tags?.join(' '))))}
          ${setting('cloud',
            note('使用第三方服务可能产生费用。保存授权和预算后，点击生成才会提交配乐任务。')+
            check('cloud','为本工程启用第三方原创配乐',t.cloudEnabled)+
            field('云端配乐总时长预算（秒）',input('budget',t.cloudBudget,'number','min="0" step="1"'))+
            segment('生成原创配乐')+
            note(t.cloudEnabled?'已保存 '+Number(t.cloudBudget)+' 秒预算 · 当前可用 '+remainingMusic(p)+' 秒，待核实的请求已预留时长。':'本工程尚未授权云配乐。')+
            field('曲风与用途',area('music-prompt','',2))+
            grid(field('时长（秒）',input('music-length',15,'number','min="3" max="600"')),btn('compose-music','从云端生成并导入'))+
            (p.musicReceipts||[]).map(receipt).join(''))}
        </div>
        <footer><small role="status" data-pref-status></small>${btn('settings-save','保存工程设置','primary')}</footer>
      </div>
    </div></section>`;
}

export function bindSettings(p,root){
  const nav=root.querySelector('[role=tablist]'),choices=[...nav.querySelectorAll('[role=tab]')];
  function show(k,focus=false){
    lastTab.set(p.id,k);
    for(const n of choices){
      const on=n.dataset.prefTab===k;
      n.tabIndex=on?0:-1;
      n.setAttribute('aria-selected',String(on));
      root.querySelector('#setting-'+n.dataset.prefTab).hidden=!on;
      if(on&&focus)n.focus({preventScroll:true});
    }
    root.querySelector('.pref-body').scrollTop=0;
  }
  for(const b of choices)b.onclick=()=>show(b.dataset.prefTab);
  nav.onkeydown=e=>{
    const i=choices.indexOf(e.target),n=choices.length;
    if(!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(e.key)||i===-1)return;
    e.preventDefault();
    const next=e.key==='Home'?0:e.key==='End'?n-1:(i+(['ArrowUp','ArrowLeft'].includes(e.key)?n-1:1))%n;
    show(choices[next].dataset.prefTab,true);
  };
  show(lastTab.get(p.id)||'script');
}

export function settingsState(root,drafts,plan){
  const get=id=>root.querySelector('#'+id),voice=get('voice-mode').value,music=get('music-mode').value;
  const on={clone:voice==='clone',import:voice==='import',track:['asset','original'].includes(music),original:music==='original'};
  for(const n of root.querySelectorAll('[data-pref]'))n.hidden=!on[n.dataset.pref];
  const names=[];
  for(const [k,,label] of tabs){
    const dirty=[...get('setting-'+k).querySelectorAll('input,select,textarea')].some(n=>!transient.has(n.id)&&drafts.changed(n));
    get('pref-'+k).querySelector('i').hidden=!dirty;
    if(dirty)names.push(label);
  }
  const status=root.querySelector('[data-pref-status]'),button=root.querySelector('[data-act=settings-save]');
  const text=button.getAttribute('aria-disabled')==='true'&&button.title||(!names.length?'已保存':names.length===1?names[0]+'有修改':names.length+' 个分区有修改');
  if(status.textContent!==text)status.textContent=text;
  const summary=root.querySelector('[data-pref-summary]');
  const mode=plan.finalReviewMaxTurns?'已开启独立终审':plan.autoReview?'自动回看首版':'仅本地检测';
  const label=names.includes('分享与审片')?'保存后 · '+mode.replace('已开启',''):mode;
  if(summary.textContent!==label)summary.textContent=label;
  summary.classList.toggle('with-review',!!plan.finalReviewMaxTurns);
}
