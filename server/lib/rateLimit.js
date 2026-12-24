/**
 * 轻量内存限流器（单实例部署足够）。限制键空间大小并定时清理，避免被恶意键撑爆内存。
 */
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 30,
  skipSuccessfulRequests = false,
  message = '请求过于频繁，请稍后再试',
  maxKeys = 10000,
  now = () => Date.now(),
} = {}) {
  const buckets = new Map();
  let lastPruneAt = 0;

  const prune = (currentTime) => {
    lastPruneAt = currentTime;
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= currentTime) buckets.delete(key);
    }
  };

  const middleware = (req, res, next) => {
    const currentTime = now();
    if (buckets.size >= maxKeys && currentTime - lastPruneAt >= 1000) prune(currentTime);
    const key = String(req.ip || req.socket?.remoteAddress || 'unknown');
    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= currentTime) {
      if (buckets.size >= maxKeys) {
        // 按 Map 插入顺序（FIFO）淘汰最早创建的一批，避免全表 sort 引发 CPU 抖动
        let removed = 0;
        const evictCount = Math.max(1, Math.min(1000, Math.floor(maxKeys / 10)));
        for (const k of buckets.keys()) {
          buckets.delete(k);
          removed += 1;
          if (removed >= evictCount) break;
        }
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

/**
 * 解析 TRUST_PROXY 环境变量：
 * - 未设置 / '' / 'false' / '0' -> false（不信任 X-Forwarded-For，避免传字符串 'false' 给 Express 抛错）
 * - 'true' -> 1（默认单层反代，避免无限制信任伪造头）
 * - 纯数字 -> 对应跳数整数
 * - 其他 -> 原样作为 IP/CIDR 列表传给 Express
 */
export function parseTrustProxy(raw) {
  const value = String(raw ?? '').trim();
  if (!value || value.toLowerCase() === 'false' || value === '0') return false;
  if (value.toLowerCase() === 'true') return 1;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}
