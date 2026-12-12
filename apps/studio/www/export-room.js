import {outputGroups,formats,exportWindows,audibleLanes,exportPlan,endFrame} from './export-model.js';
import {escapeText as esc,sheet} from './track-panel.js';
import {icon} from './desk.js';
import {parseTimecode,timecode} from './timeline.js';

const status={queued:'排队中',running:'正在导出',done:'已完成',failed:'失败',interrupted:'已中断',cancelled:'已取消'};
const running=j=>['running','queued'].includes(j.status);
const taskAction=job=>job.status==='done'?['show','访达中查看']:running(job)?['cancel','停止']:['retry','重试原版本'];
const localTime=value=>new Date(value).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
function taskEntry(job){
  const [action,title]=taskAction(job),at=job.current;
  return `<article data-export-id="${esc(job.id)}"><div><strong>${esc(job.name)} · v${job.revision}</strong>
    <button type="button" data-export-action="${action}">${title}</button></div>
    <small>${localTime(job.createdAt)}　${status[job.status]} · ${job.completed} / ${job.count} 项</small>
    ${running(job)?`<progress value="${job.progress}" max="1"></progress><small>${at?esc((at.lane||at.label)+' / '+formats[at.key]):''}</small>`:''}
    ${job.error?`<small class="failure">${esc(job.error)}</small>`:''}
    ${job.items?`<details><summary>文件明细</summary>${job.items.map(o=>`<small>${esc(o.name)} · ${(o.size/1048576).toFixed(2)} MB</small>`).join('')}</details>`:''}</article>`;
}
function drawTasks(tasks,jobs,empty){
  const open=new Set([...tasks.querySelectorAll('[data-export-id]:has(details[open])')].map(el=>el.dataset.exportId));
  const html=jobs.map(taskEntry).join('')||empty;
  if(html===tasks.last)return;
  const top=tasks.scrollTop;
  tasks.innerHTML=html;tasks.last=html;
  for(const node of tasks.querySelectorAll('[data-export-id] details'))node.open=open.has(node.closest('[data-export-id]').dataset.exportId);
  tasks.scrollTop=top;
}

let watch,cycle=0;
export function watchExports(id,request){
  clearTimeout(watch);
  const button=document.querySelector('#top-actions .export-menu'),now=++cycle;
  if(!button)return;
  async function tick(){
    try{
      const jobs=await request(id,'/exports'),active=jobs.find(running);
      if(!button.isConnected||cycle!==now)return;
      const log=document.querySelector('.delivery-page .export-jobs');
      if(log&&log.dataset.project===id){
        drawTasks(log,jobs,'<p>还没有手动导出记录</p>');
        log.onclick=async e=>{
          const b=e.target.closest('[data-export-action]');if(!b||b.disabled)return;
          const job=b.closest('article').dataset.exportId,note=log.parentElement.querySelector('[role=alert]');
          b.disabled=true;note.hidden=true;
          try{
            await request(id,'/exports/'+encodeURIComponent(job)+'/'+b.dataset.exportAction,{});
            if(log.isConnected)watchExports(id,request);
          }catch(error){note.textContent=error.message;note.hidden=false;}finally{b.disabled=false;}
        };
      }
      button.classList.toggle('in-flight',!!active);
      button.title=active?'手动导出 '+Math.floor(active.progress*100)+'%':'区间、批量、分轨导出与任务记录';
      if(active)watch=setTimeout(tick,1300);
    }catch(e){
      const note=document.querySelector('.delivery-page [role=alert]');
      if(button.isConnected&&now===cycle&&note){note.textContent=e.message;note.hidden=false;}
    }
  }
  tick();
}

export function exportRoom(p,view,chosen,request){
  const rate=p.profile.fps,clock=n=>timecode(n,rate),end=endFrame(p);
  const lanes=audibleLanes(p),selected=view.ids?.length?view.ids:[chosen].filter(Boolean);
  const scopes=[['full','全片'],['range','入出点'],['markers','按标记分段'],['selection','按选段']];
  const hasText=p.timeline.clips.some(c=>c.track==='caption');
  const content=`<div class="export-body"><section class="output-options">
    <h3>输出范围 <small>v${p.revision}　${p.profile.width} × ${p.profile.height}　${rate} fps</small></h3>
    <div class="output-modes">${scopes.map(([key,label])=>`<button type="button" data-scope="${key}" ${key==='selection'&&!selected.length||key==='markers'&&!p.timeline.markers?.length?'disabled':''}>${label}</button>`).join('')}</div>
    <div class="output-times"><label>入点<input name="first" class="mono" value="${clock(view.inFrame??0)}"></label>
      <label>出点（含当前帧）<input name="last" class="mono" value="${clock(view.outFrame??Math.max(0,end-1))}"></label></div>
    <div class="output-list"></div>
    ${outputGroups.map(([heading,choices])=>`<fieldset><legend>${heading}</legend><div>${choices.map(([key,label])=>
      `<label><input type="checkbox" name="format" value="${key}" ${key==='h264'||hasText&&key==='srt'?'checked':''} ${key==='stems'&&!lanes.length?'disabled':''}>${label}</label>`).join('')}</div></fieldset>`).join('')}
    <fieldset class="stem-list" hidden><legend>独立音轨</legend><div>${lanes.map(l=>`<label><input type="checkbox" name="stem" value="${esc(l.id)}" checked>${esc(l.name)}</label>`).join('')}</div></fieldset>
    <small class="export-scope-note"></small></section>
    <section class="output-history"><h3>导出记录</h3><small>手动文件不经过终审。关闭此窗口后，任务仍在工作台中运行。</small><div class="export-jobs"></div></section>
    </div>`;
  let timer,mode=view.inFrame!=null||view.outFrame!=null?'range':'full',refresh,read;
  const d=sheet({title:'自定义导出',confirm:'开始导出',content,extra:'<strong class="export-count"></strong>',
    init(form){
      const q=s=>form.querySelector(s),all=s=>[...form.querySelectorAll(s)],tasks=q('.export-jobs'),note=q('[role=alert]');
      const output=q('.primary'),first=form.elements.first,last=form.elements.last;
      q('footer [data-close]').textContent='关闭';
      function problem(error){note.hidden=false;note.textContent=error.message;}
      function ranges(){
        if(mode!=='range')return exportWindows(p,mode,view,selected);
        const a=parseTimecode(first.value,rate),b=parseTimecode(last.value,rate);
        return a==null||b==null?[]:exportWindows(p,'range',{inFrame:a,outFrame:b});
      }
      read=()=>({baseRevision:p.revision,ranges:ranges(),outputs:all('[name=format]:checked').map(n=>n.value),stemIds:all('[name=stem]:checked').map(n=>n.value)});
      function draw(){
        const spec=read(),has=k=>spec.outputs.includes(k);
        const explanations=[];
        if(has('otio'))explanations.push('OTIO 会复制所用整份原片，包含区间外的内容。传递分轨切点与变速，不传递合成、调色和混音。');
        if(has('stems'))explanations.push('分轨保留轨道处理及静音、独听，省略总线压限和跨轨闪避。');
        if(has('alpha'))explanations.push('透明层只包含文字与图形，按工程画幅导出，省略竖版外框和原片。');
        if(has('prores')||has('alpha'))explanations.push('ProRes 占用较多磁盘空间。');
        if(has('h264')||has('hevc'))explanations.push('码率跟随工程。');
        q('.export-scope-note').textContent=explanations.join(' ');
        for(const b of all('[data-scope]'))b.setAttribute('aria-pressed',String(b.dataset.scope===mode));
        q('.output-times').hidden=mode!=='range';q('.stem-list').hidden=!has('stems');
        const list=q('.output-list');
        list.innerHTML=spec.ranges.map(r=>`<div><span>${esc(r.label)}</span><time>${clock(r.fromFrame)} — ${clock(r.toFrame-1)}</time></div>`).join('');
        const count=q('.export-count');
        try{
          const plan=exportPlan(p,spec);
          count.textContent=spec.ranges.length+' 个区间 · '+plan.length+' 项';output.disabled=false;
        }catch(error){count.textContent=end?error.message:'时间线中还没有可输出的片段。';output.disabled=true;}
      }
      for(const b of all('[data-scope]'))b.onclick=()=>{mode=b.dataset.scope;draw();};
      form.oninput=draw;
      let seq=0;
      refresh=async()=>{
        const n=++seq;
        clearTimeout(timer);
        try{
          const jobs=await request(p.id,'/exports');
          if(n!==seq||!form.isConnected)return;
          drawTasks(tasks,jobs,`<p>${icon('deliver')}尚无手动导出</p>`);
          if(jobs.some(running))timer=setTimeout(refresh,900);
        }catch(e){if(form.isConnected)problem(e);}
      };
      tasks.onclick=async e=>{
        const b=e.target.closest('[data-export-action]');if(!b||b.disabled)return;
        const id=b.closest('article').dataset.exportId;b.disabled=true;note.hidden=true;
        try{
          await request(p.id,'/exports/'+encodeURIComponent(id)+'/'+b.dataset.exportAction,{});
          await refresh();watchExports(p.id,request);
        }catch(e){problem(e);}finally{b.disabled=false;}
      };
      draw();refresh();
    },async submit(){
      await request(p.id,'/exports',read());watchExports(p.id,request);
      await refresh();return false;
    }});
  d.classList.add('export-room');
  d.addEventListener('close',()=>clearTimeout(timer),{once:true});
}
