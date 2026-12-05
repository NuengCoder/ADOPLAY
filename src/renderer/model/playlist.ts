/** 播放队列 —— 只管数据，不关心界面与播放引擎。 */
import type { Track } from "../../shared/types";

export interface RemoveResult {
  /** 被删除的曲目，索引无效时为 null。 */
  removed: Track | null;
  /** 删除的是否是当前曲目。 */
  removedCurrent: boolean;
}

export class Playlist {
  #tracks: Track[] = [];
  #currentIndex = -1;

  get tracks(): readonly Track[] {
    return this.#tracks;
  }

  get length(): number {
    return this.#tracks.length;
  }

  get currentIndex(): number {
    return this.#currentIndex;
  }

  get current(): Track | null {
    return this.#tracks[this.#currentIndex] ?? null;
  }

  /** 追加曲目，按路径去重。返回真正新增的数量。 */
  add(tracks: readonly Track[]): number {
    let added = 0;
    for (const track of tracks) {
      if (this.#tracks.some((item) => item.path === track.path)) continue;
      this.#tracks.push(track);
      added += 1;
    }
    return added;
  }

  /** 删除指定索引的曲目；若删的是当前曲目，当前索引重置为 -1。 */
  removeAt(index: number): RemoveResult {
    if (index < 0 || index >= this.#tracks.length) {
      return { removed: null, removedCurrent: false };
    }

    const [removed] = this.#tracks.splice(index, 1);
    const removedCurrent = index === this.#currentIndex;

    if (removedCurrent) {
      this.#currentIndex = -1;
    } else if (index < this.#currentIndex) {
      this.#currentIndex -= 1;
    }

    return { removed: removed ?? null, removedCurrent };
  }

  clear(): void {
    this.#tracks = [];
    this.#currentIndex = -1;
  }

  /** 选中指定曲目。 */
  select(index: number): Track | null {
    if (index < 0 || index >= this.#tracks.length) return null;
    this.#currentIndex = index;
    return this.#tracks[index] ?? null;
  }

  hasNext(): boolean {
    return this.#currentIndex >= 0 && this.#currentIndex < this.#tracks.length - 1;
  }

  hasPrev(): boolean {
    return this.#currentIndex > 0;
  }

  /** 选中下一首；末尾返回 null（不循环）。 */
  selectNext(): Track | null {
    if (!this.hasNext()) return null;
    return this.select(this.#currentIndex + 1);
  }

  /** 选中上一首；开头返回 null。 */
  selectPrev(): Track | null {
    if (!this.hasPrev()) return null;
    return this.select(this.#currentIndex - 1);
  }
}
