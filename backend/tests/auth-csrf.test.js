/**
 * Database-backed check: the CSRF token must rotate on logout and on login,
 * and a token issued before login must not work after it.
 *
 * Runs against an in-memory MongoDB, so no external database is needed.
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.PORT = '0';

const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongo;
let server;
let io;
let base;

const jar = new Map();

const cookieHeader = () => [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');

const captureCookies = (res) => {
  for (const raw of res.headers.getSetCookie()) {
    const pair = raw.split(';')[0];
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    const name = pair.slice(0, index);
    const value = pair.slice(index + 1);
    if (value === '') jar.delete(name);
    else jar.set(name, value);
  }
};

const call = async (path, { method = 'GET', body, csrfToken } = {}) => {
  const headers = {};
  const cookies = cookieHeader();
  if (cookies) headers.cookie = cookies;
  if (body) headers['content-type'] = 'application/json';
  if (csrfToken) headers['x-csrf-token'] = csrfToken;

  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  captureCookies(res);
  const json = await res.json().catch(() => ({}));
  return { res, json };
};

test.before(async () => {
  // Windows and cold CI runners can need longer than the 10 s default.
  mongo = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  process.env.MONGODB_URI = mongo.getUri('kazemenu_test');

  const mod = require('../server');
  server = mod.server;
  io = mod.io;
  if (!server.listening) {
    await new Promise((resolve) => server.once('listening', resolve));
  }
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await mongoose.connection.dropDatabase().catch(() => {});
  await mongoose.disconnect().catch(() => {});
  if (io) await new Promise((resolve) => io.close(resolve));
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongo) await mongo.stop();
});

test('CSRF token rotates on logout and login and old tokens stop working', async () => {
  const first = await call('/api/auth/csrf');
  const startToken = first.json.data.csrfToken;
  const startCookie = jar.get('kazemenu_csrf');
  assert.ok(startToken && startCookie, 'a token and cookie are issued');

  const register = await call('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'rotate@example.com',
      password: 'Password1',
      restaurantName: 'Rotate Kitchen',
      phone: '1234567',
      acceptTerms: true,
      acceptPrivacy: true,
    },
  });
  assert.strictEqual(register.res.status, 201, JSON.stringify(register.json));
  assert.ok(jar.get('kazemenu_token'), 'register sets the session cookie');

  const registerToken = register.json.data.csrfToken;
  const registerCookie = jar.get('kazemenu_csrf');
  assert.notStrictEqual(registerToken, startToken, 'register rotates the token');
  assert.notStrictEqual(registerCookie, startCookie, 'register rotates the cookie');

  const logout = await call('/api/auth/logout', { method: 'POST', csrfToken: registerToken });
  assert.strictEqual(logout.res.status, 200, JSON.stringify(logout.json));
  assert.strictEqual(jar.get('kazemenu_token'), undefined, 'logout clears the session cookie');

  const logoutToken = logout.json.data.csrfToken;
  const logoutCookie = jar.get('kazemenu_csrf');
  assert.notStrictEqual(logoutToken, registerToken, 'logout rotates the token');
  assert.notStrictEqual(logoutCookie, registerCookie, 'logout rotates the cookie');

  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'rotate@example.com', password: 'Password1' },
    csrfToken: logoutToken,
  });
  assert.strictEqual(login.res.status, 200, JSON.stringify(login.json));

  const loginToken = login.json.data.csrfToken;
  const loginCookie = jar.get('kazemenu_csrf');
  assert.notStrictEqual(loginToken, logoutToken, 'login rotates the token');
  assert.notStrictEqual(loginCookie, logoutCookie, 'login rotates the cookie');

  // A token from before login must not pass now that a session cookie exists.
  const staleAttempt = await call('/api/auth/logout', { method: 'POST', csrfToken: logoutToken });
  assert.strictEqual(staleAttempt.res.status, 403, 'the pre-login token is rejected');
  assert.strictEqual(staleAttempt.json.code, 'CSRF');

  const secondLogout = await call('/api/auth/logout', { method: 'POST', csrfToken: loginToken });
  assert.strictEqual(secondLogout.res.status, 200, 'the current token still works');
});
