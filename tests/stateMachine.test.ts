/** 状态机单元测试：覆盖状态转换表与非法事件。 */
import { describe, expect, test } from "bun:test";
import { canTransition, PlayerStateMachine } from "../src/renderer/model/stateMachine";

describe("PlayerStateMachine", () => {
  test("初始状态为空闲", () => {
    expect(new PlayerStateMachine().status).toBe("idle");
  });

  test("空闲 --打开--> 停止", () => {
    const machine = new PlayerStateMachine();
    expect(machine.transition("open")).toEqual({ changed: true, from: "idle", to: "stopped" });
  });

  test("停止 --播放--> 播放中", () => {
    const machine = new PlayerStateMachine();
    machine.transition("open");
    expect(machine.transition("play")).toEqual({ changed: true, from: "stopped", to: "playing" });
  });

  test("播放中 --暂停--> 暂停，暂停 --播放--> 播放中", () => {
    const machine = new PlayerStateMachine();
    machine.transition("open");
    machine.transition("play");

    expect(machine.transition("pause").to).toBe("paused");
    expect(machine.transition("play").to).toBe("playing");
  });

  test("播放中 / 暂停 --停止--> 停止", () => {
    const machine = new PlayerStateMachine();
    machine.transition("open");
    machine.transition("play");
    expect(machine.transition("stop").to).toBe("stopped");

    machine.transition("play");
    machine.transition("pause");
    expect(machine.transition("stop").to).toBe("stopped");
  });

  test("播放结束：有下一首保持播放中，无下一首回到停止", () => {
    const machine = new PlayerStateMachine();
    machine.transition("open");
    machine.transition("play");

    expect(machine.transition("ended", { hasNext: true }).to).toBe("playing");
    expect(machine.transition("ended", { hasNext: false }).to).toBe("stopped");
  });

  test("播放中再次点击播放会被忽略，避免重复播放", () => {
    const machine = new PlayerStateMachine();
    machine.transition("open");
    machine.transition("play");

    const result = machine.transition("play");
    expect(result.changed).toBe(false);
    expect(result.from).toBe("playing");
    expect(result.to).toBe("playing");
    expect(machine.status).toBe("playing");
  });

  test("空闲时不允许播放或暂停", () => {
    const machine = new PlayerStateMachine();
    expect(machine.can("play")).toBe(false);
    expect(machine.can("pause")).toBe(false);
    expect(canTransition("idle", "play")).toBe(false);
    expect(canTransition("idle", "open")).toBe(true);
  });

  test("停止状态不允许暂停", () => {
    const machine = new PlayerStateMachine();
    machine.transition("open");
    expect(machine.can("pause")).toBe(false);
  });

  test("播放错误回到停止", () => {
    const machine = new PlayerStateMachine();
    machine.transition("open");
    machine.transition("play");
    expect(machine.transition("error").to).toBe("stopped");
  });

  test("reset 回到空闲", () => {
    const machine = new PlayerStateMachine();
    machine.transition("open");
    machine.transition("play");
    machine.reset();
    expect(machine.status).toBe("idle");
  });
});
