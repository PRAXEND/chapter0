# 工作台架构与编辑链路

最常用的一条链路是「选中片段 → 提交修改 → 看当前版本 → 导出」。界面、后台导演和渲染器围绕同一份按帧计时的工程工作。

| 从哪里开始 | 请求怎样向下走 | 维护时应验证什么 |
|---|---|---|
| 打开 Mac 应用 | Tauri 启动随包 Node 服务，通过标准输出读取一次性本机入口，在系统 WebView 打开。Node 只监听回环地址，校验来源和会话。 | 壳、Node 资源路径、首次打开与关闭重启。入口 URL 含本机临时令牌，交接时仅记录响应状态。[原生壳](../../apps/studio/src-tauri/src/main.rs) · [HTTP 服务](../../apps/studio/src/server.mjs) |
| 用户拖拽或输入修改 | 页面读取工程和选区，控件状态管理草稿与并发请求。时间线手势或检查器提交带起始修订号的编辑命令。 | 切工程时的慢响应、锁项、撤销、源片入点与曲线。过期版本会得到 409，应先重读工程并保留本地草稿。[页面](../../apps/studio/www/app.js) · [时间线](../../apps/studio/www/timeline.js) · [控件状态](../../apps/studio/www/control-state.js) |
| 保存工程 | HTTP 路由与导演工具将命令送进工程存储。SQLite 保存工程修订、历史和任务，素材和输出由工程目录保存。剪切与变速按同一源片时钟处理。 | 并发写、重试、锁、撤销和便携工程重新导入。[工程存储](../../apps/studio/src/project.mjs) · [片段编辑](../../apps/studio/src/clip-edit.mjs) · [源片时钟](../../apps/studio/www/clip-automation.js) |
| Codex 制作及续作 | 工程任务入队，导演经 App Server 建立或恢复工程会话，调用受范围限制的编辑和观察工具。账号连接、工程媒体和后台会话目录分别管理。 | 锁与版本也约束导演。转录和帧由工程分别授权，付费请求回执未知时先核对。涉及真实模型、第三方或原媒体的测试注明环境与费用。[制作队列](../../apps/studio/src/jobs.mjs) · [导演](../../apps/studio/src/production.mjs) · [会话](../../apps/studio/src/codex.mjs) · [配乐回执](../../apps/studio/src/music.mjs) |
| 选择风格与合成 | 正式选项来自双 v8 目录。风格读取器校验规格与素材，JSX 动效经本机 WebKit 渲染，音视频在本机组合。 | 改风格同时检查选项、指纹、原版组件、基准片与原配乐。动效须看真实画面及落点。[风格目录](../../apps/studio/src/style-catalog.mjs) · [风格读取](../../apps/studio/src/style.mjs) · [媒体实现与验证](../../apps/studio/MEDIA.md) |
| 预览、导出、复核 | 播放器按修订取得对应的冻结文件、帧或播放窗口。导出任务绑定快照并记录视频、字幕与工程。独立验收依据冻结版本回看。 | 比对同一修订和帧号，核对 MP4、SRT、可编辑工程。听感与风格是否适用需要看片人确认。[播放](../../apps/studio/src/timeline-playback.mjs) · [渲染](../../apps/studio/src/media.mjs) · [验收](../../apps/studio/src/review.mjs) · [独立复核](../../apps/studio/src/independent-review.mjs) |

[素材服务](../../apps/studio/src/sources.mjs)区分来源页、原片、文字依据与媒体文件。GitHub 发布与 LFS 沿用目录校验。本任务分支扩展到公开页面和多种媒体检索，详见下文。

素材导入和受控文件流仍复用同一仓库的 [workbench 媒体模块](../../plugins/video-studio/workbench/media.mjs)。单独复制 apps/studio 会遗漏该相对依赖。个人工程库、账号凭据、原始参考录音和本地输出存放在仓库外，任务里只保留必要的脱敏证据。

## 剪辑提交、文字合成与审片授权

已打开的剪辑台订阅同源、已认证的 `GET /api/projects/:id/revisions`。连接和重连先返回当前修订号，后续 SQLite 事务成功提交才发送新修订号。界面按需读取最新工程，拖动或本机保存期间延后应用。分镜整批提交时作为一个版本显示。编辑器保留播放头与手动草稿，冲突处理仍按起始修订和字段执行。[订阅入口](../../apps/studio/src/server.mjs) · [工程事务](../../apps/studio/src/project.mjs) · [剪辑台](../../apps/studio/www/app.js)

带文字字段的 JSX 组件默认 `motion.lockAspect=true`。尺寸在实际内容区里按原稿像素比例换算，中心保持原位。只改高度时由高度推导宽度，同时指定两者时以宽度为准，动作线等纯图形保留各自的尺寸。分镜、Codex 局部编辑、检查器、帧预览、正式渲染与成片抽样采用同一换算。旧成片文件仍由交付页保存。存在拉伸的历史导出不能充当当前时间线的合成预览。[尺寸换算](../../apps/studio/www/motion-clock.js) · [成片匹配](../../apps/studio/src/timeline-playback.mjs)

创建表单用同一函数生成审片说明与工程设置。帧分享默认关闭。启用分享后可开启导演回看，再授权一次独立终审。工作台对两套 v8 的可播放回看候选按冻结版本执行终审，并在交付记录中保存实际结果。[创建页](../../apps/studio/www/app.js) · [终审条件](../../apps/studio/src/independent-review.mjs)

工程预览的屏幕和正常模式外框依据 `profile.width / profile.height` 排布。放大、拖帧、还原及后台修订都使用同一台时间线播放器。任务轮询单独更新进度列表，保留服务端当前提供的事件历史。列表停在底部时跟随新消息，阅读历史时按首个可见事件及行内偏移恢复位置。仅当所读事件已经超出服务端保留范围，才定位至最早仍可阅读的事件。[编辑器](../../apps/studio/www/app.js) · [原生界面回归](../../apps/studio/test/control-states-webkit.js)

## T-006 多轨剪辑和后台调用（PR #11 开发分支）

### 从选区到可回退的版本

`www/workspace.js` 和 `/api/workspace` 保存本机外观、布局、预览精度及侧栏尺寸。应用每次打开的端口不同，外观跟随资料库，工程副本不携带个人布局。`www/desk.js` 与 `www/timeline.js` 负责取段、选择和时间线手势。界面中的区间末帧包含在选择内，提交前转换成左闭右开区间。`src/edit-target.mjs` 把用户选中的片段、区间或全片限制带入后续创作，不能借由移动别的轨道绕开选区。

- `timeline.lanes` 和 `clip.laneId` 允许同用途多轨，仍保留 `track` 用途。未指定轨道的片段沿用用途默认轨。轨道、编组、主输出和标记随修订保存。`www/tracks.js` 计算显隐、独听与有效参数。`src/track-edit.mjs` 和工程存储检查来源轨、目标轨、组合、关联音效和被遮挡的锁定画面。只有本机用户能调整保护锁。
- 编辑器向 `/api/projects/:id/edits` 发送带 `baseRevision` 的命令组，后台在本机进程内调用同一工程事务。操作覆盖分割、插入、覆盖、精剪、同步区间、多机位、字幕、图文和调色等。跨轨剪点不能破坏绑定声音或完整组件。新版本使旧试调结果失效。`src/edit-history.mjs` 保留用户撤销链，后台只可回退本回合最近的有效提交。发生外部修订先重读。
- 新的工程内路由包含 `versions`、`version-frame`、`fork`、`media-shelf`、`reuse`、`media-status`、`luts`、`proxies`、`sequence` 等。首次跨工程选择经本机界面，引用生成带源修订和原片区间的固定中间片。工作台重用已选范围时保留素材指纹和出处，不能据此任意浏览其他工程。路由和参数检查见 [server.mjs](../../apps/studio/src/server.mjs)。

### 预览、录音与导出

- `pictureAdjust`、`audioAdjust`、图层、曲线、蒙版和样式进入项目校验。透明度、抠像和蒙版共同限制可见范围。`adjust-frame`、`graphic-frame`、`canvas-frame` 与后台 `preview` 在副本上合成，不修改工程修订、正式回看证据或原文件。取原片、跟踪、取色和示波器使用帧号与原片时钟。`timeline-player.js` 在 WebKit 定位中断时有限次重试，切换工程或版本使旧请求失效。代理和低分辨率预览沿用相同帧时钟，交付从原件渲染。
- `derive` 处理定格、倒放、防抖和补帧。`sync-angles`、`audio-levels` 与 `rhythm` 处理同步、实测电平和节奏。后台把衍生媒体和编辑作为一次操作提交，失败清理暂存文件，撤销后可重用已成功入库的媒体。`www/voice-input.js` 处理本机录音。Tauri 失焦或关闭窗口发送停止事件。质量包通过 [macOS 音频输入权限](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.device.audio-input)和麦克风用途说明声明录音能力，不在启动时主动录制。
- `exports` 与 `src/manual-export.mjs` 使用冻结快照和 `manual_exports` 队列，独立于自动制作和终审。支持范围、标记和分轨，按队列记录进度、失败和重试。OTIO 交换可能包含完整原片，便携工程剔除私有参考录音、登记与授权，保留合成后的旁白。导入工程副本重置分享和云端授权。旧版不理解新字段，不应用旧版回写升级后的工程。

### 允许的后台操作与联网边界

`src/production.mjs` 通过 App Server 注册[会话工具](../../apps/studio/CODEX-TOOLS.md)。`studio_capabilities` 从 `src/action-help.mjs` 提供参数。`studio_action` 解析对象参数，`src/action-plans.mjs` 编译可编辑命令，`src/studio-actions.mjs` 区分查询、规划、试剪和提交。服务端按当前工程和修订重新检查。JSX 只允许随包组件和声明参数，`studio_panel` 只能提示固定本机面板，不运行脚本、读取任意路径或自动打开设备。

1. 三种入口默认 `sourceScope=search`。创作会话可使用 [Codex 网页搜索](https://developers.openai.com/codex/config-basic/)和 `studio_find` 检索多种目录、指定公开 HTTPS 页面或原片。`src/web-media.mjs` 解析页面内的媒体链接、相对地址、开放图谱与 JSON-LD。`studio_import` 按候选 ID 自动下载、探测和入库。无逐条同意步骤。`project` 禁用外部搜索，并在切换范围时暂停有联网能力的回合、阻止在途结果登记。独立终审不开放剪辑和联网。
2. `src/github-media.mjs` 复用 Mac 路由、环境代理和直连例外。通用网页及媒体检查外部 HTTPS 目标和重定向。固定服务地址与任意网页分开处理。直连使用校验过的公网地址。原生工具交回跳转重新检查。`src/source-privacy.mjs` 缩减可分享的出处参数。本机临时下载签名不随交付。事实来源通过 `sourceId` 绑定，防止两篇去除查询参数后路径相同的文章互相替换。
3. 公开素材检索不意味着同意上传本地媒体。帧分享限制原片、试剪、合成帧及其取样，转录、私有声音和付费服务另受项目设置限制。无转载说明的素材记录「使用范围待核」。验证与限制见[运行手册](RUNBOOK.md)和[任务交接](tasks/T-006-glass-editing.md)。

### 交互预览、交付与共享时钟

下列变化仅在 T-006 分支，[决定与边界](decisions/0002-editor-preview-evidence-library.md)。

- [原生构建入口](../../apps/studio/src-tauri/build.rs)在 macOS 主程序启动时链接系统 AVKit。这样 WebKit 第一次更新播放设备选择器时不需要在播放头移动过程中才加载整个框架。原生剪辑测试窗口也提前链接。这个改动会把部分加载成本移到进程启动阶段。
- `www/frame-clock.js` 统一帧、时间码、采样边界与帧率分数。`sourceTimestamp` 在解码入口将原画面时间换算为文件时间，取证和工程数据都用画面时间。`www/timeline.js` 只在跨过片段、标记或起止边界时重新计算连续播放中的工具状态。`www/trim-monitor.js` 用两个解码器定位剪点两侧原片。`www/precision.js` 输出同一组修剪命令，声音错位剪辑保留画面与原声时钟，独立建立同期声轨。
- `src/playback-identity.mjs` 依照生效的轨道、层、过渡、边界及实际来源计算区间标识。`src/draft-preview.mjs` 复用画面与混音，`src/preview-parts.mjs` 校验磁盘文件。`src/timeline-playback.mjs` 按工程修订签发访问凭据，区间内容相同也不能使用旧修订访问。`www/media-stream.js` 使用带绝对时间偏移的本机媒体分片，和 `www/timeline-player.js` 一起管理单时钟播放、预热、取消、缓冲回收及兼容路径。`src/proxies.mjs` 自动生成经过时间戳校验的代理。`mode=cached` 只查询现成窗口，缺失时返回空，不触发转码。`src/media-runtime.mjs` 使用异步上下文单独调低后续窗口和自动代理子进程的优先级，当前编辑与服务进程不变。
- `src/metal-preview.mjs` 将支持的 SDR 层转换为 `scripts/metal-preview.swift` 可以处理的参数。打包时编译签名到 `bin/metal-preview`。复杂合成和不支持硬件路径时走 FFmpeg。`src/media.mjs` 在十位母版输出时使用十位无损中间片。高位深路径不经过八位 MLT 拼接。详见[媒体运行说明](../../apps/studio/MEDIA.md#时间线监视器)。
- `src/portrait-paper.mjs` 在单次媒体任务内部并行计算多个绝对时间段的动态底纹。用无损分段送回原合成器叠加文字，纯底纹纳入工程的校验缓存。临时文件和并发工作随任务清理。10 位母版直接绘制。`src/presentation.mjs` 按帧生成片尾淡出查找表。
- `www/layer-links.js` 将父层变换解析为子层运动，`www/envelopes.js` 与 `src/envelopes.mjs` 对齐缓动。动画钢笔路径由 `src/path-matte.mjs` 合成。`src/point-tracking.mjs` 与 `www/plane-track.js` 估计平面运动。`www/motion-anchor.js` 将事件投影到变速时间线。每项操作在原工程上检查轨道、父子层、关联与锁的影响。
- `www/mix-routing.js` 按片段路由。`src/mix-bus.mjs` 与 `src/audio-channel.mjs` 负责定长 PCM 混合、人声避让与效果。`POST /api/projects/:id/listen` 为局部或全片试听准备临时信号，`www/mix-console.js` 管理推子、A/B 和撤销试听，关闭时释放。`src/audio-audit.mjs` 将用户主动标记的帧、分类、试听指纹和混音标识写入 `mix_feedback`，旧声音的标记不会套给新声音。

### Codex 连续观察与个人创作库

`studio_action` 的 [63 个动作](../../apps/studio/CODEX-TOOLS.md)覆盖选材、编辑、回看、声音和复用。条目类型决定能否只读、预演或提交。`src/shot-evidence.mjs` 用 `shot_evidence` 把已查看帧与原片摘要、工程和观察描述绑定。关闭帧分享时不再返回。文字分享按工程裁减。`src/take-review.mjs` 和 `src/filmstrip.mjs` 生成同位置连续图，`timeline.patch` 在写入后复核版本和分享状态。修改前图片不充当新版证据。独立终审仍为只读、单回合、至多 16 张图，可在原图下加入带帧号的局部连续帧。

`POST /api/projects/:id/creative` 通过 `src/creative-service.mjs` 分派个人库操作与试用。`src/creative-bank.mjs` 在现有 SQLite 上增量建立 `creative_versions`（所有者、版本、摘要、内容与归档）、`creative_sources`（素材与工程关联）、`creative_defaults`（基础风格到指定版本）。草稿有工程所有者，发布和默认设置只在本机用户入口进行。`src/kit-style.mjs` 固定 `creativeProfile` 快照并由用户确认跨片偏好。条目后续更新不会更换工程引用。`POST /api/projects/:id/version-clip` 仅合成本工程两个版本的共同区间，最长四秒，关闭即释放播放器资源。

`src/kit-compile.mjs` 将模板、效果及参数展开为普通编辑命令。`src/kit-media.mjs` 保留可携带的来源与署名，复用时逐一核对原件。`.vstkit.json` 仅携带结构化内容。导入不读取外部路径，不获取素材，不执行代码，不授予跨工程或付费权限。工作台中仍只有两套出厂 v8。
