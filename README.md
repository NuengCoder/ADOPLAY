# ADOPLAY

ADOPLAY 是一个基于 **Electron + TypeScript + Bun** 的桌面音频播放器，界面、菜单与提示均为中文。
项目按 **MVC 分层 + 播放器状态机** 组织，覆盖打开 / 播放 / 暂停 / 停止 / 进度跳转 / 音量 / 播放列表 / 异常处理 / 打包部署的完整闭环。

## 功能

- 打开本地音频文件（MP3 / WAV / OGG / FLAC / M4A），或把文件直接拖进窗口
- 支持命令行 / 「打开方式」直接把音频（或文件夹）交给 ADOPLAY
- 文件夹导入：菜单「打开音频文件夹」或直接把文件夹拖进窗口，递归扫描其中的音频
- 记忆状态：退出时保存播放列表、当前曲目、音量与每首的播放位置，下次启动自动恢复到原位置
  （不自动播放；主动停止或播完的曲目会从头开始）
- 系统媒体控制：通过 Media Session API 把曲目与播放状态同步到系统媒体面板，
  并支持媒体键的播放 / 暂停 / 停止 / 上一首 / 下一首 / 跳转
- 播放 / 暂停 / 停止，严格由状态机驱动，按钮启用状态与状态保持一致
- 播放列表：添加、移除、清空、双击播放、当前曲目高亮
- 进度条与时间标签：播放时实时同步，拖动可跳转
- 音量滑块（0–100）、一键静音 / 恢复
- 播放结束自动切换下一首；循环模式按钮切换「顺序播放 / 单曲循环 / 列表循环」
- 在线下载：菜单或「下载音频」按钮粘贴 http(s) 音频链接，保存到「下载/ADOPLAY」并自动加入列表
- 快捷键：空格 播放/暂停、`Ctrl+O` 打开文件、`Ctrl+Shift+O` 打开文件夹、`Ctrl+D` 下载音频、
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
├─ main/                  # 主进程：窗口、菜单、文件对话框、日志文件
│  ├─ main.ts
│  └─ preload.ts          # contextBridge 暴露最小桥接接口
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
播放中 --结束-->   （有下一首）播放中 /（无下一首）停止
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
```

示例音频会随程序放在 `resources/samples/`。打包检查清单见 [`docs/packaging.md`](docs/packaging.md)。

## 测试

```bash
ntc ran test   # 20 项单元测试
ntc ran e2e    # 56 项端到端检查（7 次真实启动，含循环、位置恢复、文件夹与在线下载；截图）
```

单元测试覆盖状态转换表、非法事件（例如播放中重复点击播放）、播放列表增删与边界、时间格式化。
端到端自检会启动真实窗口，验证播放 / 暂停 / 续播 / 音量 / 静音 / 跳转 / 自动下一首 /
清空列表 / 下次启动恢复列表与音量 / 媒体控制，并确认运行期间没有未捕获异常。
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
