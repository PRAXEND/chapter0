// Loaded by scripts/verify-editor-tools.mjs in an isolated WKWebView.
const send=m=>webkit.messageHandlers.transport.postMessage(m);
const q=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s));
const wait=async(check,label,ms=12500)=>{
  const limit=performance.now()+ms;
  do{
    if(check())return;
    await new Promise(r=>setTimeout(r,30));
  }while(performance.now()<limit);
  throw Error('等待超时 · '+label);
};
const must=(v,label)=>{if(!v)throw Error('检查失败 · '+label);};
const get=s=>{const n=q(s);if(!n)throw Error('找不到 '+s);return n;};
const change=(selector,v)=>{
  const n=get(selector);
  if(n.type==='checkbox')n.checked=v;else n.value=v;
  for(const name of ['input','change'])n.dispatchEvent(new Event(name,{bubbles:true}));
};
const fire=s=>{
  const n=get(s);must(!n.disabled&&!n.closest('[inert]'),s+' 可用');n.click();
};
const checks=[],errors=[],ok=label=>checks.push(label);
const sheet='dialog[open]';
const snapshot=async()=>fetch('/api/projects/'+id).then(r=>r.json());
const image=n=>q(n)?.complete&&q(n).naturalWidth>0;
const kit=s=>'.kit-lab '+s;
const key=k=>kit('[data-kit="'+k+'"]');
const picked=k=>q('#clip-picker')?.value===k;
const frames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
const clip=async k=>{change('#clip-picker',k);await wait(()=>picked(k),'选择 '+k);await frames();};
async function tool(k,name){
  await clip(k);
  get('[data-clip="'+k+'"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:240,clientY:406}));
  const b=all('.clip-menu button').find(n=>n.textContent.includes(name));must(b&&!b.disabled,'打开 '+name);b.click();
}
async function commit(s){
  const before=(await snapshot()).revision;
  fire(s);
  await wait(()=>!q(sheet),'编辑完成');await frames();
  const after=await snapshot();
  must(after.revision===before+1,'原子提交 '+s);
  return after;
}
const native=async(s,x=.5,y=.5,drag=false)=>{
  const n=get(s);
  n.scrollIntoView({block:'center'});await frames();
  const r=n.getBoundingClientRect(),pt=(x,y)=>[r.x+r.width*x,r.y+r.height*y];
  must(document.elementFromPoint(...pt(x,y))?.closest(s),'原生点击可触及 '+s);
  send(drag?{drag:[pt(.5,.5),pt((x+.5)/2,(y+.5)/2),pt(x,y),pt(x,y)]}:{click:pt(x,y)});
};
function fits(s){
  const n=get(s);must(n.scrollWidth<=n.clientWidth+2,s+' 无横向截断');
}
const ready=async selector=>{
  await wait(()=>q(selector)&&!q('.kit-columns[inert]')&&!q('.kit-tabs[inert]'),'面板就绪 '+selector);
};
async function bank(kind){
  if(!q('.kit-lab')){
    fire('.open-creative');await ready(kit('[data-kind=template]'));
  }
  const tab=kit('[data-kind="'+kind+'"]');
  if(get(tab).getAttribute('aria-pressed')!=='true'){
    fire(tab);await ready(tab+'[aria-pressed=true]');
  }
  fits('.kit-lab');fits('.kit-columns');
}
async function make(kind,name){
  await bank(kind);fire(key('new'));await ready(kit('[data-kit-name]'));
  change(kit('[data-kit-name]'),name);
}
const close=async()=>{fire('dialog[open] [data-close]');await wait(()=>!q(sheet),'关闭面板');};
addEventListener('error',e=>errors.push(e.message));
addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
try{
  await wait(()=>q('[data-clip=moving]')&&q('.open-creative'),'工作台初始时间线',20000);
  await tool('label','图文跟随主体');
  await wait(()=>image('.follow-frame img'),'加载动作帧');
  change('.follow-sheet [name=size]',.2);
  await native('.follow-frame img',.5,.5);
  await wait(()=>q('.follow-sheet .primary:enabled')||q('.follow-sheet [data-partial]:not([hidden])'),'位移采样');
  must(!q('.follow-sheet [data-partial]:not([hidden])'),'无遮挡目标完整跟踪');
  let p=await commit('.follow-sheet .primary');
  const path=p.timeline.clips.find(c=>c.id==='label').followPath;
  must(path.at(-1).x>path[0].x+.06,'标注跟随主体向右移动');ok('选择真实跟踪点、保存图文跟随');
  await tool('moving','镜头特效');
  await wait(()=>image('.fx-screen img'),'画面特效合成');
  must(get('.fx-sheet').clientWidth>700,'特效面板宽度');
  change('.fx-sheet [name=kind]','bloom');
  fire('.fx-sheet [data-compare]');fire('.fx-sheet [data-compare]');
  p=await commit('.fx-sheet .primary');
  must(p.timeline.clips.find(c=>c.id==='moving').pictureEffects[0].type==='bloom','特效写入');
  ok('特效试看与应用');
  await clip('moving');
  await make('effect','镜头光晕');fire(key('save'));await ready(key('apply'));
  await wait(()=>image(kit('img')),'效果预设预览');
  await close();ok('选中画面存为效果预设');
  await clip('sub');fire('.open-captions');await wait(()=>q('[data-cue=design]'),'打开字幕表');fire('[data-cue=design]');
  await wait(()=>image('.fx-screen img'),'字幕试排');
  change('.fx-sheet [name=typeMode]','highlight');change('.fx-sheet [name=typeFrames]','43');
  fire('.fx-sheet .primary');await wait(()=>!q('.fx-sheet'),'返回字幕表');
  await commit('dialog[open] .primary');ok('字幕逐字样式与提交');
  await clip('moving');
  await make('template','关键动作');
  await wait(()=>image(kit('.kit-board img')),'创建模板合成');
  change(kit('[data-slot="0"]'),'观察动作');
  await native(kit('.kit-board'),.64,.41,true);
  await wait(()=>parseFloat(get('.kit-board i').style.left)>61,'拖动图层锚点');
  change(kit('[data-add]'),'outline');fire(kit('[data-draw=add]'));
  change(kit('[data-parent]'),'0');
  change(kit('[data-unit=offset]'),'3');change(kit('[data-scrub]'),'15');
  fire(kit('[data-draw=cue]'));
  fire(key('save'));await ready(key('apply'));
  await wait(()=>image(kit('.kit-board img')),'模板重新展开预览');
  change(kit('[data-unit=start]'),'30');
  change(kit('[data-slot="0"]'),'观察动作二');
  p=await commit(key('apply'));
  const layers=p.timeline.clips.filter(c=>c.kitStamp?.kind==='template').sort((a,b)=>a.start-b.start);
  must(layers[0].text==='观察动作二'&&layers[1].parentId===layers[0].id&&layers[1].start===33,'可编辑图层与父层绑定');
  must(layers[0].geometry.x>.6,'拖动后的新位置');
  ok('真实鼠标拖动、动作落点、父层、参数化模板应用');
  await make('media','测试素材集');
  fire(key('all'));await ready(key('save'));fire(key('save'));await ready(key('reuse'));
  must(all(kit('.kit-checks input:checked')).length===1,'媒体按指纹去重');
  ok('素材集登记与去重');
  await make('style','动作证明');
  await wait(()=>image(kit('.kit-pair img')),'修改依据对照');
  change(kit('[data-rule=proof]'),'先看原片动作再出字');
  change(kit('[data-opt=evidence]'),true);
  fire(key('save'));await ready(key('default'));
  fire(key('default'));await ready(key('clear-default'));
  p=await commit(key('style'));
  must(p.creativeProfile.spec.example.dimensions.length,'修改依据');
  ok('修改前后对照、用户确认与个人版本固定');
  fire('[data-pane=mixer]');await wait(()=>!get('#mixer').inert,'切至混音页');fire('.open-bus-mixer');await wait(()=>q('.bus-sheet'),'打开混音台');
  for(const selector of ['.bus-sheet','.bus-deck','.bus-work','.bus-ride'])fits(selector);
  must(get('.bus-sheet').clientWidth>900,'混音台宽度');
  const channel='.bus-sheet [data-strip=music] ';
  fire(channel+'[data-edit]');change(channel+'[data-knob=gainDb]',-6);
  change('.bus-sheet [name=mark]','12');change('.bus-sheet [name=level]','-3');
  fire('.bus-sheet [data-listen=set]');
  must(q('.bus-sheet [data-seek="12"]'),'写入音量点');
  await native('.bus-sheet [data-listen=live]');
  await wait(()=>q('.bus-sheet [role=status]')?.textContent.includes('监听中'),'实时监听');
  change(channel+'[data-knob=pan]',18);
  must(q('.bus-sheet [data-listen=live][aria-pressed=true]'),'平移时保持播放');
  fire('.bus-sheet [data-listen=stop]');
  change('.bus-sheet [name=range]','full');
  const audio=get('.bus-sheet audio');
  await native('.bus-sheet [data-listen=A]');
  await wait(()=>audio.currentTime>.15,'试听原混音');
  await native('.bus-sheet [data-listen=B]');
  await wait(()=>q('.bus-sheet [data-listen=B][aria-pressed=true]')&&audio.currentTime>.22&&!audio.paused&&q('.bus-sheet [data-mark]:not([hidden])'),'切换到调整后混音');
  fire('.bus-sheet [data-listen=mark]');
  await wait(()=>q('.bus-sheet [role=status]').textContent.includes('记录试听评价'),'记录主观反馈');
  p=await commit('.bus-sheet .primary');must(p.timeline.master.buses.music.pan===18,'总线参数');
  ok('四总线、自动化、实时监听、全片 A/B 与试听反馈');
  must(!errors.length,errors.join('；'));send({checks,passed:true});
}catch(e){
  send({checks,error:e.message,errors,stack:e.stack?.slice(0,380),status:all('dialog[open] [role=status],dialog[open] [role=alert],#notice').map(n=>n.textContent.slice(0,145)),
    title:all('dialog[open] h2').map(n=>n.textContent)});
}
