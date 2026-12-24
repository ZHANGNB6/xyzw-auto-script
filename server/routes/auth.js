import { Router } from 'express';
import { authMiddleware, createToken } from '../lib/auth.js';
import { needsPasswordRehash } from '../lib/passwords.js';
import { createRateLimiter } from '../lib/rateLimit.js';
import { dummyVerifyPassword } from '../lib/passwords.js';

export function authRoutes(db, options = {}) {
  const r = Router();
  const loginLimiter = options.loginLimiter || createRateLimiter({
    windowMs: options.loginWindowMs ?? 15 * 60 * 1000,
    max: options.loginMax ?? 30,
    skipSuccessfulRequests: true,
    message: '登录尝试过于频繁，请稍后再试',
  });
  const registerLimiter = options.registerLimiter || createRateLimiter({
    windowMs: options.registerWindowMs ?? 60 * 60 * 1000,
    max: options.registerMax ?? 10,
    message: '注册请求过于频繁，请稍后再试',
  });

  const isRegistrationAllowed = () => {
    const flag = String(process.env.ALLOW_REGISTER ?? '').trim().toLowerCase();
    if (flag === 'true' || flag === '1') return true;
    if (flag === 'false' || flag === '0') return false;
    const users = db.getAllUsers();
    return !users || users.length === 0;
  };

  // 串行化注册流程，避免并发请求同时通过“首个用户”检查或绕过检查间隙
  let registerQueue = Promise.resolve();
  const enqueueRegister = (task) => {
    const next = registerQueue.then(task, task);
    registerQueue = next.catch(() => {});
    return next;
  };

  r.get('/status', (_req, res) => {
    const users = db.getAllUsers();
    res.json({
      hasUsers: Boolean(users && users.length > 0),
      allowRegister: isRegistrationAllowed(),
    });
  });

  r.get('/me', authMiddleware, (req, res) => {
    res.json({ userId: req.userId, username: req.username });
  });

  r.post('/register', registerLimiter, async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password) return res.status(400).json({ error: '用户名和密码必填' });
    if (username.length < 2 || username.length > 20 || /[\u0000-\u001f\u007f]/.test(username)) return res.status(400).json({ error: '用户名2-20个字符，且不能包含控制字符' });
    if (password.length < 12 || password.length > 128) return res.status(400).json({ error: '密码长度须为12-128位' });

    try {
      const outcome = await enqueueRegister(async () => {
        if (!isRegistrationAllowed()) {
          return { status: 403, body: { error: '当前站点已关闭注册，请使用已有账号登录（首次初始化请勿设置 ALLOW_REGISTER=false）' } };
        }
        if (db.getUser(username)) return { status: 409, body: { error: '用户名已存在' } };
        const user = await db.createUser(username, password);
        return { status: 200, body: { token: createToken(user.id, user.username), userId: user.id, username: user.username } };
      });
      return res.status(outcome.status).json(outcome.body);
    } catch (error) {
      if (String(error?.code || '').includes('SQLITE_CONSTRAINT')) return res.status(409).json({ error: '用户名已存在' });
      console.error('[auth] 注册失败:', error.message);
      return res.status(500).json({ error: '注册失败，请稍后重试' });
    }
  });

  r.post('/login', loginLimiter, async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password || password.length > 256) return res.status(401).json({ error: '用户名或密码错误' });
    try {
      const user = db.getUser(username);
      let valid = false;
      if (user) valid = Boolean(await db.verifyPassword(user, password));
      else await dummyVerifyPassword(password);
      if (!user || !valid) return res.status(401).json({ error: '用户名或密码错误' });
      if (needsPasswordRehash(user.password_hash) && typeof db.updatePasswordHash === 'function') {
        try { await db.updatePasswordHash(user.id, password); }
        catch (error) { console.error('[auth] 密码哈希升级失败:', error.message); }
      }
      const token = createToken(user.id, user.username);
      return res.json({ token, userId: user.id, username: user.username });
    } catch (error) {
      console.error('[auth] 登录失败:', error.message);
      return res.status(500).json({ error: '登录失败，请稍后重试' });
    }
  });

  return r;
}
