# 打包部署

## 1. 生成可执行文件

```bash
ntc ran dist
```

输出：`release/ADOPLAY-0.1.0-portable.exe`（Windows x64，免安装）。

只想检查产物目录结构时：

```bash
ntc ran pack
```

输出目录：`release/win-unpacked/`，其中 `ADOPLAY.exe` 可直接运行。

### 生成 Windows 安装包

```bash
ntc ran release
```

流程：

1. `scripts/build.ts` 构建到 `dist/`
2. `electron-builder --win --dir` 生成 `.release/build-<时间>/win-unpacked/`
3. `ISCC.exe /DMyAppVersion=<版本> installer.iss` 生成安装包

输出：`release/ADOPLAY-0.1.0-setup.exe`。

安装包使用 `assets/app.ico` 作为安装程序与卸载项图标，默认按当前用户安装（无需管理员），
创建开始菜单快捷方式；桌面快捷方式作为「附加任务」出现在安装向导中，默认勾选，用户可以取消。
Inno Setup 不在默认路径时，用 `INNO_SETUP_ISCC` 环境变量指向 `ISCC.exe`。

## 2. 打包做了什么

- `scripts/build.ts` 先把主进程、预加载脚本、渲染进程编译到 `dist/`
- electron-builder 以 `package.json` 的 `build` 字段为准，打包 `dist/**/*` 与 `package.json`
- `assets/` 下的音频示例、图标与内置工具通过 `extraResources` 复制为 `resources/samples/`、
  `resources/app.ico` 与 `resources/bin/`
- `ntc ran release` 会先尝试执行 `scripts/fetch-tools.ts` 把 yt-dlp 放进 `assets/bin`；
  下载失败不会阻断发布，应用运行时仍会自动下载到用户目录
- 安装包语言：简体中文 / English / ລາວ / Tiếng Việt / ไทย；安装时选择的语言写入
  `%APPDATA%/ADOPLAY/install-language.txt`，应用首次启动读取，之后以设置页为准
- `.env` 由 `build.ts` 复制到 `dist/.env`，随 asar 一起打包；安装包内含应用提供者配置的
  OAuth 凭据，终端用户不需要输入 Client ID / Secret
- `shazam-api` 由 Bun 打包进主进程，不需要额外的 Node 运行时
- 应用图标取自 `assets/app.ico`（由 `assets/app.png` 转换），用于窗口、任务栏与 exe
- `portable` 目标生成单个免安装 exe；`release` 目标额外用 Inno Setup 生成安装包
- `installer.iss` 固定 AppId，升级安装会识别为同一个应用

## 3. 本机验证结果

- 已生成 `release/ADOPLAY-0.1.0-portable.exe`、`release/ADOPLAY-0.1.0-setup.exe`
  与 `.release/build-<时间>/win-unpacked/ADOPLAY.exe`。
- 对 `.release/build-<时间>/win-unpacked/ADOPLAY.exe` 执行
  `ADOPLAY_EXE=.release/build-<时间>/win-unpacked/ADOPLAY.exe ntc ran e2e`，
  92 项检查全部通过（含导航、单击播放、普通模式、来源选择、账号、位置恢复、文件夹导入与在线下载）。
- 对单文件便携版执行同一套检查，并配合 `ADOPLAY_USER_DATA` 指向空目录模拟全新配置
  （没有历史设置、没有日志），92 项同样全部通过，说明：

  | 验证项 | 结果 |
  | --- | --- |
  | 首次启动界面完整、无报错弹窗 | 通过（空配置目录启动） |
  | 加载 3 个示例曲目（MP3 / WAV / OGG） | 通过 |
  | 命令行传入文件夹，递归导入 3 首 | 通过 |
  | 循环模式（单曲 / 列表循环） | 通过 |
  | 从本地 HTTP 地址下载音频并加入列表 | 通过 |
  | 播放 / 暂停 / 续播 / 停止 / 进度跳转 / 音量 / 静音 | 通过 |
  | 普通模式播完即停；单曲循环与列表循环 | 通过 |
  | 左侧导航四个页面切换 | 通过 |
  | 单击列表项播放 | 通过 |
  | 在线来源下拉（YouTube / Bilibili / SoundCloud） | 通过 |
  | 内置工具状态显示 | 通过 |
  | 邮箱注册 / 退出 / 登录 | 通过 |
  | 设置页与中文 / English / ລາວ / Tiếng Việt / ไทย 切换 | 通过 |
  | 识曲页与识别按钮 | 通过（麦克风识别需人工在真实设备验证） |
  | 关闭窗口后进程完全退出 | 通过（阶段 D 等待进程退出） |
  | 下次启动恢复列表、当前曲目、音量与每首位置 | 通过（阶段 A2 / B / C） |
  | 媒体控制曲目信息与播放状态 | 通过（Media Session 断言） |
  | 日志文件写入配置目录 | 通过（`adoplay.log` 有启动、打开、播放记录） |

- 示例素材已放入 `resources/samples/`，打包版本能直接读到。
- 便携版单文件能正常解压并启动，参数中的音频文件也能正确传给应用。
- 在空配置目录下对便携版连续运行两次，92 项检查均通过，恢复与清空行为稳定。
- 窗口、任务栏与 exe 已使用 `assets/app.ico`；安装程序 `SetupIconFile` 同样指向该文件。
- 安装包由 Inno Setup 6 编译成功，输出 `release/ADOPLAY-0.1.0-setup.exe`
  （约 134MB，包含内置 yt-dlp；不含 ffmpeg）。
- **未在另一台机器上验证**：本机没有第二台干净设备，也没有独立的 Windows 版本，
  因此「未安装 Node / Bun / Electron 的机器」这一项仍待人工确认。

## 4. 打包检查清单

- [ ] 可执行文件能在未安装 Node / Bun / Electron 的机器上启动
      （本机无法验证：没有第二台机器，仅用空配置目录模拟了首次启动）
- [x] 首次启动无报错弹窗，界面完整显示中文（空配置目录已验证）
- [x] 能打开 MP3 与 WAV 两首不同格式的音频并正常出声（打包版自动化已验证）
- [x] 播放 / 暂停 / 停止 / 进度跳转 / 音量 / 静音全部可用（打包版自动化已验证）
- [x] 示例素材随程序分发（`resources/samples/`）
- [x] 安装包内置 yt-dlp（`resources/bin/yt-dlp.exe`）
- [x] 安装向导提供「创建桌面快捷方式」附加任务（默认勾选，可取消）
- [x] 关闭窗口后进程完全退出，任务管理器无残留（阶段 D 已验证）
- [x] `%APPDATA%/ADOPLAY/adoplay.log` 中能看到打开、播放、错误等日志
- [ ] 在干净机器上复跑 `ntc ran e2e`（需要另一台设备，待人工完成）

## 5. 音频素材说明

`assets/samples/` 中的三个示例音频由 `scripts/make-samples.ts` 用 ffmpeg 现场合成，
是简单正弦音调，非商业音乐，无版权风险；可在打包前替换为自己的素材。

## 6. 常见问题

| 问题 | 处理 |
| --- | --- |
| 想更换应用图标 | 替换 `assets/app.ico` 与 `assets/app.png` 后重新打包；图标路径已在 `package.json` 中配置 |
| 双击 exe 后窗口不出现 | 检查是否被杀毒软件拦截；查看 `adoplay.log` 是否有启动记录 |
| 播放无声 | 先检查系统音量与输出设备，再确认文件格式；启动日志中会有「打开文件」记录 |
| 中文文件名乱码 | Windows 终端编码问题，程序内部按 UTF-8 处理；日志文件用 UTF-8 打开 |
| 想恢复全新启动状态 | 删除 `%APPDATA%/ADOPLAY/state.json`，或用 `ADOPLAY_USER_DATA` 指定独立配置目录 |
