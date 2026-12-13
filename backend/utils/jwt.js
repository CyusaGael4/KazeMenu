const jwt = require('jsonwebtoken');

const ALGORITHM = 'HS256';
const MIN_SECRET_LENGTH = 32;

const getSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not defined');
  return secret;
};

/**
 * Fail fast at boot instead of signing tokens with a missing or weak secret.
 */
const assertAuthConfig = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not defined');
  }
  if (process.env.NODE_ENV === 'production' && secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET must be at least ${MIN_SECRET_LENGTH} characters in production`);
  }
};

const signToken = (userId, tokenVersion = 0) => {
  return jwt.sign(
    { sub: String(userId), tv: Number(tokenVersion) || 0 },
    getSecret(),
    {
      algorithm: ALGORITHM,
      expiresIn: process.env.JWT_EXPIRES_IN || '7d',
    }
  );
};

const verifyToken = (token) => jwt.verify(token, getSecret(), { algorithms: [ALGORITHM] });

module.exports = { signToken, verifyToken, assertAuthConfig };
