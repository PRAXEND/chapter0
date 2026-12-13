import {sourceAt,localAtSource} from './clip-automation.js';
import {pairedAt,soundShape,reopenPair} from './paired-cut.js';
import {trimMonitor,liveTrim} from './trim-monitor.js';
import {separateAudio} from './desk.js';
import {activePair,laneOf,laneFor,groupOf,isLocked} from './tracks.js';
import {sheet} from './track-panel.js';

const end=c=>c.start+c.duration;
const integer=x=>Math.floor(x+1e-7);
const check=(ok,m)=>{if(!ok)throw Error(m);};
const bounded=(v,min,max)=>Math.max(min,Math.min(v,max));
const modes={splitAudio:'J / L 错位剪辑',crossfade:'声音交叉淡化',roll:'滚动剪辑',slip:'滑移原片',slide:'滑动片段',transition:'双镜头转场'};
const descriptions={
  splitAudio:'只移动声音剪点。负值让下一镜声音提前进入，正值让上一镜声音延续。两边画面保持原位。',
  crossfade:'借出剪点前后的原声余量，保持整段时长。同源且同步的声音建议用线性，独立声音可用等功率。',
  roll:'移动两镜之间的剪点，保持整段长度。负值让前一镜更短。',
  slip:'保留片段位置与长度，同时调整原片的入点和出点。',
  slide:'左右推移中间镜头，两侧片段自动修剪，整段长度不变。',
  transition:'从前后原片的余量中取帧，生成真实重叠。默认以原剪点为中心。'};
export const transitions={fade:'交叉溶解','wipe-right':'向右擦除','wipe-left':'向左擦除','wipe-up':'向上擦除','wipe-down':'向下擦除',
  iris:'圆形展开',curtain:'中间开幕','whip-pan':'甩镜','organic-dissolve':'纹理溶解'};
const trim=(c,edge,atFrame)=>({op:'trim',id:c.id,edge,atFrame});
const update=(c,changes)=>({op:'update',id:c.id,changes});
export function editHandles(p,c){
  const asset=p.assets.find(a=>a.id===c.assetId);
  const cap=Math.floor(p.profile.fps*86400);
  if(!asset||asset.kind==='image')return {head:c.start,tail:cap-end(c)};
  return {head:Math.min(c.start,integer(-localAtSource(c,0))),
    tail:Math.max(0,integer(localAtSource(c,Math.ceil(asset.duration*p.profile.fps-1e-8))-c.duration))};
}

// Reject ambiguous stacks. A cut has exactly one outgoing and one incoming shot.
// All operations are expanded to the usual revision-checked transaction.
export function precisionPlan(p,id,kind,edge='end'){
  const c=p.timeline.clips.find(k=>k.id===id),{fps}=p.profile;
  check(c&&Object.hasOwn(modes,kind),'请选择要精剪的片段。');
  const media=k=>p.assets.find(a=>a.id===k.assetId);
  function usable(k){
    check(k,'请选择同一轨道上首尾相接的片段。');
    check(!isLocked(p,k),'请先解锁相邻片段和轨道。');
    check(!k.motion&&!k.soundBinding&&!groupOf(p,k.id),'请先解除关联或选择没有独立时钟的片段。');
  }
  usable(c);
  if(kind==='slip'){
    const asset=media(c);check(asset&&asset.kind!=='image','滑移需要有时长的原片。');
    const min=-integer(c.sourceIn??0),max=integer(Math.ceil(asset.duration*fps-1e-8)-sourceAt(c,c.duration));
    check(min<0||max>0,'原片没有可供滑移的余量。');
    return {min,max,initial:bounded(0,min,max),build(n){
      check(Number.isInteger(n)&&n>=min&&n<=max,'滑移越过原片端点。');
      return {samples:[[c,(c.sourceIn||0)+n,'新入点'],[c,sourceAt(c,c.duration-1)+n,'新出点']],
        ops:n?[update(c,{sourceIn:(c.sourceIn||0)+n})]:[]};
    }};
  }
  if(kind==='transition'||kind==='crossfade'){
    const pair=pairedAt(p,c,edge,kind);
    if(pair){
      for(const k of pair)usable(k);
      return reopenPair(p,pair,original=>precisionPlan(original,id,kind,edge));
    }
  }
  const neighbors=p.timeline.clips.filter(k=>k.id!==id&&laneOf(k)===laneOf(c));
  const adjacent=left=>{
    const list=neighbors.filter(k=>left?end(k)===c.start:k.start===end(c));
    check(list.length===1,'剪点两侧需要各有一个相接的片段。');return list[0];
  };
  const slide=kind==='slide',a=slide||edge==='start'?adjacent(true):c,b=slide||edge==='end'?adjacent(false):c;
  usable(a);usable(b);
  const pairKind=['transition','crossfade'].includes(kind);
  const overlaps=neighbors.filter(k=>k!==a&&k!==b&&k.start<end(b)&&end(k)>a.start);
  check(!overlaps.some(k=>!pairKind||!activePair(k,a,kind)&&!activePair(b,k,kind)),'请先把重叠片段移到独立轨道。');
  const outside=k=>k?.cutPair?Math.max(0,k.cutPair.pre+k.cutPair.post):0;
  const leftRoom=a.duration-1-(overlaps.some(k=>activePair(k,a,kind))?outside(a):0);
  const rightRoom=b.duration-1-outside(overlaps.find(k=>activePair(b,k,kind)));

  const {tail}=editHandles(p,a),{head}=editHandles(p,b),at=end(a);
  const sample=(k,f,label)=>[k,sourceAt(k,f-k.start),label];
  if(kind==='splitAudio'){
    const lane=laneFor(p,a);
    check(!lane.muted&&!lane.hidden,'请先打开画面轨的原声。');
    for(const k of [a,b]){
      const asset=media(k);
      check(k.track==='video'&&asset?.hasAudio&&!k.muted&&!k.hidden&&k.enabled!==false&&!k.syncTake&&!k.timeMap,
        '请选择两段未分离、可听到原声的常速或固定速率画面。已分离后可在原声轨滚动剪辑。');
    }
    const min=-Math.min(a.duration-1,head),max=Math.min(b.duration-1,tail);
    check(min<0||max>0,'相邻原声没有可用的延伸余量。');
    return {min,max,initial:0,build(n){
      check(Number.isInteger(n)&&n>=min&&n<=max,'声音剪点超出了原片。');
      const ops=[],cut=at+n;
      if(n){
        const id=crypto.randomUUID();
        ops.push({op:'lane-add',lane:{id,role:'narration',name:'同期声 · J / L',solo:!!lane.solo,gainDb:lane.gainDb||0,
          pan:lane.pan||0,compression:lane.compression||0}});
        for(const k of [a,b]){
          const [mute,add]=separateAudio(k,media(k));
          add.clip.laneId=id;
          ops.push(mute,add,trim(add.clip,k===a?'end':'start',cut));
        }
      }
      return {ops,cut,samples:[sample(a,cut-1,'上一镜尾音'),sample(b,cut,'下一镜起音')]};
    }};
  }
  if(kind==='crossfade'){
    for(const c of [a,b]){
      check(['music','narration'].includes(c.track)&&media(c)?.hasAudio,'请先分离音频，选择同一音轨的两段声音。');
      check(!c.muted&&!c.speechGroup,'请先恢复声音或解除语句绑定。');
    }
    const pre=Math.max(0,Math.min(head,leftRoom)),post=Math.max(0,Math.min(tail,rightRoom)),max=Math.min(Math.floor(fps*5),pre+post);
    check(max>0,'两侧原片均无余量，请先修剪原片。');
    return {min:1,max,initial:Math.min(max,Math.max(1,Math.round(.2*fps))),build(n,type='qsin'){
      check(Number.isInteger(n)&&n>0&&n<=max&&['tri','qsin'].includes(type),'交叉淡化时长或曲线无效。');
      const before=bounded(Math.floor(n/2),Math.max(0,n-post),pre),after=n-before;
      const ops=[];
      if(after)ops.push(trim(a,'end',at+after));
      if(before)ops.push(trim(b,'start',at-before));
      ops.push(update(b,{cutPair:{kind,left:a.id,pre:before,post:after,shape:type}}));
      return {ops,cut:at,overlap:[before,after],samples:[sample(a,at+after-1,'前段尾音'),sample(b,at-before,'后段起音')]};
    }};
  }
  if(kind==='transition'){
    check(a.track==='video'&&b.track==='video','双镜头转场需要同轨画面。');
    check((a.layer||0)<=(b.layer||0),'请先将后一镜设为同层或更上层的镜头。');
    check(!a.viewport&&!b.viewport,'分屏画面请分别调整入场效果。');
    const pre=Math.max(0,Math.min(head,leftRoom,a.duration-1-(a.transition?.duration||0)));
    const post=Math.max(0,Math.min(tail,rightRoom));
    const max=Math.min(Math.floor(fps*5),pre+post);
    check(max>0,'剪点两边都没有余量，请先修短一侧原片。');
    const sound=soundShape(p,a,b);
    return {min:1,max,sound,initial:Math.min(max,Math.round(.4*fps)||1),build(n,type='fade',withAudio=true){
      check(Number.isInteger(n)&&n>0&&n<=max&&Object.hasOwn(transitions,type),'请选择有效的转场和重叠时长。');
      const before=bounded(Math.floor(n/2),Math.max(0,n-post),pre),after=n-before;
      const ops=[];
      if(after)ops.push(trim(a,'end',at+after));
      if(before)ops.push(trim(b,'start',at-before));
      // A split normally preserves a shared stacking key. An explicit transition
      // needs a new foreground origin at the incoming shot, including after trims.
      const shape=withAudio?sound:null;
      ops.push(update(b,{transition:{type,duration:n},stackOrigin:null,
        cutPair:{kind,left:a.id,pre:before,post:after,...shape&&{shape}}}));
      return {samples:[sample(a,at+after-1,'左镜末帧'),sample(b,at-before,'右镜首帧')],ops,cut:at,overlap:[before,after]};
    }};
  }
  const min=-Math.min(a.duration-1,head),max=Math.min(b.duration-1,tail);
  check(min<0||max>0,'没有可用的原片余量。请先用修剪手柄留出空间。');
  return {min,max,initial:0,build(n){
    check(Number.isInteger(n)&&n>=min&&n<=max,'调整超出原片余量。');
    const right=b.start+n,left=end(a)+n;
    const ops=n?[trim(a,'end',left),trim(b,'start',right)]:[];
    if(slide&&n)ops.push({op:'move',id:c.id,start:c.start+n});
    return {ops,cut:left,samples:[sample(a,left-1,'左镜末帧'),sample(b,right,'右镜首帧')]};
  }};
}

export function precisionEditor({p,commit,signal},id,kind,format,initial={}){
  const c=p.timeline.clips.find(k=>k.id===id);
  const current=['splitAudio','roll','transition','crossfade'].includes(kind);
  let plan,monitor,stop=()=>{},discard=()=>{};
  const getPlan=f=>precisionPlan(p,id,kind,current?f.elements.edge.value:'end');
  const item=(key,text)=>`<option value="${key}">${text}</option>`;
  const content=`<p class="help">${descriptions[kind]}</p>
    ${current?`<label>剪点<select name="edge">${item('end','所选片段与下一镜')}${item('start','上一镜与所选片段')}</select></label>`:''}
    ${kind==='transition'?`<label>入场效果<select name="type">${Object.entries(transitions).map(([k,text])=>item(k,text)).join('')}</select></label>`:''}
    ${kind==='crossfade'?`<label>交叉曲线<select name="type">${item('qsin','等功率')+item('tri','线性')}</select></label>`:''}
    ${kind==='transition'?' <label class="desk-toggle" hidden><input type="checkbox" name="pairedAudio"><span></span></label>':''}
    <div class="trim-frames"></div>
    <video hidden class="trim-playback" playsinline loop controls aria-label="调整后循环试播"></video>
    <div class="trim-values"><input type="range" name="scrub" aria-label="调整帧数"><input type="number" name="delta" required step="1" aria-label="精确帧数"><span>帧</span></div>
    <div class="trim-keys" aria-label="动态修剪">
      <button type="button" data-step="-1" title="向前一帧">−1</button>
      <button type="button" aria-pressed="false" data-dir="-1">J 回退</button>
      <button type="button" data-dir="0">K 停止</button>
      <button type="button" aria-pressed="false" data-dir="1">L 前进</button>
      <button type="button" data-step="1" title="向后一帧">+1</button>
    </div>
    <p class="help" data-measure></p>`;
  const extra=`<button type="button" name="watch" disabled>循环试播</button><button type="button" name="clearPair" hidden>还原硬切</button>
    ${!current?`<select name="side" aria-label="试播位置">${item('left','入点附近')+item('right','出点附近')}</select>`:''}`;
  const d=sheet({signal,title:modes[kind],content,extra,confirm:'应用精剪',
    init(f){
      const {scrub,delta,edge,type}=f.elements,figures=f.querySelector('.trim-frames'),note=f.querySelector('[data-measure]'),save=f.querySelector('.primary');
      const {side,watch,pairedAudio,clearPair}=f.elements,video=f.querySelector('.trim-playback');
      monitor=trimMonitor(figures,p,format);
      stop=liveTrim(f,p.profile.fps,step=>{
        if(delta.disabled||!plan)return false;
        const next=bounded((Number(delta.value)||0)+step,plan.min,plan.max);
        delta.value=next;update();return next!==plan.min&&next!==plan.max;
      });
      let controller,url,measure;
      discard=()=>{
        controller?.abort();controller=null;
        if(url){video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);url=null;}
        video.hidden=true;figures.hidden=false;watch.textContent='循环试播';note.textContent=measure||'';
      };
      watch.onclick=async()=>{
        stop();
        if(controller){discard();return;}
        const req=controller=new AbortController();
        watch.textContent='取消试播';note.textContent='正在合成调整后的剪点…';
        try{
          const result=await fetch('/api/projects/'+encodeURIComponent(p.id)+'/cut-preview',{
            method:'POST',headers:{'Content-Type':'application/json'},signal:req.signal,
            body:JSON.stringify({baseRevision:p.revision,clipId:id,kind,delta:Number(delta.value),edge:edge?.value,type:type?.value,side:side?.value,withAudio:pairedAudio?.checked})});
          if(!result.ok)throw Error((await result.json()).error||'试播失败。');
          const blob=await result.blob();
          if(controller!==req||!f.isConnected)return;
          video.src=url=URL.createObjectURL(blob);
          figures.hidden=true;video.hidden=false;watch.textContent='返回对照帧';
          note.textContent='试播 '+format(Number(result.headers.get('X-From-Frame')))+' – '+
            format(Number(result.headers.get('X-To-Frame'))-1)+'　·　未写入工程';
          await video.play().catch(()=>{});
        }catch(e){
          if(controller!==req||req.signal.aborted)return;
          discard();note.textContent=e.message;
        }
      };
      if(side)side.onchange=discard;
      function update(){
        discard();
        try{
          if(!delta.value)throw Error('请输入帧数。');
          const {samples,ops,cut,overlap}=plan.build(Number(delta.value),type?.value,pairedAudio?.checked);
          watch.disabled=save.disabled=!ops.length;scrub.value=delta.value;
          note.textContent=measure=plan.existing&&Number(delta.value)===0?'确认后还原硬切 · '+format(cut)+(plan.reason?'　'+plan.reason:''):(cut!=null?'剪点 '+format(cut)+'　':'')+(overlap?'向前 '+overlap[0]+' 帧 · 向后 '+overlap[1]+' 帧':'范围 '+plan.min+' 至 '+plan.max+' 帧');
          monitor.show(samples);
        }catch(e){watch.disabled=save.disabled=true;note.textContent=measure=e.message;}
      }
      function reset(){
        stop();
        try{
          plan=getPlan(f);
          clearPair.hidden=!plan.existing;
          if(type)type.value=initial.type||plan.initialType||type.options[0].value;
          if(pairedAudio){
            pairedAudio.parentElement.hidden=!plan.sound;
            pairedAudio.checked=!!plan.sound&&(!plan.existing||plan.useAudio);
            pairedAudio.nextElementSibling.textContent='同步淡化原声 · '+(plan.sound==='tri'?'线性':'等功率');
          }
          for(const n of [scrub,delta]){n.disabled=false;n.min=plan.min;n.max=plan.max;n.value=plan.initial;}
          update();
        }catch(e){
          stop();discard();monitor.clear();note.textContent=measure=e.message;
          clearPair.hidden=true;
          if(pairedAudio)pairedAudio.parentElement.hidden=true;
          watch.disabled=save.disabled=scrub.disabled=delta.disabled=true;
        }
      }
      if(current){
        if(['crossfade','transition'].includes(kind)&&pairedAt(p,c,'start',kind)||!p.timeline.clips.some(k=>laneOf(k)===laneOf(c)&&k.start===end(c))&&
          !(kind!=='roll'&&pairedAt(p,c,'end',kind)))edge.value='start';
        if(initial.edge)edge.value=initial.edge;
        edge.onchange=reset;
      }
      if(type)type.onchange=update;
      if(pairedAudio)pairedAudio.onchange=update;
      clearPair.onclick=()=>{stop();delta.value=0;update();};
      scrub.oninput=()=>{delta.value=scrub.value;update();};delta.oninput=update;reset();
    },
    submit(f){
      const {ops}=getPlan(f).build(Number(f.elements.delta.value),f.elements.type?.value,f.elements.pairedAudio?.checked);
      if(ops.length)return commit(ops,p.revision);
    }});
  d.addEventListener('close',()=>{stop();monitor?.clear();discard();},{once:true});
}
