// Lightweight in-memory sliding-window rate limiter per client IP.
export function createRateLimiter({ windowMs = 60_000, max = 30, name = 'api' } = {}) {
  const hits = new Map();

  // Periodically prune stale IP buckets so memory stays bounded
  const cleanup = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, timestamps] of hits) {
      const recent = timestamps.filter((t) => t > cutoff);
      if (recent.length === 0) hits.delete(ip);
      else hits.set(ip, recent);
    }
  }, Math.max(windowMs, 60_000));
  if (cleanup.unref) cleanup.unref();

  return function rateLimitMiddleware(req, res, next) {
    const forwarded = req.headers['x-forwarded-for'];
    const ip =
      (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) ||
      req.headers['x-real-ip'] ||
      req.ip ||
      req.socket?.remoteAddress ||
      'unknown';

    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = hits.get(ip) || [];
    const recent = prev.filter((t) => t > cutoff);

    if (recent.length >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: 'RATE_LIMITED',
        message: `Too many requests (${name}). Try again in ${retryAfterSec}s.`,
      });
    }

    recent.push(now);
    hits.set(ip, recent);
    next();
  };
}
