import crypto from 'crypto';
import { promisify } from 'util';

const pbkdf2 = promisify(crypto.pbkdf2);
export const PBKDF2_ITERATIONS = 210000;
const LEGACY_ITERATIONS = 10000;
const KEY_LENGTH = 64;
const DIGEST = 'sha512';
const PREFIX = 'pbkdf2-sha512';

export async function hashPassword(password, salt = crypto.randomBytes(16).toString('hex'), iterations = PBKDF2_ITERATIONS) {
  const derived = await pbkdf2(String(password), salt, iterations, KEY_LENGTH, DIGEST);
  return `${PREFIX}$${iterations}$${derived.toString('hex')}`;
}

function parseHash(encoded, fallbackSalt) {
  if (typeof encoded !== 'string' || !encoded) return null;
  if (encoded.startsWith(`${PREFIX}$`)) {
    const parts = encoded.split('$');
    const iterRaw = parts[1] || '';
    const hashHex = parts[2] || '';
    if (parts.length !== 3 || !/^\d+$/.test(iterRaw)) return null;
    const iterations = Number(iterRaw);
    if (!Number.isInteger(iterations) || iterations < 1000 || iterations > 1000000 || !/^[0-9a-f]+$/i.test(hashHex)) return null;
    return { iterations, hashHex: hashHex.toLowerCase(), salt: fallbackSalt };
  }
  if (/^[0-9a-f]{128}$/i.test(encoded)) {
    return { iterations: LEGACY_ITERATIONS, hashHex: encoded.toLowerCase(), salt: fallbackSalt };
  }
  return null;
}

export function needsPasswordRehash(encoded) {
  const parsed = parseHash(encoded, '');
  return !parsed || parsed.iterations < PBKDF2_ITERATIONS;
}

export async function verifyPasswordHash(encoded, password, salt) {
  const parsed = parseHash(encoded, salt);
  if (!parsed) return false;
  const derived = await pbkdf2(String(password), parsed.salt, parsed.iterations, KEY_LENGTH, DIGEST);
  const expected = Buffer.from(parsed.hashHex, 'hex');
  if (expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
}

// 登录用户不存在时也做一次等价计算，降低通过响应时间枚举用户名的风险
const DUMMY_HASH = `${PREFIX}$${PBKDF2_ITERATIONS}$${crypto.createHash('sha512').update('xyzw-dummy-password-hash').digest('hex')}`;
export function dummyVerifyPassword(password) {
  return verifyPasswordHash(DUMMY_HASH, password, 'dummy-salt-not-a-real-user');
}
