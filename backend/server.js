require('dotenv').config();
const path = require('path');
const http = require('http');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const { Server } = require('socket.io');

const { connectDB, getDbReady } = require('./config/db');
const { verifyToken, assertAuthConfig } = require('./utils/jwt');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const { apiLimiter, publicReadLimiter, uploadLimiter } = require('./middleware/rateLimiter');
const { requestTimeout } = require('./middleware/timeout');
const { cacheMiddleware } = require('./middleware/cache');
const { sanitizeInput } = require('./middleware/sanitize');
const { csrfProtection } = require('./middleware/csrf');

const app = express();
app.disable('x-powered-by');

const server = http.createServer(app);

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

// Behind a reverse proxy the client IP must come from X-Forwarded-For for rate
// limiting to work. Only enable this when the proxy is trusted.
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  app.set('trust proxy', Number.isFinite(hops) && hops > 0 ? hops : 1);
} else if (process.env.VERCEL) {
  app.set('trust proxy', 1);
}

const io = new Server(server, {
  cors: {
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      cb(new Error('Not allowed by CORS'));
    },
    credentials: true,
  },
});

const getMembershipModel = () => require('./models/Membership');

io.use(async (socket, next) => {
  try {
    const cookieHeader = socket.handshake.headers.cookie || '';
    const tokenCookie = cookieHeader.split(';').map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith('kazemenu_token='));
    if (!tokenCookie) return next(new Error('Authentication required'));

    const token = decodeURIComponent(tokenCookie.slice('kazemenu_token='.length));
    const payload = verifyToken(token);
    const restaurantId = socket.handshake.query.restaurantId;
    if (typeof restaurantId !== 'string' || !mongoose.isValidObjectId(restaurantId)) {
      return next(new Error('Invalid restaurant'));
    }

    await getDbReady();

    // Honour server-side session revocation for sockets too.
    const user = await require('./models/User').findById(payload.sub).select('tokenVersion');
    if (!user || (user.tokenVersion || 0) !== (Number(payload.tv) || 0)) {
      return next(new Error('Session expired'));
    }

    const membership = await getMembershipModel().findOne({
      userId: payload.sub,
      restaurantId,
    });
    if (!membership) return next(new Error('Restaurant access denied'));

    socket.data.restaurantId = restaurantId;
    next();
  } catch {
    next(new Error('Authentication failed'));
  }
});

// Security headers via Helmet. Images are served to the separate frontend
// origin, so the resource policy must allow cross-origin reads.
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));
app.use(helmet.contentSecurityPolicy({
  directives: {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    objectSrc: ["'none'"],
    frameAncestors: ["'none'"],
    formAction: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com'],
    imgSrc: ["'self'", 'data:', 'https:'],
    connectSrc: ["'self'", ...allowedOrigins],
    upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null,
  },
}));
// HSTS is emitted by helmet only over HTTPS; keep it explicit for production.
if (process.env.NODE_ENV === 'production') {
  app.use(helmet.hsts({ maxAge: 15552000, includeSubDomains: true }));
}

app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      cb(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-restaurant-id', 'x-tracking-token', 'x-csrf-token'],
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());

// Request timeout middleware - 30 seconds default
app.use(requestTimeout(Number(process.env.REQUEST_TIMEOUT_MS) || 30000));

// Input hardening (prototype pollution, Mongo operator injection, control chars)
app.use(sanitizeInput);

// CSRF protection for cookie-authenticated state changes.
app.use(csrfProtection);

// Cache only anonymous GET requests (60 second TTL)
app.use(cacheMiddleware(Number(process.env.CACHE_TTL_SECONDS) || 60));

// Rate limiting - apply different limits based on route. The login and
// register routes add the stricter auth limiter themselves, so the CSRF token
// endpoint is not throttled by it.
app.use('/api/uploads', uploadLimiter);         // Stricter for uploads
app.use('/api/public/restaurants', publicReadLimiter); // Reads; orders add their own stricter limit
app.use('/api', apiLimiter);                    // General API limit

app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'KazeMenu Server API is active and running!',
  });
});

app.get('/api/health', async (req, res) => {
  try {
    await getDbReady();
    res.status(200).json({
      success: true,
      message: 'KazeMenu API healthy',
      db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
      time: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({
      success: false,
      message: 'KazeMenu API unhealthy',
      db: 'disconnected',
      time: new Date().toISOString(),
    });
  }
});

app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/restaurant', require('./routes/restaurantRoutes'));
app.use('/api/public/restaurants', require('./routes/publicRestaurantRoutes'));
app.use('/api/uploads', require('./routes/uploadRoutes'));
app.use('/api/menu/categories', require('./routes/categoryRoutes'));
app.use('/api/menu/items', require('./routes/menuItemRoutes'));
app.use('/api/tables', require('./routes/tableRoutes'));
app.use('/api/orders', require('./routes/orderRoutes'));

// Uploaded images are untrusted content: never sniff the type, never run it
// as a document, and never list the directory.
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
  index: false,
  dotfiles: 'deny',
  maxAge: '7d',
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  },
}));

app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

try {
  assertAuthConfig();
} catch (err) {
  console.error(`Refusing to start: ${err.message}`);
  process.exit(1);
}

// Start the HTTP listener immediately so the serverless function does not
// block on MongoDB startup. Real connections are opened lazily by the
// request/socket middleware via getDbReady().
server.listen(PORT, () => {
  console.log(`KazeMenu backend running on port ${PORT}`);
});

// Eagerly connect here only for long-running Node runtimes (local/dev).
// On Vercel this still resolves quickly because connectDB reuses a warm
// connection promise and avoids re-connecting on every invocation.
connectDB()
  .catch((err) => {
    console.error('Failed to connect to MongoDB:', err.message);
  });

// Socket.IO - Restaurant-specific rooms and order events
io.on('connection', (socket) => {
  socket.join(`restaurant-${socket.data.restaurantId}`);
});

// Export io for use in other modules
app.set('io', io);

module.exports = { app, server, io };
