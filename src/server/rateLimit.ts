// In-memory sliding window (replaces PHP /tmp/gm_rl files). Single-node only.
const buckets = new Map<string, number[]>();
let lastPrune = 0;

export function rateLimit(bucket: string, max: number, windowSec: number, nowMs = Date.now()): boolean {
  const cutoff = nowMs - windowSec * 1000;
  const hits = (buckets.get(bucket) ?? []).filter((t) => t > cutoff);
  if (hits.length >= max) {
    buckets.set(bucket, hits);
    return false;
  }
  hits.push(nowMs);
  buckets.set(bucket, hits);
  if (nowMs - lastPrune > 60_000) {
    lastPrune = nowMs;
    for (const [k, v] of buckets) {
      const kept = v.filter((t) => t > nowMs - 3600_000);
      if (kept.length) buckets.set(k, kept);
      else buckets.delete(k);
    }
  }
  return true;
}

export function resetRateLimits(): void {
  buckets.clear();
}
