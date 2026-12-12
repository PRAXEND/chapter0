import {sheet,escapeText as esc} from './track-panel.js';
import {laneOf,laneFor,lanesOf} from './tracks.js';
import {pauses,attacks,conflicts,pauseMarkers,ripplePauses,rhythmMarkers} from './clip-rhythm.js';

function graph(canvas,levels,items,frames){
  const {width:w,height:h}=canvas,x=canvas.getContext('2d');
  x.clearRect(0,0,w,h);
  for(let i=0;i<w;i+=3){
    let max=-100;
    for(let n=Math.floor(i*levels.length/w);n<Math.min(levels.length,(i+3)*levels.length/w);n++)max=Math.max(max,levels[n][0]);
    const y=Math.min(1,Math.max(.014,(max+60)/60));
    x.fillStyle='#89b6b3';
    x.fillRect(i,(1-y)*h/2,2.15,y*h);
  }
  for(const {a,b,on} of items){
    x.fillStyle=on?'#f0c38aab':'#88888858';
    x.fillRect(w*a/frames,0,Math.max(3,w*(b-a)/frames),h);
  }
}
const slider=(name,title,min,max,step,value,unit=' ms')=>`<label>${title}<output data-for="${name}"></output>
  <input type="range" name="${name}" min="${min}" max="${max}" step="${step}" value="${value}" data-unit="${unit}"></label>`;
const toggle=(name,label)=>`<label class="desk-toggle"><input type="checkbox" name="${name}" checked>${label}</label>`;
export function rhythmRoom({p,signal,commit,view},c,format){
  const {fps}=p.profile,where='/api/projects/'+encodeURIComponent(p.id)+'/rhythm';
  const lanes=lanesOf(p).filter(l=>l.sync!==false&&p.timeline.clips.some(x=>laneOf(x)===l.id));
  const enabled=laneFor(p,c)?.sync!==false;
  const asset=p.assets.find(k=>k.id===c.assetId);
  const content=`<div class="rh-mode"><button type="button" data-rh="cut">收拢停顿</button>
    <button type="button" data-rh="beat">节拍标记</button>
    <small title="${esc(asset?.name)}">${esc(asset?.name)} · ${format(c.duration)}</small></div>
    <canvas width="1560" height="154" aria-label="整段声音波形，琥珀色为选中区间"></canvas>
    <div class="rh-fields" data-rh-controls="cut">${slider('threshold','低于',-70,-22,1,-40,' dB')}
      ${slider('minMs','最短停顿',200,2000,50,550)}${slider('margin','两侧各留',40,400,10,130)}</div>
    <div class="rh-fields" data-rh-controls="beat">${slider('contrast','起音强度',3,24,1,9,' dB')}
      ${slider('spacing','最小间距',100,1500,10,270)}</div>
    <div class="rh-status"><small role="status">正在本机分析选中片段…</small><audio controls hidden></audio></div>
    <div class="rh-summary"><strong></strong><button type="button" data-rh-bulk="all">全选</button>
      <button type="button" data-rh-bulk="none">清空</button><button type="button" data-rh-page="-1" aria-label="上一页">‹</button>
      <small></small><button type="button" data-rh-page="1" aria-label="下一页">›</button></div>
    <div class="rh-results"></div>
    <div data-info="cut"><p class="help">${enabled?
      '同时收拢联动轨（含隐藏片段） · '+esc(lanes.map(l=>l.name).join('、'))+'。与其他画面、台词或字幕重叠的区间默认不选。':
      '当前轨已关闭联动，请在轨道设置开启后再收拢。'}</p>
      ${p.timeline.markers?.length?toggle('markers','还要前移标记，删去区间内的标记移到接缝')+toggle('merge','同帧合并标签并沿用第一个标记的颜色'):''}
      <small data-rh-warning aria-live="polite" hidden></small></div>
    <p class="help" data-info="beat">按声音突然增强的位置打点，不改片段。已标记的位置自动跳过。</p>`;
  let submit,stop;
  const controller=new AbortController();
  const dialog=sheet({title:'停顿与节拍',content,signal,confirm:'应用',submit:()=>submit(),init(f){
    const q=s=>f.querySelector(s),all=s=>f.querySelectorAll(s);
    const save=q('button.primary'),status=q('[role=status]'),results=q('.rh-results'),audio=q('audio');
    let items=[],mode=c.track==='music'?'beat':'cut',analysis,page=0,trial,link,dead=false;
    // Persist explicit exclusions through mode switches and parameter changes.
    // Only exact re-selections restore a previously risky choice.
    const custom={beat:new Map(),cut:new Map()},cleared={beat:false,cut:false};
    const remember=(item,on)=>{
      item.on=on;
      if(!on)for(const [id,prev] of custom[mode]){
        if(prev.on&&prev.a<=item.b&&item.a<=prev.b)custom[mode].delete(id);
      }
      custom[mode].set(item.a+','+item.b,{a:item.a,b:item.b,on});
    };
    const pageSize=60,taken=new Set(p.timeline.markers?.map(k=>k.frame));
    const selected=()=>items.filter(x=>x.on);
    const current=()=>mode==='cut';
    const clear=()=>{
      trial?.abort();trial=null;
      audio.pause();audio.hidden=true;
      if(link){audio.removeAttribute('src');audio.load();URL.revokeObjectURL(link);link=null;}
    };
    stop=()=>{dead=true;clear();controller.abort();};
    signal?.addEventListener('abort',stop,{once:true,signal:controller.signal});
    const request=async (listen,token)=>{
      const r=await fetch(where,{method:'POST',headers:{'Content-Type':'application/json'},signal:token,
        body:JSON.stringify({clipId:c.id,baseRevision:p.revision,listen})});
      if(!r.ok)throw Error((await r.json()).error||'分析失败。');
      return listen?r.blob():r.json();
    };
    const message=()=>{
      if(analysis)status.textContent='只试听选中片段，未叠加混音。'+(current()?'剪后试听只移除当前这一处。':'');
    };
    async function hear({a,b},type){
      clear();
      const pad=Math.round(1.2*fps),left=Math.max(0,a-pad),right=Math.min(c.duration,b+pad);
      let parts;
      if(type==='join')parts=[[left,a],[b,right]];
      else if(type==='left')parts=[[left,Math.min(c.duration,a+pad)]];
      else if(type==='right')parts=[[Math.max(0,b-pad),right]];
      else parts=[[left,right]];
      status.textContent='正在准备试听…';
      const active=trial=new AbortController();
      try{
        const data=await request(parts,active.signal);
        if(dead||active.signal.aborted)return;
        audio.hidden=false;audio.src=link=URL.createObjectURL(data);
        status.textContent=format(c.start+a)+' · '+({join:'只收拢这一处',left:'原声前端',right:'原声后端',raw:'原声'})[type];
        await audio.play().catch(()=>{});
      }catch(e){if(!active.signal.aborted)status.textContent=e.message;}
    }
    function summary(){
      const list=selected(),count=list.length,total=list.reduce((n,r)=>n+r.b-r.a,0);
      const valid=!!count&&(current()?(count<=150&&enabled):count<=1000);
      const prefix=`已选 ${count} / ${items.length} 处`;
      q('.rh-summary strong').textContent=prefix+(count>0&&!valid&&(!current()||enabled)?' · 请减少选择':current()&&count?
        ' · 收紧 '+(total/fps).toFixed(2)+' 秒，片段剩 '+((c.duration-total)/fps).toFixed(2)+' 秒':'');
      const {problem,collisions,long}=current()&&f.elements.markers?.checked&&count<=150?
        pauseMarkers(p,c,list,!!f.elements.merge?.checked):{};
      if(f.elements.merge)f.elements.merge.closest('label').hidden=!collisions||long;
      const warning=q('[data-rh-warning]');warning.hidden=!problem;warning.textContent=problem||'';
      save.textContent=current()?'确认并收拢联动轨':'添加到时间尺';save.disabled=!valid||!!problem;
      if(analysis)graph(q('canvas'),analysis.levels,items,c.duration);
    }
    function list(){
      const count=Math.max(1,Math.ceil(items.length/pageSize)),from=page*pageSize;
      q('.rh-summary small').textContent=(page+1)+' / '+count;
      for(const b of all('[data-rh-page]'))b.disabled=b.dataset.rhPage==='1'?page+1>=count:!page;
      for(const b of all('[data-rh-bulk]'))b.disabled=!items.length;
      results.innerHTML=items.slice(from,from+pageSize).map((item,i)=>{
        const {a,b,on,names=[],risk}=item;
        const button=(type,name)=>`<button type="button" data-audition="${type}">${name}</button>`;
        return `<div data-index="${from+i}"><label class="desk-toggle"><input type="checkbox" ${on?'checked':''}>
          <time>${format(c.start+a)}</time> <span>${current()?'− '+((b-a)/fps).toFixed(2)+' s':'+'+Math.round(item.score)+' dB'}</span></label>
          <small class="${risk?'conflict':''}" title="${esc(names.join('、'))}">${esc(names.join('、'))}</small>
          ${b-a>3*fps?button('left','前端')+button('right','后端'):button('raw','原声')}
          ${current()?button('join','剪后'):''}</div>`;
      }).join('')||(analysis?'<p class="help">没有符合条件的位置，试试调整上方参数。</p>':'');
      results.scrollTop=0;summary();
    }
    function refresh(){
      clear();message();
      for(const b of all('[data-rh]'))b.setAttribute('aria-pressed',String(b.dataset.rh===mode));
      for(const el of all('[data-rh-controls],[data-info]'))el.hidden=(el.dataset.rhControls||el.dataset.info)!==mode;
      const options={};
      for(const el of all('input[type=range]')){
        options[el.name]=Number(el.value);
        q('[data-for='+el.name+']').value=el.value+el.dataset.unit;
      }
      const found=!analysis?[]:current()?pauses(analysis,fps,options):attacks(analysis,fps,options)
        .filter(({a})=>a<c.duration&&!taken.has(c.start+a));
      const small=found.length<=(current()?150:1000);
      const excluded=[...custom[mode].values()].filter(x=>!x.on).sort((a,b)=>a.a-b.a);
      let next=0;
      items=found.map(x=>{
        const other=current()?conflicts(p,c,x):null;
        while(next<excluded.length&&excluded[next].b<x.a)next++;
        const exact=custom[mode].get(x.a+','+x.b);
        const overlap=excluded[next]?.a<=x.b;
        return {...x,...other,on:exact?exact.on:small&&!other?.risk&&!overlap&&!cleared[mode]};
      });
      page=0;list();
    }
    f.addEventListener('input',e=>{
      if(['merge','markers'].includes(e.target.name)){summary();return;}
      if(f.elements.merge)f.elements.merge.checked=false;
      const item=e.target.closest('[data-index]');
      if(item){remember(items[item.dataset.index],e.target.checked);summary();}
      if(e.target.type==='range')refresh();
    });
    f.addEventListener('click',e=>{
      const b=e.target.closest('button')?.dataset;
      if(!b)return;
      if(b.rh&&mode!==b.rh){mode=b.rh;refresh();}
      if(b.rhBulk){
        if(f.elements.merge)f.elements.merge.checked=false;
        cleared[mode]=b.rhBulk==='none';custom[mode].clear();
        for(const item of items){
          item.on=!cleared[mode];
          if(item.on)remember(item,true);
        }
        list();
      }
      if(b.rhPage){page+=Number(b.rhPage);list();}
      if(b.audition)hear(items[e.target.closest('[data-index]').dataset.index],b.audition);
    });
    submit=async()=>{
      clear();
      const changes=current()?ripplePauses(p,c,selected(),!!f.elements.markers?.checked,!!f.elements.merge?.checked):rhythmMarkers(p,c,selected());
      await commit(changes,p.revision,()=>{
        if(current()){view.inFrame=null;view.outFrame=null;view.loop=false;}
      });
    };
    refresh();
    request(undefined,controller.signal).then(data=>{if(!dead){analysis=data;refresh();}})
      .catch(e=>{if(!dead)status.textContent=e.message;});
  }});
  dialog.classList.add('rhythm-room');dialog.addEventListener('close',stop,{once:true});
}
