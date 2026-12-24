import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';
import { promisify } from 'util';

const lookupAll = promisify(dns.lookup);
const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];
const BLOCKED_HOSTNAMES = new Set(['localhost', 'metadata.google.internal', 'metadata']);

function stripBrackets(hostname) {
  return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
}

function ipv4Bytes(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const bytes = parts.map(p => (/^(0|[1-9]\d{0,2})$/.test(p) ? Number(p) : NaN));
  return bytes.every(n => Number.isInteger(n) && n >= 0 && n <= 255) ? bytes : null;
}

export function ipv6Bytes(input) {
  const ip = input.split('%')[0].toLowerCase();
  if (!ip.includes(':')) return null;
  const parts = ip.split('::');
  if (parts.length > 2) return null;
  const parseGroups = (section) => {
    if (!section) return [];
    const tokens = section.split(':').filter(Boolean);
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const v4 = ipv4Bytes(token);
        if (!v4) return null;
        out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
        out.push(parseInt(token, 16));
      }
    }
    return out;
  };
  const head = parseGroups(parts[0]);
  const tail = parts.length === 2 ? parseGroups(parts[1]) : [];
  if (head === null || tail === null) return null;
  const missing = 8 - head.length - tail.length;
  if ((parts.length === 2 && missing < 1) || (parts.length === 1 && missing !== 0)) return null;
  const groups = [...head, ...Array(Math.max(0, missing)).fill(0), ...tail];
  if (groups.length !== 8) return null;
  const bytes = [];
  for (const group of groups) bytes.push(group >> 8, group & 0xff);
  return bytes;
}

export function isPrivateOrReservedIp(rawIp) {
  const ip = stripBrackets(String(rawIp || '')).split('%')[0];
  if (net.isIPv4(ip)) {
    const b = ipv4Bytes(ip);
    if (!b) return true;
    const [a, second, c] = b;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && second >= 64 && second <= 127) || // CGNAT
      (a === 169 && second === 254) || // link-local / 云元数据 169.254.169.254
      (a === 172 && second >= 16 && second <= 31) ||
      (a === 192 && second === 0 && c === 0) ||
      (a === 192 && second === 0 && c === 2) ||
      (a === 192 && second === 88 && c === 99) ||
      (a === 192 && second === 168) ||
      (a === 198 && (second === 18 || second === 19)) ||
      (a === 198 && second === 51 && c === 100) ||
      (a === 203 && second === 0 && c === 113) ||
      a >= 224 // 组播、保留与受限广播
    );
  }
  if (net.isIPv6(ip)) {
    const b = ipv6Bytes(ip);
    if (!b) return true;
    // IPv4-mapped / IPv4-compatible
    if (b.slice(0, 10).every(x => x === 0) && b[10] === 0xff && b[11] === 0xff) {
      return isPrivateOrReservedIp(b.slice(12).join('.'));
    }
    // NAT64 64:ff9b::/96 内嵌 IPv4 时按内嵌地址判断
    const isNat64 = b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && b.slice(4, 12).every(x => x === 0);
    if (isNat64) return isPrivateOrReservedIp(b.slice(12).join('.'));
    // 本地 NAT64 64:ff9b:1::/48 (RFC 8215)
    if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && b[4] === 0x00 && b[5] === 0x01) return true;
    // IPv4-compatible (::/96)、::、::1 及 0000::/8 保留段
    if (b.slice(0, 12).every(x => x === 0)) return true;
    // RFC 2765 IPv4-translated (::ffff:0:0:0/96)
    if (b.slice(0, 8).every(x => x === 0) && b[8] === 0xff && b[9] === 0xff && b[10] === 0x00 && b[11] === 0x00) {
      return isPrivateOrReservedIp(b.slice(12).join('.'));
    }
    if (b[0] === 0x00) return true; // 其余 0000::/8 保留地址
    // 6to4 2002::/16（已废弃且可内嵌 IPv4）
    if (b[0] === 0x20 && b[1] === 0x02) return true;
    return (
      (b[0] & 0xfe) === 0xfc || // ULA fc00::/7
      (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) || // link-local fe80::/10
      (b[0] === 0xfe && (b[1] & 0xc0) === 0xc0) || // deprecated site-local fec0::/10
      (b[0] === 0xff) || // multicast ff00::/8
      (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) || // documentation 2001:db8::/32
      (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) || // Teredo 2001::/32
      (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x02) || // benchmarking 2001:2::/48
      (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && (b[3] & 0xf0) === 0x10) || // ORCHID 2001:10::/28
      (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && (b[3] & 0xf0) === 0x20) || // ORCHIDv2 2001:20::/28
      (b[0] === 0x01 && b[1] === 0x00 && b.slice(2, 8).every(x => x === 0)) // discard-only 100::/64
    );
  }
  return true;
}

function isLocalHostname(hostname) {
  const h = hostname.toLowerCase().replace(/\.$/, '');
  return BLOCKED_HOSTNAMES.has(h) || BLOCKED_HOST_SUFFIXES.some(suffix => h.endsWith(suffix)) || !h.includes('.') && !net.isIP(h);
}

export function validateHttpUrlSyntax(rawUrl, { allowPrivate = process.env.ALLOW_PRIVATE_SOURCE_URL === 'true' } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 2048) throw new Error('URL 无效或过长');
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error('URL 格式无效'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('URL 仅允许 http 或 https');
  if (url.username || url.password) throw new Error('URL 不允许包含用户名或密码');
  const host = stripBrackets(url.hostname);
  if (!allowPrivate && (isLocalHostname(host) || (net.isIP(host) && isPrivateOrReservedIp(host)))) {
    throw new Error('URL 不允许指向本机或内网地址');
  }
  return url;
}

export function validateWebSocketUrlSyntax(rawUrl, { allowPrivate = process.env.ALLOW_PRIVATE_SOURCE_URL === 'true', allowInsecure = process.env.ALLOW_INSECURE_WS === 'true' } = {}) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 2048) throw new Error('WebSocket URL 无效');
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error('WebSocket URL 格式无效'); }
  if (url.protocol !== 'wss:' && !(allowInsecure && url.protocol === 'ws:')) throw new Error('WebSocket URL 仅允许 wss://（如需明文 ws:// 需显式开启 ALLOW_INSECURE_WS）');
  if (url.username || url.password) throw new Error('WebSocket URL 不允许包含用户名或密码');
  const host = stripBrackets(url.hostname);
  if (!allowPrivate && (isLocalHostname(host) || (net.isIP(host) && isPrivateOrReservedIp(host)))) {
    throw new Error('WebSocket URL 不允许指向本机或内网地址');
  }
  return url;
}

async function resolveVerifiedAddress(url, { allowPrivate, lookupImpl }) {
  const host = stripBrackets(url.hostname);
  if (allowPrivate) {
    const records = net.isIP(host) ? [{ address: host, family: net.isIPv4(host) ? 4 : 6 }] : await lookupImpl(host, { all: true, verbatim: true });
    const list = Array.isArray(records) ? records : [{ address: records.address || records, family: records.family || net.isIP(records.address || records) }];
    if (!list.length) throw new Error('域名解析失败');
    return list[0];
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) throw new Error('目标地址属于内网或保留网段');
    return { address: host, family: net.isIPv4(host) ? 4 : 6 };
  }
  if (isLocalHostname(host)) throw new Error('不允许访问本地主机名');
  const records = await lookupImpl(host, { all: true, verbatim: true });
  if (!Array.isArray(records) || !records.length) throw new Error('域名解析失败');
  if (records.some(r => isPrivateOrReservedIp(r.address))) throw new Error('域名解析到内网或保留 IP，已拒绝请求');
  const chosen = records[0];
  return { address: chosen.address, family: chosen.family || (net.isIPv4(chosen.address) ? 4 : 6) };
}

function pinnedLookup(address, family) {
  return (_hostname, options, callback) => {
    let cb = callback;
    let opts = options;
    if (typeof options === 'function') { cb = options; opts = {}; }
    if (opts?.all) cb(null, [{ address, family }]);
    else cb(null, address, family);
  };
}

function isPrivateAllowed(allowPrivate, url) {
  return typeof allowPrivate === 'function' ? Boolean(allowPrivate(url)) : Boolean(allowPrivate);
}

/**
 * 安全的凭证刷新 GET：每次重定向重新做协议/DNS/IP 校验，并固定已验证 IP 防止 DNS rebinding。
 */
export async function fetchJsonSafe(rawUrl, {
  timeoutMs = 10000,
  maxBytes = 256 * 1024,
  maxRedirects = 3,
  allowPrivate = process.env.ALLOW_PRIVATE_SOURCE_URL === 'true',
  lookupImpl = lookupAll,
} = {}) {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    let parsedUrl;
    try { parsedUrl = new URL(currentUrl); } catch { throw new Error('URL 格式无效'); }
    const allowForUrl = isPrivateAllowed(allowPrivate, parsedUrl);
    const url = validateHttpUrlSyntax(currentUrl, { allowPrivate: allowForUrl });
    const pinned = await resolveVerifiedAddress(url, { allowPrivate: allowForUrl, lookupImpl });
    const transport = url.protocol === 'https:' ? https : http;
    const result = await new Promise((resolve, reject) => {
      let settled = false;
      const done = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(totalTimer);
        fn(value);
      };
      const req = transport.request({
        protocol: url.protocol,
        hostname: stripBrackets(url.hostname),
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        method: 'GET',
        agent: false,
        lookup: pinnedLookup(pinned.address, pinned.family),
        headers: { Accept: 'application/json', 'User-Agent': 'xyzw-auto-script-token-refresh' },
      }, (res) => {
        const status = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status)) {
          res.resume();
          done(resolve, { redirect: res.headers.location || null, status });
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          done(reject, new Error(`sourceUrl 请求失败 (HTTP ${status})`));
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > maxBytes) {
            res.destroy(new Error('sourceUrl 响应体过大'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          try { done(resolve, { data: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); }
          catch { done(reject, new Error('sourceUrl 响应不是有效 JSON')); }
        });
        res.on('error', (err) => done(reject, err));
      });
      const totalTimer = setTimeout(() => {
        const err = new Error('sourceUrl 请求超时');
        req.destroy(err);
        done(reject, err);
      }, timeoutMs);
      req.setTimeout(timeoutMs, () => req.destroy(new Error('sourceUrl 请求超时')));
      req.on('error', (err) => done(reject, err));
      req.end();
    });
    if (result.redirect !== undefined) {
      if (!result.redirect || hop === maxRedirects) throw new Error('sourceUrl 重定向次数过多或缺少目标地址');
      try { currentUrl = new URL(result.redirect, url).toString(); }
      catch { throw new Error('sourceUrl 重定向地址无效'); }
      continue;
    }
    return result.data;
  }
  throw new Error('sourceUrl 重定向次数过多');
}

/**
 * 自定义 WebSocket 地址连接前校验并返回固定 IP 的 lookup，避免服务端连入内网 WS。
 */
export async function resolveSafeWebSocketLookup(rawUrl, { allowPrivate, allowInsecure } = {}) {
  const effectiveAllowPrivate = allowPrivate ?? process.env.ALLOW_PRIVATE_SOURCE_URL === 'true';
  const url = validateWebSocketUrlSyntax(rawUrl, { allowPrivate: effectiveAllowPrivate, allowInsecure });
  const pinned = await resolveVerifiedAddress(url, { allowPrivate: effectiveAllowPrivate, lookupImpl: lookupAll });
  return pinnedLookup(pinned.address, pinned.family);
}
