/**
 * Fixed-capacity ring buffer.
 *
 * Telemetry history and the activity log both need bounded retention: an
 * unbounded array is the classic way a long-running monitor becomes the
 * resource problem it was built to detect.
 */
export class RingBuffer<T> {
  private readonly items: (T | undefined)[];
  private nextIndex = 0;
  private size = 0;

  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(`RingBuffer capacity must be a positive integer (got ${capacity})`);
    }
    this.items = new Array<T | undefined>(capacity);
  }

  push(item: T): void {
    this.items[this.nextIndex] = item;
    this.nextIndex = (this.nextIndex + 1) % this.capacity;
    if (this.size < this.capacity) this.size += 1;
  }

  get length(): number {
    return this.size;
  }

  /** Oldest to newest. */
  toArray(): T[] {
    const out: T[] = [];
    const start = (this.nextIndex - this.size + this.capacity) % this.capacity;
    for (let offset = 0; offset < this.size; offset += 1) {
      const item = this.items[(start + offset) % this.capacity];
      if (item !== undefined) out.push(item);
    }
    return out;
  }

  /** Newest first, at most `count` entries. */
  latest(count: number): T[] {
    const all = this.toArray();
    return all.slice(Math.max(0, all.length - count)).reverse();
  }

  clear(): void {
    this.items.fill(undefined);
    this.nextIndex = 0;
    this.size = 0;
  }
}
