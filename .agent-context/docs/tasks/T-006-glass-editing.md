# 剪辑台布局与常用编辑工具

<!-- task-metadata -->
```json
{
  "id": "T-006-glass-editing",
  "owner": "Mac 工作台维护者",
  "branch": "codex/glass-studio-editing",
  "goal": "让画面、素材、片段属性与时间线同屏可用，补齐桌面常用非 AI 编辑操作，按公开资料和实际运行情况列出与专业工具的差距。",
  "non_goals": "本次不改变云端授权、模型与付费流程，不发布正式版。自由轨道、低延时多机位、完整特效库与商业软件全量对标仍有后续工作。",
  "acceptance": [
    "三种画幅随工程修订显示。小窗可操作，改进新建、素材、剪辑、属性、帮助各入口。",
    "原片取段、拖放、同轨和全轨插入、区间删除、字幕、分离声音、定格与倒放能保存和回退。保护片段锁和版本。",
    "真实帧、播放与 H.264 使用同一画面合成参数。试调不写历史，换片不泄漏旧素材时钟。给出可复查的测试与未覆盖范围。"
  ],
  "status": "in_progress",
  "updated": "2026-12-12T18:11:42+08:00",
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
    "next": "同伴重点核对本地接口、衍生素材和效果参数兼容。创作者试用全轨编辑与视觉布局。用真实长工程测多层预览、存储、发热和内存。",
    "blockers": "功能分支待人工审阅。未合并、未发布正式版，尚无创作者验收或剪映逐版本对测。",
    "failed_attempts": "首次色度键没有产生可靠透明通道，已固定像素格式。快速定位时旧进程组退出可能抛出 EPERM，已回退到对应子进程。首次区间自动化连续发出两次定位，点击未生效就继续，现等待入点状态并核对三帧宽度。"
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
      }
    ]
  },
  "doc_impact": {
    "code": {
      "action": "updated",
      "reason": "记录工作区布局、全轨剪辑和合成链。",
      "paths": [
        ".agent-context/docs/ARCHITECTURE.md"
      ]
    },
    "contracts": {
      "action": "updated",
      "reason": "新增两个工程内本地 POST 和可选效果参数。",
      "paths": [
        ".agent-context/docs/ARCHITECTURE.md"
      ]
    },
    "runtime": {
      "action": "updated",
      "reason": "补充取消预览子进程、倒放和调色排查方式。",
      "paths": [
        ".agent-context/docs/RUNBOOK.md"
      ]
    }
  }
}
```

## 范围和交接

从共享开发分支 `259121e` 单独工作。按[剪辑能力核查](../../../apps/studio/EDITING-AUDIT.md)复现。内置帮助的新版截图使用本地合成的测试源，进度事件为演示数据。未调用付费制作服务，未用客户原片做测试。

旧版没有素材托盘和预览前试调路径，未保存效果也不能借用正式的单帧合成。保留原生壳、项目存储、版本检查与撤销链，仅增加工作区交互、参数校验、滤镜组合和衍生文件处理模块。[架构边界](../ARCHITECTURE.md) · [复现方式](../RUNBOOK.md)

## 兼容和回退

保留原工程与 `/edits`。可选的 `pictureAdjust`、`audioAdjust`、`layer`、文字样式与 `videoMbps` 随工程版本保存。纯界面试调只改副本，磁盘会生成草稿缓存。衍生文件由服务端在本地工程内创建并记录指纹、原片区间，撤销时间线时保留素材。未增加第三方媒体访问、账号或系统权限。

旧版会忽略新增效果，某些新增转场无法在旧版验证。回退前先保留工程副本，撤销新增编辑或恢复升级前工程，再恢复基线应用。倒放和定格文件作为普通素材保留。新旧版本不同时运行同一资料库。

## 验证记录

从 `apps/studio` 执行元数据中的测试。使用本地发行组件和独立临时库。旧页面在小窗口被工程侧栏、多个大表单挤占。新页复核 800 × 540、880 × 640、1180 × 765、1360 × 860、1440 × 900 等尺寸。原生回归包含真实播放和点击。拖放使用系统 WebView 的 DataTransfer 和 DragEvent，未覆盖访达外部拖文件入轨。

- [媒体和时间线回归](../../../apps/studio/test/adjustments.test.mjs) 检查像素与波形、抠色和遮罩、淡入淡出、全轨插入与提取、单步撤销、SRT、定格倒放和锁版本冲突。4K 仅验证 8 帧输出规格及完整解码。
- [控件测试](../../../apps/studio/test/control-states-webkit.js) 在有声工程选中第 0 至 2 帧，检查全轨提取后音乐短三帧、字幕回到零帧，撤销后整条时间线恢复。素材页追加录像时，先前在剪辑台选择的全轨模式不应切断较长的音乐。
- 异步代码复核发现透明前景误作证据、无声替换残留旧属性、旋转后的取景区域、长变速倒放的重复解码、换片残留隐藏曲线与素材页继承插入模式。已修正。替换右半段时只保留可见曲线，源时钟可从零重新开始。长倒放临时中间片将占用额外磁盘。分块预算仅控制解码帧数据，进程总内存和极限片长仍未实测。
- 代码复核不能替代人的批准。工作区布局、完整剪辑听感与长工程稳定性仍待实际试用。

## 本机质量验证版

复用原有 Apple Silicon 应用壳和本地组件，更新资源并做本地签名。逐文件对照 src、www 共 111 项。签名后源码仅清理 glass.css 文件末尾多余的空行，页面行为一致。更新前所有制作任务都已结束，保留旧包，后台正常退出后原子交换应用，再启动工作台。`codesign --verify --deep --strict` 通过，应用与本地服务正常启动。使用安装包内服务和页面在隔离资料库重跑 21 组操作，通过。更新前后已有工程与任务的内容指纹一致。未更改正式安装或公开发布。

## 继续开发的约定 · 从 6513312 开始

目标为桌面剪辑台的非 AI 能力补全、操作反馈与视觉层次。在同一 PR 继续。保持 Mac 客户端、用户本地处理、两套 v8 风格和 Codex 工程编辑入口，不改变云端授权。当前的固定五行、片段模拟轨道开关和按全片修订渲染窗口不足以支持独立轨道、复杂剪辑和流畅定位。

- 保留 `clip.track` 五种用途，增加可选 `laneId`，默认等于原用途。`timeline.lanes` 为有序轨道，含名称、用途、显隐、静音、独听、增益、声像、同步与锁。`timeline.markers` 存命名帧标记。编组和复合编辑保留原片段，使用成员关系，尽量不烘焙。新指令走 `/edits`，用户独占改锁，检查目标及来源轨、绑定声音、撤销重做、重新导入和过期版本。保留原片段开关与音量，播放、导出、回看共享轨道效果。Codex 只接收必要上下文。
- 代理媒体与缩放的播放窗口仅存在工程缓存，按源文件指纹、规格和画面身份隔离，正式输出回到原片。降级和回退不应修改素材或声画时钟。实际测试原生界面、源时钟、像素、音频、取消、重启、局部修改与长片性能。
- 扩展片段调整、混音、字幕、素材和导出沿用本地媒体工具及受限接口。应用外观优先保留画面颜色和时间码辨识度，深浅外观与降低透明度分别验证。按变更补充验收和已知边界。
- 数据契约为向前增量。新程序可读现有工程，旧版可能忽略新轨道和效果。回退前保留独立工程副本、备份签名应用及升级前资料库。禁止用旧版继续覆盖新工程。各阶段在临时工程独立试验，团队合并与正式发布均不在本次直接操作范围。
