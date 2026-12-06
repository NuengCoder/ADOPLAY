# Changelog

All notable changes to this project are documented here.

## [Unreleased]

### Added

- 单击播放：曲目列表单击即播放，点击当前曲目切换播放 / 暂停，不再需要双击。
- 普通播放模式（默认）：播完当前曲目就停，不会自动切到下一首；播放模式按钮在
  「普通模式 → 单曲循环 → 列表循环」之间切换。
- 左侧导航改为可点击页面：仪表盘 / 本地曲库 / 播放列表 / 在线下载；本地曲库支持关键词过滤。
- 在线搜索下载器：搜索 YouTube 上的音乐 / 视频，结果先试听再下载；下载优先用 ffmpeg 转成 MP3，
  解析被限制时依次尝试 yt-dlp 与公共前端实例（Piped / Invidious）。
- 试听走 127.0.0.1 本地代理，支持 Range 拖动，不把第三方音频地址暴露给页面。
- 发布流程：`ntc ran release` 生成目录版并调用 Inno Setup，输出带图标的
  `release/ADOPLAY-<版本>-setup.exe`（`installer.iss`，图标取自 `assets/app.ico`）。
- 安装包新增「创建桌面快捷方式」附加任务：默认勾选，用户可在向导中取消。
- 主进程拆分 `log.ts` / `files.ts` / `online.ts`，IPC 与下载逻辑不再集中在一个文件。
- 内置工具管理（`tools.ts`）：yt-dlp 可通过 `ntc ran tools` 放进安装包，缺失时自动下载到
  用户配置目录；ffmpeg 在在线页面提供可选下载按钮，不强制安装。
- 在线搜索支持多来源：YouTube / Bilibili / SoundCloud，页面内下拉切换；B 站与 SoundCloud
  通过 yt-dlp 的 `bilisearch` / `scsearch` 搜索。
- 账号系统：邮箱注册 / 登录 / 退出，密码使用 scrypt + 随机盐哈希，本地会话持久化；
  Google（PKCE 回环回调）与 GitHub（设备码）登录，需要配置对应 OAuth Client ID。
- 在线下载改为断线 Range 续传，修复网络中途断开时出现「下载失败：terminated」的问题。
- 在线解析优先选择 progressive 音频；SoundCloud 等 HLS 流通过 ffmpeg 转成 MP3，
  下载内容会校验音频文件头，拒绝 HTML / JSON 错误页。
- 下载需要 MP3 但本机没有 ffmpeg 时，会自动下载 ffmpeg 后再转换。
- 修复 `[hidden]` 被 `display:flex` 覆盖导致的界面不更新：退出登录后账号卡片、
  登录按钮的显示状态现在会立即切换。
- 第三方登录按钮始终可点击；未配置 OAuth Client ID 时会在弹窗内给出明确提示。
- 新增「识曲」页面：录 6 秒麦克风音频，生成指纹后请求 Shazam，显示封面、歌曲、歌手、
  专辑与外部音乐服务链接；不需要用户申请 API Key。
- 新增「设置」页面：语言（中文 / English / ລາວ / Tiếng Việt / ไทย）、默认在线来源、打开配置目录。
- 登录弹窗的 Google / GitHub 按钮加入品牌图标；设置页新增「联系开发者」，
  提供 Discord 社区与 GitHub 仓库的图标链接。
- 设置页不再暴露 OAuth 凭据输入；Google / GitHub 凭据由应用提供者通过 `.env`
  （构建时嵌入安装包）或环境变量配置。
- 新增 `.env.example`；`scripts/build.ts` 会把 `.env` 复制到 `dist/.env` 并打进 asar，
  终端用户安装后即可使用第三方登录，不需要输入任何凭据。
- 新增 i18n：界面与原生菜单支持中文 / English / ລາວ / Tiếng Việt / ไทย，语言保存到 `settings.json`。
- 安装包支持 English / 简体中文 / ລາວ / Tiếng Việt / ไทย；安装时选择的语言写入
  `%APPDATA%/ADOPLAY/install-language.txt`，应用首次启动时自动采用。
- Google 登录支持 Client Secret（桌面应用必需），令牌交换失败时会显示具体原因
  （例如 redirect_uri_mismatch / invalid_client）。
- 主进程 HTTP 改用 Electron `net.fetch`，自动使用系统代理 / 证书；修复用户设备上
  Google 令牌交换 `fetch failed`、GitHub 设备码超时，以及 YouTube / Bilibili 请求失败。
- Bilibili 搜索改用公开搜索接口（随机 `buvid3`），不再依赖 yt-dlp 的 `bilisearch`；
  试听与下载仍交给 yt-dlp，搜索成功率明显提高。
- 错误与状态文案按当前语言翻译：Bilibili / 下载 / 试听 / Google / GitHub / yt-dlp 等
  常见错误不再固定显示中文或英文。
- 设置页增加内边距，移除重复标题；窄窗口下账号卡片自动换行，修复贴边与文字裁剪。
- 端到端自检扩展到 92 项，新增设置页、英文 / 老挝语 / 越南语 / 泰语切换、识曲页、
  窄窗口横向溢出与账号卡片检查。
- 端到端自检此前扩展到 78 项，新增 OAuth 提示、退出登录后账号卡片隐藏等检查。
- 端到端自检此前扩展到 74 项，新增来源选择、工具状态与账号注册 / 登录检查。
- 端到端自检此前扩展到 66 项，加入导航切换、单击播放、普通模式与安装包目录版验证。

- 播放列表、音量与每首播放位置持久化：退出时写入 `%APPDATA%/ADOPLAY/state.json`，
  下次启动恢复曲目、当前曲目、音量并定位到上次位置（不自动播放，状态仍为停止）；
  播放中每 5 秒自动保存一次，损坏或失效的曲目路径会被跳过，写盘使用临时文件 + 重命名。
- 系统媒体控制（Media Session API）：曲目信息、播放状态与播放位置同步到系统媒体面板，
  并注册播放 / 暂停 / 停止 / 上一首 / 下一首 / 跳转动作。
- 文件夹导入：菜单「打开音频文件夹」、拖入文件夹或命令行传文件夹，递归扫描其中音频（上限 2000 个 / 8 层）。
- 在线下载：菜单「从网址下载音频」或「下载音频」按钮，直接下载 http(s) 音频链接到
  「下载/ADOPLAY」，显示进度并自动加入列表（单文件上限 200MB，不覆盖同名文件）。
- 界面改为 Spotify 风格深色仪表盘：左侧导航 + 概览卡片 + 播放列表 + 底部播放条。
- 应用图标：窗口、任务栏与打包 exe 使用 `assets/app.ico`（由 `assets/app.png` 转换）。

### Changed

- 播放模式默认值从「顺序播放」改为「普通模式」，播完不再自动切歌。
- 菜单「在线搜索下载…」(Ctrl+D) 改为打开在线下载页面；直接链接下载保留在页面内。

## [0.1.0] - 2026-12-05

### Added

- Electron + TypeScript 桌面外壳：中文原生菜单（文件 / 播放 / 帮助）、单窗口、进程隔离与最小预加载桥接。
- MVC 分层：`model`（播放状态机、播放列表、音频引擎）、`view`（中文界面渲染）、`controller`（事件与协调）。
- 播放器状态机：空闲 / 停止 / 播放中 / 暂停，非法事件被忽略，播放结束后自动下一首。
- 播放核心：打开音频文件（对话框与拖放）、播放 / 暂停 / 停止、进度跳转、音量与静音、时间标签同步。
- 播放列表：添加（按路径去重）、移除、清空、双击播放、当前曲目高亮、上一首 / 下一首。
- 快捷键：空格播放/暂停、`Ctrl+O` 打开、`M` 静音、`Ctrl+←` / `Ctrl+→` 切换曲目。
- 异常处理：不支持格式、文件不存在、空文件、解码失败的中文提示与日志记录；切换曲目 / 清空 / 关闭窗口时释放音频句柄。
- 日志：`时间 级别 事件 详情` 格式，控制台 + `%APPDATA%/ADOPLAY/adoplay.log`。
- 示例素材：ffmpeg 生成的自制音调，MP3 / WAV / OGG 三种格式。
- 命令行 / 「打开方式」：启动参数中的音频文件会自动加入列表。
- 端到端自检：`ntc ran e2e` 启动真实窗口验证 28 项行为，并输出界面截图到 `docs/images/`。
- 工程化：Bun 构建脚本、`NTCRANFILE.toml` 任务、单元测试、GitHub Actions CI、electron-builder portable 打包配置。
