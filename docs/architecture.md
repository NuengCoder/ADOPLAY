# 架构说明

## 1. 事件驱动模型

桌面应用由事件循环驱动。用户操作（点击、拖动、按键、拖放文件）产生事件，Electron / DOM 把事件派发给
注册的回调；回调不直接改界面，而是调用模型的方法，再由模型发出 `change` / `time` / `error` 事件，
视图收到后刷新。控制流是被动响应式的，而不是自上而下的顺序执行。

```
用户操作（点击/拖动/按键）
      |
      v
事件循环 -> 回调函数（Controller）
      |
      v
模型更新（Model：状态机 + 播放列表 + 引擎）
      |
      v
界面刷新（View：按钮/进度条/列表）
```

## 2. 进程结构

| 进程 | 职责 | 文件 |
| --- | --- | --- |
| 主进程 | 窗口、原生菜单、文件/文件夹对话框、目录递归扫描、日志与状态文件读写 | `src/main/main.ts` |
| 预加载 | `contextBridge` 暴露 `openFiles` / `describePaths` / `log` / 菜单回调等最小接口 | `src/main/preload.ts` |
| 渲染进程 | 全部播放逻辑与中文界面（MVC） | `src/renderer/**` |

安全设置：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，
渲染进程拿不到 Node 与 Electron 对象，只能调用预加载暴露的 API。

主进程 → 渲染进程的方向通过 `menu:action`（`open` / `toggle` / `stop` / `next` / `prev` / `mute`）
与 `files:open`（启动参数中的音频或文件夹）两个事件，这样菜单项、命令行与界面按钮走同一套模型方法，
不会出现两套逻辑。

拖放与「打开文件夹」都先把路径交给主进程的 `files:describe`：主进程会递归扫描文件夹（最多 8 层、
2000 个文件），跳过不支持的扩展名，空文件夹返回一条中文拒绝原因。

## 3. MVC 分层

### Model（`src/renderer/model/`）

- `stateMachine.ts`：纯函数式状态转换表，无 DOM 依赖，可单元测试。
- `playlist.ts`：播放队列数据结构，负责增删、选中、上下首判断，按路径去重。
- `audioEngine.ts`：`HTMLAudioElement` 封装，负责加载、播放、暂停、停止、定位、音量、释放，
  并把 `timeupdate` / `durationchange` / `ended` / `error` 事件翻译成中文错误信息。
- `playerModel.ts`：模型门面。持有状态机、列表与引擎，对外提供 `addTracks`、`play`、`pause`、
  `stop`、`playAt`、`next`、`prev`、`removeAt`、`clear`、`seek`、`setVolume`、`toggleMute`，
  并对外发出 `change` / `time` / `error` 事件。

模型不知道任何控件，只维护状态。

### View（`src/renderer/view/playerView.ts`）

- 通过 `id` 查询控件，渲染状态文本、按钮启用状态、列表与时间标签。
- 列表 DOM 只在「曲目路径集合 + 当前索引」变化时重建，避免每次状态变化都重置滚动位置。
- 拖动进度条时暂停「播放位置 → 进度条」的覆盖，只更新时间标签预览。

### Controller（`src/renderer/controller/playerController.ts`）

- 绑定按钮、列表、进度条、音量条、键盘、拖放与原生菜单事件。
- 把 UI 事件翻译成模型调用；把模型事件转交给视图。
- 处理拖放：`webUtils.getPathForFile` 取真实路径 → 主进程校验格式与存在性 → 加入列表。
- 关闭窗口时调用 `model.release()` 释放音频句柄。

## 4. 资源生命周期

| 时机 | 处理 |
| --- | --- |
| 切换曲目 | 引擎先 `pause`，再替换 `src`，重置播放位置 |
| 停止 | `pause` + `currentTime = 0`，句柄保留以便再次播放 |
| 删除当前曲目 | `release()`：移除 `src` 并重新 `load`，状态转为停止 |
| 清空列表 | `release()` + 状态机 `reset()` 回到空闲 |
| 窗口关闭 | `beforeunload` → `release()` |
| 打开新文件 | 主进程校验路径存在、扩展名受支持、文件非空 |

## 5. 错误与日志

- 主进程：拒绝时返回 `{ name, reason }`（不支持的格式 / 文件不存在 / 文件为空），渲染进程汇总提示。
- 播放引擎：把媒体错误码翻译为中文（解码失败、格式不支持、网络错误等），模型切到停止状态并发出 `error`。
- 日志格式固定为 `时间 级别 事件 详情`，控制台与 `%APPDATA%/ADOPLAY/adoplay.log` 双写。

## 6. 状态持久化

- 位置：`%APPDATA%/ADOPLAY/state.json`，由主进程读写。
- 内容：`{ tracks, currentIndex, volume, positions }`；`positions` 以路径为键保存每首的播放位置（秒），
  只保存路径与位置，不保存音频内容。
- 写入：控制器监听模型 `change`，400ms 防抖后发送 `state:save`；主进程先写 `state.json.tmp`
  再 `rename`，避免中断时留下半个文件；关闭窗口时立即再保存一次。
- 读取：主进程校验 JSON 结构与字段类型（最多 500 首、音量 0–100、索引范围），
  损坏时返回 `null`，按全新启动处理；不会因为状态文件损坏而无法启动。
- 恢复：控制器请求主进程重新校验每个路径（存在、扩展名受支持、非空），再交给 `model.restore()`；
  当前曲目按路径重新定位，找不到则保持未选中；失效文件记 `WARN` 日志后跳过。
- 恢复位置：模型加载当前曲目后，等元数据就绪再定位到该曲目保存的秒数（`#applyPendingSeek`），
  恢复后状态为「停止」，不自动播放；主动「停止」或播放到结尾会清除这首的位置。
- 保存时机：暂停 / 停止 / 切歌 / 关窗时防抖保存，播放中每 5 秒自动保存一次。

## 7. 系统媒体控制

`src/renderer/mediaSession.ts` 把播放器接到 Media Session API：

| 方向 | 内容 |
| --- | --- |
| 播放器 → 系统 | 曲目标题 / 专辑、`playbackState`、`setPositionState`（时长、位置、倍速） |
| 系统 → 播放器 | `play`、`pause`、`stop`、`nexttrack`、`previoustrack`、`seekto` |

环境不支持 `mediaSession` 时只写一条日志并跳过；单个动作不被支持时单独忽略，不影响其他动作。

## 8. 在线下载

- 入口：菜单「从网址下载音频」(Ctrl+D) 或欢迎卡片的「下载音频」按钮，打开页内弹窗输入链接。
- 主进程 `downloadAudio()`：校验 http(s) → `fetch` 流式写入「下载/ADOPLAY」（可用 `ADOPLAY_DOWNLOAD_DIR` 覆盖）→
  根据扩展名或 `Content-Type` 确定格式 → 同名文件自动改名为「名字 (1)」。
- 限制：只接受直接音频链接，不解析网页；单文件最大 200MB；下载中断会删除半个文件。
- 进度：主进程通过 `download:progress` 事件推送百分比，完成后把曲目交给与其它入口相同的 `addTracks`。

## 9. 构建

`scripts/build.ts` 用 Bun 一次完成三件事：

1. `src/main/main.ts` → `dist/main/main.js`（CJS，外部化 `electron`）
2. `src/main/preload.ts` → `dist/main/preload.js`
3. `src/renderer/main.ts` → `dist/renderer/renderer.js`（IIFE，因为 `file://` 页面无法加载 ES module）

最后复制 `index.html` 与 `styles.css`。渲染进程使用经典脚本，避免 `file://` 下模块 CORS 限制。
