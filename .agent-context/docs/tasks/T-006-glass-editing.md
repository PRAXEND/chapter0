# 多轨剪辑台、Codex 操作和公开素材采集

<!-- task-metadata -->
```json
{
  "id": "T-006-glass-editing",
  "owner": "Mac 工作台维护者",
  "branch": "codex/glass-studio-editing",
  "goal": "在 Mac 工作台补齐多轨、合成、混音、动效与交付，把手工与 Codex 的编辑能力接到同一版工程，三种入口默认自动采集相关公开网络素材。以实际操作核查与专业工具的差距。继续完善播放与画质、专业工具、Codex 观察反馈和可扩展素材效果风格库。",
  "non_goals": "不接管个人浏览器、账号和设备，不绕过登录、加密或云服务计费。无正式发布、专业硬件联调、商业模板商店、HDR 母版和剪映全量等价承诺。",
  "acceptance": [
    "三种画幅随工程修订显示。小窗可操作，改进新建、素材、剪辑、属性、帮助各入口。",
    "原片取段、拖放、同轨和全轨插入、区间删除、字幕、分离声音、定格与倒放能保存和回退。保护片段锁和版本。",
    "真实帧、播放与 H.264 使用同一画面合成参数。试调不写历史，换片不泄漏旧素材时钟。给出可复查的测试与未覆盖范围。",
    "编辑、精剪、专注、混音四种布局可用，能在工程里编组、设锁、混音、精剪、取景、加动效和调色，按版本查看、试调、撤销、预览和独立导出。",
    "后台可查询操作契约、按选区试剪和提交，包含高级效果、音画、素材、交付与终审边界。拒绝锁冲突、过期版本、未经分享的画面与任意外部指令。",
    "三个入口默认自动搜索和导入公开媒体，不依赖额外同意或专用浏览器。实际从非 GitHub 页面入库并核对流参数与指纹。主动切换仅工程范围后不接受在途结果。",
    "实机打包和签名通过。现有资料和任务保持一致。更新操作手册、调用目录、验证与已知差距。",
    "在实机重复草稿局部修改、连续播放、冷暖定位和 ProRes 灰阶对照实验。",
    "保持版本、锁、来源、隐私和自动联网约束。高级编辑、核对与资料复用同时提供本机交互与可发现的 Codex 工具，记录端到端验证和限制。"
  ],
  "status": "implemented",
  "updated": "2026-12-13T09:06:59+08:00",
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
    "next": "请同伴在独立检出核对工具权限、素材来源、时间线锁、音频测量、个人库与打包。按 MEDIA.md 在实机复测空缓存播放，关注播放头偶发刷新超时。再按两套 v8 的未入库题材做新片与盲评。",
    "blockers": "PR #11 是开发草稿，接口、存储、权限与打包等待人工审阅。没有合并、正式发布或创作者验收。未用付费模型、真人录音或长时 4K 多机位做质量验收。",
    "failed_attempts": "首次色度键没有产生可靠透明通道，已固定像素格式。快速定位时旧进程组退出可能抛出 EPERM，已回退到对应子进程。首次区间自动化连续发出两次定位，点击未生效就继续，现等待入点状态并核对三帧宽度。 后续发现原片和代理时钟、WebKit 快速定位、被遮挡的锁、署名重合及便携包授权继承问题，均修复并回归。一次全量测试仍假定导入后可直接分享参考。改为先验证授权重置再开启帧分享，随后验证私有参考保护。升级检查首次遇到旧库尚无 manual_exports 表，在退出应用前停止。补充无表检测后验证通过。 第三阶段中，直接 git archive 漏掉 Git 和 LFS，改用隔离检出和经过校验的本地资源。曾遇混音末尾样本不稳定、个别预览起播或定位超标、界面刷新间隔超标。已按相同门槛复测。WebKit 对 MediaSource 的 Web Audio 回调全零，改按浏览器原始追加字节和时间戳解码，未验证扬声器输出。 质量包首批十轮有三轮位置更新间隔超标，最长 220 毫秒。200 次定位中一次为 120 毫秒，起播和每轮定位 P95 符合目标。跨段最长 76 毫秒，解码器报告零掉帧。保留原始判定，详见第三阶段交接。 首次安装后 10 轮严格压力测试有 3 轮未达标。由时间记录与采样定位第一次跳转时原生窗口同步装载 AVKit 的影响。85af43b 已将加载提前至程序启动。初次复测少设了 VIDEO_STUDIO_METAL_HELPER，399 项通过，1 项跳过。已在手册补充命令。 严格复测保留首次命令与结果，见「安装版压力测试与复测」及 EDITING-AUDIT。 更新至 85af43b 后，v8 空缓存两种画幅首次各有一轮严格测试退出 2。竖版在 649–652 帧位置刷新间隔 130 毫秒，横版在 1101–1103 帧为 111 毫秒。额外调低工作进程优先级的实验未能稳定改善，未采用。原版原门槛再测三组两种风格共 6 次均通过，保留全部 8 次，偶发问题未完全排除。"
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
      },
      {
        "command": "node --run test:quick",
        "environment": "Node 24，升级后源码回归 17 项通过，覆盖工程、控制状态与时间线。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:11:46+08:00"
      },
      {
        "command": "node --test --test-concurrency=2 test/preview-cache.test.mjs test/frame-clock.test.mjs test/master-depth.test.mjs test/timeline-playback.test.mjs test/proxies.test.mjs",
        "environment": "Mac 校准源，覆盖灰阶、擦除、媒体指纹、帧率、自动代理、并发取消与文件损坏。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:11:46+08:00"
      },
      {
        "command": "node scripts/verify-interview-clock.mjs",
        "environment": "安装的中文系统音色和本机 whisper.cpp，原声提前和延后各半秒。原句恢复、重复恢复去重与有声输出均通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:11:46+08:00"
      },
      {
        "command": "node scripts/verify-clip-inspector.mjs \"$VIDEO_STUDIO_TEST_CLIP\" \"$TEMP_DIR/inspector\"",
        "environment": "隔离资料库、原生手势及合成。实际输出 48 帧 320×180，含音频。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:11:46+08:00"
      },
      {
        "command": "node scripts/verify-editor-tools.mjs",
        "environment": "Mac WKWebView 12 组操作在源码及质量包资源上复现，含画布、声音及个人库。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:11:46+08:00"
      },
      {
        "command": "node scripts/verify-control-states.mjs",
        "environment": "Mac WKWebView 独立资料库，50 组既有操作通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:11:46+08:00"
      },
      {
        "command": "node scripts/test-webview.mjs \"$TEMP_DIR/webview.png\"",
        "environment": "Mac 质量包界面和本机服务。新建、JSX、锁、拖放吸附、修剪、撤销重做、时间码与分割通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:11:46+08:00"
      },
      {
        "command": "node scripts/verify-sound-clock.mjs && node scripts/verify-sound-clock.mjs 29.97",
        "environment": "静音原生播放器。核对实际进入 MediaSource 的字节、时间戳和独立解码采样，不测扬声器。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:11:46+08:00"
      },
      {
        "command": "node --test --test-name-pattern='one isolated App Server|installed App Server' test/codex-sidebar-integration.test.mjs",
        "environment": "质量包内实际 App Server 和本机脚本化模型，2 项通过。核查后台会话隔离、恢复与同一回合 11 次高级操作。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:27:13+08:00"
      },
      {
        "command": "node scripts/verify-continuous-playback.mjs 1080 1 auto editor cold",
        "environment": "M1 8 GB，质量包、完整 WKWebView。预览缓存为空时首帧就绪到播放前进 2597 毫秒，全程 60 秒零解码掉帧，最大更新间隔 59 毫秒。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:27:13+08:00"
      },
      {
        "command": "node scripts/verify-continuous-playback.mjs uhd-single 1 auto editor",
        "environment": "质量包单路 4K 自动代理和跨剪点有声原尺寸导出通过，60 秒界面连播零解码掉帧。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:27:13+08:00"
      },
      {
        "command": "node scripts/verify-continuous-playback.mjs uhd 1 auto editor",
        "environment": "两路 4K 各 10 秒原片，自动代理 6908 毫秒，原尺寸 30 帧带声导出通过。60 秒叠层时间线 385 毫秒起播，定位 P95 为 67 毫秒，零解码掉帧。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:31:32+08:00"
      },
      {
        "command": "node scripts/verify-continuous-playback.mjs 1080 1 source editor",
        "environment": "双层 1920×1080 原分辨率，起播 386 毫秒，定位 P95 为 65 毫秒，跨段最长 49 毫秒，最大界面间隔 51 毫秒，零解码掉帧。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:31:32+08:00"
      },
      {
        "command": "node scripts/verify-sound-clock.mjs 23.976 && node scripts/verify-sound-clock.mjs 59.94",
        "environment": "独立解码 WKWebView 实际取用的四段媒体。两例偏移全为零采样，20 个脉冲的绝对偏差最大 1 毫秒，未检出超过 4 毫秒的底音空白。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:31:32+08:00"
      },
      {
        "command": "node --test --test-concurrency=1 test/preview-cache.test.mjs test/portrait-fade-window.test.mjs test/creative-roundtrip.test.mjs test/motion-render.test.mjs test/v8-workbench.test.mjs test/master-depth.test.mjs test/timeline-playback.test.mjs",
        "environment": "a98160b，M1 8 GB，42 项通过。覆盖实际 v8 横竖版、个人库、逐帧等价、字体、取消、底纹损坏恢复、实际混音和导出。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:57:27+08:00"
      },
      {
        "command": "VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs v8-portrait 1 auto editor cold && VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs v8-portrait 1 auto editor",
        "environment": "a98160b 实际 WebView，热点资讯 v8 竖版跨段 JSX。空缓存 5506 毫秒，已准备 386 毫秒，两例各 60 秒解码零掉帧。十个窗口从 77.43 秒降至 39.66 秒，局部字幕改动 1.57 秒。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:57:27+08:00"
      },
      {
        "command": "node --test --test-concurrency=3 test/*.test.mjs",
        "environment": "a98160b 独立检出，M1 8 GB，质量验证版随包 Node 24.14.0、Metal 助手、FFmpeg 与 Codex App Server。400 项通过，0 失败，0 跳过，耗时 106.61 秒。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:59:39+08:00"
      },
      {
        "command": "STUDIO_BUILD_CHANNEL=quality STUDIO_DIST=\"$TEMP_DIR\" CARGO_NET_OFFLINE=true node scripts/build-mac.mjs",
        "environment": "Apple Silicon 使用已核验的本地依赖构建，codesign --verify --deep --strict 通过。272 个运行文件逐字节相同。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T07:59:39+08:00"
      },
      {
        "command": "node scripts/verify-editor-tools.mjs && node scripts/verify-control-states.mjs",
        "environment": "安装后再次使用包内服务、网页和原生 WebView。高级工具 12 组、控件 50 组均通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:09:32+08:00"
      },
      {
        "command": "node --test --test-name-pattern='one isolated App Server|installed App Server' test/codex-sidebar-integration.test.mjs",
        "environment": "安装后在临时目录复测 App Server，2 项通过。一次串联 11 次调用，后台续作与隔离验证使用脚本化模型响应。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:09:32+08:00"
      },
      {
        "command": "node scripts/verify-clip-inspector.mjs \"$VIDEO_STUDIO_TEST_CLIP\" \"$TEMP_DIR/inspector\"",
        "environment": "安装后复测，预览画面 320×180、48 帧，含音轨。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:09:32+08:00"
      },
      {
        "command": "VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs v8-portrait 1 auto editor cold && VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs v8-portrait 1 auto editor",
        "environment": "a98160b 安装后热点资讯 v8，空缓存 5452 毫秒，已准备起播 386 毫秒、定位 P95 为 69 毫秒。跨段最长 37 毫秒，两轮无解码掉帧。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:20:18+08:00"
      },
      {
        "command": "VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs v8-landscape 1 auto editor cold && VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs v8-landscape 1 auto editor",
        "environment": "a98160b 安装后技术科普 v8，空缓存 2807 毫秒，已准备起播 384 毫秒、定位 P95 为 66 毫秒。跨段最长 38 毫秒，两轮无解码掉帧。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:20:18+08:00"
      },
      {
        "command": "STUDIO_BUILD_CHANNEL=quality STUDIO_DIST=\"$TEMP_DIR\" CARGO_NET_OFFLINE=true node scripts/build-mac.mjs && otool -L \"$TEMP_DIR/Video Studio.app/Contents/MacOS/video-studio\"",
        "environment": "85af43b 的 Mac 主程序已提前链接系统 AVKit。验证质量通道、严格签名和 272 个应用源文件。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:32:06+08:00"
      },
      {
        "command": "node scripts/verify-editor-tools.mjs && node scripts/verify-control-states.mjs && node scripts/test-webview.mjs \"$TEMP_DIR/webview.png\"",
        "environment": "85af43b 本机质量包在实际 WebView 通过 12 组高级编辑和 50 组控件回归，以及新建、拖动、吸附、修剪、动效与撤销流程。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:32:06+08:00"
      },
      {
        "command": "node scripts/verify-sound-clock.mjs 29.97",
        "environment": "85af43b 质量包，实际送入 WebKit 的 4 段媒体核对 20 个脉冲，偏差最大 1 毫秒。另复测 48 帧、320×180 带声音的高级检查器样片。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:32:06+08:00"
      },
      {
        "command": "VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs 1080 1 auto editor",
        "environment": "85af43b 质量包，60 秒零解码掉帧，起播 385 毫秒，定位 P95 为 59 毫秒。最长跨段 34 毫秒，最长位置更新 63 毫秒。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:32:06+08:00"
      },
      {
        "command": "node --test --test-concurrency=3 test/*.test.mjs",
        "environment": "85af43b 本机 M1 8 GB，质量包随附 Node 24.14.0、Metal 助手、FFmpeg 与真实 Codex App Server。400 项通过，0 失败，0 跳过，耗时 81.88 秒。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:33:20+08:00"
      },
      {
        "command": "codesign --verify --deep --strict \"$VIDEO_STUDIO_RESOURCE_DIR/../..\" && otool -L \"$VIDEO_STUDIO_RESOURCE_DIR/../MacOS/video-studio\"",
        "environment": "85af43b 本机质量验证版。核对签名、AVKit 提前链接、272 个运行文件、5 个工程与 6 条任务。升级前后工程与任务的内容指纹一致。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:33:20+08:00"
      },
      {
        "command": "VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs 1080 10 auto editor",
        "environment": "85af43b 安装后 10 轮通过，200 次定位 P95 为 67 毫秒，199 次低于 100 毫秒，最长一次 179 毫秒。起播 369–418 毫秒，90 次跨段最长 38 毫秒，位置更新最长 72 毫秒。所有轮次解码掉帧为零。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:46:35+08:00"
      },
      {
        "command": "node scripts/verify-editor-tools.mjs && node scripts/verify-control-states.mjs && node scripts/verify-clip-inspector.mjs \"$VIDEO_STUDIO_TEST_CLIP\" \"$TEMP_DIR/inspector\"",
        "environment": "85af43b 安装后，实际工作台服务和 WebView。12 组新工具、50 组控件、48 帧有声检查器全部通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:46:35+08:00"
      },
      {
        "command": "node --test --test-name-pattern='one isolated App Server|installed App Server' test/codex-sidebar-integration.test.mjs",
        "environment": "85af43b 安装后，随包 Codex App Server 和本地脚本响应，2 项通过。确认会话隔离和同一回合高级工具连续调用。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T08:46:35+08:00"
      },
      {
        "command": "VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs v8-portrait 1 auto editor",
        "environment": "85af43b 安装后热点资讯 v8 竖版，已准备起播 386 毫秒、定位 P95 为 69 毫秒，最长跨段 35 毫秒，无解码掉帧。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T09:06:37+08:00"
      },
      {
        "command": "VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs v8-landscape 1 auto editor",
        "environment": "85af43b 安装后技术科普 v8 横版，已准备起播 386 毫秒、定位 P95 为 65 毫秒，最长跨段 37 毫秒，无解码掉帧。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T09:06:37+08:00"
      },
      {
        "command": "VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs v8-portrait 1 auto editor cold",
        "environment": "85af43b 安装后，热点资讯 v8 竖版，按预定三组分别重建新工程复测。三轮全部通过，最长位置更新间隔为 68、55、92 毫秒，均无解码掉帧。同版本含首轮未达标在内是 3/4，见失败尝试和实测表。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T09:06:37+08:00"
      },
      {
        "command": "VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs v8-landscape 1 auto editor cold",
        "environment": "85af43b 安装后，技术科普 v8 横版，按预定三组分别重建新工程复测。三轮全部通过，最长位置更新间隔为 54、77、53 毫秒，均无解码掉帧。同版本含首轮未达标在内是 3/4，见失败尝试和实测表。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T09:06:37+08:00"
      },
      {
        "command": "node --run test:quick",
        "environment": "85af43b 及本阶段资料，本机 Node 24.14.0 快速检查 17 项通过，0 跳过。另核对 20 个工具、63 个动作、45 个效果条目、13 个动效组件与 34 个图文主题的文件和帮助覆盖。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T09:06:59+08:00"
      },
      {
        "command": "python3.11 -m unittest discover -s .agent-context/tests -p 'test_context*.py' -v",
        "environment": "第三阶段复测，34 项检查器回归通过。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T09:06:59+08:00"
      },
      {
        "command": "python3.11 .agent-context/tools/check_context.py --config .agent-context/config.json --base 259121e4188a9905d6d781e49afa6f9a6c9fcb08 --task T-006-glass-editing",
        "environment": "0 错误，4 提示。两个早期任务需核实是否还活跃，接口和运行时两个范围待同伴审阅。另核对本阶段 10 份 Markdown 的 116 个相对链接。",
        "result": "passed",
        "evidence": ".agent-context/docs/tasks/T-006-glass-editing.md",
        "at": "2026-12-13T09:06:59+08:00"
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
      "reason": "记录工具注册、选区和锁校验、来源边界、工程副本与队列接口。记录预览分段、个人库、声音反馈和编辑工具的明确授权。",
      "paths": [
        ".agent-context/docs/ARCHITECTURE.md",
        ".agent-context/docs/decisions/0001-studio-editing-and-media.md",
        ".agent-context/docs/decisions/0002-editor-preview-evidence-library.md"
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

## 第三阶段 · 30a7d11 后的目标与回退

`30a7d11` 的 17 项快测通过。双层 1080p 合成测试发现改片尾会重做完全相同的片头，已准备的播放片段切换存在数百毫秒的帧更新间隔，10 位 ProRes 灰阶经过工作台后中心亮度从 877 种变为 220 种。

- 播放和导出共用工程时钟，预览允许按内容复用，不能接受过时的修订。原六秒文件切换与全工程缓存不能消除上述问题，需给准备、连续播放和精确合成分别验证身份、帧与音频。
- 扩展编辑命令、合成、动效、跟踪和混音，沿用已有的手工检查器和工作台工具。素材候选、原片动作、改动区间、声音分析和风格对比均受当前来源及分享范围限制。不得把本地测量描述成已经试听。
- 个人资料与两套出厂 v8 分开管理。新增效果或创作偏好由用户决定是否长期保存，旧工程固定原版本。导入的素材和参数检查类型和来源，不能执行外部代码。保留自动采集，私有文件、设备和付费服务的边界不放宽。
- 新字段优先可选，资料库只作增量变更。保留旧版应用和升级前资料库，切回时先另存新增工程，禁止旧程序回写含新编辑的资料库。以临时项目和合成校准源复测，新增接口和运行时在人工确认前只留在 PR 分支。本轮不扩展商业插件宿主或专业硬件交付。

## 第三阶段交接 · 2026-12-13

在 `codex/glass-studio-editing` 接续 `30a7d11`，第一版运行文件对应 `a98160b`，优化启动后的版本为 `85af43b`。同一草稿 [PR #11](https://github.com/PRAXEND/chapter0/pull/11) 供审阅。旧工程迁移、商业插件、HDR 监看和正式发布不在这次交付范围内。

### 改动与入口

1. **播放。** 按实际参与合成的素材、轨道和音画时钟复用片段，文件重新打开时核对指纹。新修订继续要求新凭据。原生预览在支持的画面组合中使用 Metal，其他场景走 FFmpeg。分段播放共用一个媒体时钟，支持自动代理、低精度拖动和松手回到选定清晰度。三种分数帧率和 10 位 ProRes 分开验证。
2. **剪辑。** 增加双屏动态精剪、声音先入或延续、图层关系、贝塞尔手柄、钢笔动画、多点平面跟踪、图文跟随、逐字字幕、镜头特效与混音台。短窗口能同时准备原片与 JSX。竖版动态底纹保留绝对时钟，纯底纹缓存不带文字。达到资源限制或并行准备失败时，可以按原合成路径绘制。
3. **导演和回看。** 同一个创作回合可比较多段原片、登记看过的动作帧、编排图文和声音、局部修改并核对前后画面。独立终审只读，图像允许时在部分原抽帧下方加入编号连续图。响度测量、音频指纹和用户试听标记分开。见[工作台操作目录](../../../apps/studio/CODEX-TOOLS.md)。
4. **个人库。** 采用固定版本的素材集、效果、可展开动效和个人偏好。素材复用检查来源、访问范围和原件指纹。个人库导入只接收结构化数据。用户对比修改前后并主动采用后才影响个人偏好。后续默认只应用到对应 v8。详见[决定及回退](../decisions/0002-editor-preview-evidence-library.md)。

### 复现和限制

按[运行手册](../RUNBOOK.md)在 Mac 上配置本地资源。用本分支的质量包、模拟素材和临时工程验证。检查前用 Git 获取真实提交和大文件。`git archive` 的测试目录不具备 Git 身份，且缺少实际大文件。换用独立检出后，在随包 Node 24.14.0 通过 400 项，失败及跳过均为零。另有 17 项快速检查、34 项检查器回归。资料检查器最初拒绝了两条含尖括号占位符的复现命令，已改为手册中的实际环境变量。

- **界面与后台。** 打包后、安装后，均在独立 WKWebView 完成 50 组常规操作及 12 组新工具检查。用真实鼠标事件覆盖拖动，另测键盘和 F1。48 帧 320×180 检查器结果带有可解码音轨。App Server 用本机脚本响应串联 11 次高级动作，断开、恢复和连续回合不产生可见工作台聊天。未让真实付费模型自主制作新片。
- **音画证据。** 本机中文系统语音和 Whisper 分别验证了声音比画面早半秒、晚半秒的访谈片段。重复恢复相同原句时未复制内容。分段混音曾在结尾出现不稳定，改用确定的总线处理，复测相同输入字节一致。WebKit 的 Web Audio 采样回调对分段源返回全零，另按实际追加的媒体指纹、起点和解码样本做验证。没有录制系统音频，不据此宣称听感或蓝牙延迟合格。
- **性能。** [完整记录和样例](../../../apps/studio/EDITING-AUDIT.md)列出写入片尾、文件复用、预览准备、定位、跨段、空缓存、真实动效和未达标轮次。定位延迟曾超过 300 毫秒，缩短交互预览的关键帧间隔。首次竖版集成实验发现淡出逐像素计算、动态底纹串行生成过慢。改为查表、并行无损底纹和文字分离，保持逐帧比对。评估过不同并发数量和字体传输方式。更高的并发数和更换字体传输路径未能稳定加速，保留了原有字体通道。
- **交付与回退。** 质量版构建通过本机签名校验，272 个运行文件与源码逐字节相同。两次安装都先确认质量版没有运行中的制作和手工导出。第一次关闭前核对窗口状态，第二次关闭前核对上次启动后未接收用户输入。备份数据库并通过完整性快检，保留旧应用。原子交换后重启，仅升级质量验证版。5 个工程、6 条任务的内容指纹在安装前后保持一致。回退前另行保留新增工作，关闭质量版，恢复配对的旧版应用和数据库。不要用旧应用覆盖新工程。

### 安装版压力测试与复测

首次安装的压力测试失败。2026-12-13T08:20:18+08:00 记录的命令为 `VIDEO_STUDIO_PROBE_CLOCK=1 node scripts/verify-continuous-playback.mjs 1080 10 auto editor`。a98160b 安装后 10 轮有 7 轮通过。第 2 轮位置更新 108 毫秒，第 7、8 轮定位 P95 分别为 114、105 毫秒。起播 368–387 毫秒，90 个跨段最长 61 毫秒。无解码掉帧，命令退出 2。

主线程采样中看到 WebKit 初次更新播放目标时同步加载 AVKit。用两个不同链接方式的测试程序交替各测 8 个窗口。提前加载组定位期间出现长主线程间隔的窗口由 5 个降到 0 个，首批定位 P95 从 85 毫秒降到 67 毫秒。把加载提前到主程序和测试窗口启动时，无需申请权限，没有在跳转前加等待。安装后核对程序的框架依赖，保持原阈值再做 10 轮。10 轮全部通过，仍记录了最慢的单次定位 179 毫秒。

两套 v8 监看各在已准备和空缓存条件下测试。已准备两例均通过。首次空缓存两例位置刷新超时，命令退出 2。保留代码与阈值，先确定再做三组，然后执行了全部 6 轮。两种样式的每一轮都播完 60 秒，含首轮在内为 6/8 达标。详见[各轮数据与对照实验](../../../apps/studio/EDITING-AUDIT.md)。偶发刷新超时仍是限制。

### 人工审阅与验收

后续由另一位成员在独立检出复测，核对权限、版本、素材与音频指纹、打包与回退。再用长时 4K、多音轨和实拍做创作者盲评。共享分支合并、正式发布与创作者验收另行记录。
