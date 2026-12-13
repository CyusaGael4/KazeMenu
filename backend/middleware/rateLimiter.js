const rateLimit = require('express-rate-limit');

const windowMs = Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000;

const limiter = (max, message) => rateLimit({
  windowMs,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message },
});

/**
 * General API rate limiter - 300 requests per 15 minutes per IP
 */
const apiLimiter = limiter(
  Number(process.env.RATE_LIMIT_MAX) || 300,
  'Too many requests, please try again later'
);

/**
 * Strict rate limiter for authentication endpoints - 10 requests per 15 minutes per IP
 */
const authLimiter = limiter(
  Number(process.env.AUTH_RATE_LIMIT_MAX) || 10,
  'Too many authentication attempts, please try again later'
);

/**
 * Public read rate limiter - browsing a menu needs many reads per guest.
 */
const publicReadLimiter = limiter(
  Number(process.env.PUBLIC_READ_RATE_LIMIT_MAX) || 240,
  'Too many requests, please try again later'
);

/**
 * Public order creation rate limiter - 30 requests per 15 minutes per IP
 */
const publicOrderLimiter = limiter(
  Number(process.env.PUBLIC_ORDER_RATE_LIMIT_MAX) || 30,
  'Too many orders placed, please try again later'
);

/**
 * Upload rate limiter - 20 requests per 15 minutes per IP
 */
const uploadLimiter = limiter(
  Number(process.env.UPLOAD_RATE_LIMIT_MAX) || 20,
  'Too many upload attempts, please try again later'
);

module.exports = { apiLimiter, authLimiter, publicReadLimiter, publicOrderLimiter, uploadLimiter };
