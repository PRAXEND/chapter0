import {busNames,busRanges} from '../www/mix-routing.js';
import {textModes,alignments,typeKeys,plainTypeKeys} from '../www/type-design.js';
import {lensEffects} from '../www/lens-effects.js';
import {effectIndex} from '../www/effect-gallery.js';
import {channels,easing} from '../www/envelopes.js';
import {audioRanges,pictureRanges,blendModes} from '../www/adjustments.js';
import {maskOperations,defaultMask,rampNames,animationNames} from '../www/clip-automation.js';
import {defaultKey,bands,wheels,looks,channels as curveChannels} from '../www/color-grade.js';
import {transitions} from '../www/precision.js';
import {paintPresets} from '../www/captions.js';
import {eases} from '../www/retime.js';
import {titleLooks,shapeLooks,faces} from '../www/graphic-layer.js';
import {formats} from '../www/export-model.js';
import {motionCatalog} from './motion-components.mjs';
import {processNames} from './bake-motion.mjs';
import {clipFields} from './action-plans.mjs';

const clipId='clip-id',assetId='asset-id',ids=['clip-a','clip-b'];
const keyframes=[{frame:0,value:0,ease:'smooth'},{frame:12,value:100}];
const labels=o=>Object.fromEntries(Object.entries(o).map(([k,[name]])=>[k,name]));
const titles={looks:labels(titleLooks),shapes:labels(shapeLooks),animation:animationNames,fonts:faces};
const componentData=motionCatalog.map(({id,name,fields,styleId,width,height,referenceCues})=>({id,name,fields,styleId,width,height,referenceCues}));
const precisionTypes={splitAudio:'J / L 错位剪辑',transition:transitions,crossfade:{tri:'线性',qsin:'等功率'},slip:'滑移原片',slide:'滑动片段',roll:'滚动剪点'};
const operations={
  clip:['add {clip}','update {id,changes}','move {id,start}','remove {id}','trim {id,edge,atFrame}','split {id,atFrame,newId?}','speed {id,speed}','time-map {id,ramp|points}','ripple-remove {id}'],
  lane:['lane-add {lane:{id,name,role},index?}','lane-update {id,changes:{name,hidden,muted,solo,sync,gainDb,pan,compression,color}}','lane-move {id,index}','lane-remove {id}'],
  mix:['master {changes:{gainDb,limiter,compression}}','group {group:{id,name,kind,members}}','group-update {id,changes:{name,hidden,muted,gainDb}}','ungroup {id}'],
  other:['marker {marker:{id,frame,label,color?}}','marker-remove {id}','catalog {items}','preset {id,source,name}','preset-remove {id}'],
  roles:['video','narration','music','graphic','caption'],fields:clipFields.filter(k=>k!=='locked'&&k!=='timeMap'),
  tips:'时间线坐标用工程帧。先查组和锁。素材替换用 update {assetId,sourceIn}。独立改同期声前先 ungroup。time-map 给 points:null 可还原。组和轨道增益用 dB，母线 limiter −24 至 0 dB，compression 0–100。'
};
// The index and the input schema share these identifiers. A plan cannot be
// registered as callable without the corresponding executable and tests.
const edit=(title,params,example,hint='',values)=>({type:'edit',title,params,example,hint,values});
const read=(...args)=>({...edit(...args),type:'read'});
const run=(...args)=>({...edit(...args),type:'run'});
const ref={id:'kit-id',version:1,sha256:'from-library.search'};
export const actionHelp={
  'library.search':read('检索素材集、效果、模板、已选偏好和本片草稿','query kind ref offset count history id',
    {kind:'template',query:'步骤'},'kind 为 template、effect、media 或 style。用返回的 id、version、sha256 组成 ref 再查询可编辑字段或原片指纹。history:true 查旧版本。关闭文字分享时不返回条目。'),
  'library.propose':run('从选中图层提出本片专用模板或效果草稿','kind ids name cue channel previous',
    {kind:'template',name:'分步揭示',ids,cue:3},'template 取 1–24 个图文层，cue 为相对动作帧。effect 用一个片段，可选 channel 为 video、text 或 sound。previous 只能是本片草稿 ref。后续项目是否沿用由用户决定。'),
  'library.apply':edit('按指定版本展开为独立图层或应用效果','ref clipId start actionFrame duration values',
    {ref,actionFrame:96,values:{'0.text':'抓取成功'}},'效果给 clipId。模板从 start 开始，或把 cue 对齐 actionFrame。duration 单位为工程帧。values 按 library.search 返回的 slots 名称填写。'),
  'library.reuse':run('导入已关联的素材集原片并保留出处与标签','ref hashes',
    {ref,hashes:['from-library.search']},'仅从已存入个人库的媒体按 SHA-256 取用。省略 hashes 复制整组。sourceScope=project 时只用本片原件。'),
  'review.strip':read('逐帧回看剪点、动作和动效落点','centers count source',{centers:[34,82],count:9},
    '中心帧 1–4 个，默认优先动作和剪点。每个窗口 2–16 个真实连续帧，附原片、动效、音效和旁白时钟。source 可用 timeline 或本轮已绑定的 candidate。'),
  'review.compare':read('局部改前改后同位置对比','revision frame count mode fromFrame toFrame',{frame:40,count:8,mode:'both'},
    'revision 为本工程较早版本，默认上版。mode 为 picture、sound 或 both。frame 是对照中心帧，fromFrame 和 toFrame 可另定声音范围。需要帧分享才可看画面。'),
  'timeline.patch':edit('只修改目标区间并保留两端','fromFrame toFrame edits',
    {fromFrame:12,toFrame:36,edits:[{clipId,changes:{pictureAdjust:{contrast:12}}}]},
    '每项指定 clipId 和 changes。切出区间内的部分，其他轨和前后段保持。换镜给 assetId 和 sourceIn，保留原声请先分离。preview 返回同帧前后图。apply 自动附首个目标附近的前后连续帧或声音对照。更多位置用 review.compare。'),
  'timeline.edit':edit('逐帧剪辑、替换原片、剪点、轨道、标记、编组与总混','commands',
    {commands:[{op:'move',id:clipId,start:72},{op:'lane-update',id:'music',changes:{gainDb:-8}}]},'通用命令数组，与 studio_edit 相同，按顺序整体校验。',operations),
  'timeline.place':edit('插入、覆盖、叠加和全轨插入','assetId id track laneId sourceIn start duration mode gain muted speed fit ducking',
    {assetId,track:'video',sourceIn:60,start:12,duration:90,mode:'overwrite'},'mode 用 insert、insertAll、overwrite 或 overlay。sourceIn 是原片帧。'),
  'timeline.range':edit('提升或波纹提取区间','fromFrame toFrame kind',{fromFrame:20,toFrame:35,kind:'extract'},'lift 留空，extract 合拢。'),
  'timeline.precision':edit('滑移、滑动、滚动、双片转场、J / L 错位剪辑和声音交叉淡化','clipId edge kind delta type withAudio',
    {clipId,edge:'end',kind:'transition',delta:8,type:'fade',withAudio:true},'edge 为 start 或 end。delta 为移动量或重叠帧数。splitAudio 对相邻两段带同期声的录像分离原声，delta 负数提前下一镜声音，正数延长上一镜声音。画面不动。已有双片转场传 0 还原硬切。plan 会给原片余量。',precisionTypes),
  'timeline.group':edit('建立关联或复合片段','ids kind name',{ids,kind:'compound',name:'第一组'},'kind 用 link 或 compound。用 timeline.edit 里的 ungroup 解除关联。'),
  'timeline.detach':edit('分离画面与关联同期声','clipId laneId',{clipId,laneId:'narration'},'保留原声时钟和混音。'),
  'timeline.sync':read('用同期声对齐机位','ids',{ids:['asset-a','asset-b']},'以第一份录像为基准，返回 offset 及匹配情况。全部匹配时将 usableAngles 传给多机位剪辑。'),
  'timeline.cameras':edit('多机位切换和主录音','angles cuts start stop at audio clipId assetId',
    {angles:[{id:'a',offset:0},{id:'b',offset:12}],cuts:[{id:'a',frame:0},{id:'b',frame:30}],start:0,stop:60,at:0,audio:'a'},
    '2–4 个机位。cuts 与 start/stop 在第一机位时钟上，at 是时间线落点。只给 clipId 和 assetId 可切换已有镜头。'),
  'timeline.speed':edit('恒速、预设、分段和贝塞尔变速','clipId speed preset strength ramp points',
    {clipId,ramp:[{frame:0,sourceFrame:0,curve:[.34,.09,.72,.39]},{frame:60,sourceFrame:60}]},
    'speed 0.125–8，或给 preset、ramp、points 三者之一。原片首尾与总时长保持不变的曲线用相对帧。points:null 重置。',{...eases,...rampNames}),
  'timeline.derive':run('定格、倒放、防抖、帧混合和运动补帧','clipId kind frame placement length smoothing',
    {clipId,kind:'freeze',frame:10,placement:'insertAll',length:20},'衍生素材保留原片。定格用 overlay、insert、insertAll。其他模式替换所选片段的素材。',{freeze:'定格',reverse:'倒放',...processNames}),
  'timeline.sequence':run('嵌套或刷新已引用工程的版本区间','assetId fromFrame toFrame clipId placement start burnCaptions',
    {assetId,fromFrame:0,toFrame:60,placement:'append'},'assetId 必须是本工程已引用的子序列，仅可选用已引入版本的授权范围。clipId 刷新已放置的片段。新的跨工程素材请用 studio_request。'),
  'picture.canvas':edit('分屏、画中画、自由构图、窗口裁切','frame ids layout windows fit overlapOnly',
    {frame:30,ids,layout:'columns',fit:'cover',overlapOnly:true},
    'layout 为 columns、stack、wall、inset，按前景到背景排序。或传 windows:[{id,fit:"contain",viewport:{x:0,y:0,width:0.5,height:1}}]。默认仅改重叠区。'),
  'picture.grade':edit('调色、曲线、二级选色、LUT、抠像、混合与四角透视','clipId preset look pictureAdjust reset',
    {clipId,preset:'film',pictureAdjust:{contrast:4},look:{bands:{blue:[2,8,1]}}},
    'pictureAdjust 支持 rotate、mirrorX/Y、keyColor、blend、perspective。look 支持 curves、bands、wheels、qualifier、mono、lut 及 strength。LUT 须来自本工程。',{pictureRanges,blendModes,presets:looks,bands,wheels,curveChannels,qualifier:defaultKey}),
  'picture.focus':edit('多点运镜、推拉和平移','clipId points',{clipId,points:[{frame:0,x:.5,y:.5,zoom:1},{frame:59,x:.45,y:.54,zoom:1.5}]},'片内帧从 0 至 duration−1，zoom 1–4。points:null 还原。'),
  'picture.mask':edit('组合蒙版、羽化、旋转和反选','clipId layers',{clipId,layers:[defaultMask,{op:'subtract',shape:'rectangle',x:.5,y:.5,width:.12,height:.14}]},
    '0–8 层。polygon 用 3–32 个归一化 points。smooth 0–1 为平滑度。动态钢笔传 path:[{frame,points,ease}]，片内帧递增且各帧顶点数一致，ease 为 linear、smooth 或 hold。设置空数组清除。',maskOperations),
  'picture.layer':edit('添加独立调节层、局部模糊或马赛克','id laneId mode start duration masks pictureAdjust',
    {mode:'mosaic',start:0,duration:48,masks:[{shape:'ellipse',x:.5,y:.5,width:.25,height:.4}]},'mode 用 grade、mosaic、blur。生成新的图层和轨道，可再跟踪、调色。'),
  'footage.compare':read('核对多条原片的连续动作、人物与机位','windows detect',
    {windows:[{assetId,fromFrame:0,count:8,step:1}],detect:true},
    '给 1–4 组原片帧，各 1–16 张，左上开始逐行排列。step 1 是连续窗口，较大值为概览。fromFrame 用原片帧率，不是工程帧率。detect 可启用本机人物候选。需帧分享。'),
  'footage.index':read('搜索已观察的镜头与可用区间，可扫描原片运动','assetId scan query offset',{assetId,scan:true},
    'scan:true 读出本机运动候选，供 footage.compare 复看。已记录项含判断所依据的真实动作帧和原片区间。需帧分享。'),
  'footage.note':run('记录实际查看的动作、主体、景别和可用镜头','token fromFrame toFrame actionFrame subject action angle note confidence',
    {token:'from-footage.compare',actionFrame:4,subject:'机械臂',action:'夹爪合拢',angle:'侧面特写',confidence:'medium'},
    '仅在查看过 footage.compare 对照图后用其 token 记录。动作帧和区间首尾必须已查看，toFrame 不含。confidence 取 high、medium、low。不据相貌猜姓名。'),
  'picture.track':edit('主体、蒙版、多点或透视平面跟踪','clipId frame x y size target zoom acceptPartial anchors layer recover',
    {clipId,frame:12,x:.5,y:.4,size:.1,target:'focus',zoom:1.3},'target 用 focus、mask 或 plane。plane 用 anchors:[[x,y],…]，2、3、4 点分别控制相似、仿射、透视变换，layer 是蒙版层序号，从 0 起。默认尝试在短暂遮挡后恢复。uncertain 与 recoveries 要复看，不能当作实测动作。按画面坐标选取特征，以工程帧为定位帧。匹配中断先 plan 检查，允许部分跟踪后才可提交。'),
  'picture.scope':read('吸管、RGB 直方图、亮度波形、RGB 分量与矢量示波器','frame clipId points rectify',
    {frame:12,points:[{x:.5,y:.5}]},'默认合成帧，指定视频 clipId 则看原片。取样坐标 0–1，最多 16 点。RGB 各 16 档直方图，矢量图 10×10 密度，横向分 12 组，每组 RGBY 各给出最小、均值、最大。SDR 预览测量。需要帧分享。'),
  'picture.source':read('检查原片或校正平面上的指定帧','clipId frame rectify',{clipId,frame:12,rectify:false},'需要本工程帧分享。'),
  'motion.graphic':edit('图文、形状、指示图、路径和关键帧','id clipId laneId look start duration text style x y width height points animation angle scale opacity waypoints',
    {look:'tag',text:'实拍验证',start:0,duration:52,x:.5,y:.22,animation:'lift'},
    '编辑时只给 clipId 和要变动的属性。animation 还可用 none 或 hand，后者给 waypoints:[{frame,x,y,scale,opacity,rotation}]。',titles),
  'motion.effect':edit('应用效果库卡片','family key params index clipId edge id laneId start duration withAudio masks pictureAdjust text style x y width height animation angle scale opacity waypoints',
    {family:'transition',key:'iris',clipId,duration:10,edge:'end'},'family 选择 color、local、graphic、speed、lens 或 transition。lens 见 picture.fx。graphic 传视频 clipId 可沿用其位置与时长新建，传普通图形 clipId 则修改图形。',effectIndex),
  'picture.fx':edit('叠加、精调或移除镜头特效','clipId key params index start duration',
    {clipId,key:'lens-blur',params:{strength:.4,radius:.3,x:.4,y:.6}},
    'key 取效果名。start 为工程帧。省略 index 追加，指定 pictureEffects 序号可更新，key:null 移除。params 可传 strength、radius、x、y 0–1，speed .05–8，seed 0–65535 整数。',lensEffects),
  'timeline.instance':edit('复用独立可编辑的复合片段','groupId start',{groupId:'group-id',start:240},'指定已存在的 compound 组，复制全部可编辑层，重连组内父子、转场和同期声。'),
  'motion.align':edit('把文字、动效、旁白和音效对齐同一个实际动作','clipId token seconds targets',
    {clipId,token:'from-footage.note',targets:[{id:'title',local:3,offset:1},{id:'sound'}]},
    'clipId 为原片镜头，优先用 footage.note 的 token，或手给源秒 seconds。targets 的 local 为层内事件帧，offset 为相对真实动作的工程帧差。自动换算变速与原片入点。'),
  'motion.follow':edit('让字幕、形状、图文或 JSX 跟随录像内的主体','clipId layerId frame x y size recover acceptPartial clear',
    {clipId,layerId:'overlay',frame:24,x:.5,y:.4,size:.12},
    'clipId 为视频，layerId 为跟随层，frame 为工程帧，x、y 是取景后画面内归一化点。保留已有关键帧并叠加可移除位移。查看 stops/recoveries，clear:true 去除跟随。'),
  'motion.parent':edit('连接或释放父图层','clipId parentId',{clipId,parentId:'source-id'},
    '跟随父图层相对位置、旋转、缩放和透明度，各自保留锚点和时长。parentId:null 解除。最多八层，不可循环。'),
  'motion.animate':edit('图文和字幕动画','clipId name',{clipId,name:'bounce'},'普通字幕与图形。',animationNames),
  'motion.envelope':edit('音量、不透明度、旋转、位移、蒙版跟随曲线','clipId channel points',{clipId,channel:'opacity',points:keyframes},
    '点用片内帧。points:[] 清除一个通道。自定义曲线的点给 ease:custom 和 handles:[x1,y1,x2,y2]，四值均为 0–1，x1≤x2。也接受固定横向手柄的 [y1,y2]。',{channels,easing}),
  'motion.component':edit('放置、修改或预览可执行 JSX 组件','clipId shotId offsetFrames start duration componentId props cueFrames geometry lockAspect soundDesign',
    {componentId:componentData[0].id,start:0,duration:90,lockAspect:true},
    '同 studio_component，可按镜头相对偏移或按时间线绝对帧放置。props 依组件定义，保持原稿宽高比。',componentData),
  'motion.scene':edit('由动作帧驱动的风格模板和绑定音效','clipId template actionFrame start duration text followup subject visualSteps soundEnabled soundGain soundAssetId',
    {clipId,template:'action-result',actionFrame:8,start:0,duration:55,text:'动作开始',followup:'结果',subject:{x:.45,y:.6},soundEnabled:true},
    '按工程风格选 action-result 或 step-reveal，动作帧必须真的能看到目标镜头。'),
  'audio.mix':edit('片段混音、均衡、降噪、声道、淡入淡出和避让','clipId gain muted ducking mixBus audioAdjust',
    {clipId,gain:.85,audioAdjust:{fadeIn:.1,lowCut:true,presence:2,denoise:5}},
    'gain 为线性振幅，电平曲线用 motion.envelope。声道可选 stereo、mono、left、right、swap，支持 invertPhase 和淡化形状 tri 或 qsin。',audioRanges),
  'audio.bus':edit('人声、配乐、环境声和音效总线','bus changes ids reset',{bus:'voice',changes:{deess:34,compression:25,lowCut:true}},
    'ids 指派片段。changes 还可传 muted、solo、lowCut 布尔值，automation 为工程帧的 dB 关键帧数组，null 恢复默认。duck/attack/release 仅用于 music。',{busNames,busRanges}),
  'audio.score':edit('选择台词与动作段落压低配乐或环境音','ids bus depth lead tail',{ids,bus:'music',depth:-6,lead:5,tail:14},
    '根据旁白、字幕或同期声片段编号生成平滑音量关键帧，合并重叠窗口。depth 单位 dB，lead/tail 以帧计。可与自动避让叠用。'),
  'audio.audit':read('检查完整混音、各总线、人声遮蔽、静段和试听标记','fromFrame toFrame offset',{},
    '默认全片，单次最多一小时。返回实际混音指纹、响度、四路 RMS、问题区间和用户主动标记的听感。不能把技术测量称为已听过。'),
  'audio.meter':read('测量原速混音、单轨响度和真峰值','fromFrame toFrame laneId busId offset',{fromFrame:0,toFrame:90},'返回局部测量值，不代表主观听感。'),
  'audio.rhythm':read('检测内部停顿、节拍、风险区及可删窗口','clipId threshold margin minMs contrast spacing offset',{clipId,threshold:-40,minMs:550,margin:130},'threshold 单位 dB，时间单位毫秒，返回片段内帧。'),
  'audio.fit':edit('分析配乐的重拍，保留原曲收尾，等功率交叉剪接','clipId duration fadeFrames tailFrames',
    {clipId,duration:1500,fadeFrames:4,tailFrames:20},'单位为帧。恒速配乐可缩短或循环，保留首尾和原音高，返回实测 BPM、可信度和接点。matched=false 表示按响度和频谱择点，需回听。'),
  'audio.rhythmEdit':edit('标记节拍、停顿或波纹删除静音','clipId method threshold margin minMs contrast spacing indices moveMarkers merge',
    {clipId,method:'remove',indices:[0]},'method 为 beats、pauses 或 remove。删除仅限明确选择且无冲突的停顿，序号按 audio.rhythm 结果从 0 起。'),
  'audio.speak':run('按工程音色添加一句本地旁白和逐句字幕','text start laneId captionLaneId captions',
    {text:'画面左侧的关节正在弯曲。',start:60},'沿用工程的系统音、预设或已登记的参考录音和语速。自动测量时长并对齐，captions 默认为 true。现有句子用 studio_narrate 改词。'),
  'audio.transcribe':run('转录新导入的原声或录音','assetId',{assetId},'本机运行，已有转录自动复用。再用 studio_transcript 分页读取。'),
  'audio.restore':run('从带时间码的转录恢复原句和字幕','assetId utteranceId',{assetId,utteranceId:'utterance-id'},'按原声和转录定位，锁定与关联受保护。'),
  'text.design':edit('字幕和文字排版、逐字和逐词动画','clipId style',{clipId,style:{typeMode:'reveal',typeFrames:22,align:'center',shadow:2}},
    '对已有图文或字幕使用。align 指定锚点。typeFrames 是展示用时，typeCues 为可选的相对帧数组，accent 是强调色。null 恢复属性默认值。改过样式的竖屏字幕使用独立位置。',{fields:[...plainTypeKeys,...typeKeys],typeMode:textModes,align:alignments}),
  'text.captions':edit('字幕表、批量替换、断句、并句、移动、样式和导入','method ids clipId text at format laneId preset source before after offset delta',
    {method:'replace',before:'旧词',after:'新词'},'method 支持 import (text + format srt/vtt/ass/ssa)、replace、split (clipId + offset + at)、merge、style (preset 或 source)、shift (delta 帧)。ids 可限定多选。',labels(paintPresets)),
  'library.organize':edit('分箱、收藏和标签','ids folder favorite tags',{ids:[assetId],folder:'实验',favorite:true,tags:['实拍']}),
  'library.preset':edit('保存片段预设、复用和粘贴属性','method clipId id name ids source',{method:'save',clipId,name:'中景调色'},
    'method 为 save、remove 或 apply。apply 传 ids 和预设 id 或源片段 source。'),
  'library.proxy':run('生成或清理本地剪辑代理','assetId op',{assetId,op:'prepare'},'op 用 prepare 或 clear。原件不变。'),
  'library.status':read('检查原片指纹、代理状态及已导入的 LUT','ids',{ids:[assetId]},'每次最多核对 20 份原件。'),
  'timeline.history':read('查询本次创作可撤销和重做的时间线修改','',{}),
  'timeline.step':run('仅撤销或重做本次创作的时间线修改','direction',{direction:'undo'},
    'direction 选 undo 或 redo。不能撤销用户操作。工程有别的改动或本轮结束后失效。素材保留。'),
  'project.versions':read('查看当前工程的历史版本摘要','before',{},'不会枚举其他工程。'),
  'export.start':run('全片、分段、标记、多选、分轨、多格式本地导出','range fromFrame toFrame ids ranges outputs stemIds',
    {range:'full',outputs:['h264','srt']},'range 可为 full、selection、markers、range。也可传 ranges:[{fromFrame,toFrame,label}]。stems 可指定 stemIds。另存草稿不取代正式验收。',formats),
  'export.status':read('查询本工程的导出进度','id',{}),
  'export.command':run('取消或重试本工程的导出','id command',{id:'export-id',command:'cancel'},'command 为 cancel 或 retry。')
};
export const actionNames=Object.keys(actionHelp);
export const actionGroups=[...new Set(actionNames.map(k=>k.split('.')[0]))];
export function capabilities(p,{group,action,query}={},tools=[]){
  const groups=Object.fromEntries(actionGroups.map(g=>[g,actionNames.filter(k=>k.startsWith(g+'.'))]));
  const value={revision:p.revision,groups,
    usage:'studio_action({baseRevision,action,paramsJson:JSON.stringify(example),mode}). read 只读。edit 可先 plan，再 preview 加 frames:[工程帧]，apply 才写入。run 为本机操作，仅 apply。重读最新版本再改。所有帧区间左闭右开。',
    limits:{frameSharing:p.settings.shareFrames===true,transcript:p.settings.shareTranscript!==false,web:p.settings.sourceScope!=='project',
      protected:'用户锁定、账号与设置、跨工程新原件和对外发布不由编辑指令解锁。'}};
  if(!action&&!group&&!query){
    value.nativeTools=tools.map(t=>t.name);
    value.components=componentData.map(c=>c.id);value.effectCount=effectIndex.length;
    return value;
  }
  if(action&&!Object.hasOwn(actionHelp,action)||group&&!actionGroups.includes(group))throw Error('没有这个能力或分类，请先读取完整目录。');
  const needle=String(query||'').toLowerCase();
  value.actions=Object.fromEntries(actionNames.filter(k=>(!group||k.startsWith(group+'.'))&&(!action||action===k)&&
    (!needle||[k,JSON.stringify(actionHelp[k])].join(' ').toLowerCase().includes(needle))).map(k=>[k,actionHelp[k]]));
  return value;
}
export function parameters(action,json){
  if(!Object.hasOwn(actionHelp,action))throw Error('请使用 studio_capabilities 中的 action。');
  if(typeof json!=='string'||json.length>320000)throw Error('paramsJson 需要 JSON 字符串，最多 320000 字符。');
  const data=JSON.parse(json, (k,v)=>{
    if(['__proto__','prototype','constructor'].includes(k))throw Error('参数含保留属性。');
    return v;
  });
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('paramsJson 应为对象。');
  for(const k of Object.keys(data))if(!actionHelp[action].params.split(' ').includes(k))throw Error('未知参数 '+k+'，请查阅 studio_capabilities。');
  return data;
}
