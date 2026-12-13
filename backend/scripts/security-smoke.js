process.env.JWT_SECRET = 'x'.repeat(40);
process.env.NODE_ENV = 'test';

const assert = require('assert');
const express = require('express');
const { sanitizeInput } = require('../middleware/sanitize');
const { csrfProtection } = require('../middleware/csrf');
const { cacheMiddleware } = require('../middleware/cache');
const { escapeRegex } = require('../utils/escapeRegex');
const { signToken, verifyToken } = require('../utils/jwt');
const upload = require('../middleware/upload');

const app = express();
app.use(express.json());
app.use(require('cookie-parser')());
app.use(sanitizeInput);
app.use(csrfProtection);
app.use(cacheMiddleware(60));
let counter = 0;
app.get('/api/public/restaurants/x/menu', (req, res) => res.json({ q: req.query, n: ++counter }));
app.get('/api/auth/csrf', (req, res) => res.json({ success: true, data: { csrfToken: req.csrfToken } }));
app.get('/api/rotate', (req, res) => res.json({
  success: true,
  data: { csrfToken: require('../middleware/csrf').rotateCsrfToken(res) },
}));
app.post('/api/echo', (req, res) => res.json({ body: req.body }));
app.use(require('../middleware/errorHandler').notFound);
app.use(require('../middleware/errorHandler').errorHandler);

const server = app.listen(0, async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const results = [];
  const check = (name, fn) => {
    try { fn(); results.push(`PASS ${name}`); } catch (e) { results.push(`FAIL ${name}: ${e.message}`); }
  };

  // 1. Query hardening
  const q1 = await fetch(`${base}/api/public/restaurants/x/menu?$where=1&a.b=2&search=%00hello&ok=1`);
  const q1Body = await q1.json();
  check('operator/dotted query keys dropped', () => {
    assert.strictEqual(q1Body.q.$where, undefined);
    assert.strictEqual(q1Body.q['a.b'], undefined);
    assert.strictEqual(q1Body.q.search, 'hello');
    assert.strictEqual(q1Body.q.ok, '1');
  });

  // 2. Anonymous cache reuse
  const cacheUrl = `${base}/api/public/restaurants/x/menu?cache=1`;
  const q2 = await fetch(cacheUrl);
  const q2Body = await q2.json();
  const q3 = await fetch(cacheUrl);
  const q3Body = await q3.json();
  check('anonymous GET is cached', () => {
    assert.strictEqual(q3.headers.get('x-cache'), 'HIT');
    assert.strictEqual(q2Body.n, q3Body.n);
  });

  // 3. Authenticated requests are never cached
  const a1 = await fetch(cacheUrl, { headers: { cookie: 'kazemenu_token=abc' } });
  const a1Body = await a1.json();
  const a2 = await fetch(cacheUrl, { headers: { cookie: 'kazemenu_token=abc' } });
  const a2Body = await a2.json();
  check('authenticated GET bypasses cache', () => {
    assert.strictEqual(a1.headers.get('x-cache'), null);
    assert.notStrictEqual(a1Body.n, a2Body.n);
  });

  // 4. Body hardening (prototype pollution + operators)
  const p1 = await fetch(`${base}/api/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'ok\u0000', nested: { $gt: 1, keep: 2 }, '__proto__': { polluted: true } }),
  });
  const p1Body = await p1.json();
  check('body operator keys and null bytes removed', () => {
    assert.strictEqual(p1Body.body.nested.$gt, undefined);
    assert.strictEqual(p1Body.body.nested.keep, 2);
    assert.strictEqual(p1Body.body.name, 'ok');
    assert.strictEqual({}.polluted, undefined);
  });

  // 5. Regex escaping
  check('regex metacharacters escaped', () => {
    assert.strictEqual(escapeRegex('a.*b(c)'), 'a\\.\\*b\\(c\\)');
    assert.strictEqual(escapeRegex('plain'), 'plain');
  });

  // 6. JWT round trip with token version
  check('jwt round trip keeps token version', () => {
    const token = signToken('507f1f77bcf86cd799439011', 3);
    const payload = verifyToken(token);
    assert.strictEqual(payload.sub, '507f1f77bcf86cd799439011');
    assert.strictEqual(payload.tv, 3);
  });

  // 7. Upload MIME gate
  check('upload rejects non-image and svg', () => {
    let rejected = null;
    upload.fileFilter({}, { mimetype: 'text/html', originalname: 'x.html' }, (err, ok) => {
      rejected = { err, ok };
    });
    assert.ok(rejected.err);
    assert.strictEqual(rejected.err.statusCode, 400);
    let accepted = null;
    upload.fileFilter({}, { mimetype: 'image/png', originalname: 'x.png' }, (err, ok) => {
      accepted = { err, ok };
    });
    assert.strictEqual(accepted.err, null);
    assert.strictEqual(accepted.ok, true);
  });

  // 8. CSRF: a cookie-authenticated POST needs the matching token
  const csrf1 = await fetch(`${base}/api/auth/csrf`);
  const csrf1Body = await csrf1.json();
  const csrfToken = csrf1Body.data.csrfToken;
  const csrfCookie = (csrf1.headers.getSetCookie() || [])
    .find((cookie) => cookie.startsWith('kazemenu_csrf='));
  const sessionCookies = `kazemenu_token=session; ${String(csrfCookie).split(';')[0]}`;

  check('csrf token is signed and returned', () => {
    assert.ok(typeof csrfToken === 'string' && csrfToken.includes('.'));
    assert.ok(csrfCookie);
  });

  const noHeader = await fetch(`${base}/api/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: sessionCookies },
    body: JSON.stringify({ ok: true }),
  });
  const noHeaderBody = await noHeader.json();
  check('cookie-auth POST without token is rejected', () => {
    assert.strictEqual(noHeader.status, 403);
    assert.strictEqual(noHeaderBody.code, 'CSRF');
  });

  const wrongHeader = await fetch(`${base}/api/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: sessionCookies, 'x-csrf-token': 'forged.value' },
    body: JSON.stringify({ ok: true }),
  });
  check('cookie-auth POST with forged token is rejected', () => {
    assert.strictEqual(wrongHeader.status, 403);
  });

  const goodHeader = await fetch(`${base}/api/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: sessionCookies, 'x-csrf-token': csrfToken },
    body: JSON.stringify({ ok: true }),
  });
  const goodHeaderBody = await goodHeader.json();
  check('cookie-auth POST with matching token is accepted', () => {
    assert.strictEqual(goodHeader.status, 200);
    assert.deepStrictEqual(goodHeaderBody.body, { ok: true });
  });

  const guest = await fetch(`${base}/api/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ guest: true }),
  });
  check('guest POST without session cookie still works', () => {
    assert.strictEqual(guest.status, 200);
  });

  // 9. CSRF token rotates with the session
  const rotated = await fetch(`${base}/api/rotate`, { headers: { cookie: sessionCookies } });
  const rotatedBody = await rotated.json();
  const rotatedToken = rotatedBody.data.csrfToken;
  const rotatedCookie = (rotated.headers.getSetCookie() || [])
    .find((cookie) => cookie.startsWith('kazemenu_csrf='));
  const rotatedCookies = `kazemenu_token=session; ${String(rotatedCookie).split(';')[0]}`;

  check('rotation issues a new token and cookie', () => {
    assert.ok(rotatedToken && rotatedToken !== csrfToken);
    assert.ok(rotatedCookie && rotatedCookie !== csrfCookie);
  });

  const oldTokenWithNewCookie = await fetch(`${base}/api/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: rotatedCookies, 'x-csrf-token': csrfToken },
    body: JSON.stringify({ ok: true }),
  });
  check('pre-rotation token is rejected after rotation', () => {
    assert.strictEqual(oldTokenWithNewCookie.status, 403);
  });

  const newTokenWithNewCookie = await fetch(`${base}/api/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: rotatedCookies, 'x-csrf-token': rotatedToken },
    body: JSON.stringify({ ok: true }),
  });
  check('rotated token is accepted', () => {
    assert.strictEqual(newTokenWithNewCookie.status, 200);
  });

  console.log(results.join('\n'));
  server.close();
  if (results.some((line) => line.startsWith('FAIL'))) process.exitCode = 1;
});
