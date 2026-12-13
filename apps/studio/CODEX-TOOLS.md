# 工作台怎样把剪辑交给 Codex

在剪辑台选中片段、画出入出点，或选择整个工程。在右侧 Codex 输入要求。例如“把这一镜的蓝色标志跟随打码，保留人物和声音，先看开始和结尾的合成帧”。后台会读到目标和工程时钟。开始制作后也可以补充新要求。公开素材默认可自动检索、下载和入库，见[素材与联网](MEDIA.md#公开实拍素材)。

## 一个提交如何生效

工作台通过 [Codex App Server](https://developers.openai.com/codex/app-server/) 注册 20 个会话工具。接入点在 [production.mjs](src/production.mjs)，后台剪辑和界面操作使用相同的工作台工程、合成器与校验。无需另外安装 ChatCut、浏览器插件或启动完全访问聊天。

1. 先调 `studio_context`。读取 `revision`、`profile.fps`、`selection`、素材、轨道、锁、参考、声音、素材范围及分享范围。不要把“上一轮记得的版本”当作当前工程。
2. 用 `studio_capabilities({})` 取得当前分组、工具和组件。按 `group`、`action` 或 `query` 细查参数、预设和实际例子。比如 `{"action":"picture.track"}`。没有依赖提示词里的固定参数清单。
3. `studio_action` 传 `baseRevision`、`action`、`mode` 和 JSON **对象字符串** `paramsJson`。工程时间以帧为单位，首帧为 0，结束帧不包含在区间中。注明秒数、源帧、局部帧的参数按各自定义。`read` 只读。编辑操作可先用 `plan` 校验，或用 `preview` 带 1–4 个工程帧查看真实合成。`apply` 才提交。转录、派生素材、导出等执行操作只接受 `apply`。
4. 一次提交携带同一个起始版本，工作台会拒绝过时版本和锁冲突。新操作沿用回执中的版本，冲突时读回工程，按当前选区重新规划。试剪在独立缓存中进行，不进入历史或素材库，不抵充成片复检。
5. 每次成功提交都通知剪辑台。连续创作可在一个回合内多次使用工具。分镜人工确认、用户主动切换素材范围、恢复中断任务、首版复看和独立终审按工程设置执行。终审会话没有剪辑或网页工具。

以下示例假设工程版本为 7，目标时间内已有画面且已开启帧分享。去掉 `frames` 并将 `mode` 改为 `apply` 可提交相同参数。

```json
{
  "baseRevision": 7,
  "action": "motion.graphic",
  "mode": "preview",
  "frames": [28, 45],
  "paramsJson": "{\"look\":\"tag\",\"text\":\"实拍验证\",\"start\":24,\"duration\":48,\"x\":0.5,\"y\":0.22,\"animation\":\"lift\"}"
}
```

## 可调用目录

`studio_action` 目前有 63 个动作。表中同组操作共用第一列前缀。运行时以[参数目录](src/action-help.mjs)、[共享编辑方案](src/action-plans.mjs)与[执行入口](src/studio-actions.mjs)为准。没有网络、设备或项目依赖时会明确返回缺失项。

| 前缀 | 操作 | 编辑范围 |
|---|---|---|
| `timeline` | `edit`、`place`、`range`、`precision` | 双屏修剪和 `splitAudio` 声画错位、批量增删改、轨道与主输出、标记、插入覆盖、留空或提取、滚动、滑移、滑动、双片转场与同步交叉淡化 |
| `timeline` | `group`、`detach`、`sync`、`cameras` | 关联与复合组、分离原声、2–4 机位音频对齐与切换。机位全部匹配时可以直接使用 `usableAngles` |
| `timeline` | `speed`、`derive`、`sequence` | 时间映射和曲线、定格、倒放、防抖、补帧、已导入子序列的同版本子区间。新引用其他工程由本机选择 |
| `timeline` | `history`、`step` | 查询或撤回、重做本回合直接写入的时间线编辑。工程另有新版本后旧操作失效。素材保留。手动撤销有自己的记录 |
| `timeline` | `instance`、`patch` | 在指定位置复用独立可改的复合片段，或按帧区间只修改选中对象。提交局部修改后自动返回对照 |
| `footage` | `index`、`compare`、`note` | 查候选、比较原片、登记动作证据。最多 4 个窗口，每个最多 16 帧。可带本机人体位置 |
| `review` | `strip`、`compare` | 查看连续合成帧或已绑定首版，对比两个工程版本的画面和声音 |
| `picture` | `fx` | 为画面叠加、修改或移除特效，支持限定区间、强度、半径、中心和随机种子等 |
| `picture` | `canvas`、`grade`、`focus` | 窗口、分屏、画中画、色轮与曲线、HSL、已有 LUT、色键、混合、四角透视、取景和跟随 |
| `picture` | `mask`、`layer`、`track`、`source`、`scope` | 多重蒙版、独立调节层、局部打码、动态钢笔路径、单点或多点平面跟踪、校正前后原片、取色与 SDR 示波器。预览取样不能代替专业色彩监视器 |
| `motion` | `graphic`、`animate`、`envelope` | 标题、形状、钢笔路径、文字运动和局部曲线。透明度、偏移、旋转、蒙版移动及音量均可用关键帧 |
| `motion` | `align`、`follow`、`parent` | 把标注或声音按已观察的源动作帧定位，图文跟踪，建立或解除父层运动 |
| `motion` | `component`、`scene`、`effect` | 13 个预编译 JSX 组件、两套 v8 风格场景与绑定音效、45 张本机效果卡。参数可改，不能注入任意代码 |
| `audio` | `mix`、`meter`、`rhythm`、`rhythmEdit` | 音量、均衡、降噪、声道、避让、测量、节拍打标、识别停顿与同步收拢。测量值只代表信号特性 |
| `audio` | `bus`、`score`、`fit`、`audit` | 四路总线、按台词调整配乐或环境声、节拍接段保留尾音、全混音与分路检查 |
| `audio` | `transcribe`、`restore`、`speak` | 本地转录、恢复原句、新增本机旁白和可选字幕。新句沿用项目音色，纯声音不认领同时出现的独立字幕 |
| `text` | `captions`、`design` | 字幕导入、批量替换、拆分、合并、平移、套样式、逐字或逐词显现与着色 |
| `library` | `search`、`propose`、`apply`、`reuse` | 查询可用模板、效果和偏好，提议本工程草稿，展开指定版本，按指纹复用个人库中可见素材 |
| `library` | `organize`、`preset`、`status`、`proxy` | 分箱、收藏、标签、属性粘贴与预设、原件哈希和代理检查、制作与清理代理 |
| `project` | `versions` | 仅本工程历史摘要。另存与首次引用其他工程在本机选择 |
| `export` | `start`、`status`、`command` | 整片、范围、标记、多选与分轨导出。支持视频、透明图形、音频、字幕和 OTIO。可查询、取消和重试本工程队列，独立导出不改正式交付状态 |

另外 17 个专用工具覆盖以下流程。

- `studio_style` 读取固定版本风格、适用条件和参考，`studio_research` 查事实，`studio_find` 搜素材或提取公开页面，`studio_import` 自动导入候选。分镜优先用 `claimSourceId` 指定注册的 `sourceId`。同一网页路径可能对应不同文章。
- `studio_transcript` 按页读时间码，`studio_observe` 查原片线索，`studio_frame` 和 `studio_frames` 检查原片、参考和工程画面。原画面、试剪和合成图的发送受帧分享控制。
- `studio_sequence` 编排全片、追加或替换区间，`studio_edit` 提交局部指令，`studio_component` 修改组件，`studio_narrate` 修改已有旁白，`studio_publication` 写标题与发布文案。
- `studio_review_cut` 读取已提交合成结果，`studio_visual_review` 记录证据，`studio_cut_ready` 标记已完成的剪辑。锁定镜头不能用上层轨道显隐或调节层间接改掉。
- `studio_panel` 可在本机进度里放一个固定入口，例如打开录音室、导入 LUT、重连文件、选择其他工程、查看声音设置。只接受预定义面板和简短原因。按钮由用户点击，不启动录音、不访问任意路径、不付款。采集公开网页无需这个入口。

## 一次创作回合中的取证与局部修改

工作台提供能力，Codex 根据内容决定顺序。以下是一条可行路径。没有新增强制分阶段回合。

1. `footage.index` 可带 `scan:true` 找运动线索。`footage.compare` 返回带原片帧号的实际图像和候选凭据。`footage.note` 需要原片凭据、主体、动作、机位和已查看的动作帧。秒数从原片第一帧画面起算。提交观察和按凭据对齐时重新检查原片文件，文件替换后需要重新取证。运动能量或人物位置只用于筛选候选。确认镜头确实提供了所需证据，再调用 `motion.align`。它按原片入点、变速曲线、层内事件帧、相对偏移计算时间线位置。
2. `motion.envelope` 使用 `"ease":"custom","handles":[0.2,0,0.8,1]` 指定贝塞尔缓动的出发和到达控制点。精剪可用 `timeline.precision` 调整声音剪点。跟随时检查置信度、失跟与恢复，必要时缩短区间或重新定位。单独锁定的层和声音仍受保护。
3. `review.strip` 以剪点为中心检查真实合成帧，检查画面与字幕的先后。修订时可传 `timeline.patch`，例如 `{"fromFrame":90,"toFrame":126,"edits":[{"clipId":"shot-id","changes":{"pictureAdjust":{"brightness":6}}}]}`。`preview` 先给同位置前后图。`apply` 仅在允许切分且没有锁冲突时落盘。成功后 `result.localReview` 给出首个目标中心附近的前后连续帧或混音测量。更多区间按需调 `review.compare`。自动回看认领当前版本的真实帧，旧版对照图不充当复检证据。
4. `private` 表示没有要分享的画面或声音对照，`inspection-unavailable` 表示已提交但本次取证未成功，`superseded` 表示版本或共享状态变化。先重读当前版再补查，避免重复写入。`audio.audit` 返回实际混音的指纹、响度、总线能量、风险区间与用户主动给出的听感标记。`unverified` 表示主观听感没有得到验证。模型接收图像和结构化声音反馈。
5. `library.propose` 从现有图层提取模板或效果，返回 `{id,version,sha256}` 固定引用。`library.apply` 可在指定时刻展开独立图层。只有用户可把草稿存入个人库、确认偏好或改变后续默认。关闭文字分享后，导演不能读取个人库条目。选择仅用工程素材时，导演不能跨工程取用素材集。参考音色录音不进入素材集。

## 校验

在 `apps/studio` 运行下列命令。测试使用临时工程和本地媒体。设置 `VIDEO_STUDIO_TEST_CODEX` 为验证包内 Codex 可执行文件的绝对路径后，最后一组会启动实际 App Server，模型响应由环回地址提供，账户与会话目录均为临时目录。

```sh
node --test test/studio-actions.test.mjs test/director.test.mjs test/creative-bank.test.mjs
node --test test/web-media.test.mjs test/codex-transport.test.mjs
node --test test/codex-sidebar-integration.test.mjs
```

环回测试在同一次导演回合中，使用打包的 App Server 消费原片凭据、对齐图文、合成镜头特效、设置总线、回看局部补丁并复用草稿。工具注册、渲染和输入校验可以自动回归。联网结果、模型自行选择的镜头与整片效果仍需分别评估。
