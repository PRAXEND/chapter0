import {bindMeters,meterPanel} from './audio-meter.js';
import {icon} from './desk.js';
import {audioRole,lanesOf,laneOf,roles,stockLanes,groupBounds} from './tracks.js';

export const escapeText=s=>String(s??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const disabled=state=>state?' disabled':'';
const checked=state=>state?' checked':'';
const glyph={video:'picture',music:'music',narration:'sound',graphic:'fx',caption:'caption'};
const field=(name,label,text,max=64)=>`<label>${label}<input name="${name}" value="${escapeText(text)}" maxlength="${max}" required></label>`;
const toggle=(name,label,on)=>`<label class="desk-toggle"><input type="checkbox" name="${name}"${checked(on)}>${label}</label>`;
const paint=(value='#79cbb9')=>`<label class="row-color">标色<input name="color" type="color" value="${escapeText(value)}"></label>`;
const danger=(label,off=false)=>`<button name="remove" type="submit" class="danger" formnovalidate${disabled(off)}>${label}</button>`;

// Every sheet has a revision-bound owner. Reject stale writes and remove listeners
// if the project is switched while a dialog is open.
export function sheet({title,content,confirm='保存',submit,extra='',signal,init}){
  const d=document.createElement('dialog');
  d.className='editor-sheet';d.setAttribute('aria-label',title);
  d.innerHTML=`<form><div class="sheet-head"><h2 tabindex="-1" autofocus>${escapeText(title)}</h2><button class="sheet-guide" type="button" data-guide="current" title="查看本工具的使用说明" aria-label="查看本工具的使用说明">?</button><button type="button" data-close aria-label="关闭">×</button></div>
    ${content}<p role="alert" hidden></p><footer>${extra}<span></span><button type="button" data-close>取消</button>
    <button type="submit" class="primary">${confirm}</button></footer></form>`;
  const f=d.firstElementChild,note=d.querySelector('[role=alert]');
  const close=()=>{d.close();d.remove();signal?.removeEventListener('abort',close);};
  d.onclose=()=>{d.remove();signal?.removeEventListener('abort',close);document.dispatchEvent(new Event('sheet-closed'));};
  signal?.addEventListener('abort',close,{once:true});
  for(const b of d.querySelectorAll('[data-close]'))b.onclick=close;
  f.onsubmit=async e=>{
    e.preventDefault();if(f.inert)return;
    f.inert=true;note.hidden=true;
    try{const shouldClose=await submit(f,e.submitter?.name,close);if(shouldClose!==false)close();}
    catch(error){note.textContent=error.message;note.hidden=false;}
    finally{f.inert=false;}
  };
  document.body.append(d);init?.(f,close);d.showModal();return d;
}

export function laneHead(lane,target){
  const {role,name,id,locked}=lane,audio=['narration','music'].includes(role);
  const button=(op,label,on,html,off=locked,cls='')=>`<button type="button" data-track-op="${op}" class="${cls}" data-id="${escapeText(id)}"
    aria-label="${escapeText(name+' · '+label)}" title="${escapeText(label)}"${on==null?'':' aria-pressed="'+!!on+'"'}${disabled(off)}>${html}</button>`;
  return `<span class="tl-label">${button('target','设为'+roles[role]+'的放入目标',target,icon(glyph[role]),locked,'tl-destination')}
    ${button('settings',name+' · 轨道设置',null,escapeText(name),false,'tl-name')}
    <span class="tl-track-actions">
    ${audioRole(role)?button('solo','独听',lane.solo,'S'):''}
    ${button('toggle',audio?'静音':'隐藏',audio?lane.muted:lane.hidden,icon(audio?lane.muted?'mute':'speaker':lane.hidden?'eye-off':'eye'))}
    ${button('lock',locked?'解锁轨道':'锁定轨道',locked,icon(locked?'locked':'unlocked'),false)}</span></span>`;
}

export function laneEditor({p,view,commit,signal},id){
  const lanes=lanesOf(p),l=lanes.find(k=>k.id===id),isStock=stockLanes.some(k=>k.id===id);
  const index=lanes.indexOf(l),empty=!p.timeline.clips.some(c=>laneOf(c)===id);
  const insertion=key=>Math.max(0,lanes.findIndex(k=>k.role===key));
  const suggestion=key=>roles[key]+' '+(lanes.filter(k=>k.role===key).length+1);
  const role=l?.role||'video';
  sheet({signal,title:l?'轨道设置':'新建轨道',confirm:l?'保存':'添加轨道',
    content:`<fieldset${disabled(l?.locked)}>
      ${l?'':`<label>轨道用途<select name="role">${Object.entries(roles).map(([k,name])=>`<option value="${k}">${name}</option>`).join('')}</select></label>`}
      <div class="name-color">${field('title','轨道名称',l?.name||suggestion(role))}${paint(l?.color||'#82d3bf')}</div>
      <label>排列位置<select name="order">${lanes.filter(k=>k!==l).map((k,i)=>`<option value="${i}">在「${escapeText(k.name)}」上方</option>`).join('')}
      <option value="${lanes.length-Number(!!l)}">最下方</option></select></label>
      <div class="switches">${toggle('sync','参与全轨插入和区间剪辑',l?.sync!==false)}
      ${toggle('target','将素材默认放入这条轨道',!l||(view.targets?.[role]??role)===id)}</div></fieldset>
      <p class="help">${l?.locked?'请点轨道上的锁图标解锁。':'同类轨道中，上方的画面覆盖下方。字幕和动效始终位于画面上方。'}</p>`,
    extra:l&&!isStock?danger(empty?'移除空轨':'有片段',!empty||l.locked):'',
    init(f){
      const fields=f.elements;fields.order.value=String(l?index:insertion(role));
      if(l?.locked)f.querySelector('.primary').disabled=true;
      if(!l)fields.role.onchange=()=>{
        const next=fields.role.value;
        if(Object.keys(roles).some(k=>fields.title.value===suggestion(k)))fields.title.value=suggestion(next);
        fields.order.value=String(insertion(next));
      };
    },
    async submit(f,key){
      if(key==='remove')return commit([{op:'lane-remove',id}],p.revision,()=>{if(view.targets?.[role]===id)delete view.targets[role];});
      const x=f.elements,at=Number(x.order.value),target=x.target.checked,selected=l?.id||crypto.randomUUID(),purpose=l?.role||x.role.value;
      const update={name:x.title.value.trim(),sync:x.sync.checked};
      if(x.color.value!==(l?.color||'#82d3bf'))update.color=x.color.value;
      const ops=l?[{op:'lane-update',id,changes:update},...at===index?[]:[{op:'lane-move',id,index:at}]]:
        [{op:'lane-add',lane:{id:selected,role:purpose,...update},index:at}];
      await commit(ops,p.revision,()=>{
        view.targets??={};
        if(target)view.targets[purpose]=selected;
        else if(view.targets[purpose]===selected)delete view.targets[purpose];
      });
    }});
}

export function markerEditor({p,commit,signal},marker,format,jump){
  sheet({signal,title:'时间线标记',content:`<div class="name-color"><label>备注<input name="label" maxlength="90" value="${escapeText(marker.label)}" placeholder="在这里切到近景…"></label>${paint(marker.color||'#deb77e')}</div>
    <label>帧号<input type="number" name="frame" required min="0" max="${p.profile.fps*86400-1}" value="${marker.frame}"></label>
    <div class="marker-index">${(p.timeline.markers||[]).map(m=>`<button type="button" data-goto="${m.frame}"><span>${format(m.frame)}</span>${escapeText(m.label||'标记')}</button>`).join('')}</div>`,
    extra:danger('移除'),init(f,close){for(const b of f.querySelectorAll('[data-goto]'))b.onclick=()=>{close();jump(Number(b.dataset.goto));};},
    submit(f,key){
      const x=f.elements;
      return commit([key==='remove'?{op:'marker-remove',id:marker.id}:
        {op:'marker',marker:{id:marker.id,frame:Number(x.frame.value),label:x.label.value.trim(),color:x.color.value}}],p.revision);
    }});
}

export function groupEditor({p,commit,signal},group,format){
  const {start,end}=groupBounds(p,group);
  sheet({signal,title:group.kind==='compound'?'复合片段':'关联片段',
    content:`<p class="help">${format(start)} – ${format(end)}　·　${group.members.length} 个片段</p>
      ${field('title','名称',group.name)}
      <label>整组增益（dB）<input name="gain" type="number" min="-60" max="12" step=".1" required value="${group.gainDb||0}"></label>
      <div class="switches">${toggle('hidden','停用全部成员',group.hidden)}${toggle('muted','整组静音',group.muted)}</div>`,
    extra:danger('解除关联'),
    submit(f,key){
      const x=f.elements;
      return commit([key==='remove'?{op:'ungroup',id:group.id}:
        {op:'group-update',id:group.id,changes:{name:x.title.value.trim(),gainDb:Number(x.gain.value),muted:x.muted.checked,hidden:x.hidden.checked}}],p.revision);
    }});
}

const fader=(key,label,value,min,max,step=1,suffix='')=>`<label class="mix-row"><span>${label}</span>
  <input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-mix="${key}" aria-label="${label}">
  <output data-unit="${suffix}">${value}${suffix}</output></label>`;
export function mountMixer(root,p,view,commit,report){
  const lanes=lanesOf(p).filter(l=>audioRole(l.role)),master=p.timeline.master||{};
  const controls=(l,final=false)=>{
    const status=(key,title)=>`<button type="button" data-mix-key="${key}" aria-pressed="${!!l[key]}" title="${title}">${title}</button>`;
    return `<fieldset class="mix-channel" data-channel="${escapeText(l.id||'')}"${disabled(l.locked)}>
      <div class="channel-title"><b>${final?icon('sound')+'主输出':icon(glyph[l.role])+escapeText(l.name)}</b>
      ${final?'':status('muted','静音')+status('solo','独听')}<button type="button" data-mix-key="reset">还原</button></div>
      ${meterPanel()}
      ${fader('gainDb','增益',l.gainDb??0,-60,12,.1,' dB')}
      ${final?fader('limiter','限幅',l.limiter??-.35,-24,0,.05,' dB'):fader('pan','声像',l.pan||0,-100,100)}
      ${fader('compression','压缩',l.compression||0,0,100,1,'%')}</fieldset>`;
  };
  root.innerHTML='<button type="button" class="open-bus-mixer" title="按用途混音并试听修改前后">四路混音与试听</button><button type="button" class="open-recorder" title="从播放头开始录制本机旁白"><i></i>录制旁白</button>'+controls(master,true)+lanes.map(l=>controls(l)).join('');
  bindMeters(root,p,view);
  root.scrollTop=view.mixScroll||0;root.onscroll=()=>{view.mixScroll=root.scrollTop;};
  root.oninput=e=>{
    if(!e.target.dataset.mix)return;
    const out=e.target.nextElementSibling;out.value=e.target.value+out.dataset.unit;
  };
  const apply=async n=>{
    const row=n.closest('[data-channel]'),id=row.dataset.channel;
    const record=id?lanes.find(l=>l.id===id):master;
    const {mix,mixKey}=n.dataset;
    const changes=mix?{[mix]:Number(n.value)}:mixKey==='reset'?
      {gainDb:0,compression:0,...id?{pan:0,solo:false,muted:false}:{limiter:-.35}}:{[mixKey]:!record[mixKey]};
    view.mixScroll=root.scrollTop;root.inert=true;
    try{await commit([id?{op:'lane-update',id,changes}:{op:'master',changes}],p.revision);}
    catch(e){if(root.isConnected){mountMixer(root,p,view,commit,report);root.inert=view.pane!=='mixer';}report(e);}
  };
  root.onchange=e=>{if(e.target.dataset.mix)apply(e.target);};
  root.onclick=e=>{const n=e.target.closest('[data-mix-key]');if(n)apply(n);};
}
