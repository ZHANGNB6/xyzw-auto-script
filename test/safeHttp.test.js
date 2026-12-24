import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import {
  fetchJsonSafe,
  isPrivateOrReservedIp,
  validateHttpUrlSyntax,
  validateWebSocketUrlSyntax,
} from '../server/lib/safeHttp.js';

test('IP range filter blocks loopback, RFC1918, link-local metadata, CGNAT and IPv6 forms', () => {
  const blocked = [
    '0.0.0.0', '10.1.2.3', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255',
    '192.168.1.1', '100.64.0.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fe80::1', 'fec0::1', 'fc00::1', 'fd12::1', 'ff02::1',
    '::ffff:127.0.0.1', '[::ffff:192.168.1.1]', '::127.0.0.1', '::169.254.169.254',
    '::ffff:0:127.0.0.1', '2002:7f00:1::', '2002:a9fe:a9fe::',
    '64:ff9b::7f00:1', '64:ff9b:1::127.0.0.1', '2001:2::1', '2001:10::1', '2001:20::1',
  ];
  for (const ip of blocked) assert.equal(isPrivateOrReservedIp(ip), true, `${ip} should be private/reserved`);
  const allowed = ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'];
  for (const ip of allowed) assert.equal(isPrivateOrReservedIp(ip), false, `${ip} should be public`);
});

test('URL syntax validation rejects non-http schemes, embedded credentials and local/private hosts', () => {
  for (const bad of ['file:///etc/passwd', 'ftp://example.com/x', 'http://user:pass@example.com/x', 'http://localhost/x', 'http://a.local/x', 'http://169.254.169.254/', 'http://[::1]/']) {
    assert.throws(() => validateHttpUrlSyntax(bad), undefined, bad);
  }
  assert.equal(validateHttpUrlSyntax('https://example.com/token?a=1').hostname, 'example.com');
  assert.throws(() => validateWebSocketUrlSyntax('ws://example.com/agent'), /wss/);
  assert.throws(() => validateWebSocketUrlSyntax('wss://127.0.0.1/agent'), /内网/);
});

test('fetchJsonSafe pins verified DNS, revalidates redirects, limits size and redirect count', async (t) => {
  let hits = 0;
  let okHits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    if (req.url === '/ok') {
      okHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ token: 'fresh-token-value' }));
      return;
    }
    if (req.url === '/redirect-ok') {
      res.writeHead(302, { Location: '/ok' });
      res.end();
      return;
    }
    if (req.url === '/redirect-internal') {
      res.writeHead(302, { Location: `http://127.0.0.1:${server.address().port}/ok` });
      res.end();
      return;
    }
    if (req.url === '/redirect-metadata') {
      res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data' });
      res.end();
      return;
    }
    if (req.url === '/loop') {
      res.writeHead(302, { Location: '/loop' });
      res.end();
      return;
    }
    res.writeHead(200);
    res.end('x'.repeat(1024));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections?.(); await new Promise(resolve => server.close(resolve)); });
  const port = server.address().port;

  const lookupImpl = async (host) => {
    if (host === 'public.test') return [{ address: '127.0.0.1', family: 4 }];
    if (host === 'mixed.test') return [{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.5', family: 4 }];
    return [{ address: '127.0.0.1', family: 4 }];
  };
  const allowLocalOnlyForPublicTest = (url) => new URL(url).hostname === 'public.test';

  const direct = await fetchJsonSafe(`http://public.test:${port}/ok`, { lookupImpl, allowPrivate: allowLocalOnlyForPublicTest });
  assert.equal(direct.token, 'fresh-token-value');

  const redirected = await fetchJsonSafe(`http://public.test:${port}/redirect-ok`, { lookupImpl, allowPrivate: allowLocalOnlyForPublicTest });
  assert.equal(redirected.token, 'fresh-token-value');

  const okBefore = okHits;
  await assert.rejects(
    fetchJsonSafe(`http://public.test:${port}/redirect-internal`, { lookupImpl, allowPrivate: allowLocalOnlyForPublicTest }),
    /内网|拒绝/,
  );
  assert.equal(okHits, okBefore, 'redirect target /ok must not be requested when target is unapproved');

  await assert.rejects(
    fetchJsonSafe(`http://public.test:${port}/redirect-metadata`, { lookupImpl, allowPrivate: allowLocalOnlyForPublicTest }),
    /内网|保留/,
  );
  await assert.rejects(
    fetchJsonSafe(`http://public.test:${port}/loop`, { lookupImpl, allowPrivate: allowLocalOnlyForPublicTest, maxRedirects: 2 }),
    /重定向/,
  );
  await assert.rejects(
    fetchJsonSafe(`http://public.test:${port}/big`, { lookupImpl, allowPrivate: allowLocalOnlyForPublicTest, maxBytes: 128 }),
    /过大/,
  );

  // 域名解析到内网（含公私混合 IP 的 DNS rebinding 场景）在发起连接前直接拒绝
  await assert.rejects(fetchJsonSafe(`http://evil.test:${port}/ok`, { lookupImpl, allowPrivate: false }), /内网|保留/);
  await assert.rejects(fetchJsonSafe(`http://mixed.test:${port}/ok`, { lookupImpl, allowPrivate: false }), /内网|保留/);

  // allowPrivate 回调始终收到 URL 实例，而非混用 string 与 URL
  const callbackTypes = [];
  await fetchJsonSafe(`http://public.test:${port}/ok`, {
    lookupImpl,
    allowPrivate: (arg) => {
      callbackTypes.push(arg instanceof URL);
      return arg instanceof URL && arg.hostname === 'public.test';
    },
  });
  assert.deepEqual(callbackTypes, [true]);
});

test('fetchJsonSafe enforces total wall-clock timeout against trickling responses', async (t) => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write('{');
    const iv = setInterval(() => {
      if (!res.writableEnded) res.write(' ');
    }, 30);
    res.on('close', () => clearInterval(iv));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections?.(); await new Promise(resolve => server.close(resolve)); });
  const port = server.address().port;
  await assert.rejects(
    fetchJsonSafe(`http://127.0.0.1:${port}/slow`, { allowPrivate: true, timeoutMs: 120 }),
    /超时/,
  );
});
