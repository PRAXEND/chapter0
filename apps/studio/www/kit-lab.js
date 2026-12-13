import {versionPair} from './version-pair.js';
import {sheet,escapeText as esc} from './track-panel.js';
import {templateCanvas} from './kit-canvas.js';
import {newTemplate} from './kit-layout.js';
import {draftSurface} from './frame-tools.js';
import {isLocked} from './tracks.js';
import {icon} from './desk.js';

const kinds={template:'动效模板',effect:'效果预设',media:'素材集',style:'风格偏好'};
const channels={video:'画面',sound:'声音',text:'文字'};
const marks={template:'fx',effect:'sliders',media:'assets',style:'style'};
const suffix=r=>r?' · v'+r.version:'';
const refOf=({id,version,sha256})=>({id,version,sha256});
const stampOf=({id,version,sha256,name,kind})=>({id,version,sha256,name,kind});
const keyOf=r=>r&&r.id+'@'+r.version;
const btn=(action,label,cls='',off=false)=>`<button type="button" class="${cls}" data-kit="${action}" ${off?'disabled':''}>${esc(label)}</button>`;
const toggle=(key,title,checked=false)=>`<label class="desk-toggle"><input type="checkbox" data-opt="${key}" ${checked?'checked':''}>${esc(title)}</label>`;
const hint=s=>`<p class="kit-help">${esc(s)}</p>`;
const heading=s=>`<h3>${esc(s)}</h3>`;
const nameField=name=>`<label>名称<input type="text" data-kit-name maxlength="64" value="${esc(name)}" placeholder="便于下次搜索"></label>`;
const desc=card=>card.kind==='template'?card.count+' 层 · '+(card.duration/card.fps).toFixed(2)+' 秒':
  card.kind==='style'?(card.base==='henry-hot-news'?'热点资讯':'技术科普')+(card.default?' · 默认':''):
  card.kind==='effect'?channels[card.channel]:card.count+' 项'+(card.linked?'':' · 待关联');
const kindText={template:'从图文和字幕开始。用动作帧把整组标注对齐到画面。',effect:'保存画面、音频或字幕样式。应用时保留其他通道。',
  media:'把一组素材、来源和标签放在一起，下次可按指纹复用。',style:'只记住你确认的处理。基础风格与已完成的工程保持原样。'};
const canUse=(p,c,channel)=>c&&!isLocked(p,c)&&(channel==='video'?c.track==='video':
  channel==='text'?c.text&&!c.motion&&['graphic','caption'].includes(c.track):p.assets.some(a=>a.hasAudio&&a.id===c.assetId));
const pickTitle=c=>c.text?.slice(0,25)||c.motion?.componentId||c.shape||({video:'画面',music:'音乐',graphic:'图形',narration:'声音'})[c.track]||'图层';
const assetPick=(k,name,info,checked)=>`<label class="kit-choice"><input type="checkbox" value="${esc(k)}" ${checked?'checked':''}>
  <span>${esc(name)}<small>${esc(info)}</small></span></label>`;

// A single sheet owns every preview, query and pending mutation. Its original
// revision is also checked server-side, including after a large media copy.
export function creativePanel({p,view,signal},selected=[],{reload,components=[],kind:initial='template',onDefaults}={}){
  let kind=initial,offset=0,rows=[],active,panel,propose,save,canvas,main,sidebar,notice,danger,apply,query;
  const core=new AbortController(),life=core.signal;
  const url='/api/projects/'+encodeURIComponent(p.id);
  const anchor=selected[0];
  const graphics=selected.filter(c=>['graphic','caption'].includes(c.track)&&!c.adjustment);
  const single=selected.length===1?anchor:undefined;
  let closed=false,busy=false,edited=false,defer;
  const reset=()=>{
    panel?.abort();panel=new AbortController();
    propose=null;save=null;canvas=null;apply=null;active=null;edited=false;
    main?.parentElement.querySelector(':scope > .kit-actions')?.remove();main?.replaceChildren();main?.scrollTo(0,0);
    danger.hidden=true;
    for(const item of sidebar.querySelectorAll('[aria-current]'))item.removeAttribute('aria-current');
  };
  const shutdown=()=>{if(!closed){closed=true;clearTimeout(defer);panel?.abort();core.abort();}};
  const error=reason=>{
    if(life.aborted)return;
    danger.hidden=!reason;danger.textContent=reason||'';
  };
  async function request(data,localSignal=life){
    const res=await fetch(url+'/creative',{method:'POST',signal:localSignal,headers:{'Content-Type':'application/json'},
      body:JSON.stringify({baseRevision:p.revision,...data})});
    const response=await res.json();
    if(!res.ok)throw Error(response.error||'未能读取个人库。');
    return response;
  }
  const content=`<div class="kit-tabs" role="group" aria-label="个人库分类">${Object.entries(kinds).map(([k,v])=>
    `<button type="button" data-kind="${k}">${esc(v)}</button>`).join('')}</div>
    <section class="kit-columns"><aside class="kit-shelf"><div class="kit-line"><input type="search" data-kit-query placeholder="找名称、内容或标签" aria-label="检索个人库">
      ${btn('new','＋ 新建','primary')}</div><div class="kit-line">${toggle('history','含旧版和归档')}
      <label class="kit-import">导入<input type="file" accept=".json,application/json" hidden></label></div>
      <div class="kit-index" role="group" aria-label="个人库条目"></div><div class="kit-pages"></div>
      <p class="kit-help">本机个人库 · 导出的清单不含原片、授权凭证或脚本。</p></aside>
      <div class="kit-detail"><div class="kit-entry"></div></div></section><small data-kit-notice role="status"></small>`;
  const dialog=sheet({title:'个人创作库',content,signal,confirm:'完成',submit:()=>false,init(f,close){
    const $=k=>f.querySelector(k),get=k=>main.querySelector(k),checked=k=>get('[data-opt="'+k+'"]')?.checked;
    f.noValidate=true;
    main=$('.kit-entry');sidebar=$('.kit-index');notice=$('[data-kit-notice]');danger=$('[role=alert]');query=$('[data-kit-query]');
    const history=$('[data-opt="history"]'),importer=$('.kit-import input');
    f.closest('dialog').classList.add('kit-lab');
    f.querySelector('footer').remove();
    const say=msg=>{notice.textContent=msg||'';};
    const verify=()=>{if(panel?.signal.aborted||life.aborted)throw new DOMException('已取消','AbortError');};
    const perform=async(fn)=>{
      if(busy||life.aborted)return;
      busy=true;error('');say('');clearTimeout(defer);
      const cols=$('.kit-columns'),tabs=$('.kit-tabs');
      cols.inert=tabs.inert=true;
      try{await fn();}
      catch(e){if(e.name!=='AbortError')error(e.message);}
      finally{
        const actions=main.querySelector('.kit-actions');
        if(actions)main.parentElement.append(actions);
        cols.inert=tabs.inert=false;busy=false;
      }
    };
    const actions=html=>`<div class="kit-actions">${html}</div>`;
    const saveButtons=ref=>actions(btn('save',ref?'保存新版':'存入个人库','primary')+(ref?btn('new-copy','另存一份'):''));
    async function refresh(ref,first=false){
      const {items,total,nextOffset}=await request({part:'list',kind,query:query.value.trim(),history:history.checked,offset,count:24});
      rows=items;
      for(const b of f.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',String(b.dataset.kind===kind));
      sidebar.innerHTML=items.length?items.map((c,i)=>`<button type="button" class="kit-card" data-card="${i}">
        <span class="kit-emblem" data-tone="${kind}">${icon(marks[kind])||icon('fx')}</span>
        <span><strong>${esc(c.name)}</strong><small>v${c.version} · ${esc(desc(c))}${c.draft?' · 本片草稿':''}${c.archived?' · 已归档':''}</small></span></button>`).join(''):
        hint(query.value.trim()?'没有匹配的条目。':'还没有'+kinds[kind]+'，从右侧开始。');
      $('.kit-pages').innerHTML=offset||nextOffset?btn('back','上一页','',!offset)+`<small>${offset+1}–${offset+items.length} / ${total}</small>`+btn('next','下一页','',!nextOffset):'';
      const toOpen=ref||first&&items[0];
      if(toOpen)await detail(toOpen);
      else if(!edited||first)welcome();
    }
    function welcome(){
      reset();
      const primary={template:'新建动效模板',effect:'从片段提取',media:'新建素材集',style:'记录风格偏好'}[kind];
      main.innerHTML=`<div class="kit-start"><div class="kit-sigil">${icon(marks[kind])||icon('fx')}</div>${heading(kinds[kind])}
        ${hint(kindText[kind])}${btn('new',primary,'primary')}
        ${kind==='template'&&graphics.length?btn('blank','从空白模板开始'):''}
        ${kind==='style'&&p.creativeProfile?hint('本片已固定 '+p.creativeProfile.name+suffix(p.creativeProfile))+btn('unpin','本片停用偏好'):''}</div>`;
    }
    async function editTemplate(spec,previous,name,omit=[],origin){
      reset();edited=true;
      main.innerHTML=heading(previous?'编辑动效模板':'制作动效模板')+nameField(name)+
        hint('在画面内点按或拖动所选层。下方滑杆查看合成帧，◆ 标记动作在工程中的帧号。')+
        '<div data-workarea></div>'+saveButtons(previous);
      canvas=templateCanvas(get('[data-workarea]'),{p,view,components,spec,signal:panel.signal,previous,origin,omit,report:error});
      save=()=>({spec:canvas.spec,previous});
    }
    async function newEffect(previous){
      reset();edited=true;
      const c=single;
      if(!c||c.shape||c.adjustment||c.motion)throw Error('请在时间线中只选一个画面、音频、字幕或普通标题。');
      const asset=p.assets.find(a=>a.id===c.assetId),options=[];
      if(c.track==='video')options.push('video');
      if(asset?.hasAudio)options.push('sound');
      if(c.text)options.push('text');
      if(!options.length)throw Error('此片段未包含可保存的效果。');
      main.innerHTML=heading('保存效果预设')+nameField(previous?.name||'')+hint('从「'+(asset?.name||pickTitle(c))+'」提取，原片和当前剪辑保留原状。')+
        `<label>效果类别<select data-channel>${options.map(k=>`<option value="${k}">${channels[k]}</option>`).join('')}</select></label>`+
        hint('画面预设包含蒙版、画面调整、镜头特效和动画曲线。声音预设包含片段处理和音量包络。')+saveButtons(previous);
      save=()=>({ids:[c.id],channel:get('[data-channel]').value,previous});
    }
    function newMedia(previous,prior){
      reset();edited=true;
      const preferred=new Set(prior?.items?.map(a=>a.sha256)||[]);
      const assets=p.assets.filter(a=>!a.source?.sourceVoice&&a.source?.role!=='voice-reference'&&a.id!==p.settings?.voiceReferenceAssetId&&a.sha256!==p.settings?.referenceHash);
      const catalog=new Map(p.timeline.catalog?.map(c=>[c.id,c])||[]);
      main.innerHTML=heading('整理素材集')+nameField(previous?.name||'')+
        hint('选择本片可复用的原件。放入个人库后，允许使用外部素材的工程可由 Codex 按需导入。')+
        `<div class="kit-line"><input type="search" data-filter placeholder="按名称、分箱或标签筛选" aria-label="筛选素材">${btn('all','选择结果')}</div>
        <div class="kit-checks">${assets.map(a=>{
          const c=catalog.get(a.id);
          return assetPick(a.id,a.name,[c?.folder,...c?.tags||[],a.source?.credit,a.source?.license].filter(Boolean).join(' · ')||a.kind,
            preferred.has(a.sha256)||selected.some(k=>k.assetId===a.id));
        }).join('')||hint('请先导入素材。')}</div>`+saveButtons(previous);
      get('[data-filter]').oninput=e=>{
        const q=e.target.value.toLowerCase().trim();
        for(const label of main.querySelectorAll('.kit-choice'))label.hidden=!label.textContent.toLowerCase().includes(q);
      };
      save=()=>({ids:values(),previous});
    }
    function values(){return Array.from(main.querySelectorAll('.kit-checks input:checked'),n=>n.value);}

    async function newStyle(previous,prior){
      reset();edited=true;
      const {dimensions}=await request({part:'list',kind:'style',count:1});
      const source=prior||p.creativeProfile?.spec;
      const refs=(await request({part:'list',count:100})).items.filter(c=>['template','effect'].includes(c.kind)&&!c.draft);
      if(source)for(const old of source.preferred||[])if(!refs.some(c=>keyOf(c)===keyOf(old)))refs.push(old);
      const captions=p.timeline.clips.filter(c=>c.track==='caption'&&c.style);
      const example=p.revision>1;
      main.innerHTML=heading('以后这个风格也这样做')+nameField(previous?.name||'')+
        hint(p.style.name+' · v'+p.style.version+'。只写希望换题材后继续沿用的做法，保存后可单独设为默认。')+
        (example?`<div class="kit-proof"><div class="kit-line">
          <label>与版本比较<input type="number" step="1" min="1" max="${p.revision-1}" value="${p.revision-1}" data-before></label>
          ${btn('diff','查看改动')}</div><small data-difference></small><div class="kit-pair"></div><div data-tips></div>
          ${toggle('evidence','保留这次改动的指纹和类别')}</div>`:'')+
        `<div class="kit-fields kit-rules">${Object.entries(dimensions).map(([k,v])=>
          `<label>${esc(v)}<textarea data-rule="${k}" maxlength="700" rows="2" placeholder="可选">${esc(source?.rules?.[k]||'')}</textarea></label>`).join('')}</div>
          <label>后续新字幕的样式<select data-caption><option value="">使用基础风格</option>
          ${source?.caption?'<option value="old" selected>保留已有偏好</option>':''}
          ${captions.map((c,i)=>`<option value="${i}">${c.start}f · ${esc(pickTitle(c))}</option>`).join('')}</select></label>
          <label>新工程混音<select data-mix><option value="">使用基础风格</option>
          ${source?.buses?'<option value="old" selected>保留已有偏好</option>':''}
          <option value="current">沿用当前总线参数，略去静音、独听和时间点</option></select></label>`+
        (refs.length?`<details><summary>优先使用的模板和效果</summary><div class="kit-checks">${refs.map((c,i)=>
          assetPick(i,c.name+suffix(c),kinds[c.kind],source?.preferred?.some(k=>keyOf(c)===keyOf(k)))).join('')}</div></details>`:'')+
        saveButtons(previous);
      let observed,pair;
      propose=async()=>{
        const before=get('[data-before]').valueAsNumber;
        const result=await request({part:'changes',fromRevision:before},panel.signal);
        observed=before;pair?.abort();pair=new AbortController();
        const owner=pair;
        panel.signal.addEventListener('abort',()=>owner.abort(),{once:true});
        const {count,first,last,example:{dimensions:labels}}=result;
        get('[data-opt="evidence"]').disabled=!labels.length;
        get('[data-opt="evidence"]').checked=false;
        get('[data-difference]').textContent=labels.length?'r'+before+' → r'+p.revision+' · '+count+' 个片段 · '+labels.join('、'):'两个版本之间没有可记录的剪辑修改。';
        const tips=get('[data-tips]');
        tips.innerHTML=result.suggestions.map(({reason,text},i)=>`<div><span><small>${esc(reason)}</small>${esc(text)}</span>
          <button type="button" data-tip="${i}">采用</button></div>`).join('');
        tips.onclick=e=>{
          const b=e.target.closest('[data-tip]');if(!b)return;
          const {key,text}=result.suggestions[Number(b.dataset.tip)];
          const field=get('[data-rule="'+key+'"]');
          if(!field.value.includes(text)){
            const combined=[field.value,text].filter(Boolean).join('\n');
            if(combined.length>700){error('这项偏好最多 700 字，请先精简。');return;}
            field.value=combined;
          }
          b.textContent='已填入';field.focus();get('[data-opt="evidence"]').checked=true;
        };
        const pairNode=get('.kit-pair');
        pairNode.replaceChildren();
        if(last>first)versionPair(pairNode,p,{before,first,last,frame:view.frame,signal:pair.signal});
      };
      if(example){
        get('[data-before]').oninput=()=>{
          observed=null;get('[data-opt="evidence"]').disabled=true;get('[data-opt="evidence"]').checked=false;
          pair?.abort();get('.kit-pair').replaceChildren();get('[data-tips]').replaceChildren();get('[data-difference]').textContent='点击查看改动以重新核对。';
        };
        await propose();
      }
      save=async()=>{
        const rules=Object.fromEntries(Array.from(main.querySelectorAll('[data-rule]'),n=>[n.dataset.rule,n.value.trim()]).filter(([,s])=>s));
        const selected=get('[data-caption]').value,mix=get('[data-mix]').value;
        const params={kind:'style',part:'capture',rules,preferred:values().map(k=>stampOf(refs[k])),
          captionId:captions[selected]?.id,mix:mix==='current',fromRevision:checked('evidence')?observed:undefined};
        const {spec}=await request(params);
        if(selected==='old')spec.caption=source.caption;
        if(mix==='old')spec.buses=source.buses;
        if(!spec.example&&source?.example)spec.example=source.example;
        return {spec,previous};
      };
    }
    async function create(blank=false,previous,prior){
      if(kind==='media')return newMedia(previous,prior);
      if(kind==='style')return newStyle(previous,prior);
      if(kind==='effect')return newEffect(previous);
      if(prior)return editTemplate(prior,previous,previous.name);
      if(blank||!graphics.length)return editTemplate(newTemplate(p),null,'');
      const ids=graphics.map(c=>c.id);
      const at=Math.min(...graphics.map(c=>c.start));
      const end=Math.max(...graphics.map(c=>c.start+c.duration));
      const cue=view.frame>=at&&view.frame<end?view.frame-at:0;
      const {spec}=await request({part:'capture',kind,ids,cue});
      return editTemplate(spec,null,'',ids,at);
    }
    function effectPreview(c,card){
      const area=get('[data-workarea]');
      const at=Math.max(c.start,Math.min(view.frame,c.start+c.duration-1));
      area.innerHTML=`<div class="kit-preview" style="--ratio:${p.profile.width/p.profile.height}"><div class="kit-board">
        <img alt="效果在所选片段上的试用画面"></div></div>
        <div class="kit-line"><input data-effect-time type="range" aria-label="试用效果位置" min="${c.start}" max="${c.start+c.duration-1}" value="${at}"><small></small></div>`;
      const surface=draftSurface({p,signal:panel.signal,image:area.querySelector('img'),status:area.querySelector('small'),route:'creative'});
      const slider=get('[data-effect-time]');
      slider.oninput=()=>surface.show({part:'preview',ref:refOf(card),clipId:c.id,frame:Number(slider.value)},75);
      slider.oninput();
    }
    async function detail(ref){
      reset();
      const {card,spec}=await request({part:'list',ref:refOf(ref)},panel.signal);
      verify();active={card,spec};
      const idx=rows.findIndex(r=>keyOf(r)===keyOf(card));
      if(idx>=0)sidebar.children[idx]?.setAttribute('aria-current','true');
      let info='',buttons='',ready=false;
      const pinned=keyOf(p.creativeProfile)===keyOf(card);
      if(card.archived)info=hint('已归档。工程中的图层和风格快照仍可使用。');
      else if(kind==='template'){
        info=hint('◆ 为动作在工程中的帧号。调整文案后，展开成可继续编辑的图层。')+'<div data-workarea></div>';
        buttons=btn('apply','放入时间线','primary');
      }else if(kind==='effect'){
        const eligible=selected.filter(c=>canUse(p,c,card.channel));
        ready=eligible.length===1;
        info=hint(channels[card.channel]+' · '+Object.keys(spec.values).map(k=>({
          pictureEffects:'镜头特效',pictureAdjust:'调色',mask:'蒙版',envelope:'关键帧',fit:'适配方式',audioAdjust:'声音处理',gain:'音量',style:'排版'
        })[k]).join('、'))+(ready?hint('应用到「'+pickTitle(eligible[0])+'」。'):'')+
          (ready&&card.channel!=='sound'?'<div data-workarea></div>':ready?'':hint('请在时间线中只选择一个匹配的未锁定片段。'));
        if(ready)apply=()=>({clipId:eligible[0].id});
        buttons=btn('apply','应用到所选片段','primary',!ready);
      }else if(kind==='media'){
        info=hint(card.linked?'按指纹复制到本片，已导入的原件会跳过。':'清单中没有原片。导入原件后，可在这里按指纹关联。')+
          `<div class="kit-checks">${spec.items.map(m=>assetPick(m.sha256,m.name,
            [m.folder,...m.tags,m.credit,m.license,m.url,m.sourceUrl].filter(Boolean).join(' · ')||m.kind,true)).join('')}</div>`;
        buttons=btn('reuse','导入所选原片','primary',!card.linked)+btn('bind','关联本片原件');
      }else{
        const {dimensions}=await request({part:'list',kind,count:1});
        const compatible=spec.base.id===p.style.id;
        info=hint((pinned?'本工程已固定这一版。':'')+(compatible?'应用只影响后续创作。':'本条属于另一个风格，切换对应风格后可用。'))+
          `<dl>${Object.entries(spec.rules).map(([k,v])=>`<dt>${esc(dimensions[k])}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`+
          (spec.example?hint('修改依据 · '+spec.example.dimensions.join('、')):'')+
          (spec.caption?hint('已保存字幕样式'):'')+(spec.buses?hint('已保存混音设置'):'')+
          (spec.preferred?.length?hint('优先使用 · '+spec.preferred.map(c=>c.name+suffix(c)).join('、')):'');
        buttons=btn(pinned?'unpin':'style',pinned?'本片停用':'用于本片','primary',!compatible)+
          btn(card.default?'clear-default':'default',card.default?'取消后续默认':'后续同风格默认','',!compatible);
      }
      main.innerHTML=`<div class="kit-head">${heading(card.name)}<small>v${card.version} · ${desc(card)}</small></div>`+
        (card.draft?hint('Codex 在本工程创建的草稿。存入个人库后，其他工程才能复用。'):'')+info+
        actions(buttons+(card.draft&&!card.archived?btn('publish','存入个人库'):'')+
          (!card.archived&&(!card.base||card.base===p.style.id)?btn('edit',kind==='effect'?'从当前片段更新':'编辑新版'):'')+
          btn('export','导出清单')+btn(card.archived?'restore':'archive',card.archived?'恢复':'归档'));
      if(card.archived)return;
      if(kind==='template'){
        canvas=templateCanvas(get('[data-workarea]'),{p,view,components,ref:refOf(card),spec:structuredClone(spec),signal:panel.signal,report:error});
        apply=canvas.getParams;
      }
      if(kind==='effect'&&ready&&card.channel!=='sound')effectPreview(selected.find(c=>canUse(p,c,card.channel)),card);
    }

    async function act(key){
      const ref=active&&refOf(active.card);
      if(key==='new'||key==='blank')return create(key==='blank');
      if(key==='all'){
        for(const c of main.querySelectorAll('.kit-choice:not([hidden]) input'))c.checked=true;
        return;
      }
      if(key==='edit'){
        const {card,spec}=active;
        return create(false,stampOf(card),canvas?.spec||spec);
      }
      if(key==='diff')return propose();
      if(key==='save'||key==='new-copy'){
        const name=get('[data-kit-name]').value.trim();
        if(!name)throw Error('请为这一项命名。');
        const body=await save();
        if(key==='new-copy')delete body.previous;
        const {item}=await request({part:'save',kind,name,...body});
        query.value='';offset=0;edited=false;
        await refresh(item);
        say('已保存「'+item.name+'」'+suffix(item)+'。');
        return;
      }
      if(key==='next'||key==='back'){offset+=key==='next'?24:-24;return refresh(null,true);}
      if(key==='export'){
        const file=await request({part:'export',ref,toFinder:true});
        say('已在访达中显示 '+file.filename);return;
      }
      if(key==='reuse'||key==='apply'||key==='style'||key==='unpin'){
        const body=key==='reuse'?{hashes:values()}:key==='apply'?apply():{};
        say(key==='reuse'?'正在核对原件并复制…':'正在更新工程…');
        const {project,info}=await request({part:key==='unpin'?'style':key,ref:key==='unpin'?null:ref,...body});
        if(info?.ids?.[0])view.selected=info.ids[0];
        if(info?.start!=null)view.frame=info.start;
        if(life.aborted||project.id!==p.id)return;
        close();await reload?.(info);return;
      }
      if(['bind','archive','restore','default','clear-default','publish'].includes(key)){
        await request({part:key==='restore'?'archive':key,restore:key==='restore',ref});
        if(['default','clear-default','archive'].includes(key))await onDefaults?.();
        await refresh(key==='archive'&&!history.checked?null:ref,true);
        say(({bind:'已按原件指纹关联。',archive:'已归档，可在旧版中恢复。',restore:'已恢复。',default:'今后新建同风格工程会固定这一版。',
          'clear-default':'后续新工程将使用基础风格。',publish:'已存入个人库。'})[key]);
      }
    }
    f.addEventListener('click',e=>{
      const b=e.target.closest('button[data-kit],button[data-card],button[data-kind]');
      if(!b||busy)return;
      e.preventDefault();
      const {kit,card,kind:next}=b.dataset;
      perform(async()=>{
        if(next){kind=next;query.value='';offset=0;await refresh(null,true);}
        else if(card!=null)await detail(rows[Number(card)]);
        else await act(kit);
      });
    });
    f.addEventListener('keydown',e=>{
      if(e.key==='Enter'&&e.target.matches('input:not([type=checkbox])'))e.preventDefault();
    });
    const filter=()=>{offset=0;clearTimeout(defer);defer=setTimeout(()=>perform(()=>refresh(null,!edited)),190);};
    query.oninput=history.onchange=filter;
    importer.onchange=()=>{
      const file=importer.files[0];
      importer.value='';if(!file)return;
      perform(async()=>{
        if(file.size>1048576)throw Error('清单超过 1 MB。');
        let pack;
        try{pack=JSON.parse(await file.text());}catch{throw Error('请选择有效的 .vstkit.json 文件。');}
        const {item}=await request({part:'import',pack});
        kind=item.kind;query.value='';offset=0;await refresh(item);
        say('已导入「'+item.name+'」'+suffix(item)+'。');
      });
    };
    perform(()=>refresh(null,true));
  }});
  dialog.addEventListener('close',shutdown,{once:true});
  signal?.addEventListener('abort',shutdown,{once:true});
  return dialog;
}
