import crypto from 'crypto';
import { Router } from 'express';
import { validateHttpUrlSyntax, validateWebSocketUrlSyntax } from '../lib/safeHttp.js';

function validateConnectionUrls(sourceUrl, wsUrl) {
  if (sourceUrl !== undefined && sourceUrl !== null && sourceUrl !== '') validateHttpUrlSyntax(sourceUrl);
  if (wsUrl !== undefined && wsUrl !== null && wsUrl !== '') validateWebSocketUrlSyntax(wsUrl);
}

export function tokenRoutes(db, gameManager) {
  const r = Router();

  r.get('/', (req, res) => {
    res.json(db.getAllTokens(req.userId));
  });

  r.post('/', (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { id: clientId, name, token, wsUrl, server, remark, importMethod, sourceUrl, avatar } = body;
    if (typeof name !== 'string' || !name.trim() || typeof token !== 'string' || !token.trim()) return res.status(400).json({ error: 'name and token required' });
    if (clientId !== undefined && clientId !== null && (typeof clientId !== 'string' || !clientId || clientId.length > 128)) {
      return res.status(400).json({ error: 'invalid token id' });
    }
    try { validateConnectionUrls(sourceUrl, wsUrl); }
    catch (e) { return res.status(400).json({ error: e.message }); }

    const id = clientId || `token_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const existing = db.getToken(id, req.userId);
    const globalExisting = typeof db.getTokenById === 'function' ? db.getTokenById(id) : existing;
    if (globalExisting && !existing) return res.status(409).json({ error: 'token id 已被占用，请换一个 ID 或使用自动生成' });

    const tokenData = {
      id, name: name.trim(), token, wsUrl: wsUrl || null, server: server || '',
      remark: remark || '', importMethod: importMethod || 'manual',
      sourceUrl: sourceUrl || null, avatar: avatar || '',
      upgradedToPermanent: false, upgradedAt: null,
      createdAt: new Date().toISOString(), updatedAt: null,
      lastUsed: new Date().toISOString(),
    };
    try {
      if (existing) {
        db.updateToken(id, { ...tokenData, createdAt: existing.createdAt, updatedAt: new Date().toISOString() }, req.userId);
        return res.json(db.getToken(id, req.userId) || tokenData);
      }
      db.addToken(tokenData, req.userId);
      res.json(tokenData);
    } catch (e) {
      if (String(e?.code || '').includes('SQLITE_CONSTRAINT')) return res.status(409).json({ error: 'token id 已被占用' });
      throw e;
    }
  });

  r.post('/import', (req, res) => {
    const { tokens } = req.body || {};
    if (!Array.isArray(tokens)) return res.status(400).json({ error: 'tokens array required' });
    if (tokens.length > 1000) return res.status(400).json({ error: '单次最多导入 1000 个账号' });
    // 先整批预校验，避免导入一半才发现格式或 URL 不合法
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (!t || typeof t !== 'object' || typeof t.name !== 'string' || !t.name.trim() || typeof t.token !== 'string' || !t.token.trim()) {
        return res.status(400).json({ error: `第 ${i + 1} 项缺少有效的 name 或 token` });
      }
      try { validateConnectionUrls(t.sourceUrl, t.wsUrl); }
      catch (e) { return res.status(400).json({ error: `第 ${i + 1} 项地址无效: ${e.message}` }); }
    }
    let count = 0;
    for (const t of tokens) {
      // tokens.id 是全局主键：冲突时分配新 ID，绝不覆盖其他用户账号
      const requestedId = typeof t.id === 'string' && t.id && t.id.length <= 128 ? t.id : null;
      const collision = requestedId && (db.getTokenById ? db.getTokenById(requestedId) : db.getToken(requestedId, req.userId));
      const id = requestedId && !collision ? requestedId : `token_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
      const safeRecord = { ...t, id, name: t.name.trim(), createdAt: t.createdAt || new Date().toISOString(), lastUsed: new Date().toISOString() };
      try {
        db.addToken(safeRecord, req.userId);
      } catch (e) {
        if (String(e?.code || '').includes('SQLITE_CONSTRAINT')) {
          safeRecord.id = `token_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
          db.addToken(safeRecord, req.userId);
        } else {
          throw e;
        }
      }
      count++;
    }
    res.json({ imported: count });
  });

  r.get('/export/all', (req, res) => {
    res.json({ tokens: db.getAllTokens(req.userId), exportedAt: new Date().toISOString(), version: '2.0' });
  });

  r.get('/bin-ids', (req, res) => {
    res.json({ ids: db.getBinIds(req.userId) });
  });

  r.get('/groups/all', (req, res) => {
    res.json(db.getAllGroups(req.userId));
  });

  r.post('/groups', (req, res) => {
    const { name, color, tokenIds } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) return res.status(400).json({ error: 'group name required' });
    if (tokenIds !== undefined) {
      const owned = new Set(db.getAllTokens(req.userId).map(t => t.id));
      if (!Array.isArray(tokenIds) || tokenIds.some(id => !owned.has(id))) return res.status(404).json({ error: 'not found' });
    }
    const group = {
      id: 'group_' + Date.now() + Math.random().toString(36).slice(2),
      name: name.trim(), color: color || '#1677ff', tokenIds: tokenIds ? [...new Set(tokenIds)] : [],
      createdAt: new Date().toISOString(), updatedAt: null,
    };
    db.addGroup(group, req.userId);
    res.json(group);
  });

  r.put('/groups/:gid', (req, res) => {
    const current = db.getAllGroups(req.userId).find(g => g.id === req.params.gid);
    if (!current) return res.status(404).json({ error: 'not found' });
    const updates = {};
    for (const key of ['name', 'color', 'tokenIds']) if (req.body?.[key] !== undefined) updates[key] = req.body[key];
    if (updates.tokenIds !== undefined) {
      const owned = new Set(db.getAllTokens(req.userId).map(t => t.id));
      if (!Array.isArray(updates.tokenIds) || updates.tokenIds.some(id => !owned.has(id))) return res.status(404).json({ error: 'not found' });
    }
    db.updateGroup(req.params.gid, updates, req.userId);
    res.json({ ok: true });
  });

  r.delete('/groups/:gid', (req, res) => {
    if (!db.getAllGroups(req.userId).some(g => g.id === req.params.gid)) return res.status(404).json({ error: 'not found' });
    db.removeGroup(req.params.gid, req.userId);
    res.json({ ok: true });
  });

  r.get('/:id', (req, res) => {
    const token = db.getToken(req.params.id, req.userId);
    if (!token) return res.status(404).json({ error: 'not found' });
    res.json(token);
  });

  r.put('/:id', (req, res) => {
    if (!db.getToken(req.params.id, req.userId)) return res.status(404).json({ error: 'not found' });
    try { validateConnectionUrls(req.body?.sourceUrl, req.body?.wsUrl); }
    catch (e) { return res.status(400).json({ error: e.message }); }
    const ok = db.updateToken(req.params.id, req.body || {}, req.userId);
    if (!ok) return res.status(404).json({ error: 'not found' });
    res.json(db.getToken(req.params.id, req.userId));
  });

  r.delete('/:id', (req, res) => {
    if (!db.getToken(req.params.id, req.userId)) return res.status(404).json({ error: 'not found' });
    gameManager.disconnect(req.params.id);
    try { gameManager.onTokenRemovedHook?.(req.params.id, req.userId); } catch {}
    gameManager.gameData?.delete(req.params.id);
    db.removeToken(req.params.id, req.userId);
    res.json({ ok: true });
  });

  r.post('/:id/connect', async (req, res) => {
    try {
      const token = db.getToken(req.params.id, req.userId);
      if (!token) return res.status(404).json({ error: 'not found' });
      await gameManager.connect(req.params.id, req.userId);
      res.json({ status: 'connecting' });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  r.post('/:id/disconnect', (req, res) => {
    if (!db.getToken(req.params.id, req.userId)) return res.status(404).json({ error: 'not found' });
    gameManager.disconnect(req.params.id);
    res.json({ status: 'disconnected' });
  });

  r.post('/:id/send', async (req, res) => {
    if (!db.getToken(req.params.id, req.userId)) return res.status(404).json({ error: 'not found' });
    try {
      const { cmd, params, timeout } = req.body || {};
      if (typeof cmd !== 'string' || !cmd || cmd.length > 120) return res.status(400).json({ error: 'cmd required' });
      const safeTimeout = Math.min(60000, Math.max(100, Number(timeout) || 5000));
      const result = await gameManager.sendMessageWithPromise(req.params.id, cmd, params || {}, safeTimeout);
      res.json({ result });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  r.post('/:id/bin', (req, res) => {
    if (!db.getToken(req.params.id, req.userId)) return res.status(404).json({ error: 'not found' });
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > 32 * 1024 * 1024) {
        done = true;
        res.status(413).json({ error: 'BIN 数据过大' });
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      if (!db.getToken(req.params.id, req.userId)) {
        return res.status(404).json({ error: 'not found' });
      }
      const buf = Buffer.concat(chunks);
      db.storeBinData(req.params.id, buf, req.userId);
      res.json({ ok: true, size: buf.length });
    });
    req.on('error', () => { done = true; });
  });

  r.get('/:id/bin', (req, res) => {
    if (!db.getToken(req.params.id, req.userId)) return res.status(404).json({ error: 'not found' });
    const data = db.getBinData(req.params.id, req.userId);
    if (!data) return res.status(404).json({ error: 'not found' });
    res.set('Content-Type', 'application/octet-stream');
    res.send(data);
  });

  return r;
}
