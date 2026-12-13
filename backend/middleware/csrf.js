const crypto = require('crypto');
const ApiError = require('../utils/ApiError');
const { COOKIE_NAME } = require('../utils/cookies');

/**
 * Signed double-submit CSRF protection.
 *
 * The server stores a signed random token in a readable cookie and also
 * returns the same token in the body of `GET /api/auth/csrf`. The client sends
 * it back in `x-csrf-token` on unsafe requests. The signature stops an attacker
 * from planting their own cookie value, and the comparison stops a request
 * that carries the cookie but not the matching header.
 *
 * The header is required only when the request carries the session cookie,
 * because that is the case where the browser adds credentials on its own.
 */
const CSRF_COOKIE = 'kazemenu_csrf';
const CSRF_HEADER = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const MAX_TOKEN_LENGTH = 256;
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const isProduction = () => process.env.NODE_ENV === 'production';

const getSecret = () => process.env.CSRF_SECRET || process.env.JWT_SECRET;

const sign = (value) => crypto
  .createHmac('sha256', getSecret())
  .update(value)
  .digest('base64url');

const createToken = () => {
  const random = crypto.randomBytes(32).toString('base64url');
  return `${random}.${sign(random)}`;
};

const safeEqual = (left, right) => {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

const isValidToken = (token) => {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) return false;
  const separator = token.lastIndexOf('.');
  if (separator <= 0) return false;
  const random = token.slice(0, separator);
  const mac = token.slice(separator + 1);
  if (!getSecret()) return false;
  return safeEqual(mac, sign(random));
};

const csrfCookieOptions = () => ({
  httpOnly: false, // The frontend script must read this value.
  secure: isProduction(),
  sameSite: isProduction() ? 'none' : 'lax',
  maxAge: TOKEN_TTL_MS,
  path: '/',
});

/**
 * Issues a fresh token and sends it in the cookie. Call it when the session
 * changes (sign-in, sign-out) so a token from before that change cannot be
 * used after it. Returns the new token so the client can adopt it at once.
 */
const rotateCsrfToken = (res) => {
  const token = createToken();
  res.cookie(CSRF_COOKIE, token, csrfCookieOptions());
  return token;
};

const csrfProtection = (req, res, next) => {
  try {
    if (!req.path.startsWith('/api')) return next();
    if (!getSecret()) {
      return next(new ApiError(500, 'Server security is not configured'));
    }

    let token = req.cookies && req.cookies[CSRF_COOKIE];
    if (!isValidToken(token)) {
      token = createToken();
      res.cookie(CSRF_COOKIE, token, csrfCookieOptions());
    }
    req.csrfToken = token;

    if (SAFE_METHODS.has(req.method)) return next();

    const hasSession = Boolean(req.cookies && req.cookies[COOKIE_NAME]);
    if (!hasSession) return next();

    const submitted = req.get(CSRF_HEADER);
    if (!isValidToken(submitted) || !safeEqual(submitted, token)) {
      const err = new ApiError(403, 'Invalid or missing CSRF token');
      err.code = 'CSRF';
      return next(err);
    }
    next();
  } catch (err) {
    next(err);
  }
};

module.exports = {
  csrfProtection,
  csrfCookieOptions,
  rotateCsrfToken,
  CSRF_COOKIE,
  CSRF_HEADER,
};
