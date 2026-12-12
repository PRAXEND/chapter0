import {guideControls,bindGuides} from './monitor-guides.js';
import {displayOptions,changeDisplay} from './workspace.js';
import {sheet,escapeText} from './track-panel.js';
const levels={auto:'自动',source:'原画',half:'1/2',quarter:'1/4',proxy:'代理'};
const values=(map,current)=>Object.entries(map).map(([key,label])=>`<option value="${key}"${key===current?' selected':''}>${label}</option>`).join('');
export function monitorTools(){
  const {preview,fit}=displayOptions();
  return `<select id="monitor-quality" title="播放精度 · 不影响成片" aria-label="播放精度">${values(levels,preview)}</select>
    <select id="monitor-fit" aria-label="预览缩放" title="放大后拖动平移，双击还原">${values({fit:'适应',100:'100%',150:'150%',200:'200%'},fit)}</select>${guideControls()}`;
}

export function bindMonitorTools(monitor,p,api,report,refresh,view,player){
  const screen=monitor.querySelector('.screen'),viewport=screen.parentElement;
  const zoom=monitor.querySelector('#monitor-fit'),quality=monitor.querySelector('#monitor-quality');
  let dx=0,dy=0,origin=null;
  quality.onchange=()=>changeDisplay({preview:quality.value});
  const apply=()=>{
    const value=zoom.value;
    const bounds=viewport.getBoundingClientRect(),width=screen.clientWidth,height=screen.clientHeight;
    const scale=value==='fit'||!width?1:Math.max(1,p.profile.width/width/window.devicePixelRatio)*Number(value)/100;
    const x=Math.max(0,(width*scale-bounds.width)/2),y=Math.max(0,(height*scale-bounds.height)/2);
    dx=Math.min(x,Math.max(-x,dx));dy=Math.min(y,Math.max(-y,dy));
    screen.classList.toggle('zoomed',scale>1);
    screen.style.transform=scale>1?'translate('+dx+'px,'+dy+'px) scale('+scale+')':'';
  };
  zoom.onchange=()=>{dx=dy=0;changeDisplay({fit:zoom.value});apply();};
  screen.ondblclick=()=>{zoom.value='fit';zoom.onchange();};
  screen.onpointerdown=e=>{
    if(!screen.classList.contains('zoomed')||e.target.closest('button')||e.button!==0)return;
    e.preventDefault();origin={x:e.clientX-dx,y:e.clientY-dy};screen.setPointerCapture(e.pointerId);
  };
  screen.onpointermove=e=>{if(origin){dx=e.clientX-origin.x;dy=e.clientY-origin.y;apply();}};
  screen.onlostpointercapture=()=>{origin=null;};
  const observer=new ResizeObserver(apply);observer.observe(viewport);
  const button=document.getElementById('manage-proxies');
  if(button){
    button.hidden=false;
    button.onclick=()=>{document.getElementById('layout-popup')?.hidePopover?.();manageProxies(p,api,report,refresh);};
  }
  const release=bindGuides({monitor,screen,view,player,p,quality,zoom});
  return ()=>{release();observer.disconnect();if(button){button.onclick=null;button.hidden=true;}};
}

export function manageProxies(p,api,report,refresh){
  const route='/api/projects/'+encodeURIComponent(p.id)+'/proxies';
  const controller=new AbortController(),{signal}=controller;
  let changed=false,busy=false;
  const dialog=sheet({title:'本地视频代理',confirm:'生成所选代理',
    content:`<p class="help">代理只用于播放画面。声音、导出和独立终审都用原片。源帧率与工程不同或有变速时会沿用原片。</p>
      <div class="proxy-list" aria-busy="true"></div><p class="help" role="status"></p>`,
    extra:'<button type="button" data-clear>清理所选</button>',
    init(f,close){
      const list=f.querySelector('.proxy-list'),msg=f.querySelector('[role=status]'),clear=f.querySelector('[data-clear]'),go=f.querySelector('.primary');
      const checked=()=>[...list.querySelectorAll('input:checked')];
      const state=()=>{
        const boxes=checked();
        go.disabled=busy||!boxes.some(n=>!n.dataset.ready);
        clear.disabled=busy||!boxes.some(n=>n.dataset.ready);
      };
      async function listFiles(){
        const items=await api(route,undefined,{signal});
        list.innerHTML=items.map(a=>{
          const note=!a.eligible?'无需或不适用':a.ready?(a.size/1048576).toFixed(1)+' MB':'待生成';
          return `<label><input type="checkbox" data-asset="${escapeText(a.id)}" ${a.ready?'data-ready="1"':a.eligible?'checked':'disabled'}><span>${escapeText(a.name)}</span><small>${note}</small></label>`;
        }).join('')||'<p class="help">工程中还没有视频素材。</p>';
        list.removeAttribute('aria-busy');state();
      }
      f.process=async op=>{
        const selected=checked().filter(n=>op==='clear'?n.dataset.ready:!n.dataset.ready);
        if(!selected.length||busy)return;
        busy=true;state();list.inert=true;f.querySelector('footer [data-close]').textContent='停止';
        const failed=[];let count=0;
        try{
          for(const [i,n] of selected.entries()){
            msg.textContent=(i+1)+' / '+selected.length+' · '+n.parentElement.querySelector('span').textContent;
            try{
              await api(route,{op,id:n.dataset.asset,baseRevision:p.revision},{signal});
              count++;changed=true;
            }catch(e){if(signal.aborted)return;failed.push(msg.textContent+' '+e.message);}
          }
          await listFiles();
          msg.textContent=(op==='clear'?'已清理 ':'已生成 ')+count+' 份。'+failed.join('　');
          if(op==='prepare'&&count)msg.textContent+=' 关闭后使用代理播放。';
        }finally{busy=false;list.inert=false;state();f.querySelector('footer [data-close]').textContent='完成';}
      };
      clear.onclick=()=>f.process('clear').catch(e=>{if(!signal.aborted)report(e);});
      state();list.onchange=state;
      listFiles().catch(e=>{if(!signal.aborted)msg.textContent=e.message;});
    },
    submit(f){
      // Run outside the form's save lifecycle to keep Stop available.
      f.process('prepare').catch(e=>{if(!signal.aborted)report(e);});return false;
    }});
  dialog.addEventListener('close',()=>{controller.abort();if(changed)refresh();},{once:true});
}
