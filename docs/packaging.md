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

## 2. 打包做了什么

- `scripts/build.ts` 先把主进程、预加载脚本、渲染进程编译到 `dist/`
- electron-builder 以 `package.json` 的 `build` 字段为准，打包 `dist/**/*` 与 `package.json`
- `assets/` 下的音频示例与图标通过 `extraResources` 复制为 `resources/samples/` 与 `resources/app.ico`
- 应用图标取自 `assets/app.ico`（由 `assets/app.png` 转换），用于窗口、任务栏与 exe
- 目标为 `portable`，生成单个免安装 exe，双击即运行

## 3. 本机验证结果

- 已生成 `release/ADOPLAY-0.1.0-portable.exe` 与 `release/win-unpacked/ADOPLAY.exe`。
- 对 `release/win-unpacked/ADOPLAY.exe` 执行 `ADOPLAY_EXE=release/win-unpacked/ADOPLAY.exe ntc ran e2e`，
  56 项检查全部通过（含循环、位置恢复、文件夹导入与在线下载）。
- 对单文件便携版执行同一套检查，并配合 `ADOPLAY_USER_DATA` 指向空目录模拟全新配置
  （没有历史设置、没有日志），56 项同样全部通过，说明：

  | 验证项 | 结果 |
  | --- | --- |
  | 首次启动界面完整、无报错弹窗 | 通过（空配置目录启动） |
  | 加载 3 个示例曲目（MP3 / WAV / OGG） | 通过 |
  | 命令行传入文件夹，递归导入 3 首 | 通过 |
  | 循环模式（单曲 / 列表循环） | 通过 |
  | 从本地 HTTP 地址下载音频并加入列表 | 通过 |
  | 播放 / 暂停 / 续播 / 停止 / 进度跳转 / 音量 / 静音 | 通过 |
  | 自动下一首、列表末尾结束回到停止 | 通过 |
  | 关闭窗口后进程完全退出 | 通过（阶段 D 等待进程退出） |
  | 下次启动恢复列表、当前曲目、音量与每首位置 | 通过（阶段 A2 / B / C） |
  | 媒体控制曲目信息与播放状态 | 通过（Media Session 断言） |
  | 日志文件写入配置目录 | 通过（`adoplay.log` 有启动、打开、播放记录） |

- 示例素材已放入 `resources/samples/`，打包版本能直接读到。
- 便携版单文件能正常解压并启动，参数中的音频文件也能正确传给应用。
- 在空配置目录下对便携版连续运行两次，56 项检查均通过，恢复与清空行为稳定。
- 窗口、任务栏与 exe 已使用 `assets/app.ico`（PowerShell 读取 exe 图标成功）。
- **未在另一台机器上验证**：本机没有第二台干净设备，也没有独立的 Windows 版本，
  因此「未安装 Node / Bun / Electron 的机器」这一项仍待人工确认。

## 4. 打包检查清单

- [ ] 可执行文件能在未安装 Node / Bun / Electron 的机器上启动
      （本机无法验证：没有第二台机器，仅用空配置目录模拟了首次启动）
- [x] 首次启动无报错弹窗，界面完整显示中文（空配置目录已验证）
- [x] 能打开 MP3 与 WAV 两首不同格式的音频并正常出声（打包版自动化已验证）
- [x] 播放 / 暂停 / 停止 / 进度跳转 / 音量 / 静音全部可用（打包版自动化已验证）
- [x] 示例素材随程序分发（`resources/samples/`）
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
