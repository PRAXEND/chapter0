import {icon} from './desk.js';
import {escapeText} from './track-panel.js';
import {isLocked,activeClips} from './tracks.js';
import {canRemap} from './clip-automation.js';
import {timecode,parseTimecode} from './timeline.js';
import {effectIndex,effectTarget} from './effect-gallery.js';
import {displayOptions,changeDisplay} from './workspace.js';

// Read-only launchers: never run an edit, start a job or request microphone
// access from a search result. Reuse the same sheets and command dispatch.
const trim=s=>s.toLocaleLowerCase().replace(/[ ·／，（）＋、\-]/g,'');
export function matchActions(entries,input){
  const terms=input.trim().split(/\s+/).map(trim).filter(Boolean);
  return entries.map(item=>{
    const title=trim(item.title),haystack=trim(item.tags+' '+item.section);
    let score=item.blocked?-2:0;
    for(const term of terms){
      if(title===term)score+=40;
      else if(title.startsWith(term))score+=20;
      else if(title.includes(term))score+=12;
      else if(haystack.includes(term))score+=5;
      else return null;
    }
    return {item,score};
  }).filter(Boolean).sort((a,b)=>b.score-a.score).map(x=>x.item);
}
function catalog({p,id,view,editing,command,jump,open,edit,project,projects,help}){
  const items=[];
  function add(section,title,logo,tags,run,blocked=''){
    items.push({section,title,logo,tags,run,blocked});
  }
  const click=q=>()=>document.querySelector(q)?.click();
  if(p&&editing){
    const c=p.timeline.clips.find(x=>x.id===id);
    const a=c&&p.assets.find(x=>x.id===c.assetId),locked=isLocked(p,c)?'请先解锁片段或轨道':'';
    const picture=(c?.track==='video'||c?.adjustment)?locked:'请先选中画面或调节层';
    const video=c?.track==='video'?locked:'请先选中画面';
    const cut=!c?'请先选择一个片段':locked;
    const sound=c&&!c.soundBinding&&a?.hasAudio?locked:'请选择有声音的片段';
    const visible=activeClips(p).filter(x=>x.enabled!==false&&!x.hidden);
    const tool=(section,id,title,logo,tags,blocked,detail)=>add(section,title,logo,tags,()=>command(id,detail),blocked);
    tool('画面','grade','调色台','grade','示波器 曲线 色轮 二级 选区 LUT HSL 亮度 色彩 grade color',picture);
    tool('构图','canvas','分屏与画中画','layers','画布 构图 拼贴 排列 窗格 pip canvas',visible.some(x=>x.track==='video')?'':'请先添加画面');
    tool('画面','mask','蒙版与钢笔','layers','蒙板 抠像 局部 跟随 移动跟踪 遮罩 mask',picture);
    tool('动效','keyframes','关键帧曲线','keyframes','透明度 缓动 旋转 位移 音量包络 动画 keyframe',cut||(!document.querySelector('[data-tl=keyframes]:enabled')?'此片段的动画由组件控制':''));
    tool('字幕','captions','字幕表','caption','批量编辑 合并 断句 替换 字幕样式 srt subtitle caption');
    tool('图文','graphics','添加图文','fx','添加标题 箭头 轮廓 标注 多边形 graphic');
    tool('时间','speed-graph','曲线变速','keyframes','速度 时间重映射 加速 慢动作 ramp retime speed',
      canRemap(c,a)&&c.duration>=6?locked:'请选择至少 6 帧的录像或声音');
    tool('剪点','transition','双镜头转场','cut','擦除 交叉溶解 重叠 试播 移除 还原硬切 transition',video);
    tool('声音','crossfade','声音交叉淡化','sound','音频 淡入淡出 等功率 接缝 crossfade',!['music','narration'].includes(c?.track)?'请先选择独立音轨的声音':sound);
    tool('声音','rhythm','节拍与停顿','sound','卡点 音乐 静音 空白 节奏 beat rhythm',sound);
    tool('声音','voice','录制旁白','sound','麦克风 录音 配音 microphone voice');
    tool('声音','bus-mixer','四路混音与试听','sound','降噪 均衡 压缩 监听 试听 旁白 避让 bus mix',p.assets.some(a=>a.hasAudio)?'':'请先加入声音');
    tool('声音','fit-music','配乐自动裁切','music','节拍 音乐 收尾 裁切 bpm',c?.track==='music'&&c.role!=='sfx'?sound:'请先选中配乐');
    tool('画面','lens','镜头特效','fx','光晕 粒子 光扫 模糊 扫描线 lens',video);
    tool('图文','follow-layer','图文跟随主体','eye','运动路径 跟踪 文字 跟随 标注',c&&!c.adjustment&&['caption','graphic'].includes(c.track)?locked:'请先选择图文或字幕');
    tool('图文','parent','跟随父图层','layers','绑定 解除 子层 动画',c&&!c.adjustment&&['video','caption','graphic'].includes(c.track)?locked:'请先选择画面、图文或字幕');
    tool('剪点','splitAudio','J / L 错位剪辑','cut','声画分离 同期声 提前 延后',video);
    tool('画面','follow','运动跟踪','eye','定位 跟随 纹理 追踪 tracking',video);
    tool('画面','chroma','色度抠像','grade','色键 绿幕 吸管 去背景 抠图 chroma',video);
    tool('画面','perspective','四角透视','picture','校正 屏幕 变形 perspective',video);
    tool('精剪','roll','滚动剪辑','edit','滚动修剪 剪点 roll',cut);
    tool('精剪','slip','滑移原片','edit','原片范围 内滑 slip',canRemap(c,a)?cut:'请先选择录像或音频');
    tool('精剪','slide','滑动片段','edit','滑动剪辑 slide',cut);
    tool('剪辑','cameras','多机位剪辑','cameras','切换镜头 同期声对齐 multicam',document.querySelector('#camera-switch')?.disabled?'至少需要两段可用录像':'');
    tool('效果','presets','片段预设','style','存储 样式 应用 preset',cut);
    add('素材','个人创作库','style','动效模板 效果预设 素材集 风格偏好 个人库',click('.open-creative'));
    add('素材','分箱与素材管理','assets','离线 重连 标签 收藏 文件夹 素材库 library',click('.open-library'));
    add('播放','管理代理','preview','播放精度 生成 清理 代理文件 proxy',click('#manage-proxies'));
    add('播放','放大预览','expand','全屏 监看 播放器 fullscreen',click('#monitor-size'));
    add('布局','时间线与预览','layout','专注剪辑 收起左右面板 focus',()=>changeDisplay({layout:'focus'}));
    add('布局','标准剪辑布局','layout','还原 显示左右面板 默认 edit',()=>changeDisplay({layout:'edit'}));
    add('音频','混音台','sound','音量 平衡 电平 压缩 限幅 eq lufs mixer',()=>{
      if(displayOptions().layout==='focus')changeDisplay({layout:'mix'});
      document.querySelector('[data-pane=mixer]')?.click();
    });
    const policies=new Map();
    for(const {family,key,label,section} of effectIndex){
      const spec={family,key,id};
      if(!policies.has(family)){
        let reason='';
        try{effectTarget(p,view,spec);}catch(e){reason=e.message;}
        policies.set(family,reason);
      }
      tool(section,'effect',label,family==='color'?'grade':'fx','效果 '+key,policies.get(family),spec);
    }
    for(const m of p.timeline.markers||[])add('标记',m.label||'标记 '+timecode(m.frame,p.profile.fps),'pin','定位 '+timecode(m.frame,p.profile.fps),()=>jump(m.frame));
    if(a?.source?.kind==='sequence'&&projects?.some(item=>item.id===a.source.projectId))
      add('工程','更新子序列','layers','替换 换版本 sequence',()=>project(a.source.projectId,true,c.id),video);
    for(const item of projects||[])if(item.id!==p.id&&item.frames)
      add('工程','子序列 · '+item.title,'layers','嵌套 复用工程 导入历史 sequence nested',()=>project(item.id,true));
  }else if(p)add('工作区','打开剪辑台','edit','时间线 编辑 timeline',edit);
  if(p){
    add('工程','历史版本','history','回看 版本管理 另存副本 恢复 复制工程 history',()=>project(p.id));
    add('交付','自定义导出','deliver','交付 文件格式 HEVC MP4 ProRes WAV 透明通道 字幕 导出队列 OTIO export',click('#top-actions .export-menu'));
    for(const [id,name,tags] of [['assets','素材与原句','导入素材 来源 转录'],['style','风格库','风格 场景 模板'],['settings','工程设置','参数 终审 发布'],['deliver','交付记录','交付 下载']])
      add('工作区',name,id,tags,click('.topbar [data-act=tab][data-id='+id+']'));
  }
  add('工作区','搜索本机工程','assets','切换项目 工程列表 历史',open);
  add('工作区','本机与账号','settings','环境 登录 codex 依赖',click('#environment'));
  add('工作区','使用帮助','eye','操作 手册 教程 help',help);
  return items;
}

export function quickFind(options){
  if(document.querySelector('dialog[open]'))return;
  const d=document.createElement('dialog');
  d.className='finder';d.setAttribute('aria-label','快速查找');
  d.innerHTML=`<form role="search">${icon('search')}<input type="search" autocomplete="off" spellcheck="false"
    placeholder="查找工具、效果、标记或时间码" role="combobox" aria-label="查找工具" aria-autocomplete="list"
    aria-expanded="true" aria-controls="finder-list"><button type="button" title="关闭查找">Esc</button></form>
    <div id="finder-list" role="listbox" aria-label="剪辑工具"></div>
    <footer><span></span><small>↑ ↓ 选择　 ↵ 打开</small></footer>`;
  const input=d.querySelector('input'),list=d.querySelector('#finder-list'),summary=d.querySelector('footer span');
  const items=catalog(options);
  if(options.query)input.value=options.query;
  let rows=[],selected=-1;
  const choose=index=>{
    list.children[selected]?.setAttribute('aria-selected','false');selected=index;
    const row=list.children[index];
    if(!row){input.removeAttribute('aria-activedescendant');return;}
    row.setAttribute('aria-selected','true');row.scrollIntoView({block:'nearest'});input.setAttribute('aria-activedescendant',row.id);
  };
  function update(){
    rows=matchActions(items,input.value);
    if(options.editing){
      const fps=options.p.profile.fps,frame=parseTimecode(input.value,fps);
      if(Number.isSafeInteger(frame)&&frame>=0)rows.unshift({section:'时间线',title:'前往 '+timecode(frame,fps),logo:'pin',
        run:()=>options.jump(frame),blocked:frame>=options.length?'时间码超过片尾':''});
    }
    list.innerHTML=rows.map((r,i)=>`<button type="button" role="option" id="find-${i}" data-row="${i}" tabindex="-1"
      aria-selected="false"${r.blocked?' disabled':''}>${icon(r.logo)||icon('edit')}<b>${escapeText(r.title)}</b>
      <small>${escapeText(r.blocked||r.section)}</small></button>`).join('')||'<p>没有匹配的工具，试试「蒙版」或「导出」。</p>';
    summary.textContent=rows.length+' 项 · '+(options.editing?'支持帧号和时码':'本机工作台');
    list.scrollTop=0;choose(rows.findIndex(r=>!r.blocked));
  }
  function run(index){
    const item=rows[index];
    if(!item||item.blocked)return;
    d.close();
    if(!options.current()){options.notice('工程已更新，请重新选择工具。');return;}
    Promise.resolve().then(item.run).catch(e=>options.notice(e.message));
  }
  d.querySelector('form').onsubmit=e=>{e.preventDefault();run(selected);};
  d.querySelector('form button').onclick=()=>d.close();
  list.onclick=e=>run(Number(e.target.closest('[data-row]')?.dataset.row));
  d.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();d.close();return;}
    if(e.key==='Enter'&&e.target===input){e.preventDefault();run(selected);return;}
    if(!['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    for(let k=1;k<=rows.length;k++){
      const i=(selected+(e.key==='ArrowUp'?-1:1)*k+rows.length)%rows.length;
      if(!rows[i].blocked){choose(i);return;}
    }
  };
  input.oninput=update;d.onclose=()=>d.remove();
  document.body.append(d);d.showModal();update();input.focus({preventScroll:true});
}
