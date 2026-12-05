/**
 * 系统媒体控制（Media Session API）—— 把媒体键与任务栏媒体控制接到模型上。
 * 不支持的平台会自动跳过，播放器功能不受影响。
 */
import type { PlayerModel } from "./model/playerModel";
import { log } from "./log";

interface TimeLike {
  currentTime: number;
  duration: number;
}

export function setupMediaSession(model: PlayerModel): void {
  if (!("mediaSession" in navigator)) {
    log("INFO", "媒体控制", "当前环境不支持 Media Session");
    return;
  }

  const session = navigator.mediaSession;

  const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
    ["play", () => void model.play()],
    ["pause", () => model.pause()],
    ["stop", () => model.stop()],
    ["nexttrack", () => void model.next()],
    ["previoustrack", () => void model.prev()],
    [
      "seekto",
      (details) => {
        if (typeof details.seekTime === "number") model.seek(details.seekTime);
      },
    ],
  ];

  for (const [action, handler] of actions) {
    try {
      session.setActionHandler(action, handler);
    } catch {
      // 某些平台不支持个别动作，忽略即可。
    }
  }

  const updatePosition = (time: TimeLike): void => {
    if (!(time.duration > 0)) return;
    try {
      session.setPositionState({
        duration: time.duration,
        position: Math.min(Math.max(time.currentTime, 0), time.duration),
        playbackRate: 1,
      });
    } catch {
      // 位置状态非法时跳过。
    }
  };

  let lastTrackPath = "\0";

  model.on("change", () => {
    const snapshot = model.snapshot;
    const track = snapshot.current;

    if ((track?.path ?? "") !== lastTrackPath) {
      lastTrackPath = track?.path ?? "";
      session.metadata = track
        ? new MediaMetadata({
            title: track.name,
            artist: "ADOPLAY 桌面音频播放器",
            album: `${track.format} · ${track.name}`,
          })
        : null;
      log("INFO", "媒体控制", track ? `更新曲目信息：${track.name}` : "清除曲目信息");
    }

    session.playbackState =
      snapshot.status === "playing" ? "playing" : snapshot.status === "paused" ? "paused" : "none";

    updatePosition(snapshot);
  });

  model.on("time", (time) => updatePosition(time));

  log("INFO", "媒体控制", "已注册播放 / 暂停 / 停止 / 上一首 / 下一首 / 跳转");
}
