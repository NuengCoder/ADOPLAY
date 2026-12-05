/**
 * 播放器状态机 —— 纯逻辑，不依赖 DOM，便于单元测试。
 *
 * 状态转换表：
 *   空闲   --打开-->   停止
 *   停止   --播放-->   播放中
 *   播放中 --暂停-->   暂停
 *   暂停   --播放-->   播放中
 *   播放中 --停止-->   停止
 *   暂停   --停止-->   停止
 *   播放中 --结束-->   （有下一首）播放中 / 停止
 */
import type { PlayerEvent, PlayerStatus } from "../../shared/types";

export interface TransitionContext {
  /** 播放结束时列表里是否还有下一首。 */
  hasNext?: boolean;
}

export interface TransitionResult {
  changed: boolean;
  from: PlayerStatus;
  to: PlayerStatus;
}

/** 事件是否被允许（不做任何修改）。 */
export function canTransition(
  status: PlayerStatus,
  event: PlayerEvent,
  context: TransitionContext = {},
): boolean {
  return resolve(status, event, context) !== null;
}

function resolve(
  status: PlayerStatus,
  event: PlayerEvent,
  context: TransitionContext,
): PlayerStatus | null {
  switch (status) {
    case "idle":
      return event === "open" ? "stopped" : null;
    case "stopped":
      if (event === "open") return "stopped";
      if (event === "play") return "playing";
      if (event === "error") return "stopped";
      return null;
    case "playing":
      if (event === "open") return "stopped";
      if (event === "pause") return "paused";
      if (event === "stop") return "stopped";
      if (event === "error") return "stopped";
      if (event === "ended") return context.hasNext ? "playing" : "stopped";
      return null;
    case "paused":
      if (event === "open") return "stopped";
      if (event === "play") return "playing";
      if (event === "stop") return "stopped";
      if (event === "error") return "stopped";
      if (event === "ended") return "stopped";
      return null;
  }
}

export class PlayerStateMachine {
  #status: PlayerStatus = "idle";

  get status(): PlayerStatus {
    return this.#status;
  }

  can(event: PlayerEvent, context: TransitionContext = {}): boolean {
    return canTransition(this.#status, event, context);
  }

  /**
   * 执行一次状态转换。非法事件会被忽略（返回 changed: false），
   * 这正是「播放中再次点击播放不会重复播放」的保证。
   */
  transition(event: PlayerEvent, context: TransitionContext = {}): TransitionResult {
    const from = this.#status;
    const to = resolve(from, event, context);
    if (to === null) return { changed: false, from, to: from };
    this.#status = to;
    return { changed: from !== to, from, to };
  }

  reset(): void {
    this.#status = "idle";
  }
}
