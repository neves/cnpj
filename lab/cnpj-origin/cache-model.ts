// Synthetic LRU with no expiry within the month. This is not a Cloudflare trace.
class LRU {
  private entries = new Map<number, number>();
  private keys = new Int32Array(50001);
  private newer = new Int32Array(50001);
  private older = new Int32Array(50001);
  // 0 is the sentinel. newer[0] is the oldest slot, older[0] the newest.
  visit(key: number) {
    let slot = this.entries.get(key);
    const hit = slot !== undefined;
    if (slot === undefined && this.entries.size < 50000) {
      slot = this.entries.size + 1;
    } else {
      if (slot === undefined) {
        slot = this.newer[0];
        this.entries.delete(this.keys[slot]);
      }
      this.newer[this.older[slot]] = this.newer[slot];
      this.older[this.newer[slot]] = this.older[slot];
    }
    this.older[slot] = this.older[0];
    this.newer[this.older[0]] = slot;
    this.newer[slot] = 0;
    this.older[0] = slot;
    this.keys[slot] = key;
    this.entries.set(key, slot);
    return hit;
  }
}

for (const skew of [0, 0.8, 0.99]) {
  for (const locations of [1, 10]) {
    let seed = 202612;
    function random() {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    }
    const caches = Array.from({ length: locations }, () => new LRU());
    const requests = 1_000_000;
    let hits = 0;
    const start = performance.now();
    for (let i = 0; i < requests; i++) {
      if (!(i % 10000) && performance.now() - start > 7000) {
        console.log({ skew, locations, processed: i, hits });
        process.exit(124);
      }
      const cache = caches[Math.floor(random() * locations)];
      const key =
        random() < skew
          ? Math.floor(random() * 10000)
          : Math.floor(random() * 74791845);
      if (cache.visit(key)) hits++;
    }
    console.log({ skew, locations, hits, origin: requests - hits });
  }
}
