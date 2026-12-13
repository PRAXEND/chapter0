# 本地媒体运行时

在 Apple Silicon Mac 上，从本目录运行准备命令。安装器通过 HTTPS 下载软件和模型，写入 `~/Library/Caches/Video Studio/standalone-media`。独立桌面包可将 `whisper-cli`、`ffmpeg` 和 `ffprobe` 随 `resources/bin` 一起分发，并设置 `VIDEO_STUDIO_RESOURCE_DIR`。源码安装在缺少转录程序时使用 Apple Command Line Tools 编译 whisper.cpp。

```sh
node scripts/prepare-media.mjs render
node scripts/prepare-media.mjs speech
node scripts/prepare-media.mjs clone
node --test test/media.test.mjs
```

- `render` 准备 MLT 和带 libass 的 FFmpeg。官方 Shotcut 26.11.15 签名磁盘映像提供命令行 `melt`。FFmpeg 9.1 的两个下载包固定 SHA-256。现有适用的二进制可直接复用。[Shotcut](https://github.com/mltframework/shotcut/releases/tag/v26.11.15) · [FFmpeg 构建](https://ffmpeg.martin-riedl.de/)
- `speech` 使用 whisper.cpp 1.9.5 和多语言 base 权重。输入在本机转换为单声道 16 kHz，输出片段以实际录音秒数计时。[whisper.cpp](https://github.com/ggml-org/whisper.cpp/tree/v1.9.5) · [权重版本](https://huggingface.co/ggerganov/whisper.cpp/tree/5359861c739e955e79d9a303bcbc70fb988958b1)
- `clone` 在独立 Python 环境中安装 MLX，校验 4 位权重和语音编码器。生成阶段使用离线模式。应用需提供已登记的授权语音、参考原文和新的配音稿。产物记录原录音哈希、模型标识和实际时长。[Qwen3-TTS](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-Base) · [固定的 MLX 转换](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-0.6B-Base-4bit/tree/0d6bb6fe33f92d47a507e23b9148940e8366ab5b)

`VIDEO_STUDIO_MEDIA_HOME` 可指定缓存目录。`VIDEO_STUDIO_FFMPEG`、`VIDEO_STUDIO_FFPROBE`、`VIDEO_STUDIO_MELT`、`VIDEO_STUDIO_WHISPER_CLI`、`VIDEO_STUDIO_WHISPER_MODEL`、`VIDEO_STUDIO_MLX_PYTHON` 和 `VIDEO_STUDIO_QWEN_MODEL` 可指向其他本机安装。`VIDEO_STUDIO_RENDER_ENGINE=ffmpeg` 选择 FFmpeg 拼接同一组已剪片段，可用于复核后备引擎。

`renderProject(project, {directory, output, window: {fromFrame, toFrame}})` 可导出工程中的任意非空帧区间，包含起始帧，截止帧不计入片段。导出的 MP4 和 SRT 都从零计时。转场和花字使用工程原时钟，音乐混音保留片段开头之前的压低状态。需要保存风格修改前后样片时，可对两个工程快照分别传入各自的区间。

## 可复现的成片检查

`scripts/media-proof.mjs` 使用 Blender Foundation 的《Big Buck Bunny》原片、macOS 合成的中文参考录音、Qwen 本地克隆及工作台自主生成的配乐。脚本读取原片，提取六个片段，并保存可编辑时间线、配音、MP4、SRT、封面与实测记录。原作署名写入时间线和工程元数据。[原片下载](https://download.blender.org/peach/bigbuckbunny_movies/) · [原作署名和许可](https://peach.blender.org/about/)

```sh
node scripts/media-proof.mjs "$HOME/Movies/Video Studio/本地样片-森林的节奏" "/path/to/big_buck_bunny_1080p_h264.mov"
```

2026-11-22 用 M1、8 GB 统一内存实测首轮生成 1920×1080、30 fps、2700 帧的 H.264/AAC 成片。六段中文克隆耗时各 14–30 秒，MLX 报告的峰值为 5.77 GiB。独立进程运行的完整渲染耗时 68.61 秒，含克隆、转录和渲染的本次总耗时为 203.38 秒。成片完整解码通过，实际预览帧可见中文标题和字幕。内存数字为 MLX 分配峰值；个人音色偏好、听感与盲评由人工记录。

## 长访谈与横竖混剪

以下命令对研究库的公开 NASA 原片做只读校验，在指定输出目录中建立独立 SQLite 资料库。首次运行请选择空目录。相同目录可继续已有检查。访谈使用当前 Codex 账号和官方 App Server，仅分享已授权的公开转录文本。横竖混剪使用本地导演、普通话系统配音与本地曲库。

```sh
node scripts/field-trials.mjs "$HOME/Movies/Video Studio/盲评工作台/research-sources" "$HOME/Library/Caches/VideoStudioBuild/field-trials"
```

2026-11-22 在 8 GB M1 上，whisper.cpp 从空工程缓存用 42.24 秒转录 Jeanette Epps 的 19 分 25.67 秒访谈，得到 204 段。Codex 用 41.87 秒选出 10 段洞穴训练原声，初剪为 52.72 秒、1318 帧。删除其中 104 帧后，成片独立转录中原句的连续三个词组合匹配率从 100% 降至 0%。点击恢复两次，时间线只增加一次。恢复版与初剪版 MP4 的 SHA-256 一致，29 个有效音频检查窗口全部匹配原片。[NASA 访谈](https://images.nasa.gov/details/iss061m2627771232_Live_Interviews_Jeanette_Epps_191004)

横版（1280×720）与竖版（720×1280）均含三段中文旁白、字幕、音乐及有关键帧的标题，每版 25 fps、332 帧。源镜头包括 NASA 的履带运输、夜间发射、海上溅落，以及由发射母片生成的 9:16 短片。横版另外验证了保留竖镜头后切回发射母片同一时刻，以保留底部亮光。竖版验证了把海面镜头调整为满屏。两种画幅的初剪和修改版均完整解码、可重新导入继续编辑。输入素材是 320×180 的研究代理文件，样片用于检查时序、声音和构图。

输出目录下的 `interview.json`、`横版.json`、`竖版.json` 保存时长、素材来源、原句恢复及修改前后的证据。各版本另存 MP4、SRT、可携带工程和 `review.json`。完整的源时码转录保存在 `interview-transcript.json`。

## 公开实拍素材

新工程的三种制作入口默认使用 `sourceScope=search`。Codex 可以主动检索公开网页，给 `studio_find` 提交关键词、公开原片页或媒体直链。可一次指定最多四个网址，再以候选编号调用 `studio_import`，不依赖用户逐条确认、Chrome、浏览器账号或完全访问会话。素材页也可手工搜索、试听和选择。切换到 `project` 会限制检索、阻止在途结果写入，并让有联网能力的创作回合暂停。恢复后以当前范围工作。独立终审不启用公开搜索。

`searchSources(query,{kind,urls})` 接受 `video`、`image`、`audio` 或 `any`。混合检索先给独立录像，同时保留可用于特写的照片。NASA 视频从官方媒体清单读取，Commons 视频调用 videoinfo，Openverse 提供图片和声音，视频可联查 Internet Archive，有可用的本地提取器时还可检索公开视频。机器人 GitHub 目录仍是补充来源之一。文件导入后按实际媒体流复核类型，项目保存出处页、许可、署名和实际下载版本。目录描述仍需通过原片观察确认。[NASA API](https://api.nasa.gov/) · [Commons 视频清单](https://www.mediawiki.org/wiki/Extension:TimedMediaHandler/API) · [Openverse](https://openverse.org/about)

- 网页读取器识别 HTML 媒体和相对路径、[Open Graph](https://ogp.me/)、[VideoObject](https://schema.org/VideoObject) 与常见公开嵌入。不能直接读取登录墙、加密播放、纯前端脚本生成的所有媒体。可访问不等于取得转载许可，未能确认时随素材注明「使用范围待核」。绝不把一次自动采集登记为用户已授权。
- 对直接下载的公开 HTTPS 来源按主机匹配 `NO_PROXY`，其次使用用户自己的 `HTTPS_PROXY` 或 macOS 系统代理。工作台内没有固定地址、节点或账号。逐跳校验外部地址与跳转。站点限制、解析、签名过期、代理线路或限速仍可能使某个候选失效。继续寻找同事件的其他原片。
- 来源字段保留公开定位编号和署名。临时签名只用于本机获取。事实与镜头分别记录，`sourceId` 区分同一路径下的不同文章。交付文件丢弃私有查询参数，已失去定位信息的页面保留核实摘录，重开不会用站点首页覆盖原文。
- 在 Mac 上通过实际 App Server 与本机响应模拟器验证默认范围。空脚本工程从[宇树 G1](https://www.unitree.com/g1)和 [Figure](https://www.figure.ai/) 分别取得 5 和 6 个候选，下载、复核两条 1920×1080 H.264，时长 27.840 秒和 12.971 秒。需要切片的长录像不计入整段直取数，两站各有 5 个整段候选。候选和网页随时会变化。[复现命令](../../.agent-context/docs/RUNBOOK.md#t-006-工具素材与导出复现)此检查不证明自动选镜质量或素材商用许可。

若已有出版社或档案馆页面和媒体直链，可在工程的 `settings.sourceUrls` 提供 `{url,downloadUrl,kind,title,credit,license,licenseUrl,statement}`。其中 `url` 为出处页。视频可读取 MP4、MOV、WebM、OGV 和 MPEG，单个可下载版本上限 256 MiB。服务报告限流时应用保留 HTTP 状态及重试时间。

2026-11-23 的在线复核使用公开资料和独立缓存。检索 “Apollo 11 bootprint” 后，工作台导入 NASA 的 116.67 秒 KSC 影像。73–79 秒能看到宇航员从梯架边向右移动，52–56 秒使用了靴印照片。另一段专门记录靴印实验的官方 16 毫米影片为 81,633,284 字节；直接导入后在 12–28 秒可见人员在旗帜右侧站定、改变姿势、移动。细部靴纹可用同期静照，形成机制须回查科学出处。另一题 “Artemis Orion splash down” 导入了 122.10 秒、1280×674 的原片，80–96 秒可见伞组移动并开始塌落。[KSC 回顾片](https://images.nasa.gov/details/ksc_080504_apollo) · [Apollo 实验与使用许可](https://www.nasa.gov/wp-content/uploads/static/history/alsj/a11/video11.html) · [Orion 溅落原片](https://images.nasa.gov/details/KSC-20221211-MH-AMD01-0001-Artemis_1_Orion_Splash_Down-3312491)

工作台也可从发行者维护的影片目录发现馆藏。来源配置在 `src/publisher-catalogs.mjs`，登记公开总目录、适用主题、馆藏链接的识别方式、媒体专属授权文字和署名。默认联查 NASA 官网页面指向的 Apollo Lunar Surface Journal。总索引实时列出六次登月任务；指定任务时只查询对应集合。按紧邻链接的单条说明匹配搜索词，整页标题不能单独命中。版权例外、多种影片共用一个难以归属的说明、缺专属许可、没有可导入媒体的条目都跳过。目录当前支持“影片链接段落后跟 blockquote”和“figure 内附 figcaption 与影片链接”两种布局。最多读八个集合，每页 3 MiB，进程内缓存一小时。搜索候选只具备目录证据，导演仍需对原片取帧并关联实际可见的时间。存在节目页和具体片段锚点时保留两者。[NASA 对期刊来源的说明](https://www.nasa.gov/history/alsj-and-afj/) · [发行者总索引](https://apollojournals.org/alsj/alsj-video.html)

2026-11-23 从独立空库实测正式 `searchSources` 和 `importSource`。检索 `Apollo 11 bootprint experiment` 返回 2 条，首条为馆藏的靴印实验，实下 MPEG 81,633,284 字节、640×480、152.085 秒，SHA-256 为 `e064dde2d5283fda9c268072f2827ebbe90d8bb0f208c1c8bcfe1bd0986be531`。许可页声明视频公有领域，登记 NASA / Apollo Lunar Surface Journal / Ken Glover。12–28 秒远景可见人员活动；月壤细部仍应查验同期近照和科学出处。检索 `Apollo 15 hammer feather gravity` 返回 3 条，首条指向另一任务的 320×240 现场片，实下 MOV 783,232 字节、50.733 秒，SHA-256 为 `fd94c945f6040dd542ab346d6cc0088824ae4e0eb2e5fb3ae18a9082ef488e75`，登记 NASA / Apollo Lunar Surface Journal / Peter Dayton。[Apollo 11 条目原始时间码](https://apollojournals.org/alsj/a11/a11.mobility.html#1102525) · [Apollo 11 视频许可](https://apollojournals.org/alsj/a11/video11.html) · [Apollo 15 条目原始时间码](https://apollojournals.org/alsj/a15/a15.clsout3.html#1672206) · [Apollo 15 视频许可](https://apollojournals.org/alsj/a15/video15.html)

## 本地预置普通话试听

在工作台明确选择准备“预置音色”，或执行 `node apps/studio/scripts/prepare-media.mjs preset`。Qwen3-TTS CustomVoice 与克隆共用 Apple Silicon 的 MLX 运行时，预置模型单独准备并核对 12 个文件的 SHA-256，包括语言模型和音频编码器。全新下载约 1.69 GB，已有同版模型或克隆编码器时优先复用已验证的文件。语音在本机生成，预置流程只向进程提供文字、语言和 `dylan`；生成记录包括模型发行版本、权重指纹、输出时长与 WAV 指纹。Dylan 是模型提供的北京青年男声。[模型与许可](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice) · [实际使用的 MLX 权重](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-4bit/tree/08c72cad5e2fd0f41730c8bd1f28149585e46361)

`VIDEO_STUDIO_QWEN_PRESET_MODEL` 可以指定完整的相同版本模型目录；工作台在准备或试音时校验。若已有离线副本，准备时可设置 `VIDEO_STUDIO_QWEN_PRESET_SOURCE`，通过校验的文件将复制到自己的模型缓存。普通应用启动、读取能力和试音不会下载预置权重。

2026-11-23 在 8 GB M1 上用显式准备操作复制既有模型，禁用外部网络代理后再次准备，返回预置音色可用。通过正式 HTTP 的新建脚本工程、音色试听和工程素材下载接口输入“这是一段全新的科普解说。先看画面，再听声音。”实际得到 24 kHz 单声道、5.55 秒、266,444 字节的 WAV，SHA-256 为 `09a9d55465fe6e08a253df6680de22b82228fb2f5b40b0193f7d676019b136d4`。下载字节与工程素材指纹相同，来源登记了预置标识、模型版本及权重指纹。本机无提示 whisper 转写与这条原稿逐字一致。

## 本机 JSX 动效

科普包内的六份 JSX 在发行前编译为受信组件。安装包随附 `Resources/bin/motion-webkit`。工程只保存组件 ID、可编辑的参数、相对片段的出场帧和画布位置。组件使用系统 WebKit 栅格化为透明图层，再经工作台现有的 FFmpeg 合成，字幕位于动效之上。预览选区沿用原片的工程帧。六件原版 JSX 使用的 Noto Sans SC 随 Mac 应用分发，覆盖 100–900 字重。用户显式选择的其他字体需存在于本机。

从源码运行时，第一次渲染使用系统 Command Line Tools 编译随仓 Swift 文件。发行包直接使用内置程序。按工程隔离的动效帧默认存放在媒体缓存的 `motion-frames-v1` 子目录，也可用 `VIDEO_STUDIO_MOTION_CACHE` 指定位置。组件、原生渲染代码或系统版本变化时，工作台使用新指纹重建。单个项目的缓存可在关闭渲染后清理，再次渲染会自动生成。

技术科普 v8 的六个 JSX 与热点 v8 的七个 JSX 按目录、归档资产编号与指纹识别。热点原件请求新青年体；系统未装该字族时，内容进程使用内置的 Noto Sans SC。桌面投影归档中的小数曾被替换为匿名编号，编译器从同版归档四个角点恢复透视矩阵。震屏、甩镜、纹理溶解在本地基于源画面执行，编辑器原有专有着色器没有独立版本记录，视觉效果属于参数化本地实现。

两个版本选用正式本机 Dylan，QA 核对生成音频、预置名、模型版本、权重指纹、成片采样与实际变速。热点原配乐按同一归档的器乐生成记录（Mureka 9）与 SHA-256 核对。原音效使用随用户风格包一起归档的作品，以包的文件指纹及来源记录为依据；第三方素材的独立再分发权沿用原来源。两套原曲的使用记录分别见[风格包](../../user-packs/henry-video-styles/README.md)、[生成音乐使用条款](https://chatcut.io/docs/usage-policy)。

编辑器按工程帧将音效原件的冲击点对齐组件出场或画面动作，保留被裁掉的片头源偏移。来源角标默认静音。同一底片与花字的共同动作只触发一次，同一音效文件在工程内按 SHA-256 去重。移动图层或落点时修改发生在同一 SQLite 版本事务中。独立移动音效即解除关联，单独删除的音效会记录在图层上。

修改风格包原版 JSX 时，先检查组件所需的元素与样式。在有 TypeScript 的开发机上运行 `node scripts/compile-motion-jsx.mjs /绝对路径/typescript`，连同源码一起提交生成模块。发行构建逐一比对原文件指纹。运行 `node --test test/motion-render.test.mjs` 可复验原六个科普组件的透明输出、出场时间、逐像素定位、字幕层级、取消恢复和窗口对位。指定 `VIDEO_STUDIO_MOTION_TEST_OUTPUT` 可保留 MP4 和测量记录。运行 `node --test test/henry-v8-assets.test.mjs` 可在不生成视频的条件下复验双风格、声音选项、绑定和三种热点画面效果。


Noto Sans SC 使用 Google Fonts 固定发行的原始可变 TTF，文件 17,772,300 字节，SHA-256 为 `a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da`。发行包将完整 SIL Open Font License 1.1 存入 `Resources/licenses/Noto-Sans-SC-OFL.txt`。工作台在本机核对字节，将字体装入绘制页面的 WebKit 内容进程，等待字重范围就绪后才渲染。字体指纹参与缓存，升级应用后会重绘旧字形。复验命令同时检查中文实际栅格、字重和导出的文字像素。[Google Fonts 固定字体版本](https://github.com/google/fonts/tree/a85815a42757630ce188fdad368c2dfc444d4773/ofl/notosanssc) · [原版许可](https://github.com/google/fonts/blob/a85815a42757630ce188fdad368c2dfc444d4773/ofl/notosanssc/OFL.txt)

## 时间线监视器

工程以原片第一帧画面为源秒零点。`sourceTimestamp` 只在读取文件时加上先开始的声音时长。候选对比、单帧、运动扫描、定格、原句试听、精剪与独立复核都保留相同的原片时刻。新转录从音频样本时钟转回画面时钟，只保留与画面重叠的语句。已有转录和时间线不会自动重写。

监视器使用工程整数帧作为播放头。工作台先匹配冻结工程的画幅、有效轨道、源文件指纹、字幕显示方式与竖版标题，再核对已导出 MP4 的实际尺寸、帧数、时长和文件指纹。新版本只改锁定或导入未上轨素材时可复用原成片。修订后旧预览地址返回 HTTP 409。

没有相符的成片时，暂停或拖动复用已缓存区间，或在本机通过同一套取景、叠化、ASS、JSX 和竖版合成渲染所选的单张 JPEG。连续拖动时分别记录指针目标与当前可见帧，只执行一个解码并保留最新待定位帧。两套画面缓冲在新帧就绪后交换，换版本立即清空。连续播放使用最长六秒的本地窗口。支持 MediaSource 的 WebKit 通过同一媒体元素拼接音画分片，避免逐段重启时钟。前方只准备有限区间，清除已经播放过的旧缓冲。暂停时在备用解码器准备第一个分片。遇到格式不兼容或网络中断，回到双播放器预载。接近冷缓存分段末尾时，直接从当前帧创建播放段。机器负载或第一次绘制复杂 JSX 可能带来等待，已有匹配导出时可在同一媒体文件内定位。

两个 v8 竖版风格只在片尾实际变暗的帧上计算全幅平滑淡出。跨过淡出起点或黑场的窗口沿用整片的绝对帧。运行 `node --test apps/studio/test/portrait-fade-window.test.mjs` 可逐帧对比现行输出与原版滤镜，覆盖完整竖片、边界两侧和仅有一两帧的工程。1080×1920、30 fps 的 68.33 秒机器人实片在空缓存下合成第 1080–1259 帧，优化前后两份有声 MP4 的整文件 SHA-256 相同。

监看可设自动、原始、半分辨率、四分之一分辨率或本地代理。代理用于预览，正式导出仍核对原件。播放时 WebKit 合并定位事件或丢弃首次定位，播放器会检查当前缓冲的实际就绪状态和时间，有限重试。拖到另一个位置、换版本或关闭预览会作废旧请求。

自动模式将预览长边限制在 1280。对时长不超过一小时、长边至少 2560、恒定帧率且符合取段要求的原片，工作台可在后台生成长边 960 的本机代理。帧率不匹配、变速、校验失败或代理未准备好时读原片。移除代理会制止本次服务继续自动重建。拖动优先返回轻量帧，松手后恢复所选精度。声音、母版和独立验收使用原件。

- [窗口标识](src/playback-identity.mjs)按区间、有效图层、渲染器版本、源指纹、过渡、混音和淡出时钟区分缓存。音频额外考虑前三秒与后一秒。新修订可以复用相同的内容，但播放器必须持有新版本的文件凭据。播放文件与分片记录独立校验值，文件变化或重启后再核对。损坏时重新生成。画面和 48 kHz 混音分开复用，旧画面文件中的声音不会混回。独立复检与交互缓存分开。
- [图像加速](src/metal-preview.mjs)只接受支持的 SDR 录像、变换和特效。AVAssetReader 配合 Metal 和 VideoToolbox 生成常用预览，其他画面走 FFmpeg，合适的高分辨率素材可使用硬解。时间线合成仍需准备，有些复杂效果需要后台渲染。交互 H.264 编码限制关键帧间隔，让定位最多回溯约四分之一秒。`VIDEO_STUDIO_DISABLE_VT=1` 可用于排查 FFmpeg 硬件解码，`VIDEO_STUDIO_DISABLE_METAL=1` 可停用原生合成。正式导出走独立画质设置。
- 23.976、29.97、59.94 使用对应的 1001 分母有理数。编辑保持整数帧，输出按边界计算音频样本位置。支持 29.97、59.94 的丢帧时间码。ProRes 422 母版用 10 位无损中间片并避开 8 位拼接。现有 8 位素材和 JSX 栅格化贴图仍有各自的精度限制。未提供端到端 HDR 色彩管理。
- 四路混音按人声、音乐、环境声和音效处理。在选区或播放头开始的实时推子监听最长 24 秒。音量、声像、独听可边听边调，自动避让沿用准备时的语音分析。B 是调整后的完整处理，可选全片。标记保存对应版本、时间和试听指纹。技术测量与用户听感分开。提示语或测量结果不替代主观试听。

服务入口 `GET /api/projects/:id/playback?revision=N&frame=F&mode=still|play|reverse|append|cached` 返回 `source, fromFrame, toFrame, frame, fps, length, url, revision`。`cached` 只查询已准备的片段，未命中时返回空，不启动渲染。客户端按半开区间解释端点。`createTimelinePlayer({project,jobs,video,onFrame,onState,frame})` 返回 `seek(frame,{scrub})`、`step(delta)`、`play()`、`pause()`、`toggle()`、`setProject()`、`destroy()`。页面退出、换工程或替换视频节点时调用 `destroy()`，取消当前请求并停止两个媒体元素。

在 `apps/studio` 下运行 `node --test test/timeline-playback.test.mjs test/preview-cache.test.mjs test/master-depth.test.mjs test/proxies.test.mjs` 验证版本、指纹、跳帧、取消及跨段时钟。Mac 上可运行 `node scripts/verify-timeline-player.mjs /本机/工程/project.vstudio.json /本机/已有成片.mp4`，在独立临时资料库复核真实 WKWebView 的本机点击、连续播放及按帧回查。提供同一工程的 12 秒以上素材与成片。稀疏开发检出若使用外置风格参考，可通过 `VIDEO_STUDIO_BUILTIN_PACKS` 指向安装包中的 `Resources/user-packs`。命令只读取原件，并在临时目录生成播放代理。

### 竖版 v8 合成

动态底纹、标题和标准字幕仍使用同一份 `portrait.ass` 与工程时钟。[底纹预处理](src/portrait-paper.mjs)在同一次渲染内部给不同帧区间分配最多三个单线程编码进程，按绝对帧号生成无损底纹。短预览可以同时准备 JSX 和原片。纯底纹在工程预览缓存中按尺寸、时钟、绘制指令和渲染器版本索引，校验文件指纹后才复用。标题和字幕留在独立的合成步骤中。改文案后，无需重新绘制相同底纹。临时文件在本次渲染结束或取消后清理。尾部按帧预计算平滑淡出权重，使用 YUV 对应位深的黑电平。

不超过 1080×1920 总像素、最多 3600 帧的普通 8 位输出和播放窗口可使用并行底纹。静帧、10 位母版、较长或更大的任务沿用原合成方式。临时分段失败时可从原图层直接合成。开发复现可用 `VIDEO_STUDIO_SERIAL_PAPER=1` 对照。`test/portrait-fade-window.test.mjs` 覆盖逐帧一致性、字幕切换、片尾和分数帧率。`test/creative-roundtrip.test.mjs` 用两套风格实际复验从个人库应用到新工程、归档、重开、导出后的动效像素及音频。

### 播放复测

在 Mac 上使用工作台配套的 FFmpeg、FFprobe 与原生助手。`VIDEO_STUDIO_RESOURCE_DIR` 指向已构建包的 `Contents/Resources`，也可用 `VIDEO_STUDIO_METAL_HELPER` 单独指定编译后的 Metal 助手。下面每条命令只生成隔离工程和临时测试源，结束后清理。为测交互延迟，单独运行，不与整套测试并发。

Mac 主程序和原生精剪验证窗口启动时链接系统 AVKit。调试启动后第一次跳转时，设置 `VIDEO_STUDIO_PROBE_CLOCK=1`。在 `nativeSeekGaps` 里查看定位期间本机窗口主线程相邻两次检查之间大于或等于 60 毫秒的间隔。每一项记下相对于开始定位的结束毫秒数和间隔毫秒数。`nativeGaps` 则以播放起点为零，负数代表起播前。对照 `slow` 中实际收到的 `seeked` 事件，区分解码定位、界面就绪和下一次刷新。开启探针不改变门槛。

```sh
node scripts/verify-continuous-playback.mjs 1080 1 auto editor cold
node scripts/verify-continuous-playback.mjs 1080 10 auto editor
node scripts/verify-sound-clock.mjs
node scripts/verify-sound-clock.mjs 29.97
node scripts/verify-sound-clock.mjs 23.976
node scripts/verify-sound-clock.mjs 59.94
node scripts/verify-continuous-playback.mjs 1080 1 source editor
node scripts/verify-continuous-playback.mjs uhd-single 1 auto editor
node scripts/verify-continuous-playback.mjs uhd 1 auto editor
node scripts/verify-continuous-playback.mjs v8-portrait 1 auto editor cold
node scripts/verify-continuous-playback.mjs v8-portrait 1 auto editor
node scripts/verify-continuous-playback.mjs v8-landscape 1 auto editor
node scripts/verify-editor-tools.mjs
```

`editor` 通过完整界面的监视器跳转并验证解码器时间，再播 60 秒。省略 `editor` 则隔离测试播放器组件。加 `cold` 时在首张静帧就绪后立即播放，窗口边播放边合成。单独报告从点击到播放位置首次前进的耗时，要求全程无掉帧且更新间隔不超过 100 毫秒。仅用于 1 轮全新 HD 工程，支持两种 v8 测试。常规测试先准备窗口，另列合成耗时。HD 用例只改第 54 秒字幕，再次请求开头时核对原文件、修改时间与 SHA-256 都没变，记录 `reopen-head-after-54s-edit` 和 `update-tail-only`。已准备的单轮有 20 次定位与 9 次跨段。已准备区域起播低于 500 毫秒、每轮定位 P95 低于 100 毫秒、无超过 100 毫秒的画面位置更新间隔和解码掉帧才返回成功。`seeks` 按操作顺序列出定位时间，`slow` 记录耗时达到 100 毫秒的完整界面定位和相关媒体事件。`paints` 记录长界面刷新间隔，`waiting` 含原生等待事件及就绪程度，状态 4 表示已有足够媒体。检查不测物理屏幕和扬声器延迟。

`v8-portrait` 使用热点资讯 v8 的竖版外层和反应字，`v8-landscape` 使用技术科普 v8 的横版标题。原片都是运动测试图，每条时间线在跨第一个六秒边界的位置和末段各放一个注册的 JSX 动效。这个实验覆盖动效执行与播放，不能评估话题、选材或成片风格。

需要分辨长更新间隔的来源时，在命令前加 `VIDEO_STUDIO_PROBE_CLOCK=1`。`nativeGaps` 记录独立窗口进程的主队列间隔，`nativeVisibility` 记窗口可见变化。时间相对首个播放位置估算，负数是播放前。`events.timers` 是页面计时器间隔，`events.media` 记录视频回调停顿、媒体时钟和已呈现的帧数变化。另对照 `paints` 与 `counts.dropped`，诊断不会放宽门槛。

`uhd-single` 和 `uhd` 分别构造一路、两路 3840×2160 原片。监视器第一次请求触发后台代理生成，测试等待代理就绪并确认长边 960，然后从原件导出跨剪点的 30 帧片段，检查分辨率、帧数、音频和解码。性能计时列单独给出代理准备、预览准备和真正播放的时间。双路用例是叠层播放，不量测现场切台。

`verify-sound-clock.mjs` 在静音 WebView 中把四段真实追加的字节与对应文件逐一核对。`ranges` 来自原生缓冲区，`offsets` 是起点相对目标音频采样位置的差值。独立解码 AAC 后测 20 个脉冲与视频时钟的差异 `errorMs`，并检查连续底音是否存在长于 4 毫秒的空白 `gaps`。此检查未录制扬声器或蓝牙输出。

需要实测转录时，确保本机有 Whisper 模型和中文系统音色，在同一目录运行 `node scripts/verify-interview-clock.mjs`。可用第一个参数指定另一款已安装的系统音色。校准音频只写入临时文件，分别比画面早、晚半秒。测试比较原始转录与片段时间，恢复同一句两次以验证去重，检查 MP4 的实际音频与 SRT。不会录音或调用付费模型。

`verify-sound-clock.mjs` 在静音 WebView 里播放 4 个独立编码的窗口。测试取出实际传给 `SourceBuffer` 的字节指纹、时间偏移和缓冲区边界，按指纹匹配媒体分片，独立解码并按时间裁掉 AAC 尾部填充。核对 20 个音频脉冲与工程时钟，检测超过 4 毫秒的中途静音。WebKit 在测试设备上没有通过 Web Audio 输出 MediaSource 采样，这里验证的是实际输入播放引擎的内容与时间戳，未录制设备声音。

## 蒙版、镜头关键帧与时间曲线

在片段检查器打开「高级剪辑」。矩形、椭圆、钢笔蒙版以本片段取景后的画面为坐标，可拖动中心、拉伸大小、反选或羽化。放在另一段画面上可透出下层，分屏时各窗口独立。可组合至多八层蒙版，用包络设置偏移，按源片上的目标跟踪局部。跟踪丢失时会保留诊断，需检查实际画面。

「镜头取景关键帧」可在播放头处增加焦点，拖动原图中的中心，再设 1–4 倍放大。「图层关键帧」可编辑原生字幕和图形的位置、缩放、透明度及顺时针旋转。检查器里的基础参数在相邻关键帧间线性插值。点帧号可以跳到相应位置。需要自定义缓动时，按 Shift + K 打开关键帧窗口，拖动所选参数的贝塞尔手柄。主动调整 v8 竖版字幕时可把字幕移到实拍上，清除动画会恢复风格的字幕位置。侧车字幕只导出 SRT。原版 JSX 的出场点仍由组件参数控制。

录像的「时间曲线」横轴是片段经过的整数帧，纵轴是从入点起经过的原片帧。拖锚点、输入数值或选「先慢后快」「先快后慢」可改变各段速度，同时保留入点、出点与总时长。每段速度在 0.125–8 倍之间。原声使用同一分段时钟保音高。落在原直线上的锚点可继续编辑，播放时沿用原始采样相位。重新调整已裁切的曲线保留窗口外可恢复的锚点。单独音轨也可用曲线。分离后的原声保持关联时，音画同步变速。

直接提交分段锚点用 `points`，可见区间含首尾共 2–64 个点。可视化「变速曲线」用 `ramp` 保存 2–10 个控制点和贝塞尔手柄。合成时优先细分弯曲大的位置，转换成最多 64 个锚点，按各段斜率匀速播放。两种输入都只允许向前推进，倒放请用独立工具。[采样规则](www/retime.js)

面板以「应用到时间线」一次提交，可撤销。重新选择片段时保留未应用修改，片段内容同时发生变化时会显示冲突。Codex 可用 `studio_edit` 修改 `mask`、`framing.keys` 和原生 `keyframes`，或提交 `{op:"time-map",id,points:[{frame,sourceFrame},...]}`。曲线从 (0,0) 延伸至 (片段时长,原片帧数)，传 `points:null` 恢复恒速。后台的 `timeline.speed` 同样可以选择 `points` 或 `ramp`。

运行 `node --test apps/studio/test/clip-automation.test.mjs apps/studio/test/timeline-source-phase.test.mjs apps/studio/test/timeline-edit.test.mjs`。本机 Atlas 原片按 0.5×、1.5×、0.5× 重定时后，在第二段内部分割，48 个真实画面校验值与 76,800 对双声道采样逐一相同。测试同时核对全片、分窗和精确静帧的遮罩反选与羽化像素，以及 v8 独立字幕的位置。

系统 WebKit 手势可用 `node apps/studio/scripts/verify-clip-inspector.mjs "/路径/原片.mp4" "/可选的验证输出目录"` 复验。脚本创建隔离工程，拖动中间时间锚点、调整蒙版羽化、切换片段找回未应用的取景草稿，再在原生图形的第 24 帧写入 120 度旋转。保存后使用正常媒体链生成两秒的有声预览和精确静帧。输入录像至少两秒。
