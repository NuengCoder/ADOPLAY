# Changelog

All notable changes to this project are documented here.

## [Unreleased]

### Added

- 播放列表与音量持久化：退出时写入 `%APPDATA%/ADOPLAY/state.json`，下次启动恢复曲目、
  当前曲目与音量（不自动播放）；损坏或失效的曲目路径会被跳过，写盘使用临时文件 + 重命名。
- 系统媒体控制（Media Session API）：曲目信息、播放状态与播放位置同步到系统媒体面板，
  并注册播放 / 暂停 / 停止 / 上一首 / 下一首 / 跳转动作。
- 界面改为 Spotify 风格深色仪表盘：左侧导航 + 概览卡片 + 播放列表 + 底部播放条。
- 应用图标：窗口、任务栏与打包 exe 使用 `assets/app.ico`（由 `assets/app.png` 转换）。
- 端到端自检扩展到 42 项，加入关闭窗口后进程退出与全新配置目录校验。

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
