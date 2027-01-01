/** A binary heap of numbered things, cheapest first. */
export class MinHeap {
  private readonly entries: [cost: number, item: number][] = [];

  get size(): number {
    return this.entries.length;
  }

  push(cost: number, item: number): void {
    const { entries } = this;
    const entry: [number, number] = [cost, item];
    let i = entries.push(entry) - 1;
    for (let parent = (i - 1) >> 1; i > 0 && entries[parent][0] > cost; parent = (i - 1) >> 1) {
      entries[i] = entries[parent];
      entries[parent] = entry;
      i = parent;
    }
  }

  /** Removes the cheapest. Only call when there's something left. */
  pop(): [cost: number, item: number] {
    const { entries } = this;
    const top = entries[0];
    const last = entries.pop()!;
    if (entries.length === 0) return top;
    let i = 0;
    for (;;) {
      let child = i * 2 + 1;
      if (child + 1 < entries.length && entries[child + 1][0] < entries[child][0]) child++;
      if (child >= entries.length || entries[child][0] >= last[0]) break;
      entries[i] = entries[child];
      i = child;
    }
    entries[i] = last;
    return top;
  }
}
