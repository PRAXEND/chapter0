// Stable control names bind explanations to actions, even when their visible label is a filename.
const entries={
 new:[
 ['分辨率、','new-resolution new-fps new-bitrate set-bitrate'],
 ['从选题开始','mode:topic'],['脚本与素材','mode:script'],['精剪原片','mode:interview'],['工程名称／','new-title brief script'],['画幅／','ratio new-style new-duration'],['最短片长／','new-min new-max'],['素材范围／','new-source-scope new-facts new-urls'],['本地素材／','new-files new-voice'],['字幕','new-captions'],['制作前确认','new-confirm-sequence'],['分享语音','new-share-text new-share-frames new-auto-review new-final-review'],['移除已选','drop-file continue-create'],['仅创建工程','create create-run'],['打开工程文件夹','import-folder folder-picker open-project new']],
 edit:[
 ['工程列表与','library-toggle deck-grip'],['工程素材／','media-filter media-query insert-here'],['放入方式','placement'],['原片入点与','src-in src-out source-in source-out src-add src-play'],['导入 SRT','subtitle-import'],['上一剪点／','cutBack cutNext marker'],['入点／出点','markIn markOut loop clearRange rangeEdit'],['分割／','splitAll'],
 ['放大预览／','monitor-size monitor-seek monitor-play'],['播放头／','tl-time tl-ruler step-back step-next'],['播放／','play out fit in'],['吸附／','snap clip'],['分割／','split remove ripple'],['复制／','copy paste undo redo'],['M／','track:toggle track:lock track:solo'],['改稿位置','direction-target'],['本次要求','instruction direct'],['暂停／','pause resume approve-plan replan'],['生成本地草稿','local preview render draft'],['插入素材','insert-asset insert-caption add-component new-component'],['选中片段','clip-picker']],
 inspector:[
 ['调色与质感','fx-brightness fx-contrast fx-saturation fx-temperature fx-hue fx-sharpness fx-blur trial-label'],['裁剪、','fx-rotate fx-mirrorX fx-mirrorY fx-left fx-right fx-top fx-bottom'],['层级、','fx-layer fx-opacity fx-key fx-keyColor fx-similarity fx-softness'],['声音／','detach fx-fadeIn fx-fadeOut fx-bass fx-treble fx-balance fx-lowCut fx-duck'],['叠加定格','freeze reverse'],['文字色与','fx-fg fx-bg fx-box fx-fontFace fx-bold fx-italic fx-outline fx-edge fx-spacing'],
 ['起点／','clip-at clip-len clip-in clip-speed clip-gain'],['音频轨道','clip-audio-track clip-mute'],['锁定片段','lock clip-source'],['移除片段','remove split-clip save-clip'],['画面窗口','use-viewport viewport-* clip-fit'],['右窗素材','right-asset pair-shots'],['原素材取景','clip-framing view-*'],['替换画面素材','replace-asset clip-transition clip-fade'],['动作震屏','add-shake remove-shake shake-*'],['文字／','clip-text clip-x clip-y clip-font clip-points'],['图层位置','clip-keys'],['第几步','cue-* add-cue drop-cue'],['动作音效','motion-sound-on motion-sound-id motion-lock-aspect motion-rect-*'],['字号／','motion-font motion-size motion-white motion-cyan motion-transparentBackground motion-color motion-accent motion-ink motion-emphasis motion-count motion-crack motion-tilt motion-glow'],['眉题／','motion-*'],['保存并预览','save-preview-cue']],
 advanced:[
 ['画面蒙版','mode-mask rectangle ellipse'],['水平中心／','width height feather invert'],['镜头取景','mode-focus zoom'],['图层关键帧','mode-graphic scale opacity rotation'],['在播放头加关键帧','key-*'],['时间曲线','mode-curve slow fast'],['在播放头加锚点','sourceFrame'],['应用到时间线','apply discard']],
 assets:[
 ['选择文件','asset-upload legacy'],['关键词、公开网页','asset-query asset-query-kind search-assets pick-assets pick-* in-* out-*'],['媒体文件直链','asset-url asset-rights add-url'],['预览／','asset-play add-asset-clip transcribe'],['听原句','play-line restore-line'],['打开出处','fact-source fact-shot event-label mark-action source-preview']],
 style:[
 ['浏览风格','browse-style pin-style'],['看片段','style-ref'],['模板／','scene-template scene-action scene-duration'],['强调文字','scene-text scene-sound scene-sound-asset'],['在选区','add-scene']],
 settings:[
 ['名称／','set-title set-brief set-script set-scope set-captions target-length set-min set-max'],['本期旁白选择','voice-selection voice-mode'],['导入旁白','narration voice-reference reference-text consent'],['试听当前','audition saved-voice use-voice voice-label enroll-voice'],['本期配乐选择','music-selection music-mode bgm'],['场景模板落点','project-scene-sound'],['确认分镜','confirm-plan share-text share-frames auto-review final-review'],['附两种封面','pack pub-title pub-emphasis pub-body pub-tags'],['启用第三方','cloud budget music-prompt music-length compose-music'],['核对回执','reconcile charged not-charged'],['采用我的','keep-draft use-current'],['保存工程设置','settings-save']],
 deliver:[['播放器','player'],['播放问题','review-issue fix-issue'],['MP4／','reveal:video reveal:subtitle reveal:project'],['3:4','reveal']],
 tools:[['本机与账号','environment install'],['连接 Codex','login'],['ElevenLabs','cloud-key'],['断开本次','cloud-disconnect'],['历史素材','legacy-editor migrate legacy'],['使用帮助','dismiss']],
 blind:[['新建盲评','new title kind'],['候选 A','add source comparison expected group primary-source condition'],['冻结候选','create reviewer begin'],['看片判断','decision observation dimension'],['问题起点','from to mark-from mark-to']]
};
// Names are local to each sheet (for example, "lane" can select a
// subtitle track or the parameter being animated).
const sheetRows={
 kits:[['设为动作帧','scrub cue total'],['动效模板','draw layer add'],['父层','parent'],['起点','start length'],['效果预设','channel effectTime'],['素材集','filter'],['存入个人库','kitName'],['含旧版','kitQuery card']],
 preferences:[['与版本比较','before audition pairAt pairZoom'],['采用','rule tip'],['后续新字幕','mix caption']],
 bus:[['增益','strip toggle reset'],['调整音色','lowCut edit knob'],['工程帧','mark level seek'],['范围','range loop'],['听感','verdict']],
 lens:[['镜头特效','kind slot'],['相对起点','offset lengthFrames'],['强度','radius speed strength x y seed'],['查看帧','at compare']],
 typography:[['字体','fontFamily fontSize letterSpacing color outlineWidth bold shadow align underline'],['文字动画','typeFrames typeMode accent'],['逐字落点','typeCues'],['预览帧','at']],
 follow:[['参考录像','source at'],['采样范围','accept size'],['保存跟随','clear']],
 history:[['历史版本','version cursor focusChange compare'],['另存并打开','copyName'],['接在片尾','use'],['设入点','setIn setOut full'],['合成字幕','subtitles'],['放入时间线','stopCopy']],
 tracks:[['添加轨道','title name color order role remove'],['目标轨道','target sync'],['锁定','muted hidden solo'],['混音','gain pan gainDb'],['均衡','compression limiter']],
 monitor:[['代理','asset clear ready']],
 precision:[['双屏修剪','dir step'],['还原','clearPair'],['同步原声','pairedAudio'],['双镜头','type edge'],['应用精剪','watch side delta scrub']],
 envelope:[['不透明度','lane'],['参数值','frame amount anchor node'],['缓动','ease startHandle endHandle']],
 composition:[['窗口','paneIndex size bounds grid'],['适应','fit'],['画中画','tile'],['只改','overlap']],
 motion:[['抠色','color similarity blend'],['运动跟踪','analyze seek accept'],['四角','corner resetPlane']],
 grade:[['直方图','scope'],['色轮','zone channel band grade look neutral'],['二级','key keyNote'],['LUT','lut']],
 matte:[['添加形状帧','smoothing shapeEase'],['多点平面','model'],['矩形','pick shape vertex width height x y rotation'],['添加蒙版','layer operation'],['羽化','inverse feather'],['马赛克','power'],['记录移动','when trace patch at']],
 graphics:[['文字','kind look face copy destination'],['位置','index handle'],['轮廓','points'],['记录','animation local']],
 speed:[['变速曲线','node cursor section t0 t1 t2 t3 segment'],['试听','hear']],
 captions:[['导入','lane'],['起点','clock line'],['合并','paint'],['搜索','query replacement']],
 record:[['倒数','count range'],['试听','refresh']],
 rhythm:[['配乐自动裁切','duration fadeFrames tailFrames hear'],['静音','minMs margin threshold'],['试听','audition'],['全选','rhBulk rhPage markers merge'],['节拍','spacing contrast']],
 camera:[['机位数','size sound where camAsset'],['按同期声','camOffset'],['切换','cursor camera cut angle']],
 assets:[['素材库','query tags folder star remember forget titleText library picked'],['离线','repair'],['复用','choice']],
 export:[['全片','scope first last'],['WAV','stem'],['开始导出','exportAction exportId']]
};
function sheetDescription(el,label,topic,topics){
  if(!el.closest('dialog.editor-sheet'))return;
  const d=el.dataset;
  if(el.hasAttribute('data-close'))return '关闭本窗口，放弃尚未应用的调整。';
  if(el.matches('[type=submit]'))return el.disabled?'完成当前工具要求的选择和输入后可提交。':
    topic==='export'?'按当前版本和勾选的范围加入本机导出队列。':
    topic==='history'?'确认所选版本、区间和操作，保留源工程。':'确认当前窗口中的设置，执行「'+label+'」。';
  if(topic==='envelope'&&d.node)return {add:'在光标所在的时刻添加控制点。',remove:'移除当前关键帧，相邻两点之间会重新插值。',reset:'清空当前参数的关键帧，保留其他参数。'}[d.node];
  const rows=topics.get(topic)?.groups.flatMap(([,items])=>items)||[];
  const match=rows.find(([k])=>k.split('／').some(name=>name===label));
  if(match)return match;
  for(const [prefix,fields] of sheetRows[topic]||[]){
    if(!fields.split(' ').some(k=>el.name===k||Object.hasOwn(d,k)))continue;
    const row=rows.find(([name])=>name.startsWith(prefix));
    if(row)return row;
  }
}
export function guideControl(el,topic,topics){
 if(el.closest('#clip-automation'))topic='advanced';
 const d=el.dataset,action=d.act,raw=el.labels?.[0]?.childNodes;
 const labelText=raw?[...raw].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).join(' '):'';
 const caption=el.matches('button,a,summary')?el.textContent.trim().slice(0,65):'';
 const sub=el.closest('label')?.querySelector(':scope > span:first-child')?.textContent.trim();
 const label=el.getAttribute('aria-label')||labelText||sub||caption||el.title||el.getAttribute('placeholder')||el.id;
 const description=sheetDescription(el,label,topic,topics);
 if(Array.isArray(description))return {label,description:description[1],topic,match:description[0]};
 if(description)return {label,description};
 if(action==='versions')return {label,description:'预览历史帧、另存独立工程，或将所选区间作为子序列用于当前时间线。'};
 if(action==='sequence-version')return {label,description:'选择源工程版本，更新当前子序列并保留剪点。'};
 if(d.trackOp==='target')return {label,description:'把新加入的同类素材放在此轨。'};
 if(d.trackOp==='settings'||d.trackOp==='add')return {label,description:'指定用途、轨道名称、颜色、顺序和联动设置。'};
 if(d.effect)return {label,description:'在所选镜头上试用，也可拖到适用的片段上。'};
 if(d.fxTab||d.binTab)return {label,description:'切换到「'+label+'」，保留当前时间线和选区。'};
 const key=d.ae||d.aeValue||d.tl||action||el.id||(d.trackOp?'track:'+d.trackOp:d.clip?'clip':el.classList.contains('tl-time')?'tl-time':el.classList.contains('tl-ruler')?'tl-ruler':d.dimension?'dimension':d.condition?'condition':el.className);
 const specific=action==='reveal'?'reveal:'+String(d.id).split('|').at(-1):action==='mode'?'mode:'+d.id:key;
 if(d.pane)return {label,description:'切换剪辑对话和选中片段的属性，保留两边的草稿。'};
 if(d.reset)return {label,description:'还原这组片段参数。点击保存片段后才会修改工程。'};
 if(el.hasAttribute('data-guide'))return {label,description:'打开本页对应的图文说明，完成后返回现在的工作位置。'};
 if(el.closest('#projects')&&el.tagName==='BUTTON')return {label,description:'打开这个本机工程，继续查看时间线、素材和交付记录。'};
 if(el.tagName==='A'&&el.getAttribute('href')==='/')return {label,description:'回到剪辑工作台。'};
 if(el.tagName==='A'&&el.target==='_blank')return {label,description:'打开此项目记录的来源页面。'};
 if(el.id==='dismiss')return {label,description:'关闭当前窗口，回到之前的操作位置。'};
 if(action==='tab')return {label,description:'切换到「'+label+'」查看本工程对应的内容。'};
 if(topic==='advanced'&&(d.ae||d.aeValue)){
  const mode=el.closest('.advanced-inspector')?.querySelector('button[aria-pressed=true][data-ae^="mode-"]')?.dataset.ae;
  const prefix=['add','delete','clear'].includes(key)||['x','y','frame'].includes(key)?({ 'mode-mask':'水平中心／','mode-focus':'镜头取景','mode-graphic':'图层关键帧','mode-curve':'在播放头加锚点'})[mode]:null;
  const row=prefix&&topics.get('advanced').groups.flatMap(([,items])=>items).find(([name])=>name.startsWith(prefix));if(row)return {label,description:row[1]};
 }
 if(el.tagName==='SUMMARY')return {label,description:'展开或收起「'+label+'」中的设置与说明。'};
 if(el.tagName==='A'&&el.getAttribute('href')==='/blind')return {label,description:'进入独立审片室，冻结样本并按正常速度观看、记录判断。'};
 const order=[topic,...Object.keys(entries).filter(id=>id!==topic)];
 for(const id of order){
  const rows=topics.get(id)?.groups.flatMap(([,items])=>items)||[];
  for(const [prefix,keys] of entries[id]||[]){
   const candidates=keys.split(' ');if(!candidates.some(k=>k===specific||k===key||k.endsWith('*')&&String(key).startsWith(k.slice(0,-1))))continue;
   const row=rows.find(([name])=>name.startsWith(prefix));if(row)return {label,description:row[1],topic:id,match:row[0]};
  }
 }
 const rows=topics.get(topic)?.groups.flatMap(([,items])=>items)||[];
 const normalized=label.replace(/[（(].*/,'');
 const row=rows.find(([name])=>normalized&&name.split('／').some(part=>normalized.includes(part)||part.includes(normalized)));
 if(row)return {label,description:row[1],topic,match:row[0]};
 if(el.matches('audio,video'))return {label:'播放器',description:'播放、暂停或移动到想核对的时间位置。'};
 if(el.tagName==='BUTTON'&&el.form?.id==='ballot')return {label,description:'提交当前样本的看片判断和观察依据。'};
 if(topic==='blind'&&label==='打开')return {label,description:'打开已冻结的这项研究，选择审片人继续。'};
 if(topic==='blind'&&label==='移除')return {label,description:'从正在准备的研究中移除这一条样本。'};
 if(el.closest('dialog.editor-sheet')&&label){
  const short=label.replace(/\s+\d+.*$/,'');
  const grouped=topics.get(topic)?.groups;
  const help=el.title||grouped?.flatMap(([,items])=>items).find(([prefix])=>prefix.includes(short))?.[1];
  return {label,description:help||topics.get(topic)?.intro};
 }
 return {label,description:el.getAttribute('title')||''};
}
