import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import express from '../server/node_modules/express/index.js';
import { authRoutes } from '../server/routes/auth.js';
import { authMiddleware, createAuthMiddleware, createToken, verifyToken } from '../server/lib/auth.js';
import { hashPassword, needsPasswordRehash, verifyPasswordHash } from '../server/lib/passwords.js';
import { createRateLimiter, parseTrustProxy } from '../server/lib/rateLimit.js';

const require = createRequire(import.meta.url);
const Database = require('../server/node_modules/better-sqlite3');
const repoRoot = path.resolve(import.meta.dirname, '..');

function makeAuthDb() {
  const users = [];
  return {
    users,
    getAllUsers: () => users.map(u => ({ id: u.id, username: u.username })),
    getUser: (username) => users.find(u => u.username === username) || null,
    async createUser(username, password) {
      if (users.some(u => u.username === username)) { const e = new Error('unique'); e.code = 'SQLITE_CONSTRAINT_UNIQUE'; throw e; }
      const salt = '0123456789abcdef';
      const user = { id: `u_${users.length + 1}`, username, salt, password_hash: await hashPassword(password, salt) };
      users.push(user);
      return { id: user.id, username: user.username };
    },
    verifyPassword: (user, password) => verifyPasswordHash(user.password_hash, password, user.salt),
    async updatePasswordHash(userId, password) {
      const u = users.find(x => x.id === userId);
      u.salt = 'fedcba9876543210';
      u.password_hash = await hashPassword(password, u.salt);
    },
  };
}

async function startAuthApp(t, db, limiterOptions = {}) {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes(db, limiterOptions));
  app.get('/api/protected', authMiddleware, (req, res) => res.json({ userId: req.userId }));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (method, p, body, token) => {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json(), headers: res.headers };
  };
}

test('password helpers use PBKDF2 210k with async verification and verify legacy hashes', async () => {
  const encoded = await hashPassword('my-password-123', 'abc123salt');
  assert.match(encoded, /^pbkdf2-sha512\$210000\$[0-9a-f]{128}$/);
  assert.equal(needsPasswordRehash(encoded), false);
  assert.equal(await verifyPasswordHash(encoded, 'my-password-123', 'abc123salt'), true);
  assert.equal(await verifyPasswordHash(encoded, 'wrong-password', 'abc123salt'), false);

  const crypto = await import('node:crypto');
  const legacy = crypto.pbkdf2Sync('legacy-pass-1', 'legacy-salt', 10000, 64, 'sha512').toString('hex');
  assert.equal(needsPasswordRehash(legacy), true);
  assert.equal(await verifyPasswordHash(legacy, 'legacy-pass-1', 'legacy-salt'), true);
  // 严格拒绝非十进制或带空白的迭代次数
  assert.equal(needsPasswordRehash(`pbkdf2-sha512$0x33450$${'a'.repeat(128)}`), true);
  assert.equal(needsPasswordRehash(`pbkdf2-sha512$ 210000 $${'a'.repeat(128)}`), true);
  assert.equal(await verifyPasswordHash(`pbkdf2-sha512$0x33450$${'a'.repeat(128)}`, 'x', 's'), false);
});

test('parseTrustProxy safely handles false/0/true/hops and CIDR, and createAuthMiddleware rejects deleted users', async (t) => {
  assert.equal(parseTrustProxy(undefined), false);
  assert.equal(parseTrustProxy(''), false);
  assert.equal(parseTrustProxy('false'), false);
  assert.equal(parseTrustProxy('FALSE'), false);
  assert.equal(parseTrustProxy('0'), false);
  assert.equal(parseTrustProxy('true'), 1);
  assert.equal(parseTrustProxy('1'), 1);
  assert.equal(parseTrustProxy('2'), 2);
  assert.equal(parseTrustProxy('127.0.0.1,10.0.0.0/8'), '127.0.0.1,10.0.0.0/8');

  // 验证 Express 4 可正常编译每一种返回值而不抛错
  for (const raw of [undefined, 'false', '0', 'true', '1', '2', '127.0.0.1']) {
    const a = express();
    a.set('trust proxy', parseTrustProxy(raw));
  }

  // 限流器达到 maxKeys 上限后按 FIFO 淘汰，不崩溃且能持续服务
  const limiter = createRateLimiter({ max: 2, maxKeys: 5, windowMs: 60_000 });
  for (let i = 0; i < 12; i++) {
    let status = 200;
    const req = { ip: `198.51.100.${i}`, socket: {} };
    const res = { setHeader() {}, status(code) { status = code; return this; }, json() { return this; }, once() {} };
    let nextCalled = false;
    limiter(req, res, () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    assert.equal(status, 200);
  }

  // createAuthMiddleware 拒绝已被删除用户的未过期 JWT
  const existingUsers = new Set(['u_alive']);
  const mw = createAuthMiddleware({ getUserById: (id) => (existingUsers.has(id) ? { id } : null) });
  const app = express();
  app.get('/me', mw, (req, res) => res.json({ userId: req.userId }));
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(async () => { server.closeAllConnections?.(); await new Promise(resolve => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const aliveRes = await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${createToken('u_alive', 'a')}` } });
  const goneRes = await fetch(`${base}/me`, { headers: { Authorization: `Bearer ${createToken('u_deleted', 'd')}` } });
  assert.equal(aliveRes.status, 200);
  assert.equal(goneRes.status, 401);
});

test('JWT verification rejects tampered signatures and malformed payloads without throwing', () => {
  const token = createToken('user_1', 'alice');
  assert.equal(verifyToken(token)?.userId, 'user_1');
  const parts = token.split('.');
  const last = parts[2].endsWith('A') ? 'B' : 'A';
  assert.equal(verifyToken(`${parts[0]}.${parts[1]}.${parts[2].slice(0, -1)}${last}`), null);
  const badPayload = Buffer.from('{"foo":"bar"}').toString('base64url');
  assert.equal(verifyToken(`${parts[0]}.${badPayload}.${parts[2]}`), null);
  assert.equal(verifyToken('a.b.c'), null);
  assert.equal(verifyToken(null), null);
});

test('ALLOW_REGISTER tri-state semantics, first-user race protection and JWT-protected me endpoint', async (t) => {
  const prev = process.env.ALLOW_REGISTER;
  t.after(() => { if (prev === undefined) delete process.env.ALLOW_REGISTER; else process.env.ALLOW_REGISTER = prev; });
  delete process.env.ALLOW_REGISTER;
  const db = makeAuthDb();
  const call = await startAuthApp(t, db);

  assert.equal((await call('GET', '/api/auth/status')).data.allowRegister, true);
  assert.equal((await call('POST', '/api/auth/register', { username: 'alice', password: 'short-6ch' })).status, 400);

  // 并发首用户注册只有一个能成功
  const race = await Promise.all([
    call('POST', '/api/auth/register', { username: 'alice', password: 'alice-pass-123' }),
    call('POST', '/api/auth/register', { username: 'bob', password: 'bob-pass-12345' }),
  ]);
  assert.deepEqual(race.map(r => r.status).sort(), [200, 403]);
  const winner = race.find(r => r.status === 200).data;
  assert.equal(db.users.length, 1);
  assert.equal((await call('GET', '/api/protected', undefined, winner.token)).status, 200);
  assert.equal((await call('GET', '/api/auth/status')).data.allowRegister, false);
  assert.equal((await call('POST', '/api/auth/register', { username: 'carol', password: 'carol-pass-123' })).status, 403);

  // ALLOW_REGISTER=false 在没有任何用户时也彻底关闭
  db.users.length = 0;
  process.env.ALLOW_REGISTER = 'false';
  assert.equal((await call('GET', '/api/auth/status')).data.allowRegister, false);
  assert.equal((await call('POST', '/api/auth/register', { username: 'alice', password: 'alice-pass-123' })).status, 403);

  // ALLOW_REGISTER=true 在已有用户时也允许注册
  process.env.ALLOW_REGISTER = 'true';
  assert.equal((await call('POST', '/api/auth/register', { username: 'alice', password: 'alice-pass-123' })).status, 200);
});

test('login rate limit returns 429 with Retry-After and legacy hash is upgraded on login', async (t) => {
  const prev = process.env.ALLOW_REGISTER;
  t.after(() => { if (prev === undefined) delete process.env.ALLOW_REGISTER; else process.env.ALLOW_REGISTER = prev; });
  process.env.ALLOW_REGISTER = 'false';

  const db = makeAuthDb();
  const crypto = await import('node:crypto');
  const legacy = crypto.pbkdf2Sync('legacy-pass-123', 'saltsalt', 10000, 64, 'sha512').toString('hex');
  db.users.push({ id: 'legacy-u', username: 'legacy', salt: 'saltsalt', password_hash: legacy });
  const call = await startAuthApp(t, db, { loginMax: 3, loginWindowMs: 60_000 });

  assert.equal((await call('POST', '/api/auth/login', { username: 'legacy', password: 'legacy-pass-123' })).status, 200);
  assert.match(db.getUser('legacy').password_hash, /^pbkdf2-sha512\$210000\$/);
  assert.equal(await db.verifyPassword(db.getUser('legacy'), 'legacy-pass-123'), true);

  const limitDb = makeAuthDb();
  await limitDb.createUser('limiter', 'correct-horse-battery');
  const limitCall = await startAuthApp(t, limitDb, { loginMax: 3, loginWindowMs: 60_000 });
  for (let i = 0; i < 3; i++) {
    assert.equal((await limitCall('POST', '/api/auth/login', { username: 'limiter', password: 'wrong-password' })).status, 401);
  }
  const blocked = await limitCall('POST', '/api/auth/login', { username: 'limiter', password: 'wrong-password' });
  assert.equal(blocked.status, 429);
  assert(Number(blocked.headers.get('retry-after')) > 0);
  // 另一独立限流桶：在尚未触发封禁前，成功登录不消耗失败额度
  const okDb = makeAuthDb();
  await okDb.createUser('legit', 'correct-horse-battery');
  const okCall = await startAuthApp(t, okDb, { loginMax: 3, loginWindowMs: 60_000 });
  for (let i = 0; i < 5; i++) {
    assert.equal((await okCall('POST', '/api/auth/login', { username: 'legit', password: 'correct-horse-battery' })).status, 200);
  }
});

test('SQLite migrates legacy global KV key to per-user composite key and persists JWT secret beside DB', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xyzw-db-sec-'));
  try {
    const dbPath = path.join(tmp, 'data', 'xyzw.db');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const seed = new Database(dbPath);
    seed.exec(`CREATE TABLE kv (key TEXT PRIMARY KEY, user_id TEXT NOT NULL DEFAULT '', value TEXT); INSERT INTO kv (key, user_id, value) VALUES ('shared', 'u1', '"old"');`);
    seed.close();

    const script = `
      import fs from 'node:fs';
      const { db } = await import(${JSON.stringify(pathToFileURL(path.join(repoRoot, 'server/lib/db.js')).href)});
      db.setKV('shared', 'one', 'u1');
      db.setKV('shared', 'two', 'u2');
      if (db.getKV('shared', 'u1') !== 'one' || db.getKV('shared', 'u2') !== 'two') throw new Error('kv isolation failed');
      db.deleteKV('shared', 'u1');
      if (db.getKV('shared', 'u1') !== undefined || db.getKV('shared', 'u2') !== 'two') throw new Error('kv delete isolation failed');
      const created = await db.createUser('tester', 'tester-password-123');
      if (!await db.verifyPassword(db.getUser('tester'), 'tester-password-123')) throw new Error('password verify failed');
      const { createToken, verifyToken } = await import(${JSON.stringify(pathToFileURL(path.join(repoRoot, 'server/lib/auth.js')).href)});
      const token = createToken(created.id, created.username);
      if (verifyToken(token)?.userId !== created.id) throw new Error('jwt roundtrip failed');
      fs.writeFileSync(${JSON.stringify(path.join(tmp, 'result.json'))}, JSON.stringify({ ok: true }));
    `;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: repoRoot,
      env: { ...process.env, XYZW_DB_PATH: dbPath, JWT_SECRET: '' },
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, `${run.stderr}\n${run.stdout}`);
    assert.equal(fs.existsSync(path.join(tmp, 'data', '.jwt_secret')), true, 'JWT secret should live in persistent DB directory');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
