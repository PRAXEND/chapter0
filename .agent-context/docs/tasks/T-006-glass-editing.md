# 多轨剪辑台、Codex 操作和公开素材采集

<!-- task-metadata -->
```json
{
  "id": "T-006-glass-editing",
  "owner": "Mac 工作台维护者",
  "branch": "codex/glass-studio-editing",
  "goal": "在 Mac 工作台补齐多轨、合成、混音、动效与交付，把手工与 Codex 的编辑能力接到同一版工程，三种入口默认自动采集相关公开网络素材。以实际操作核查与专业工具的差距。",
  "non_goals": "不接管个人浏览器、账号和设备，不绕过登录、加密或云服务计费。无正式发布、专业硬件联调、商业模板商店、HDR 母版和剪映全量等价承诺。",
  "acceptance": [
    "三种画幅随工程修订显示。小窗可操作，改进新建、素材、剪辑、属性、帮助各入口。",
    "原片取段、拖放、同轨和全轨插入、区间删除、字幕、分离声音、定格与倒放能保存和回退。保护片段锁和版本。",
    "真实帧、播放与 H.264 使用同一画面合成参数。试调不写历史，换片不泄漏旧素材时钟。给出可复查的测试与未覆盖范围。",
    "编辑、精剪、专注、混音四种布局可用，能在工程里编组、设锁、混音、精剪、取景、加动效和调色，按版本查看、试调、撤销、预览和独立导出。",
    "后台可查询操作契约、按选区试剪和提交，包含高级效果、音画、素材、交付与终审边界。拒绝锁冲突、过期版本、未经分享的画面与任意外部指令。",
    "三个入口默认自动搜索和导入公开媒体，不依赖额外同意或专用浏览器。实际从非 GitHub 页面入库并核对流参数与指纹。主动切换仅工程范围后不接受在途结果。",
    "实机打包和签名通过。现有资料和任务保持一致。更新操作手册、调用目录、验证与已知差距。"
  ],
  "status": "implemented",
  "updated": "2026-12-13T01:30:44+08:00",
  "modules": [
    "studio-editing",
    "editor-preview",
    "local-media",
    "editor-controls"
  ],
  "dependencies": [
    "T-005-preview-progress"
  ],
  "handoff": {
    "next": "另一位成员审阅版本、锁、公开网络边界、云授权、录音与打包。随后由创作者在长片、典型跟踪和双 v8 新选题上试用，判断风格、选材、听感和流畅度。",
    "blockers": "PR #11 为待审阅的功能分支。尚无人的合并批准、正式发布或创作者验收。未用付费模型或实际麦克风录制个人内容。",
    "failed_attempts": "首次色度键没有产生可靠透明通道，已固定像素格式。快速定位时旧进程组退出可能抛出 EPERM，已回退到对应子进程。首次区间自动化连续发出两次定位，点击未生效就继续，现等待入点状态并核对三帧宽度。 后续发现原片和代理时钟、WebKit 快速定位、被遮挡的锁、署名重合及便携包授权继承问题，均修复并回归。一次全量测试仍假定导入后可直接分享参考。改为先验证授权重置再开启帧分享，随后验证私有参考保护。升级检查首次遇到旧库尚无 manual_exports 表，在退出应用前停止。补充无表检测后验证通过。"
  },
  "validation": {
    "claim": "passed",
    "records": [
      {
        "command": "node --run test:quick",
        "environment": "Node 24，14 项离线检查通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-12T18:11:42+08:00"
      },
      {
        "command": "node --test --test-concurrency=3 test/*.test.mjs",
        "environment": "Apple Silicon Mac，Node 24 与本地媒体工具，211 项通过，无跳过。含 8 帧 3840 × 2160、25 fps 输出和解码。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-12T18:11:42+08:00"
      },
      {
        "command": "node scripts/verify-control-states.mjs",
        "environment": "Mac 系统 WKWebView 与隔离工程，21 组通过。包含真实有声录像、拖放事件、入出点循环、全轨提取与素材追加。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-12T18:11:42+08:00"
      },
      {
        "command": "node scripts/test-webview.mjs",
        "environment": "原生创建、锁、JSX、拖动、修剪、撤销重做、时间码和分割通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-12T18:11:42+08:00"
      },
      {
        "command": "node scripts/verify-clip-inspector.mjs \"$TEST_VIDEO\" \"$TEMP_DIR\"",
        "environment": "系统 WebView 原生鼠标操作，48 帧 320 × 180 预览含音频，拖动和旋转通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-12T18:11:42+08:00"
      },
      {
        "command": "node --run test:quick",
        "environment": "Node 24.14，17 项通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T01:30:44+08:00"
      },
      {
        "command": "node --test --test-concurrency=3 test/*.test.mjs",
        "environment": "Apple Silicon Mac，质量包 FFmpeg、Codex 和本机实体媒体。331 项通过，0 跳过，约 112 秒。App Server 使用环回响应。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T01:30:44+08:00"
      },
      {
        "command": "node scripts/verify-control-states.mjs",
        "environment": "系统 WKWebView，50 组操作连续三轮通过。另以候选包和已安装包的实际模块分别跑完 50 组。合成输入验证录音，不访问真实麦克风。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T01:30:44+08:00"
      },
      {
        "command": "node scripts/test-webview.mjs \"$TEMP_DIR/smoke.png\"",
        "environment": "原生创建、JSX、拖动吸附、修剪、锁、撤销重做、时间码与切分通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T01:30:44+08:00"
      },
      {
        "command": "node scripts/verify-clip-inspector.mjs \"$TEST_VIDEO\" \"$TEMP_DIR\"",
        "environment": "原生手势及 320 × 180 的 48 帧有声合成通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T01:30:44+08:00"
      },
      {
        "command": "STUDIO_BUILD_CHANNEL=quality STUDIO_DIST=\"$TEMP_DIR\" node scripts/build-mac.mjs",
        "environment": "Apple Silicon 原生构建、麦克风用途与签名声明、严格深度验签通过，199 个应用源文件逐个核对相同。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T01:30:44+08:00"
      },
      {
        "command": "VIDEO_STUDIO_TEST_PUBLIC_MEDIA=1 node --test --test-name-pattern='live public pages' test/codex-sidebar-integration.test.mjs",
        "environment": "真实 App Server 与模拟模型、真实外网和两个官网。11 个候选，10 个整段可取，2 个完成下载和媒体探测，约 33 秒。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T01:30:44+08:00"
      },
      {
        "command": "python3.11 -m unittest discover -s .agent-context/tests -p 'test_context*.py' -v",
        "environment": "仓库根目录，34 项协作资料检查器回归通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T01:30:44+08:00"
      }
    ]
  },
  "doc_impact": {
    "code": {
      "action": "updated",
      "reason": "记录多轨工作区、试调、混音、渲染与后台提交链。",
      "paths": [
        ".agent-context/docs/ARCHITECTURE.md"
      ]
    },
    "contracts": {
      "action": "updated",
      "reason": "记录工具注册、选区和锁校验、来源边界、工程副本与队列接口。",
      "paths": [
        ".agent-context/docs/ARCHITECTURE.md",
        ".agent-context/docs/decisions/0001-studio-editing-and-media.md"
      ]
    },
    "runtime": {
      "action": "updated",
      "reason": "补充随包程序、网络检索、导出、出错排查与实机复现。",
      "paths": [
        ".agent-context/docs/RUNBOOK.md"
      ]
    }
  }
}
```

## 第一阶段 · 6513312 的范围和交接

从共享开发分支 `259121e` 单独工作。按[剪辑能力核查](../../../apps/studio/EDITING-AUDIT.md)复现。内置帮助的新版截图使用本地合成的测试源，进度事件为演示数据。未调用付费制作服务，未用客户原片做测试。

旧版没有素材托盘和预览前试调路径，未保存效果也不能借用正式的单帧合成。保留原生壳、项目存储、版本检查与撤销链，仅增加工作区交互、参数校验、滤镜组合和衍生文件处理模块。[架构边界](../ARCHITECTURE.md) · [复现方式](../RUNBOOK.md)

## 兼容和回退

保留原工程与 `/edits`。可选的 `pictureAdjust`、`audioAdjust`、`layer`、文字样式与 `videoMbps` 随工程版本保存。纯界面试调只改副本，磁盘会生成草稿缓存。衍生文件由服务端在本地工程内创建并记录指纹、原片区间，撤销时间线时保留素材。未增加第三方媒体访问、账号或系统权限。

旧版会忽略新增效果，某些新增转场无法在旧版验证。回退前先保留工程副本，撤销新增编辑或恢复升级前工程，再恢复基线应用。倒放和定格文件作为普通素材保留。新旧版本不同时运行同一资料库。

## 第一阶段验证记录

从 `apps/studio` 执行元数据中的测试。使用本地发行组件和独立临时库。旧页面在小窗口被工程侧栏、多个大表单挤占。新页复核 800 × 540、880 × 640、1180 × 765、1360 × 860、1440 × 900 等尺寸。原生回归包含真实播放和点击。拖放使用系统 WebView 的 DataTransfer 和 DragEvent，未覆盖访达外部拖文件入轨。

- [媒体和时间线回归](../../../apps/studio/test/adjustments.test.mjs) 检查像素与波形、抠色和遮罩、淡入淡出、全轨插入与提取、单步撤销、SRT、定格倒放和锁版本冲突。4K 仅验证 8 帧输出规格及完整解码。
- [控件测试](../../../apps/studio/test/control-states-webkit.js) 在有声工程选中第 0 至 2 帧，检查全轨提取后音乐短三帧、字幕回到零帧，撤销后整条时间线恢复。素材页追加录像时，先前在剪辑台选择的全轨模式不应切断较长的音乐。
- 异步代码复核发现透明前景误作证据、无声替换残留旧属性、旋转后的取景区域、长变速倒放的重复解码、换片残留隐藏曲线与素材页继承插入模式。已修正。替换右半段时只保留可见曲线，源时钟可从零重新开始。长倒放临时中间片将占用额外磁盘。分块预算仅控制解码帧数据，进程总内存和极限片长仍未实测。
- 代码复核不能替代人的批准。工作区布局、完整剪辑听感与长工程稳定性仍待实际试用。

## 第一阶段本机质量验证版

复用原有 Apple Silicon 应用壳和本地组件，更新资源并做本地签名。逐文件对照 src、www 共 111 项。签名后源码仅清理 glass.css 文件末尾多余的空行，页面行为一致。更新前所有制作任务都已结束，保留旧包，后台正常退出后原子交换应用，再启动工作台。`codesign --verify --deep --strict` 通过，应用与本地服务正常启动。使用安装包内服务和页面在隔离资料库重跑 21 组操作，通过。更新前后已有工程与任务的内容指纹一致。未更改正式安装或公开发布。

## 继续开发的约定 · 从 6513312 开始

目标为桌面剪辑台的非 AI 能力补全、操作反馈与视觉层次。在同一 PR 继续。保持 Mac 客户端、用户本地处理、两套 v8 风格和 Codex 工程编辑入口，不改变云端授权。当前的固定五行、片段模拟轨道开关和按全片修订渲染窗口不足以支持独立轨道、复杂剪辑和流畅定位。

- 保留 `clip.track` 五种用途，增加可选 `laneId`，默认等于原用途。`timeline.lanes` 为有序轨道，含名称、用途、显隐、静音、独听、增益、声像、同步与锁。`timeline.markers` 存命名帧标记。编组和复合编辑保留原片段，使用成员关系，尽量不烘焙。新指令走 `/edits`，用户独占改锁，检查目标及来源轨、绑定声音、撤销重做、重新导入和过期版本。保留原片段开关与音量，播放、导出、回看共享轨道效果。Codex 只接收必要上下文。
- 代理媒体与缩放的播放窗口仅存在工程缓存，按源文件指纹、规格和画面身份隔离，正式输出回到原片。降级和回退不应修改素材或声画时钟。实际测试原生界面、源时钟、像素、音频、取消、重启、局部修改与长片性能。
- 扩展片段调整、混音、字幕、素材和导出沿用本地媒体工具及受限接口。应用外观优先保留画面颜色和时间码辨识度，深浅外观与降低透明度分别验证。按变更补充验收和已知边界。
- 数据契约为向前增量。新程序可读现有工程，旧版可能忽略新轨道和效果。回退前保留独立工程副本、备份签名应用及升级前资料库。禁止用旧版继续覆盖新工程。各阶段在临时工程独立试验，团队合并与正式发布均不在本次直接操作范围。

## 第二阶段交接 · 2026-12-13

产品代码截至 `7f608ef`，联网复现实验截至 `f9739b9`。[分支决定](../decisions/0001-studio-editing-and-media.md) · [操作和已知差距](../../../apps/studio/EDITING-AUDIT.md) · [后台工具目录](../../../apps/studio/CODEX-TOOLS.md) · [复现命令](../RUNBOOK.md)

**可用范围。** 在新布局里，用同一个工程来管理轨道、编组、标记、精剪、字幕、声音、图形、合成和多个版本。可以按原句剪、对齐多机位、引用另一工程已选版本、使用代理、独立排队导出。后台可发现 20 个会话工具和 43 个动作，13 个内置 JSX 与 38 个效果卡均有调用路径。操作沿用明确的目标、版本和锁。私有目录、录音、跨工程初次选择和账号设置可由后台放置本机入口。

**重点回归。** 原生鼠标操作、选区取段、时间码、曲线、图文、调色、混音、转场和撤销在隔离工程验证。锁定画面不能通过隐藏前景、组或调节层绕过。高频切换播放定位时，旧响应会失效。试剪不能充当已提交的回看记录。后台撤回不回滚用户改动。派生媒体写入失败不遗留半个工程。重开便携工程不会恢复私有参考、分享或云授权。已校验合成后的旁白可以保留。重叠的公开网址按独立来源编号分辨。

**联网实测。** 新脚本工程没有指定素材范围，帧与转录分享均关闭。用质量包 Codex App Server，按本机模拟响应发送工具请求。两个公开站点分别取得 5 和 6 个候选，其中各 5 个允许整段导入。直接从网站下载并登记，两段均为 H.264、1920 × 1080，27.840 秒和 12.971 秒。校验原件指纹、流参数和临时目录清理。没有要求浏览器、账号或逐条同意。检索渠道曾遇 HTTP 429，站点内容、响应速度与许可需要实际判断。外部结果与本机模拟模型分开记录。

**本机升级。** 重新构建原生质量通道，验证签名和 199 个源文件。后台空闲、没有在途制作与导出，保留旧包和匹配的数据库副本后切换。应用与本地服务重启成功，原有工程和任务记录指纹保持一致，使用已安装资源在隔离工程再次通过 50 组操作。正式应用未变。恢复时先保护升级后产生的新内容，按配套版本切换应用和资料库，不覆盖新工程。

**限制。** 按真实输入验证了命令落地，不代表模型会自行选到最佳素材。未消耗付费制作额度，未验证真实麦克风、专业色彩监看、长时多层 4K 实时播放或商业软件功能完全一致。人工审阅、共享分支合并、正式发布和创作者验收分别记录。
