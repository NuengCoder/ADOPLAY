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
- `assets/samples/` 通过 `extraResources` 复制为 `resources/samples/`
- 目标为 `portable`，生成单个免安装 exe，双击即运行

## 3. 本机验证结果

- 已生成 `release/ADOPLAY-0.1.0-portable.exe` 与 `release/win-unpacked/ADOPLAY.exe`。
- 对 `release/win-unpacked/ADOPLAY.exe` 执行 `ADOPLAY_EXE=release/win-unpacked/ADOPLAY.exe ntc ran e2e`，
  28 项检查全部通过，说明打包版本能正常加载界面、播放示例、暂停续播、跳转与自动下一首。
- 示例素材已放入 `resources/samples/`。
- 未在另一台机器上验证，打包清单中的其余项仍需人工确认。

## 4. 打包检查清单

- [ ] 可执行文件能在未安装 Node / Bun / Electron 的机器上启动
- [ ] 首次启动无报错弹窗，界面完整显示中文
- [ ] 能打开 MP3 与 WAV 两首不同格式的音频并正常出声
- [ ] 播放 / 暂停 / 停止 / 进度跳转 / 音量 / 静音全部可用
- [ ] 示例素材随程序分发（`resources/samples/`）
- [ ] 关闭窗口后进程完全退出，任务管理器无残留
- [ ] `%APPDATA%/ADOPLAY/adoplay.log` 中能看到打开、播放、错误等日志

## 5. 音频素材说明

`assets/samples/` 中的三个示例音频由 `scripts/make-samples.ts` 用 ffmpeg 现场合成，
是简单正弦音调，非商业音乐，无版权风险；可在打包前替换为自己的素材。

## 6. 常见问题

| 问题 | 处理 |
| --- | --- |
| 打包报错缺少图标 | 未提供图标时会使用 Electron 默认图标，不影响运行；可补 `build/icon.ico` |
| 双击 exe 后窗口不出现 | 检查是否被杀毒软件拦截；查看 `adoplay.log` 是否有启动记录 |
| 播放无声 | 先检查系统音量与输出设备，再确认文件格式；启动日志中会有「打开文件」记录 |
| 中文文件名乱码 | Windows 终端编码问题，程序内部按 UTF-8 处理；日志文件用 UTF-8 打开 |
