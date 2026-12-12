import {busNames,busKeys,busRanges,audible,route,scorePlan,validateBuses} from './mix-routing.js';
import {endFrame} from './export-model.js';
import {sample} from './envelopes.js';
import {decibels} from './tracks.js';
import {sheet} from './track-panel.js';

const eq=['bass','lowMid','mid','presence','treble'];
const actions=(key,text)=>`<button type="button" data-listen="${key}">${text}</button>`;
function fader(k,b){
  const [label,min,max,base,step=1]=busRanges[k],v=b[k]??base;
  return `<label class="mix-control">${label}<output>${v}</output>
    <input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-knob="${k}"></label>`;
}
function card(id,b,count){
  const toggle=(k,t)=>`<button type="button" data-toggle="${k}" aria-pressed="${!!b[k]}">${t}</button>`;
  return `<section class="bus-card" data-strip="${id}">
    <header><strong>${busNames[id]}</strong><small>${count} 段</small></header>
    <div>${toggle('muted','静音')}${toggle('solo','独听')}<button type="button" data-reset>还原</button></div>
    <meter min="0" max="1" high=".87" optimum=".4" value="0" aria-label="${busNames[id]}瞬时峰值"></meter>
    ${['gainDb','pan'].map(k=>fader(k,b)).join('')}
    <button type="button" data-edit>调整音色与曲线</button></section>`;
}
function automation(b,frame){
  const v=b.automation?.length?sample(b.automation,frame,0):0;
  return `<div class="bus-ride"><label>工程帧<input type="number" name="mark" min="0" value="${frame}"></label>
    <label>自动化 dB<input type="number" name="level" min="-60" max="12" step=".1" value="${v.toFixed(1)}"></label>
    ${actions('set','写入点')}${actions('erase','移除点')}${actions('clear','清空曲线')}</div>
    <div class="bus-keys">${(b.automation||[]).map(k=>`<button type="button" data-seek="${k.frame}">${k.frame} 帧 · ${k.value} dB</button>`).join('')||'<small>暂无自动化点，按时间写入增益，点间平滑过渡。</small>'}</div>`;
}
export function mixConsole({p,view,commit,signal},selected=[]){
  const fps=p.profile.fps,end=endFrame(p);
  if(!end||!p.timeline.clips.some(c=>p.assets.some(a=>a.hasAudio&&a.id===c.assetId)))
    throw Error('请先加入有声片段。');
  const cues=selected.filter(c=>['narration','caption','video'].includes(c.track)).map(c=>c.id);
  const original=p.timeline.master?.buses||{},buses=structuredClone(original);
  const from=Math.min(view.inFrame??view.frame,end-1),to=Math.min(view.outFrame+1||end,end);
  let chosen='voice',ac,job,sources=[],meterTick,playing=false,disposed=false,cache={};
  const sessions=new Set(),url='/api/projects/'+encodeURIComponent(p.id)+'/listen';
  const count=id=>p.timeline.clips.filter(c=>p.assets.some(a=>a.hasAudio&&a.id===c.assetId&&route(c,a)===id)).length;
  const content=`<div class="bus-deck"></div>
    <div class="bus-work"><div data-controls></div><div data-setup></div></div>
    <div class="bus-transport"><label>范围<select name="range">
      <option value="part">选区 / 播放头</option><option value="full">整条混音</option></select></label>
      ${actions('live','推子监听')}${actions('A','A · 原混音')}${actions('B','B · 调整后')}${actions('stop','停止')}
      <label class="desk-toggle"><input type="checkbox" name="loop" checked>循环</label></div>
    <audio controls preload="none"></audio><div class="bus-transport" data-mark hidden>
    <label>听感<select name="verdict"><option value="clear">听感满意</option><option value="voice-low">旁白不清楚</option>
    <option value="voice-harsh">人声刺耳</option><option value="music-high">音乐太响</option><option value="music-low">音乐太轻</option>
    <option value="effect-early">音效偏早</option><option value="effect-late">音效偏晚</option><option value="cut">声音截断</option></select></label>
    ${actions('mark','标记给 Codex')}<small>仅分享这个时间点的评价</small></div><small role="status"></small>`;
  const close=()=>{
    if(disposed)return;
    disposed=true;job?.abort();cancelAnimationFrame(meterTick);
    if(ac)ac.close().catch(()=>{});
    for(const key of sessions)fetch(url+'/'+key,{method:'DELETE',keepalive:true}).catch(()=>{});
  };
  const d=sheet({title:'四路混音与试听',signal,content,confirm:'写入混音',
    init(f){
      const q=s=>f.querySelector(s),el=f.elements,deck=q('.bus-deck'),note=q('[role=status]'),audio=q('audio');
      const setting=k=>buses[k]||{};
      const marks=q('[data-mark]');let listening;
      function status(msg){note.textContent=msg;}
      function intro(){
        status('推子监听从选区或播放头起最多 24 秒，增益、声像和独听即时生效。A / B 包含人声避让与主输出处理。');
      }
      function draw(){
        deck.innerHTML=busKeys.map(k=>card(k,setting(k),count(k))).join('');
        for(const s of deck.children)s.classList.toggle('is-active',s.dataset.strip===chosen);
        const b=setting(chosen),music=chosen==='music';
        q('[data-controls]').innerHTML=`<strong>${busNames[chosen]} · 均衡与动态</strong>
          <div class="bus-knobs">${[...eq,'deess','gate','denoise','compression'].map(k=>fader(k,b)).join('')}
          <label class="desk-toggle"><input type="checkbox" name="lowCut" ${b.lowCut?'checked':''}>低切 85 Hz</label></div>`;
        q('[data-setup]').innerHTML=`<strong>音量自动化</strong>${automation(b,view.frame)}
          ${music?`<div class="bus-knobs">${['duck','attack','release'].map(k=>fader(k,b)).join('')}</div>`:''}
          ${(music||chosen==='ambience')&&cues.length?actions('score','为选中的 '+cues.length+' 段台词降低 6 dB'):''}`;
      }
      function gains(){
        for(const item of sources){
          const b=setting(item.id),v=audible(buses,item.id)?decibels(b.gainDb||0):0;
          const pan=(b.pan||0)/100;
          item.stereo.forEach((g,i)=>g.gain.setTargetAtTime(v*(1-Math.max(0,i?-pan:pan)),ac.currentTime,.008));
        }
      }
      function stop(){
        job?.abort();job=null;audio.pause();audio.hidden=true;
        if(audio.hasAttribute('src')){audio.removeAttribute('src');audio.load();}
        cancelAnimationFrame(meterTick);
        for(const {src} of sources){src.onended=null;try{src.stop();}catch{}src.disconnect();}
        sources=[];playing=false;listening=null;marks.hidden=true;
        deck.querySelectorAll('meter').forEach(m=>m.value=0);
        f.querySelectorAll('.bus-transport [data-listen]').forEach(b=>b.setAttribute('aria-pressed','false'));
      }
      async function live(s,req){
        const stems=await Promise.all(Object.entries(s.streams).map(async([id,t])=>{
          const r=await fetch(url+'/'+t,{signal:req.signal});if(!r.ok)throw Error('监听信号已过期。');
          return [id,await ac.decodeAudioData(await r.arrayBuffer())];
        }));
        if(!stems.length)throw Error('这个区间没有可听到的声音。');
        if(job!==req||disposed)return;
        const master=ac.createGain();master.gain.value=decibels(p.timeline.master?.gainDb??0);
        master.connect(ac.destination);
        for(const [id,buffer] of stems){
          const src=ac.createBufferSource();src.buffer=buffer;src.loop=el.loop.checked;
          const split=ac.createChannelSplitter(2),merge=ac.createChannelMerger(2);
          const analyser=ac.createAnalyser();analyser.fftSize=1024;
          src.connect(split);
          const stereo=[0,1].map(i=>{
            const g=ac.createGain();g.gain.value=0;split.connect(g,i);g.connect(merge,0,i);return g;
          });
          merge.connect(analyser);analyser.connect(master);
          sources.push({src,stereo,id,analyser,data:new Float32Array(1024)});
        }
        gains();
        const when=ac.currentTime+.07;
        sources[0].src.onended=()=>{if(job===req){stop();intro();}};
        for(const {src} of sources)src.start(when);
        function meter(){
          if(job!==req||disposed)return;
          for(const {id,analyser,data} of sources){
            analyser.getFloatTimeDomainData(data);
            let peak=0;for(const v of data)peak=Math.max(peak,Math.abs(v));
            q('[data-strip="'+id+'"] meter').value=peak;
          }
          meterTick=requestAnimationFrame(meter);
        }
        meter();playing=true;
        status('推子监听中 · '+s.fromFrame+'–'+s.toFrame+' 帧，自动避让按准备时的人声计算。请用 B 确认完整混音。');
      }
      function heardHere(){
        if(!listening||audio.hidden||audio.seeking||!audio.readyState||audio.muted||audio.volume<=0)return false;
        for(let i=0;i<audio.played.length;i++){
          const t=audio.currentTime;
          if(t>=audio.played.start(i)&&t<=audio.played.end(i)+1/fps&&audio.played.end(i)>audio.played.start(i))return true;
        }
        return false;
      }
      async function request(key){
        const previous=listening?audio.currentTime:0;stop();
        const req=job=new AbortController(),realtime=key==='live';
        const begin=el.range.value==='full'?0:from;
        const finish=realtime?Math.min(to>begin?to:end,begin+Math.floor(fps*24)):
          el.range.value==='full'?end:Math.min(to,view.outFrame!=null?end:begin+Math.round(fps*18));
        if(begin>=finish)throw Error('请调整试听入出点。');
        if(realtime){ac??=new AudioContext();await ac.resume();}
        if(job!==req||disposed)return;
        status('正在准备 '+(realtime?'推子监听':key+' 混音')+'…');
        const params={baseRevision:p.revision,fromFrame:begin,toFrame:finish,mode:realtime?'live':'mix',
          ...(key==='A'?{}:{buses})};
        const hash=JSON.stringify(params);
        let receipt=cache[hash];
        if(!receipt){
          const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},signal:req.signal,body:hash});
          const value=await r.json();if(!r.ok)throw Error(value.error||'无法试听本次修改。');
          if(req!==job||disposed)return;
          sessions.add(value.key);receipt=value;
          if(Object.keys(cache).length>=6)cache={};
          cache[hash]=receipt;
        }
        q('[data-listen="'+key+'"]').setAttribute('aria-pressed','true');
        if(realtime){audio.hidden=true;return live(receipt,req);}
        listening=receipt;audio.hidden=false;audio.loop=el.loop.checked;audio.src=url+'/'+receipt.streams.mix;
        audio.currentTime=Math.min(previous,Math.max(0,(finish-begin)/fps-.1));
        try{await audio.play();}catch(e){if(req===job)status('混音已准备好，请点下方播放器试听。');return;}
        if(req===job)status(key+' · '+begin+'–'+finish+' 帧 · 含主输出。播放时点另一版本可在相同位置对比。');
      }
      function changed(instant=false){
        if(playing&&instant)return gains();
        if(job){stop();status('参数已更新，请重新试听 B 或推子监听。');}
      }
      f.oninput=e=>{
        const n=e.target,key=n.dataset.knob;
        if(n===el.loop){audio.loop=n.checked;for(const s of sources)s.src.loop=n.checked;return;}
        if(n===el.range){stop();intro();return;}
        if(n===el.mark){const seq=setting(chosen).automation||[];el.level.value=seq.length?sample(seq,n.valueAsNumber,0).toFixed(1):0;return;}
        if(n===el.lowCut){(buses[chosen]??={}).lowCut=n.checked;changed();return;}
        if(!key)return;
        (buses[n.closest('[data-strip]')?.dataset.strip||chosen]??={})[key]=n.valueAsNumber;
        n.previousElementSibling.value=n.value;changed(['gainDb','pan'].includes(key));
      };
      f.addEventListener('click',e=>{
        const n=e.target.closest('button'),action=n?.dataset.listen;if(!n)return;
        const id=n.closest('[data-strip]')?.dataset.strip;
        try{
          if(id){
            if(n.hasAttribute('data-edit')){chosen=id;draw();return;}
            if(n.hasAttribute('data-reset')){delete buses[id];changed();draw();return;}
            const k=n.dataset.toggle;if(!k)return;
            const b=buses[id]??={};b[k]=!b[k];n.setAttribute('aria-pressed',String(b[k]));changed(true);return;
          }
          if(n.dataset.seek){el.mark.value=n.dataset.seek;el.mark.dispatchEvent(new Event('input',{bubbles:true}));return;}
          if(action==='stop'){stop();intro();return;}
          if(['live','A','B'].includes(action)){
            request(action).catch(e=>{if(e.name!=='AbortError'&&!disposed){stop();status(e.message);}});return;
          }
          if(action==='mark'){
            if(!heardHere()){status('请先试听当前位置。');return;}
            const frame=Math.max(listening.fromFrame,Math.min(listening.toFrame-1,listening.fromFrame+Math.floor(audio.currentTime*fps)));
            fetch(url+'/'+listening.key,{method:'POST',headers:{'Content-Type':'application/json'},
              body:JSON.stringify({frame,verdict:el.verdict.value})}).then(async r=>{
                if(!r.ok)throw Error((await r.json()).error);status('已在第 '+frame+' 帧记录试听评价。只有匹配这一版混音时才会引用。');
              }).catch(e=>status(e.message));
            return;
          }
          if(action==='score'){
            const draft={...p,timeline:{...p.timeline,master:{...p.timeline.master,buses}}};
            const cmd=scorePlan(draft,{bus:chosen,ids:cues})[0];buses[chosen]=cmd.changes.buses[chosen];
          }else if(['set','erase','clear'].includes(action)){
            const frame=el.mark.valueAsNumber,value=el.level.valueAsNumber;
            if(action!=='clear'&&(!el.mark.reportValidity()||!el.level.reportValidity()||!Number.isFinite(frame)||!Number.isFinite(value)))return;
            const keys=action==='clear'?[]:(setting(chosen).automation||[]).filter(k=>k.frame!==frame);
            if(action==='set')keys.push({frame,value,ease:'smooth'});
            if(keys.length){const next={...setting(chosen),automation:keys.sort((a,b)=>a.frame-b.frame)};validateBuses({[chosen]:next});buses[chosen]=next;}
            else if(buses[chosen])delete buses[chosen].automation;
          }else return;
          changed();draw();
        }catch(e){status(e.message);}
      });
      audio.ontimeupdate=audio.onseeking=audio.onvolumechange=()=>{marks.hidden=!heardHere();};
      audio.hidden=true;audio.onended=()=>{stop();intro();};
      signal.addEventListener('abort',()=>{stop();close();},{once:true});
      f.closest('dialog').addEventListener('close',()=>{stop();audio.removeAttribute('src');audio.load();close();},{once:true});
      intro();draw();
    },
    submit(){validateBuses(buses);if(JSON.stringify(buses)===JSON.stringify(original))return;
      return commit([{op:'master',changes:{buses}}],p.revision);}});
  d.classList.add('bus-sheet');
}
