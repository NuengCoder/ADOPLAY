/** 播放列表单元测试：增删、切换与边界情况。 */
import { describe, expect, test } from "bun:test";
import { Playlist } from "../src/renderer/model/playlist";
import { formatTime } from "../src/renderer/model/playerModel";
import type { Track } from "../src/shared/types";

function track(name: string): Track {
  return {
    id: name,
    path: `/music/${name}.mp3`,
    url: `file:///music/${name}.mp3`,
    name,
    format: "MP3",
  };
}

describe("Playlist", () => {
  test("追加曲目并按路径去重", () => {
    const playlist = new Playlist();
    expect(playlist.add([track("a"), track("b")])).toBe(2);
    expect(playlist.add([track("b"), track("c")])).toBe(1);
    expect(playlist.length).toBe(3);
  });

  test("select 越界返回 null", () => {
    const playlist = new Playlist();
    playlist.add([track("a")]);
    expect(playlist.select(-1)).toBeNull();
    expect(playlist.select(3)).toBeNull();
  });

  test("next / prev 在边界返回 null", () => {
    const playlist = new Playlist();
    playlist.add([track("a"), track("b")]);
    playlist.select(0);
    expect(playlist.hasPrev()).toBe(false);
    expect(playlist.selectPrev()).toBeNull();
    expect(playlist.selectNext()?.name).toBe("b");
    expect(playlist.hasNext()).toBe(false);
    expect(playlist.selectNext()).toBeNull();
  });

  test("删除当前曲目会清空当前索引，并标记 removedCurrent", () => {
    const playlist = new Playlist();
    playlist.add([track("a"), track("b"), track("c")]);
    playlist.select(1);

    const result = playlist.removeAt(1);
    expect(result.removed?.name).toBe("b");
    expect(result.removedCurrent).toBe(true);
    expect(playlist.currentIndex).toBe(-1);
    expect(playlist.current).toBeNull();
    expect(playlist.length).toBe(2);
  });

  test("删除当前曲目之前的曲目，当前索引前移", () => {
    const playlist = new Playlist();
    playlist.add([track("a"), track("b"), track("c")]);
    playlist.select(2);

    playlist.removeAt(0);
    expect(playlist.currentIndex).toBe(1);
    expect(playlist.current?.name).toBe("c");
  });

  test("删除越界索引不改变状态", () => {
    const playlist = new Playlist();
    playlist.add([track("a")]);
    expect(playlist.removeAt(5)).toEqual({ removed: null, removedCurrent: false });
    expect(playlist.length).toBe(1);
  });

  test("清空后回到空列表，没有当前曲目", () => {
    const playlist = new Playlist();
    playlist.add([track("a"), track("b")]);
    playlist.select(0);
    playlist.clear();
    expect(playlist.length).toBe(0);
    expect(playlist.current).toBeNull();
    expect(playlist.currentIndex).toBe(-1);
  });
});

describe("formatTime", () => {
  test("秒数格式化为 mm:ss", () => {
    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(9)).toBe("00:09");
    expect(formatTime(65)).toBe("01:05");
    expect(formatTime(225.6)).toBe("03:45");
  });

  test("非法时长返回 00:00", () => {
    expect(formatTime(Number.NaN)).toBe("00:00");
    expect(formatTime(-3)).toBe("00:00");
  });
});
