import {sheet,escapeText as esc} from './track-panel.js';
import {inputSession} from './voice-input.js';
import {activeClips} from './tracks.js';

export function voiceRoom({p,view,signal,save,get,player}){
  const fps=p.profile.fps,start=view.frame||0;
  const end=view.outFrame!=null&&view.outFrame>=start?view.outFrame+1:null;
  const remaining=Math.min(600,(86400*fps-start)/fps);
  if(remaining<.1)throw Error('播放头太靠近工程时长上限。');
  const available=end!=null&&end-start>=Math.ceil(fps*.1);
  const script=activeClips(p).filter(c=>c.track==='caption'&&c.enabled!==false&&!c.hidden&&c.start+c.duration>start&&c.text)
    .sort((a,b)=>a.start-b.start).map(c=>c.text).join('\n')||p.script||'';
  const content=`<div class="voice-clock"><span>播放头 · ${(start/fps).toFixed(2)} 秒</span><output>0.00 s</output></div>
    <div class="voice-meter" aria-label="录音峰值" role="meter" aria-valuemin="0" aria-valuemax="100"><i></i></div>
    <div class="voice-settings"><label class="desk-toggle"><input name="count" type="checkbox" checked>倒数 3 秒</label>
      ${available?`<label class="desk-toggle"><input name="range" type="checkbox" checked>录到出点 · ${((end-start)/fps).toFixed(2)} 秒</label>`:''}</div>
    <details ${script?'open':''}><summary>提词</summary>
      <textarea aria-label="临时提词" placeholder="可以写下这次要说的话，关闭后清除">${esc(script)}</textarea></details>
    <button type="button" data-take="record"><i></i><span>开始录音</span></button>
    <audio preload="metadata" controls hidden></audio><small class="voice-status" role="status"></small>
    <small class="help">点击开始后才申请麦克风，切换窗口会停止。单次最长 10 分钟。试听保存在内存中，
      放入后会新增一条旁白轨，按本工程的转录、分享与导出设置处理。</small>`;
  let submit,dispose;
  const d=sheet({title:'录制旁白',signal,content,confirm:'放入时间线',submit:()=>submit(),
    extra:'<button name="refresh" type="button" hidden>核对最新版本</button>',
    init:f=>{
      const q=s=>f.querySelector(s),rec=q('[data-take]'),label=rec.querySelector('span');
      const meter=q('.voice-meter'),elapsed=q('output'),audio=q('audio'),status=q('.voice-status'),primary=q('button.primary');
      const update=q('button[name=refresh]');
      let live,timer,blob,link,requestId,base=p.revision,dead=false,retry=false;
      const peak=level=>{
        const n=Math.min(100,Math.round(Math.sqrt(level)*100));
        meter.setAttribute('aria-valuenow',n);meter.firstElementChild.style.width=n+'%';
      };
      function reset(){
        clearInterval(timer);live=null;rec.classList.remove('recording');peak(0);
        for(const el of f.querySelectorAll('input'))el.disabled=false;
        label.textContent=blob?'重新录音':'开始录音';
        audio.hidden=!blob;primary.disabled=!blob||retry;
      }
      const interrupt=()=>{live?.stop();audio.pause();};
      const background=()=>{if(document.hidden)interrupt();};
      const abort=new AbortController();
      for(const type of ['studio-stop-input','blur','pagehide'])window.addEventListener(type,interrupt,{signal:abort.signal});
      document.addEventListener('visibilitychange',background,{signal:abort.signal});
      const revoke=()=>{if(link)URL.revokeObjectURL(link);link=null;};
      dispose=()=>{
        if(dead)return;
        dead=true;abort.abort();clearInterval(timer);live?.close();live=null;
        audio.pause();audio.removeAttribute('src');audio.load();revoke();blob=null;
      };
      signal?.addEventListener('abort',dispose,{signal:abort.signal,once:true});
      q('[data-close]').addEventListener('click',dispose);
      f.closest('dialog').addEventListener('cancel',dispose);
      function beginTake(){
        clearInterval(timer);
        if(!live||dead)return;
        const seconds=f.elements.range?.checked?Math.min((end-start)/fps,remaining):remaining;
        label.textContent='停止录音';status.textContent='录制中 · '+Math.round(seconds*100)/100+' 秒后自动停止';
        rec.classList.add('recording');live.start(seconds);
      }
      rec.onclick=e=>{
        if(live){interrupt();return;}
        if(!e.isTrusted||document.hidden||!f.isConnected||dead)return;
        player()?.pause();audio.pause();audio.hidden=true;
        elapsed.value='0.00 s';primary.disabled=true;
        for(const input of f.querySelectorAll('input'))input.disabled=true;
        status.textContent='正在请求麦克风权限…';label.textContent='取消';
        live=inputSession({
          onReady(){
            if(!live||dead)return;
            if(!f.elements.count.checked)return beginTake();
            let n=3;
            status.textContent=n+' 秒后开始…';
            timer=setInterval(()=>{if(--n===0)beginTake();else status.textContent=n+' 秒后开始…';},1000);
          },
          onLevel(level,time){peak(level);elapsed.value=time.toFixed(2)+' s';},
          onFinish(take,time){
            if(dead)return;
            revoke();blob=take;requestId=crypto.randomUUID();
            audio.src=link=URL.createObjectURL(blob);elapsed.value=time.toFixed(2)+' s';
            status.textContent='已停止，可以试听。点击放入后才写入工程。';reset();
          },
          onError(message){if(!dead){status.textContent=message;reset();}}
        });
        live.open();
      };
      reset();status.textContent='准备就绪 · 麦克风关闭';
      update.onclick=async()=>{
        update.disabled=true;
        try{
          const latest=await get();
          if(dead)return;
          if(latest.id!==p.id||latest.profile.fps!==fps)throw Error('工程时钟已改变。录音仍可试听。');
          base=latest.revision;retry=false;update.hidden=true;
          status.textContent='工程已到 v'+base+'，确认在 '+(start/fps).toFixed(2)+' 秒插入独立录音轨。';
          primary.disabled=!blob||!!live;
        }catch(e){status.textContent=e.message;}
        finally{update.disabled=false;}
      };
      submit=async()=>{
        if(dead||live||!blob||retry)throw Error('请先停止录音并确认放入位置。');
        audio.pause();
        try{await save(blob,base,start,requestId);}
        catch(e){if(e.status===409){retry=true;update.hidden=false;primary.disabled=true;}throw e;}
      };
    }});
  d.classList.add('voice-room');d.addEventListener('close',dispose,{once:true});
}
