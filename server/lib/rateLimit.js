/**
 * 轻量内存限流器（单实例部署足够）。限制键空间大小并定时清理，避免被恶意键撑爆内存。
 */
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 30,
  skipSuccessfulRequests = false,
  message = '请求过于频繁，请稍后再试',
  now = () => Date.now(),
} = {}) {
  const buckets = new Map();
  const MAX_KEYS = 10000;

  const prune = (currentTime) => {
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= currentTime) buckets.delete(key);
    }
  };

  const middleware = (req, res, next) => {
    const currentTime = now();
    if (buckets.size > MAX_KEYS) prune(currentTime);
    const key = String(req.ip || req.socket?.remoteAddress || 'unknown');
    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= currentTime) {
      if (buckets.size >= MAX_KEYS) {
        // 键空间满时优先淘汰最早过期的一批
        const oldest = [...buckets.entries()].sort((a, b) => a[1].resetAt - b[1].resetAt).slice(0, 1000);
        for (const [k] of oldest) buckets.delete(k);
      }
      entry = { count: 0, resetAt: currentTime + windowMs };
      buckets.set(key, entry);
    }
    entry.count += 1;

    if (skipSuccessfulRequests) {
      res.once('finish', () => {
        if (res.statusCode < 400 && entry.count > 0) entry.count -= 1;
      });
    }

    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.resetAt - currentTime) / 1000))));
      return res.status(429).json({ error: message });
    }
    next();
  };

  middleware.clear = () => buckets.clear();
  return middleware;
}
