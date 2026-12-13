/**
 * Simple in-memory cache for public GET requests.
 *
 * Only anonymous, cookie-free GET requests are cached. Authenticated responses
 * are never stored, so one tenant can never receive another tenant's cached
 * data. The cache key also includes the host so responses cannot be replayed
 * across origins.
 */
const cache = new Map();
const MAX_ENTRIES = 500;

const isCacheableRequest = (req) => {
  if (req.method !== 'GET') return false;
  if (req.path.startsWith('/api/auth')) return false;
  if (req.headers.authorization) return false;
  if (req.headers['x-restaurant-id']) return false;
  if (req.cookies && req.cookies.kazemenu_token) return false;
  return true;
};

const cacheMiddleware = (ttlSeconds = 60) => {
  return (req, res, next) => {
    if (!isCacheableRequest(req)) return next();

    const key = `${req.headers.host || ''}|${req.baseUrl}${req.originalUrl}`;
    const cached = cache.get(key);
    if (cached && Date.now() - cached.timestamp < ttlSeconds * 1000) {
      res.set('X-Cache', 'HIT');
      return res.status(cached.status).json(cached.data);
    }

    const originalJson = res.json.bind(res);
    res.json = function (data) {
      if (res.statusCode < 400) {
        cache.set(key, { data, status: res.statusCode, timestamp: Date.now() });
        if (cache.size > MAX_ENTRIES) {
          const now = Date.now();
          for (const [entryKey, entry] of cache.entries()) {
            if (now - entry.timestamp > ttlSeconds * 1000) cache.delete(entryKey);
          }
          while (cache.size > MAX_ENTRIES) {
            cache.delete(cache.keys().next().value);
          }
        }
      }
      return originalJson(data);
    };

    next();
  };
};

/**
 * Clear cache entries for a pattern (e.g. after data mutation)
 */
const clearCache = (pattern) => {
  if (!pattern) {
    cache.clear();
    return;
  }
  for (const key of cache.keys()) {
    if (key.includes(pattern)) cache.delete(key);
  }
};

module.exports = { cacheMiddleware, cache, clearCache };
