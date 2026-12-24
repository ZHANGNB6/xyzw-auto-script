import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.XYZW_DB_PATH || '';
const DATA_DIR = DB_PATH && DB_PATH !== ':memory:' ? path.dirname(DB_PATH) : path.resolve(__dirname, '..', 'data');
const SECRET_FILE = path.join(DATA_DIR, '.jwt_secret');
const LEGACY_SECRET_FILE = path.resolve(__dirname, '..', 'data', '.jwt_secret');

function resolveJwtSecret() {
  if (process.env.JWT_SECRET) {
    if (process.env.JWT_SECRET.length < 16) {
      console.warn('[auth] JWT_SECRET 长度不足 16 位，存在被暴力猜测风险，建议使用至少 32 位随机密钥');
    }
    return process.env.JWT_SECRET;
  }
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const saved = fs.readFileSync(SECRET_FILE, 'utf8').trim();
      if (saved.length >= 16) return saved;
    }
    // 升级兼容：优先复用旧位置的 secret，并复制到 SQLite 所在的持久化数据目录
    let generated = null;
    if (LEGACY_SECRET_FILE !== SECRET_FILE && fs.existsSync(LEGACY_SECRET_FILE)) {
      const legacy = fs.readFileSync(LEGACY_SECRET_FILE, 'utf8').trim();
      if (legacy.length >= 16) generated = legacy;
    }
    if (!generated) generated = 'xyzw_' + crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(SECRET_FILE), { recursive: true });
    fs.writeFileSync(SECRET_FILE, generated, { mode: 0o600 });
    return generated;
  } catch (err) {
    console.error('[auth] 无法读写 .jwt_secret，已回退到临时随机密钥（重启后所有会话将失效）:', err.message);
    return 'xyzw_' + crypto.randomBytes(32).toString('hex');
  }
}

const JWT_SECRET = resolveJwtSecret();
const TOKEN_EXPIRE = 30 * 24 * 60 * 60 * 1000;

function base64url(str) {
  return Buffer.from(str).toString('base64url');
}

function sign(payload) {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  // exp 沿用毫秒时间戳以兼容已签发会话（非 RFC 7519 秒级）
  const body = base64url(JSON.stringify({ ...payload, exp: Date.now() + TOKEN_EXPIRE }));
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(header + '.' + body).digest('base64url');
  return header + '.' + body + '.' + sig;
}

export function verifyToken(token) {
  if (typeof token !== 'string' || token.length > 8192) return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (header?.alg !== 'HS256' || header?.typ !== 'JWT') return null;
    const expected = crypto.createHmac('sha256', JWT_SECRET).update(parts[0] + '.' + parts[1]).digest('base64url');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(parts[2], 'utf8');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!payload || typeof payload !== 'object' || typeof payload.userId !== 'string' || !payload.userId) return null;
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function createToken(userId, username) {
  return sign({ userId, username });
}

export function createAuthMiddleware(db = null) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: '未登录' });
    }
    const payload = verifyToken(authHeader.slice(7));
    if (!payload) {
      return res.status(401).json({ error: '登录已过期' });
    }
    if (db && typeof db.getUserById === 'function' && !db.getUserById(payload.userId)) {
      return res.status(401).json({ error: '登录已过期' });
    }
    req.userId = payload.userId;
    req.username = payload.username;
    next();
  };
}

export const authMiddleware = createAuthMiddleware(null);
