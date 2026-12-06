# ADOPLAY

ADOPLAY 是一个基于 **Electron + TypeScript + Bun** 的桌面音频播放器，界面、菜单与提示均为中文。
项目按 **MVC 分层 + 播放器状态机** 组织，覆盖打开 / 播放 / 暂停 / 停止 / 进度跳转 / 音量 / 播放列表 / 异常处理 / 打包部署的完整闭环。

## 功能

- 打开本地音频文件（MP3 / WAV / OGG / FLAC / M4A / WEBM），或把文件直接拖进窗口
- 支持命令行 / 「打开方式」直接把音频（或文件夹）交给 ADOPLAY
- 文件夹导入：菜单「打开音频文件夹」或直接把文件夹拖进窗口，递归扫描其中的音频
- 记忆状态：退出时保存播放列表、当前曲目、音量与每首的播放位置，下次启动自动恢复到原位置
  （不自动播放；主动停止或播完的曲目会从头开始）
- 系统媒体控制：通过 Media Session API 把曲目与播放状态同步到系统媒体面板，
  并支持媒体键的播放 / 暂停 / 停止 / 上一首 / 下一首 / 跳转
- 播放 / 暂停 / 停止，严格由状态机驱动，按钮启用状态与状态保持一致
- 播放列表：添加、移除、清空、单击播放、当前曲目高亮
- 进度条与时间标签：播放时实时同步，拖动可跳转
- 音量滑块（0–100）、一键静音 / 恢复
- 播放模式：默认「普通模式」播完即停，可切换「单曲循环 / 列表循环」
- 左侧导航：仪表盘 / 本地曲库 / 播放列表 / 在线下载，本地曲库支持关键词过滤
- 在线搜索下载器：支持 YouTube / Bilibili / SoundCloud 三种来源，页面内切换；
  结果先试听再下载，下载优先转成 MP3
- 内置工具：yt-dlp 随安装包内置（`ntc ran tools`），缺失时自动下载到用户目录；
  ffmpeg 在在线页面提供可选下载按钮，用于 MP3 转换
- 在线下载：页面内也可粘贴 http(s) 音频直链，保存到「下载/ADOPLAY」并自动加入列表
- 账号：邮箱注册 / 登录 / 退出（scrypt 哈希 + 本地会话）；可选 Google / GitHub 登录，
  由应用提供者配置凭据；登录按钮带 Google / GitHub 品牌图标
- 设置页提供「联系开发者」：Discord 社区与 GitHub 仓库图标链接
- 识曲：录 6 秒麦克风音频，生成指纹后请求 Shazam，显示封面、歌曲、歌手与外部音乐服务链接
- 设置：语言（中文 / English / ລາວ / Tiếng Việt / ไทย）、默认在线来源、打开配置目录
- i18n：界面与原生菜单支持中文 / English / ລາວ / Tiếng Việt / ไทย，语言选择会保存并在下次启动恢复
- 快捷键：空格 播放/暂停、`Ctrl+O` 打开文件、`Ctrl+Shift+O` 打开文件夹、`Ctrl+D` 在线下载、
  `M` 静音、
  `Ctrl+←` / `Ctrl+→` 上一首/下一首
- 文件不存在、格式不支持、解码失败等异常均有中文提示并写入日志
- 切换曲目、清空列表、关闭窗口时释放音频句柄

## 界面

深色 Spotify 风格仪表盘：左侧导航与快捷键卡片，主区域是欢迎卡片、概览数据与播放列表，
底部固定播放条（曲目信息、传输控制、进度与音量）。截图见 `docs/images/`。

## 技术栈与选型理由

| 组成 | 选择 | 理由 |
| --- | --- | --- |
| 桌面外壳 | Electron | 复用 Web 技术栈，界面开发效率高，Windows 打包成熟 |
| 语言 | TypeScript（严格模式） | 状态、事件与 IPC 数据结构有类型约束，减少界面与状态不同步 |
| 包管理 / 打包 | Bun (`bun install` / `bun build`) | 安装与构建都快，构建脚本本身也是 TypeScript |
| 音频后端 | Web Audio 方案中的 `HTMLAudioElement` | 原生支持进度、音量、暂停续播与错误事件，满足播放器需求 |
| 分发 | electron-builder（portable exe） | 生成免安装可执行文件，目标机器无需开发环境 |

> 说明：实验要求「技术栈自选」，本项目选择 Electron 方向，音频使用渲染进程的 `HTMLAudioElement`（Chromium 自带解码），无需额外原生依赖，打包体积与安装成本更低。

## 架构

```
src/
├─ main/                  # 主进程：窗口、菜单、文件对话框、日志、在线下载
│  ├─ main.ts
│  ├─ preload.ts          # contextBridge 暴露最小桥接接口
│  ├─ files.ts            # 音频校验、文件夹扫描、直接链接下载
│  ├─ online.ts           # 多来源搜索、试听代理、下载与 MP3 转换
│  ├─ tools.ts            # yt-dlp / ffmpeg 的查找、下载与状态
│  ├─ auth.ts             # 本地账号、会话与 Google / GitHub 登录
│  ├─ settings.ts         # 语言、默认来源与 OAuth 配置
│  ├─ env.ts              # 读取 .env 中的 OAuth 配置
│  ├─ recognize.ts        # Shazam 指纹识曲
│  └─ log.ts              # 主进程日志落盘
├─ shared/types.ts        # 主进程与渲染进程共享的类型
└─ renderer/
   ├─ main.ts             # 入口：组装 MVC
   ├─ log.ts              # 统一日志（时间 级别 事件 详情）
   ├─ model/              # M：状态机、播放列表、播放引擎
   │  ├─ stateMachine.ts
   │  ├─ playlist.ts
   │  ├─ audioEngine.ts
   │  └─ playerModel.ts
   ├─ view/               # V：界面渲染，只读状态
   │  └─ playerView.ts
   └─ controller/         # C：事件绑定与业务协调
      └─ playerController.ts
```

事件流：`用户操作 → 事件 → 控制器 → 模型更新 → 视图刷新`。

状态机：

```
空闲   --打开-->   停止
停止   --播放-->   播放中
播放中 --暂停-->   暂停
暂停   --播放-->   播放中
播放中 --停止-->   停止
暂停   --停止-->   停止
播放中 --结束-->   （普通模式）停止 /（单曲循环）播放中 /（列表循环）下一首或回到第一首
```

详细说明见 [`docs/architecture.md`](docs/architecture.md) 与 [`docs/state-machine.md`](docs/state-machine.md)。

## 快速开始

```bash
bun install        # 安装依赖
ntc ran            # 构建到 dist/（默认任务）
ntc ran start      # 构建并启动应用
ntc ran test       # 运行单元测试
ntc ran e2e        # 启动真实应用做端到端自检，并生成界面截图
ntc ran typecheck  # TypeScript 类型检查
ntc ran tools      # 下载 yt-dlp 到 assets/bin（打包时内置）
ntc ran release    # 目录打包 + Inno Setup 安装包
```

不想用 ntc 时，`package.json` 中也提供了同名脚本：

```bash
bun run build
bun run start
bun run test
bun run typecheck
```

## 示例音频

`assets/samples/` 下有 3 个不同格式的示例素材（由 `scripts/make-samples.ts` 用 ffmpeg 生成的自制音调，无版权问题）：

- `示例-音调A4.mp3`（12 秒）
- `示例-音调C5.wav`（10 秒）
- `示例-音调E5.ogg`（8 秒）

重新生成：`ntc ran samples`。

## 内置工具（yt-dlp / ffmpeg）

- `ntc ran tools` 会把 `yt-dlp.exe` 下载到 `assets/bin/`，打包时复制到 `resources/bin/`，
  安装包因此自带 yt-dlp，不需要用户单独安装。
- 如果运行的是开发版或安装包没有内置，在线页面会显示「安装」按钮；Bilibili / SoundCloud
  搜索也会在需要时自动把 yt-dlp 下载到 `%APPDATA%/ADOPLAY/bin/`。
- ffmpeg 体积较大，不随包内置；在线页面的「下载 ffmpeg」按钮会把它下载到
  `%APPDATA%/ADOPLAY/bin/ffmpeg.exe`，用于把下载内容转成 MP3。系统 PATH 中已有 ffmpeg 时直接使用。
- Bilibili / SoundCloud 搜索依赖 yt-dlp 与对应站点的网络可达性；部分内容可能需要登录 Cookie，
  失败时页面会显示具体原因。YouTube 搜索不依赖 yt-dlp。

## 账号与第三方登录

- 邮箱注册 / 登录完全本地：账号保存在 `%APPDATA%/ADOPLAY/accounts.json`，
  密码用 scrypt + 随机盐哈希，不保存明文；登录会话保存在 `session.json`。
- Google 登录：由应用提供者设置 `ADOPLAY_GOOGLE_CLIENT_ID` 和
  `ADOPLAY_GOOGLE_CLIENT_SECRET`（Google Cloud 的「桌面应用」OAuth 客户端），
  使用 PKCE + `127.0.0.1` 回环回调。
- GitHub 登录：由应用提供者设置 `ADOPLAY_GITHUB_CLIENT_ID`（OAuth App，启用 Device Flow），
  应用会显示设备码并在浏览器中完成授权。
- 未配置时点击按钮会在弹窗内提示，邮箱注册始终可用。

推荐把凭据放在项目根目录的 `.env`（已 gitignore），不要提交：

```powershell
Copy-Item .env.example .env
# 编辑 .env，填入真实的 Client ID / Secret
ntc ran release
```

`scripts/build.ts` 会把 `.env` 复制到 `dist/.env`，随 asar 一起打进安装包；
终端用户不需要输入任何凭据。`.env` 里的值优先级高于旧的 `settings.json`，
所以换一台电脑安装同一个安装包也能直接使用第三方登录。

便携版还支持把 `.env` 放在 `ADOPLAY.exe` 同目录，方便不重新打包时临时测试。

> Google 请使用「桌面应用」类型的 OAuth 客户端；如果使用「Web 应用」类型，
> 必须把 `http://127.0.0.1` 的回环地址加入授权回调，否则会在 token 交换阶段报
> `redirect_uri_mismatch`。

## 网络与错误

- 主进程的外部请求（OAuth、YouTube、Bilibili、SoundCloud、试听代理、下载）统一走
  Electron `net.fetch`，自动使用系统代理、PAC 和系统证书；需要代理 / VPN 的用户设备
  也能正常访问，不再出现 Node `fetch failed`。
- YouTube 直连解析可选配置 `ADOPLAY_YOUTUBE_KEY`；不配置时跳过 youtubei，使用
  yt-dlp 与公共实例，避免把公开 API key 硬编码进仓库。
- Bilibili 搜索使用公开搜索接口（随机 `buvid3`），试听和下载交给 yt-dlp。
- 常见错误与状态文案会按当前语言翻译（Bilibili、下载、试听、Google、GitHub、yt-dlp 等）；
  未命中的上游错误保留原文，方便排查。

## 识曲

- 左侧「识曲」页面，点击圆形按钮并在系统提示时允许麦克风，应用会录 6 秒音频。
- 录音在渲染进程重采样为 16kHz / 16bit / 单声道 PCM，主进程用 `shazam-api` 生成指纹并请求识别。
- 结果包含封面、歌曲、歌手、专辑、年份、流派，以及 Apple Music / Spotify 等外部链接。
- 识别走 Shazam 的非官方公开端点，不需要 API Key；若上游变更会提示「识曲服务暂时不可用」。

## 状态文件

播放列表、当前曲目与音量保存在 `%APPDATA%/ADOPLAY/state.json`（原子写入）。
启动时会校验曲目路径，已被删除或不可播放的文件会被跳过；删除状态文件即可恢复初始状态。

## 日志

日志格式为 `时间 级别 事件 详情`，例如：

```
2026-12-01 15:30:12 INFO 打开文件 C:\Music\demo.mp3（MP3）
```

日志同时输出到控制台，并写入 `%APPDATA%/ADOPLAY/adoplay.log`。
菜单「帮助 → 打开日志文件位置」可直接定位日志。

## 打包

```bash
ntc ran dist        # 生成 release/ADOPLAY-0.1.0-portable.exe
ntc ran pack        # 只生成目录版本，便于检查产物
ntc ran release     # 目录打包 + Inno Setup 安装包
```

`ntc ran release` 先由 electron-builder 生成 `.release/build-<时间>/win-unpacked/`，再调用 Inno Setup 的
`ISCC.exe` 执行 `installer.iss`，输出 `release/ADOPLAY-<版本>-setup.exe`。
安装包图标取自 `assets/app.ico`，默认按当前用户安装（无需管理员），并创建开始菜单与可选桌面快捷方式
（桌面快捷方式在向导中默认勾选，可取消）。
安装包提供 简体中文 / English / ລາວ / Tiếng Việt / ไทย 五种语言；安装时选择的语言会写入
`%APPDATA%/ADOPLAY/install-language.txt`，应用首次启动时读取，之后以设置页为准。
如果 Inno Setup 不在默认路径，可用 `INNO_SETUP_ISCC` 环境变量指定 `ISCC.exe` 的位置。

示例音频会随程序放在 `resources/samples/`；`assets/bin/` 中的 yt-dlp 会放在 `resources/bin/`。
打包检查清单见 [`docs/packaging.md`](docs/packaging.md)。

## 测试

```bash
ntc ran test   # 22 项单元测试
ntc ran e2e    # 92 项端到端检查（7 次真实启动，含导航、单击播放、普通模式、来源选择、账号、位置恢复、文件夹与在线下载；截图）
```

单元测试覆盖状态转换表、非法事件（例如播放中重复点击播放）、播放列表增删与边界、时间格式化。
端到端自检会启动真实窗口，验证导航切换 / 单击播放 / 播放 / 暂停 / 续播 / 音量 / 静音 / 跳转 /
普通模式播完即停 / 单曲循环 / 列表循环 / 在线来源选择 / 工具状态 / 邮箱注册与登录 / 清空列表 /
下次启动恢复列表与音量 / 媒体控制，并确认运行期间没有未捕获异常。
功能测试清单与缺陷案例见 [`docs/test-plan.md`](docs/test-plan.md)。

## 实验报告

课程实验的交付说明、截图清单、测试清单与思考题答案整理在 [`docs/实验报告.md`](docs/实验报告.md)。

## 目录说明

- `scripts/` — 构建与素材生成脚本
- `tests/` — 单元测试
- `assets/samples/` — 示例音频
- `docs/` — 架构、状态机、测试、打包与实验报告
- `release/` — 打包产物（可执行文件）
- `NTCRANFILE.toml` — ntc 任务定义
