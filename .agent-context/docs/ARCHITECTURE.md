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
