/**
 * Request input hardening.
 *
 * - Drops prototype pollution keys (`__proto__`, `constructor`, `prototype`).
 * - Drops MongoDB operator keys (`$gt`, `$ne`, ...) and dotted paths so client
 *   input can never be interpreted as a query operator (NoSQL injection).
 * - Removes null bytes and control characters from strings.
 *
 * Output encoding is handled at the edges: React escapes all rendered values
 * and the API only returns JSON with `X-Content-Type-Options: nosniff`.
 * Storing HTML entities here would corrupt data and does not stop XSS.
 */
const MAX_DEPTH = 8;
const MAX_ARRAY_LENGTH = 500;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

const isUnsafeKey = (key) => (
  FORBIDDEN_KEYS.has(key) || key.startsWith('$') || key.includes('.')
);

const cleanString = (value) => value.replace(CONTROL_CHARS, '');

const sanitizeValue = (value, depth) => {
  if (typeof value === 'string') return cleanString(value);
  if (typeof value !== 'object' || value === null) return value;
  if (depth >= MAX_DEPTH) return undefined;

  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ARRAY_LENGTH)
      .map((entry) => sanitizeValue(entry, depth + 1))
      .filter((entry) => entry !== undefined);
  }

  const result = {};
  for (const [key, entry] of Object.entries(value)) {
    if (isUnsafeKey(key)) continue;
    const cleaned = sanitizeValue(entry, depth + 1);
    if (cleaned !== undefined) result[key] = cleaned;
  }
  return result;
};

const sanitizeInput = (req, res, next) => {
  try {
    if (req.body && typeof req.body === 'object') req.body = sanitizeValue(req.body, 0) || {};

    for (const source of ['query', 'params']) {
      if (!req[source] || typeof req[source] !== 'object') continue;
      const cleaned = sanitizeValue(req[source], 0) || {};
      // Express exposes req.query as a prototype getter that parses the URL on
      // every access, so the sanitized copy must shadow it on the request.
      Object.defineProperty(req, source, {
        value: cleaned,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    }
    next();
  } catch (err) {
    next(err);
  }
};

module.exports = { sanitizeInput, isUnsafeKey };
