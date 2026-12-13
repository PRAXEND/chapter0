import {endFrame} from './export-model.js';
const number=(v,suffix='')=>v==null?'—':v.toFixed(1)+suffix;
export function meterFrame(root,frame){
  if(!root?.isConnected||root.hidden||root.inert)return;
  for(const n of root.querySelectorAll('.reading')){
    const info=n.measured;if(!info)continue;
    const i=frame<info.fromFrame||frame>=info.toFrame?-1:Math.floor((frame-info.fromFrame)*10/info.fps);
    if(i===n.index)continue;
    n.index=i;
    const pair=info.readings[i]||[null,null];
    for(const [k,el] of [...n.querySelectorAll('.mix-bar')].entries()){
      const db=pair[k];el.style.setProperty('--meter',Math.max(0,Math.min(1,(60+(db??-60))/60)));
      el.querySelector('span').textContent=number(db);
    }
  }
}
export function meterPanel(){
  return `<div class="meter-row"><div class="reading" hidden>
    <div class="mix-bar">L<i></i><span>—</span></div><div class="mix-bar">R<i></i><span>—</span></div></div>
    <span class="mix-note"></span><button type="button" class="mix-measure">测电平</button></div>`;
}
export function bindMeters(root,p,view){
  const scheduler=view.meterController;
  scheduler?.abort();
  const controller=view.meterController=new AbortController();
  if(view.levelRevision!==p.revision){view.levelRevision=p.revision;view.levels=new Map();}
  const end=endFrame(p);
  for(const row of root.querySelectorAll('.meter-row')){
    const id=row.closest('[data-channel]').dataset.channel||null;
    const trigger=row.querySelector('button'),note=row.querySelector('.mix-note'),bar=row.querySelector('.reading');
    const label=id?'单轨，主输出与跨轨闪避之前':'主输出，含闪避和限幅';
    trigger.title=label+'。按入出点测量，默认全片。再次点击可取消。';
    trigger.disabled=!end;
    function show(info){
      if(!info){note.textContent=id?'总线处理前':'总混 · 入出点优先';return;}
      note.textContent=number(info.loudness,' LUFS')+' · '+number(info.truePeak,' dBTP');
      note.title=label+'，第 '+info.fromFrame+'–'+(info.toFrame-1)+' 帧。响度范围 '+number(info.range,' LU')+'。声道显示每 100 ms 的采样峰值（dBFS）。';
      bar.hidden=false;bar.measured=info;bar.index=null;meterFrame(root,view.frame);
    }
    show(view.levels.get(id));
    let request;
    trigger.onclick=async()=>{
      if(request){request.abort();return;}
      const job=request=new AbortController(),cancel=()=>job.abort();
      controller.signal.addEventListener('abort',cancel,{once:true});
      trigger.textContent='停止';note.textContent='测量中…';
      try{
        const fromFrame=view.inFrame??0,toFrame=(view.outFrame??end-1)+1;
        const result=await fetch('/api/projects/'+encodeURIComponent(p.id)+'/audio-levels',{method:'POST',signal:job.signal,
          headers:{'Content-Type':'application/json'},body:JSON.stringify({baseRevision:p.revision,laneId:id,fromFrame,toFrame})});
        const data=await result.json();
        if(!result.ok)throw Error(data.error||'测量失败。');
        if(!job.signal.aborted&&data.revision===view.levelRevision){view.levels.set(id,data);show(data);}
      }catch(e){if(job.signal.aborted)show(view.levels.get(id));else{note.textContent=e.message;bar.hidden=true;}}
      finally{controller.signal.removeEventListener('abort',cancel);request=null;trigger.textContent='测电平';}
    };
  }
}
