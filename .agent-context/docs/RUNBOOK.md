# 接手与自检

以下命令从视频仓库根目录运行。先确认 `git rev-parse --show-toplevel`、`git status --short --branch` 和 `git log -1 --oneline`。开发目标为 `codex/standalone-mac-studio`。如果显示的是企渡官网的分支，请回到独立视频仓库。

## 取得分支并分开工作

首次加入时，按[仓库首页](../../README.md)克隆 GitHub 开发分支，在个人分支运行快测。

已有 `PRAXEND/chapter0` 检出的成员可从远端最新提交另建工作目录，包括当初只克隆了插件分支的情况。在原检出运行以下命令，将 `my-studio-task` 换成任务名。

```sh
git fetch origin refs/heads/codex/standalone-mac-studio:refs/remotes/origin/codex/standalone-mac-studio
GIT_LFS_SKIP_SMUDGE=1 git worktree add --no-track -b codex/my-studio-task ../studio-my-task origin/codex/standalone-mac-studio
cd ../studio-my-task
(cd apps/studio && node --run test:quick)
```

完成修改和验证后，有仓库写权限的成员在自己的任务分支执行 `git push -u origin HEAD`。在 GitHub 新建 PR，base 选择 `PRAXEND/chapter0` 的 `codex/standalone-mac-studio`，compare 选择个人任务分支。外部贡献者可以把个人分支推到自己的 fork，再向同一个 base 提 PR。审核者可在 PR 的 Checks 中查看协作资料检查和工作台快测。

## 十分钟内完成第一次检查

需要 Node 24 和完整的 Python 3.11+ 标准库。从项目根运行以下命令，快测使用临时工程，覆盖工程版本、锁、控件和时间线。无需 npm 安装依赖、下载风格媒体或连接模型账号。

```sh
node --version
python3 -c 'import sys,json,subprocess,unittest; assert sys.version_info >= (3,11)'
(cd apps/studio && node --run test:quick)
python3 -m unittest discover -s .agent-context/tests -p 'test_context*.py' -v
base=$(python3 -c 'import json; print(json.load(open(".agent-context/manifest.json"))["base"])')
python3 .agent-context/tools/check_context.py --config .agent-context/config.json --base "$base" --task T-001-bootstrap
```

若 Python 自检提示标准库模块缺失，可将下面及后续的 python3 换成自检通过的 python3.11 或 python3.12，再运行同一组命令。

上述基准用于复验初始化。开发新任务时以实际目标分支的分叉点运行，例如 `git merge-base HEAD origin/codex/standalone-mac-studio`，再传入自己的任务 ID。看到 HUMAN_REVIEW 时到任务记录核对同伴确认。

## 在隔离资料库打开源码界面

```sh
studio_data=$(mktemp -d)
STUDIO_DATA_ROOT="$studio_data" node apps/studio/src/server.mjs
```

打开终端打印的一次性本机 URL，查看「新建工程」或「使用帮助」。Ctrl+C 结束本次服务。首次访问后复用已认证窗口。重新启服务可取得新入口。工程库占用时，先确认使用该库的服务，再为自己的任务换用独立目录。

## 公开网页与原片下载超时

先看工程的素材范围。T-006 的三个新建入口均默认自动采集，无需用户再开放浏览器或逐条同意。若项目明确选「仅使用工程已有素材」，外部采集会停止。用户保留此选择时只检查现有工程库。联网状态下可在素材页搜索或贴入同一公开页面，检查是否出现实际时长和分辨率。工作台优先使用启动环境中的 `https_proxy` 或 `HTTPS_PROXY`（HTTP 或 HTTPS 地址），并遵守 `no_proxy` / `NO_PROXY`。没有显式环境代理时，Mac 安装版按用户当前的系统代理设置连接。系统指定直连的地址将直接访问。安装版已包含原生网络工具，源码模式使用 Xcode Command Line Tools。更新运行中的应用后重新打开，让服务加载新版本。[实机导入与验证范围](tasks/T-003-github-media.md)

## 实体媒体、实机测试与构建

- 完整风格验证使用 Git LFS 从 GitHub 获取 42 个实体音视频（约 473 MB）。在目标检出安装 Git LFS 后运行以下命令，验证脚本会对照当前版本逐项校验 SHA-256。
- Git LFS 的 checkout 不会覆盖本地已修改文件。应在干净的个人工作目录运行。发行构建还支持 `STUDIO_PACK_CHECKOUT`，其值是包含 user-packs 的已物化资源根目录。[打包实现](../../apps/studio/scripts/bundle-styles.mjs)

```sh
git lfs install --local
git lfs pull --include='user-packs/henry-video-styles/media/**' --exclude='' origin
python3 user-packs/henry-video-styles/verify.py
```

| 修改范围 | 从哪里验证 |
|---|---|
| 创建、手工编辑、页面状态 | 先跑快测。Apple Silicon 上用 `node apps/studio/scripts/verify-control-states.mjs` 操作真实 WKWebView 和临时 SQLite，`node apps/studio/scripts/test-webview.mjs /tmp/studio-smoke.png` 覆盖帮助、时间线和动效。原生路径需要 Xcode Command Line Tools 和就绪的媒体环境。 |
| 剪切、蒙版、变速、声音、风格资源 | 校验实体风格包，按 [MEDIA](../../apps/studio/MEDIA.md) 运行定向测试与真实小片。全量命令为 `(cd apps/studio && node --run test)`。源树须物化测试直接引用的资源，原生渲染须有 FFmpeg 等依赖。离线 Codex 进程测试用 `VIDEO_STUDIO_TEST_CODEX` 指向可执行文件，另核对结果里的跳过数。 |
| 原生启动、发行和安装 | 按 [Mac 工作台构建说明](../../apps/studio/README.md)准备 Rust、命令行工具与媒体。使用 `STUDIO_BUILD_CHANNEL=quality` 和独立 `STUDIO_DIST` 构建，核对质量通道标识、签名和包内资源。打包、安装、对外发布与真实用户验收分别登记。 |

参考帧、转录和第三方服务的授权随工程保存。快测和本机帮助操作无需启动制作。排查风格、导出或渲染问题时，记录工程修订、帧号、素材指纹、命令与结果，个人账号、临时入口和原始媒体留在本机。

## 剪辑台、试调和倒放（T-006 开发分支）

沿用上文实体媒体准备方式，在 `apps/studio` 下运行。原生界面检查按顺序执行，防止多个回归窗口争用鼠标焦点。

```sh
node --test test/adjustments.test.mjs
node scripts/verify-control-states.mjs
node scripts/test-webview.mjs
```

1. 选有声录像，暂停在镜头内，调亮度后应看到待保存帧。切回原帧、换选区、版本更新后旧响应不得覆盖新画面。正式保存再回放。仅试调时工程修订不变，本机草稿缓存可能新增 JPEG。
2. 连续拖播放头并立即换工程。若卡住，核实本机媒体组件和授权目录，查媒体子进程是否仍在运行。macOS 拒绝进程组信号时，`media-runtime.mjs` 回退为终止对应子进程。无需开放额外系统权限。
3. 要一起移动字幕和声音，设 I、O 后使用「全轨区间」或选择「插入并后移全轨」。遇到锁或完整动效，先调整剪点。对照前后片段的源时间，并用一次撤销检查恢复。仅预览入出点不会裁切导出。
4. 倒放会生成新媒体。长片、变速或原片帧率不同会需要额外临时空间，先用短段验证。若提示版本冲突，重新读取工程与当前素材托盘。旧原片和已入库的新素材均不应手动删除。长时间编码和实际内存占用需按目标设备另测。

## T-006 工具、素材与导出复现

在 `apps/studio` 下执行。设置 `VIDEO_STUDIO_RESOURCE_DIR` 为已构建质量应用的 `Contents/Resources` 绝对路径，媒体组件和工具需与该版本一致。App Server 用临时目录、合成身份和环回模型响应。它不连接使用者的账号。第一组不要求访问素材网站。

```sh
export VIDEO_STUDIO_FFMPEG_DIR="$VIDEO_STUDIO_RESOURCE_DIR/bin"
export VIDEO_STUDIO_TEST_CODEX="$VIDEO_STUDIO_RESOURCE_DIR/codex-runtime/$(cat "$VIDEO_STUDIO_RESOURCE_DIR/codex-executable.txt")"
test -x "$VIDEO_STUDIO_TEST_CODEX"
node --test test/studio-actions.test.mjs test/director.test.mjs test/exports.test.mjs
node --test test/web-media.test.mjs test/sources.test.mjs test/codex-transport.test.mjs
node --test test/codex-sidebar-integration.test.mjs
node --test --test-concurrency=3 test/*.test.mjs
```

**实际联网复现。** 下列开发测试会真实下载公开媒体到临时工程，测试结束自动清理。此环境变量只控制是否执行联网测试。产品默认采集不依赖它。观察两个页面分别返回的候选数，以及每个文件的编解码器、尺寸、时长和指纹前缀。第三方站点更新或网络限制会影响结果，不能把零候选或超时计为通过。

```sh
VIDEO_STUDIO_TEST_PUBLIC_MEDIA=1 node --test --test-name-pattern='live public pages' test/codex-sidebar-integration.test.mjs
```

- **有来源、无视频。** 先区分网页有文字、页面内有媒体链接、文件真实可解码三步。普通 HTML、相对链接、开放图谱、JSON-LD 和部分嵌入可直接提取。纯脚本页面、限流、需登录或加密内容应切换来源。检查网络路由后再试公开页面或直链。保留来源、使用说明和署名，不把临时签名或原始网络日志复制到交接记录。
- **工具未出现。** 核对使用的是同一构建的 Codex 和 Node，创作回合先查询 `studio_capabilities`。用 `studio_context` 检查工程版本、选区、轨道、分享与素材范围。终审没有创作工具。`studio_action` 的 `paramsJson` 传 JSON 对象字符串，先计划或试调，再按相同版本提交。409 或锁冲突后应重读。不要强制覆盖用户刚做的改动。[调用示例](../../apps/studio/CODEX-TOOLS.md)
- **预览与成片不同。** 比较相同修订、帧率和帧号，切换原片精度、检查代理与原件指纹。原片离线先重连同一文件。检查轨道、编组、上层遮挡与调节层。J 倒放只用于找画面，响度读数不能替代正常速度试听。失焦应停止本机麦克风。自动化录音回归使用合成输入。
- **导出与恢复。** 逐项检查快照修订、范围和交付格式，在本工程队列取消或重试。独立导出不影响自动终审结论。OTIO 会携带引用的完整原片。给其他人继续编辑前优先选便携工程，检验重新打开后需重新授权分享且不含私人音色登记。回退前保留工程与资料库副本，退出空闲的质量应用后再恢复匹配版本。
