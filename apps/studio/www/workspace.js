// Persist presentation preferences in the local application database. The native
// WebView is served on a new loopback port on each launch, so web storage is not durable.
const defaults={theme:'graphite',layout:'edit',preview:'auto',rail:0,left:0,right:0,density:'normal',bin:'grid',fit:'fit'};
const preferences={...defaults};
export const displayOptions=()=>({...preferences});
export function workspaceOptions(raw){
  if(!raw||Array.isArray(raw)||typeof raw!=='object'||Object.keys(raw).some(k=>!Object.hasOwn(defaults,k)))
    throw Object.assign(Error('无效的工作区设置。'),{status:422});
  const allowed={theme:['graphite','pearl'],layout:['edit','cut','focus','mix'],preview:['auto','source','half','quarter','proxy'],
    bin:['grid','rows'],density:['normal','compact','large'],fit:['fit','100','150','200']};
  for(const [key,value] of Object.entries(raw)){
    if(allowed[key]? !allowed[key].includes(value):!Number.isInteger(value)||value<0||value>5000)
      throw Object.assign(Error('请选择可用的外观和布局。'),{status:422});
  }
  return {...defaults,...raw};
}
let saveChanges=()=>{},onModeChange=()=>{};
export function changeDisplay(patch){
  const next=workspaceOptions({...preferences,...patch});
  const changed=Object.keys(patch).some(k=>next[k]!==preferences[k]);
  if(!changed)return;
  Object.assign(preferences,next);
  applyDisplay();
  saveChanges(displayOptions());
  onModeChange(patch);
}
function applyDisplay(){
  const root=document.documentElement;
  for(const key of ['theme','layout','bin','density'])root.dataset[key]=preferences[key];
  for(const [key,value] of Object.entries(preferences)){
    const el=document.getElementById('workspace-'+key);
    if(el)el.value=value;
  }
  const desk=document.querySelector('.workspace');
  for(const edge of ['left','right']){
    if(!desk)break;
    const width=preferences[edge];
    if(width)desk.style.setProperty('--'+edge+'-custom',width+'px');
    else desk.style.removeProperty('--'+edge+'-custom');
  }
  document.querySelectorAll('[data-display]').forEach(b=>{
    const active=preferences[b.dataset.display]===b.value;
    b.setAttribute('aria-pressed',String(active));
  });
}
export async function initDisplay(api,report,onChange){
  let pending=Promise.resolve();
  onModeChange=onChange;
  try{Object.assign(preferences,workspaceOptions(await api('/api/workspace')));}catch(e){report(e);}
  saveChanges=value=>{pending=pending.then(()=>api('/api/workspace',value)).catch(report);};
  document.addEventListener('change',e=>{
    if(e.target.id?.startsWith('workspace-'))changeDisplay({[e.target.id.slice(10)]:e.target.value});
  });
  document.addEventListener('click',e=>{
    const option=e.target.closest('[data-display]');
    if(option)changeDisplay({[option.dataset.display]:option.value});
    if(e.target.closest('#reset-workspace'))changeDisplay({...defaults,theme:preferences.theme});
  });
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.target.closest('input,textarea,select,[contenteditable=true]')||document.querySelector('dialog[open]')||document.documentElement.classList.contains('preview-expanded'))return;
    if(e.key==='Tab'&&!e.shiftKey&&e.altKey&&!e.metaKey&&document.querySelector('.workspace')){
      e.preventDefault();changeDisplay({layout:preferences.layout==='focus'?'edit':'focus'});
    }
  });
  applyDisplay();
}

export function workspaceMenu(icon){
  return `<button type="button" id="layout-button" popovertarget="layout-popup" title="外观与布局" aria-label="外观与布局">${icon('layout')}</button>
  <div id="layout-popup" class="glass toolbox" popover="auto">
    <h3>工作区</h3>
    <div class="display-choices">${[['edit','三栏剪辑'],['cut','精剪'],['focus','专注预览'],['mix','混音']].map(([v,t])=>`<button type="button" data-display="layout" value="${v}">${icon('layout-'+v)}${t}</button>`).join('')}</div>
    <div class="tool-setting"><span>外观</span><div class="switch"><button data-display="theme" value="graphite">${icon('moon')}石墨</button><button data-display="theme" value="pearl">${icon('sun')}珍珠</button></div></div>
    <label class="tool-setting">轨道高度<select id="workspace-density"><option value="compact">紧凑</option><option value="normal">标准</option><option value="large">放大</option></select></label>
    <label class="tool-setting">素材显示<select id="workspace-bin"><option value="grid">缩略图</option><option value="rows">列表</option></select></label>
    <label class="tool-setting">播放精度<select id="workspace-preview"><option value="auto">自动</option><option value="source">原画</option><option value="half">1/2</option><option value="quarter">1/4</option><option value="proxy">本地代理</option></select></label>
    <button type="button" hidden id="manage-proxies">管理本工程代理…</button>
    <button id="reset-workspace" type="button">恢复默认布局</button>
  </div>`;
}

// Invisible dividers occupy the existing inter-pane gutter. Clamp again on resize
// without overwriting the user's preferred widths on a second, smaller display.
export function attachDividers(desk){
  const handles=[];
  for(const edge of ['left','right']){
    const target=desk.querySelector(edge==='left'?'.media-bin':'.right-deck');
    const handle=document.createElement('div');
    handle.className='pane-grip grip-'+edge;
    handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');
    handle.setAttribute('aria-label',(edge==='left'?'素材区':'属性区')+'宽度，双击恢复');
    desk.appendChild(handle);handles.push([handle,target]);
    let anchor;
    const delta=edge==='left'?1:-1;
    const fit=n=>Math.round(Math.max(176,Math.min(innerWidth*.37,n)));
    handle.onpointerdown=e=>{
      if(e.button!==0)return;
      e.preventDefault();anchor={x:e.clientX,width:target.offsetWidth};handle.setPointerCapture(e.pointerId);
    };
    handle.onpointermove=e=>{
      if(anchor)desk.style.setProperty('--'+edge+'-custom',fit(anchor.width+delta*(e.clientX-anchor.x))+'px');
    };
    handle.onlostpointercapture=e=>{
      if(!anchor)return;
      anchor=null;
      changeDisplay({[edge]:target.offsetWidth});
    };
    handle.ondblclick=()=>changeDisplay({[edge]:0});
    handle.onkeydown=e=>{
      if(!['Home','ArrowRight','ArrowLeft'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      changeDisplay({[edge]:e.key==='Home'?0:fit(target.offsetWidth+delta*(e.key==='ArrowRight'?16:-16))});
    };
  }
  const observer=new ResizeObserver(()=>{
    for(const [handle,target] of handles){
      handle.setAttribute('aria-valuemin','150');
      handle.setAttribute('aria-valuemax',String(innerWidth));
      handle.setAttribute('aria-valuenow',String(target.offsetWidth));
    }
  });
  handles.forEach(([,area])=>observer.observe(area));
  applyDisplay();
  return ()=>{observer.disconnect();};
}
