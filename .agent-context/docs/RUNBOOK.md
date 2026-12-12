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

## GitHub 素材下载超时

先在工程的素材库搜索并导入同一条视频，检查是否出现实际时长和分辨率。工作台优先使用启动环境中的 `https_proxy` 或 `HTTPS_PROXY`（HTTP 或 HTTPS 地址），并遵守 `no_proxy` / `NO_PROXY`。没有显式环境代理时，Mac 安装版按用户当前的系统代理设置连接。系统指定直连的地址将直接访问。安装版已包含原生网络工具，源码模式使用 Xcode Command Line Tools。更新运行中的应用后重新打开，让服务加载新版本。[实机导入与验证范围](tasks/T-003-github-media.md)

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
