import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from '../server/node_modules/express/index.js';
import { tokenRoutes } from '../server/routes/token.js';
import { taskRoutes } from '../server/routes/task.js';
import { statusRoutes } from '../server/routes/status.js';
import { scheduledTaskRoutes, executeTaskAndPersist, scheduleInfo } from '../server/routes/scheduledTasks.js';
import { forceOnlineRoutes } from '../server/routes/forceOnline.js';
import { pushLevelRoutes } from '../server/routes/pushLevel.js';
import { saltFieldRoutes } from '../server/routes/saltField.js';
import { settingsRoutes } from '../server/routes/settings.js';
import { ForceOnlineService } from '../server/lib/forceOnlineService.js';
import { GameManager } from '../server/lib/gameManager.js';
import { SaltFieldService } from '../server/lib/legionWar/saltFieldService.js';
import { PushService } from '../server/lib/pushService.js';
import { createServerDeps } from '../server/lib/serverDeps.js';
import { executeScheduledTask } from '../server/lib/taskExecutor.js';

function makeDb() {
  const tokens = [
    { id: 'token-a', userId: 'user-a', name: 'A账号', token: 'secret-a', sourceUrl: null, wsUrl: null, createdAt: '2026-01-01' },
    { id: 'token-b', userId: 'user-b', name: 'B账号', token: 'secret-b', sourceUrl: null, wsUrl: null, createdAt: '2026-01-02' },
  ];
  const groups = [];
  const tasks = [];
  const kv = new Map();
  const bins = new Map();
  const k = (key, userId) => `${userId}\u0000${key}`;
  return {
    tokens, groups, tasks, bins, kv,
    getToken: (id, userId) => tokens.find(t => t.id === id && t.userId === userId) || null,
    getTokenById: (id) => tokens.find(t => t.id === id) || null,
    getAllTokens: (userId) => tokens.filter(t => t.userId === userId),
    addToken: (t, userId) => { tokens.push({ ...t, userId }); return t; },
    updateToken: (id, updates, userId) => {
      const t = tokens.find(x => x.id === id && x.userId === userId);
      if (!t) return false;
      Object.assign(t, updates, { id, userId });
      return true;
    },
    removeToken: (id, userId) => {
      const idx = tokens.findIndex(x => x.id === id && x.userId === userId);
      if (idx >= 0) tokens.splice(idx, 1);
    },
    getBinIds: (userId) => [...bins.entries()].filter(([key]) => key.startsWith(`${userId}\u0000`)).map(([, b]) => b.id),
    storeBinData: (id, buf, userId) => bins.set(`${userId}\u0000${id}`, { id, buf }),
    getBinData: (id, userId) => bins.get(`${userId}\u0000${id}`)?.buf || null,
    getAllGroups: (userId) => groups.filter(g => g.userId === userId),
    addGroup: (g, userId) => groups.push({ ...g, userId }),
    updateGroup: (id, updates, userId) => Object.assign(groups.find(g => g.id === id && g.userId === userId) || {}, updates),
    removeGroup: (id, userId) => {
      const idx = groups.findIndex(g => g.id === id && g.userId === userId);
      if (idx >= 0) groups.splice(idx, 1);
    },
    getAllScheduledTasks: (userId) => tasks.filter(t => t.userId === userId),
    addScheduledTask: (t, userId) => tasks.push(structuredClone({ ...t, userId })),
    updateScheduledTask: (id, updates, userId) => {
      const t = tasks.find(x => x.id === id && x.userId === userId);
      if (t) Object.assign(t, updates);
    },
    removeScheduledTask: (id, userId) => {
      const idx = tasks.findIndex(x => x.id === id && x.userId === userId);
      if (idx >= 0) tasks.splice(idx, 1);
    },
    getKV: (key, userId) => structuredClone(kv.get(k(key, userId))),
    setKV: (key, value, userId) => kv.set(k(key, userId), structuredClone(value)),
    deleteKV: (key, userId) => kv.delete(k(key, userId)),
    getAllUsers: () => [{ id: 'user-a', username: 'a' }, { id: 'user-b', username: 'b' }],
  };
}

async function startFixture(t, { enableCron = false } = {}) {
  const db = makeDb();
  const effects = { connects: [], disconnects: [], sends: [] };
  const gm = {
    db,
    gameData: new Map([['token-b', { roleInfo: { roleId: 222, secret: 'b-private' } }]]),
    push: { taskProgress() {}, taskComplete() {} },
    getConnectionStatus: () => 'connected',
    getWebSocketStatus: () => 'connected',
    getAllStatus: (userId) => db.getAllTokens(userId).map(x => ({ id: x.id })),
    async connect(id, userId) { effects.connects.push([id, userId]); },
    disconnect(id) { effects.disconnects.push(id); },
    async connectWithRetry() { return true; },
    async sendMessageWithPromise(id, cmd) { effects.sends.push([id, cmd]); return { ok: true }; },
    setBattleVersion() {},
  };
  const push = { log() {} };
  const forceService = new ForceOnlineService(gm, push, db);
  const saltService = new SaltFieldService(gm, push, db);
  let stoppedByVictim = 0;
  saltService.runners.set('token-b', {
    tokenId: 'token-b', userId: 'user-b', running: true,
    getStatus() { return { tokenId: 'token-b', running: true }; },
    stop() { stoppedByVictim += 1; this.running = false; },
  });

  db.tasks.push({ id: 'sched-b', userId: 'user-b', name: 'B的任务', cron: '0 6 * * *', taskType: 'batch_daily', tokenIds: ['token-b'], settings: { executionMode: 'account', selectedTasks: ['startBatch'], maxActive: 4 }, enabled: enableCron });
  if (enableCron) db.tasks[0].userId = 'user-a', db.tasks[0].id = 'sched-a', db.tasks[0].tokenIds = ['token-a'];
  // 添加受害者的 cron 任务
  db.tasks.push({ id: 'sched-victim', userId: 'user-b', name: 'B定时', cron: '0 6 * * *', taskType: 'batch_daily', tokenIds: ['token-b'], settings: { selectedTasks: ['x'] }, enabled: true });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.userId = String(req.headers['x-user-id'] || 'user-a'); next(); });
  app.use('/api/token', tokenRoutes(db, gm));
  app.use('/api/task', taskRoutes(gm, db));
  app.use('/api/status', statusRoutes(gm, db));
  app.use('/api/scheduled-tasks', scheduledTaskRoutes(db, gm));
  app.use('/api/force-online', forceOnlineRoutes(forceService, db));
  app.use('/api/salt-field', saltFieldRoutes(saltService, db));
  app.use('/api/settings', settingsRoutes(db));
  app.use('/api/push-level', pushLevelRoutes({
    start: async () => ({ ok: true }),
    stop: () => ({ ok: true }),
    getStatus: () => ({ running: false }),
    getAllStatus: () => ({}),
  }, db));

  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(async () => {
    // 通过拥有者删除，确保 cron 清理
    await fetch(`${base}/api/scheduled-tasks/sched-victim`, { method: 'DELETE', headers: { 'x-user-id': 'user-b' } }).catch(() => {});
    for (const task of db.tasks.slice()) {
      await fetch(`${base}/api/scheduled-tasks/${task.id}`, { method: 'DELETE', headers: { 'x-user-id': task.userId } }).catch(() => {});
    }
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { user = 'user-a', body, raw } = {}) => {
    const headers = { 'x-user-id': user };
    let payload;
    if (raw !== undefined) { payload = raw; headers['Content-Type'] = 'application/octet-stream'; }
    else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
    const res = await fetch(base + path, { method, headers, body: payload });
    const text = await res.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
  return { db, gm, effects, forceService, saltService, base, call, getStoppedByVictim: () => stoppedByVictim };
}

test('cross-user token delete/disconnect/send/bin/status return 404 with zero side effects', async (t) => {
  const f = await startFixture(t);
  const attacks = [
    await f.call('DELETE', '/api/token/token-b'),
    await f.call('POST', '/api/token/token-b/disconnect'),
    await f.call('POST', '/api/token/token-b/send', { body: { cmd: 'role_getroleinfo' } }),
    await f.call('POST', '/api/token/token-b/bin', { raw: Buffer.from('evil') }),
    await f.call('GET', '/api/token/token-b/bin'),
    await f.call('GET', '/api/status/token-b'),
    await f.call('GET', '/api/status/token-b/roleinfo'),
    await f.call('POST', '/api/token/token-b/connect'),
  ];
  assert.deepEqual(attacks.map(x => x.status), [404, 404, 404, 404, 404, 404, 404, 404]);
  assert.deepEqual(f.effects.disconnects, []);
  assert.deepEqual(f.effects.sends, []);
  assert.deepEqual(f.effects.connects, []);
  assert.equal(f.db.bins.size, 0);
  assert.equal(f.db.getToken('token-b', 'user-b').token, 'secret-b');
});

test('batch-send and daily reject any foreign tokenIds before sending anything', async (t) => {
  const f = await startFixture(t);
  const batch = await f.call('POST', '/api/task/batch-send', { body: { tokenIds: ['token-a', 'token-b'], cmd: 'store_purchase' } });
  assert.equal(batch.status, 404);
  assert.equal((await f.call('POST', '/api/task/daily/token-b')).status, 404);
  assert.deepEqual(f.effects.sends, []);

  const own = await f.call('POST', '/api/task/batch-send', { body: { cmd: 'role_getroleinfo' } });
  assert.equal(own.status, 200);
  assert.deepEqual(f.effects.sends, [['token-a', 'role_getroleinfo']]);
});

test('scheduled task ownership protects rows and cron jobs, merges settings and filters snapshots', async (t) => {
  const f = await startFixture(t);
  assert(scheduleInfo({ id: 'sched-victim', enabled: true }).nextRunAt);
  const beforeNext = scheduleInfo({ id: 'sched-victim', enabled: true }).nextRunAt;

  assert.equal((await f.call('POST', '/api/scheduled-tasks', { body: { cron: '0 7 * * *', tokenIds: ['token-b'], enabled: false } })).status, 404);
  const foreignPut = await f.call('PUT', '/api/scheduled-tasks/sched-victim', { body: { enabled: false, cron: '0 1 * * *' } });
  assert.equal(foreignPut.status, 404);
  assert.equal((await f.call('DELETE', '/api/scheduled-tasks/sched-victim')).status, 404);
  assert.equal(f.db.tasks.find(x => x.id === 'sched-victim').enabled, true);
  assert.equal(scheduleInfo({ id: 'sched-victim', enabled: true }).nextRunAt, beforeNext);

  const ownCreate = await f.call('POST', '/api/scheduled-tasks', { body: { name: 'mine', cron: '0 8 * * *', tokenIds: ['token-a'], settings: { selectedTasks: ['startBatch'] }, enabled: false } });
  assert.equal(ownCreate.status, 200);
  const ownId = ownCreate.data.id;
  assert.equal((await f.call('PUT', `/api/scheduled-tasks/${ownId}`, { body: { settings: { maxActive: 2 } } })).status, 200);
  const updated = f.db.tasks.find(x => x.id === ownId);
  assert.equal(updated.settings.maxActive, 2);
  assert.deepEqual(updated.settings.selectedTasks, ['startBatch']);
  assert.equal(updated.settings.executionMode, 'account');

  // 历史运行快照夹带他人 tokenId 时，执行前再次过滤
  let executedSnapshot = null;
  await executeTaskAndPersist(
    { id: 'sched-victim', name: 'x', tokenIds: ['token-a', 'token-b'] },
    'user-a',
    f.db,
    f.gm,
    async (task) => { executedSnapshot = task.tokenIds; return { status: 'skip', results: [] }; },
    { id: 'run-x', taskId: 'sched-victim', state: 'running', snapshot: { id: 'sched-victim', name: 'x', tokenIds: ['token-a', 'token-b'], settings: { selectedTasks: ['x'] } } },
  );
  assert.deepEqual(executedSnapshot, ['token-a']);

  // 直接调用执行器与 serverDeps 同样过滤
  const deps = createServerDeps(f.gm, f.db, 'user-a', { tokenIds: ['token-a', 'token-b'] });
  assert.deepEqual(deps.selectedTokens.value, ['token-a']);
  await executeScheduledTask({ id: 'direct', tokenIds: ['token-b'], settings: { selectedTasks: ['unknown'] } }, 'user-a', f.db, f.gm);
  assert(!f.effects.sends.some(([id]) => id === 'token-b'));
  assert.equal(f.db.getKV(`cloud-run:sched-victim:run-x`, 'user-a')?.state, 'finished');
});

test('token global ID collisions and group membership are protected', async (t) => {
  const f = await startFixture(t);
  const conflict = await f.call('POST', '/api/token', { body: { id: 'token-b', name: '伪造', token: 'hijack' } });
  assert.equal(conflict.status, 409);
  assert.equal(f.db.getToken('token-b', 'user-b').name, 'B账号');

  const imported = await f.call('POST', '/api/token/import', { body: { tokens: [{ id: 'token-b', name: '导入', token: 'other' }] } });
  assert.equal(imported.status, 200);
  assert.equal(imported.data.imported, 1);
  assert.equal(f.db.getToken('token-b', 'user-b').token, 'secret-b');
  const userATokens = await f.call('GET', '/api/token');
  assert.equal(userATokens.data.length, 2);

  assert.equal((await f.call('POST', '/api/token/groups', { body: { name: 'bad', tokenIds: ['token-b'] } })).status, 404);
});

test('token sourceUrl and wsUrl reject local/private targets on write', async (t) => {
  const f = await startFixture(t);
  for (const sourceUrl of ['http://169.254.169.254/latest/meta-data', 'http://127.0.0.1:3001/x', 'http://localhost/x', 'file:///etc/passwd']) {
    assert.equal((await f.call('POST', '/api/token', { body: { name: 'u', token: 'tok', importMethod: 'url', sourceUrl } })).status, 400, sourceUrl);
  }
  for (const wsUrl of ['ws://127.0.0.1:6379/', 'wss://192.168.1.1/ws', 'wss://localhost/ws']) {
    assert.equal((await f.call('POST', '/api/token', { body: { name: 'w', token: 'tok', wsUrl } })).status, 400, wsUrl);
  }
  assert.equal((await f.call('PUT', '/api/token/token-a', { body: { wsUrl: 'ws://10.0.0.2/ws' } })).status, 400);
});

test('force-online and salt-field status/enabled/runners are isolated per user and service layer', async (t) => {
  const f = await startFixture(t);
  f.forceService.setEnabledTokens('user-b', ['token-b']);
  assert.deepEqual((await f.call('GET', '/api/force-online/status')).data, {});
  assert.deepEqual((await f.call('GET', '/api/force-online/status', { user: 'user-b' })).data, {
    'token-b': { enabled: true, status: 'connected', fail: 0 },
  });
  assert.equal((await f.call('POST', '/api/force-online/enabled', { body: { tokenIds: ['token-a', 'token-b'] } })).status, 404);
  assert.equal((await f.call('POST', '/api/force-online/set', { body: { tokenId: 'token-b', enabled: false } })).status, 404);
  assert.deepEqual(f.forceService.getEnabledTokens('user-b'), ['token-b']);

  assert.deepEqual((await f.call('GET', '/api/salt-field/status')).data, {});
  assert.equal(Object.keys((await f.call('GET', '/api/salt-field/status', { user: 'user-b' })).data)[0], 'token-b');
  assert.equal((await f.call('POST', '/api/salt-field/stop', { body: { tokenId: 'token-b' } })).status, 404);
  assert.equal(f.getStoppedByVictim(), 0);
  assert.equal((await f.call('POST', '/api/salt-field/start', { body: { tokenId: 'token-b' } })).status, 404);
  assert.equal((await f.call('POST', '/api/salt-field/enabled', { body: { tokenIds: ['token-b'] } })).status, 404);

  // 历史污染的名单即便含有他人 tokenId，报名/服务层也不得代发命令
  f.saltService.setEnabledTokens('user-b', ['token-b']);
  f.db.setKV('saltfield-enabled-tokens', ['token-a'], 'user-b');
  await f.saltService.runSignup();
  assert(!f.effects.sends.some(([id]) => id === 'token-a'));
  const directStart = await f.saltService.start('token-a', 'user-b');
  assert.equal(directStart.ok, false);
});

test('settings blocks reserved internal keys, forceOnline startPatrol ignores foreign KV IDs, and pushLevel validates body types', async (t) => {
  const f = await startFixture(t);
  for (const reserved of ['force-online-tokens', 'saltfield-enabled-tokens', 'push_level_state_v1', 'cloud-run:t1:r1', 'cloud-runs:t1']) {
    assert.equal((await f.call('GET', `/api/settings/${encodeURIComponent(reserved)}`)).status, 403);
    assert.equal((await f.call('PUT', `/api/settings/${encodeURIComponent(reserved)}`, { body: { value: ['token-b'] } })).status, 403);
    assert.equal((await f.call('DELETE', `/api/settings/${encodeURIComponent(reserved)}`)).status, 403);
  }
  assert.equal((await f.call('POST', '/api/settings/batch', { body: { keys: ['batchSettings', 'force-online-tokens'] } })).status, 403);
  assert.equal((await f.call('PUT', '/api/settings/batch/save', { body: { items: { 'cloud-run:x:y': {} } } })).status, 403);
  assert.equal((await f.call('PUT', '/api/settings/batchSettings', { body: {} })).status, 400);
  assert.equal((await f.call('PUT', '/api/settings/batchSettings', { body: { value: { maxActive: 2 } } })).status, 200);
  assert.deepEqual((await f.call('GET', '/api/settings/batchSettings')).data.value, { maxActive: 2 });

  // 即便数据库被历史污染，ForceOnlineService.startPatrol 也不得用 user-b 覆盖 token-a 的 userOf 映射
  f.db.setKV('force-online-tokens', ['token-a'], 'user-a');
  f.db.setKV('force-online-tokens', ['token-a'], 'user-b');
  f.forceService.startPatrol();
  clearInterval(f.forceService.patrolTimer);
  assert.equal(f.forceService.userOf.get('token-a'), 'user-a');

  // pushLevel 对非字符串 tokenId 返回 400 而非触发 SQLite 绑定异常 500
  assert.equal((await f.call('POST', '/api/push-level/start', { body: { tokenId: { bad: 1 } } })).status, 400);
  assert.equal((await f.call('POST', '/api/push-level/stop', { body: {} })).status, 400);
});

test('PushService delivers system/taskComplete messages only to target userId and gameManager.connect deduplicates concurrent calls', async () => {
  const sent = { 'user-a': [], 'user-b': [] };
  const handlers = {};
  const fakeWss = { on(ev, fn) { handlers[ev] = fn; } };
  const push = new PushService(fakeWss, {
    verifyToken: (t) => ({ userId: t, exp: Date.now() + 60_000 }),
    ownsAccount: (tokenId, userId) => (userId === 'user-a' && tokenId === 'token-a') || (userId === 'user-b' && tokenId === 'token-b'),
    userExists: () => true,
  });
  for (const uid of ['user-a', 'user-b']) {
    let onMsg;
    const ws = {
      readyState: 1,
      once(ev, fn) { if (ev === 'message') onMsg = fn; },
      on() {},
      close() {},
      send(payload) { sent[uid].push(JSON.parse(payload)); },
    };
    handlers.connection(ws);
    onMsg(JSON.stringify({ token: uid }));
  }
  push.log('system', 'info', 'hello-a', undefined, 'user-a');
  push.taskComplete(null, 'daily-a', { status: 'ok', persisted: true }, 'user-a');
  assert.equal(sent['user-a'].length, 2);
  assert.equal(sent['user-b'].length, 0);

  // gameManager.connect 并发调用仅执行一次内部建连
  const db = makeDb();
  const gm = new GameManager(db, { connectionStatus() {}, gameData() {}, log() {} });
  let internalCalls = 0;
  gm._connectInternal = async (id) => {
    internalCalls += 1;
    await new Promise(r => setTimeout(r, 30));
    const state = { status: 'connected', tokenId: id };
    gm.connections.set(id, state);
    return state;
  };
  await Promise.all([gm.connect('token-a', 'user-a'), gm.connect('token-a', 'user-a')]);
  assert.equal(internalCalls, 1);
});
