import {sheet} from './track-panel.js';
import {musicFit} from './music-fit.js';

export function musicPanel({p,view,signal,commit},clip,format){
  const fps=p.profile.fps,target=(view.outFrame??-1)+1-clip.start;
  const stop=Math.max(0,...p.timeline.clips.filter(k=>k.id!==clip.id&&k.enabled!==false&&!k.hidden).map(c=>c.start+c.duration));
  const total=target>1?target:stop>clip.start?stop-clip.start:clip.duration;
  const field=(key,title,value,min,max)=>`<label>${title}<input name="${key}" type="number" step="1" min="${min}" max="${max}" required value="${value}"></label>`;
  const content=`<p>保留配乐开头和结尾，在重拍或能量相近处剪接。每段仍能单独调整。</p>
    <div class="draw-row">${field('duration','目标帧数',total,4,Math.floor(1800*fps))}${field('fadeFrames','交叉帧数',Math.max(2,Math.round(fps*.12)),1,Math.ceil(2*fps))}
      ${field('tailFrames','淡出帧数',Math.min(Math.round(fps*.75),Math.floor(total/3)),0,Math.ceil(30*fps))}</div>
    <small role="status">正在检测节拍…</small><div class="bus-keys"></div>
    <button type="button" data-hear>试听剪接和尾音</button><audio controls hidden></audio>`;
  const api='/api/projects/'+encodeURIComponent(p.id)+'/',job=new AbortController(),keys=[];
  let plan;
  const d=sheet({title:'配乐自动裁切',content,signal,confirm:'应用到时间线',
    submit(){if(!plan)throw Error('请检查参数，等节拍分析完成。');return commit(plan.ops,p.revision);},
    init(f){
      const input=f.elements,info=f.querySelector('small'),audio=f.querySelector('audio'),joins=f.querySelector('.bus-keys');
      const confirm=f.querySelector('.primary'),listen=f.querySelector('[data-hear]');
      let analysis,preview;
      function reset(){
        preview?.abort();audio.pause();audio.removeAttribute('src');audio.load();audio.hidden=true;
        for(const k of keys.splice(0))fetch(api+'listen/'+k,{method:'DELETE',keepalive:true}).catch(()=>{});
      }
      const done=()=>{reset();job.abort();};
      signal.addEventListener('abort',done,{once:true,signal:job.signal});
      f.closest('dialog').addEventListener('close',done,{once:true});
      const params=()=>Object.fromEntries(['duration','fadeFrames','tailFrames'].map(k=>[k,input[k].valueAsNumber]));
      async function post(route,body,signal){
        const r=await fetch(api+route,{method:'POST',headers:{'Content-Type':'application/json'},signal,
          body:JSON.stringify({baseRevision:p.revision,...body})});
        const v=await r.json();if(!r.ok)throw Error(v.error||'音频不可用。');return v;
      }
      function paint(){
        reset();plan=null;confirm.disabled=listen.disabled=true;joins.replaceChildren();
        if(!analysis)return;
        try{
          plan=musicFit(p,clip,analysis,params());
          const {bpm,confidence,duration,joins:points}=plan.info;
          info.textContent=(bpm?bpm+' BPM · 可信度 '+Math.round(confidence*100)+'%':'节拍不稳定，按能量择点')+
            ' · '+format(duration)+' · '+points.length+' 个接点';
          for(const point of points){
            const b=document.createElement('button');b.type='button';
            b.textContent=format(point.frame)+(point.matched?' · 重拍':' · 近似');joins.append(b);
            b.onclick=()=>hear(point.frame);
          }
          confirm.disabled=listen.disabled=false;
        }catch(e){info.textContent=e.message;}
      }
      async function hear(chosen){
        reset();const cmd=preview=new AbortController();
        try{
          const to=clip.start+plan.info.duration;
          const fromFrame=Math.max(clip.start,(chosen??plan.info.joins[0]?.frame??to)-Math.ceil(fps*2));
          const toFrame=chosen?Math.min(to,chosen+Math.ceil(fps*2)):to;
          info.textContent='正在合成剪接后的混音…';
          const take=await post('listen',{fit:{clipId:clip.id,...params()},fromFrame,toFrame},cmd.signal);
          if(cmd!==preview||cmd.signal.aborted)return;
          keys.push(take.key);audio.src=api+'listen/'+take.streams.mix;audio.hidden=false;
          info.textContent='原速试听 · '+format(fromFrame)+' — '+format(toFrame);
          await audio.play().catch(()=>{});
        }catch(e){if(!cmd.signal.aborted)info.textContent=e.message;}
      }
      listen.onclick=()=>hear();f.oninput=e=>{if(e.target.tagName==='INPUT')paint();};
      paint();
      post('rhythm',{clipId:clip.id},job.signal).then(x=>{analysis=x;paint();}).catch(e=>{if(!job.signal.aborted)info.textContent=e.message;});
    }});
  d.classList.add('fit-sheet');
}
