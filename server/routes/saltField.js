import { Router } from 'express';
import { resolveOwnedTokenIds } from '../lib/resourceAccess.js';

export function saltFieldRoutes(saltFieldService, db = saltFieldService.db) {
  const r = Router();

  // 启动单个账号创地
  r.post('/start', async (req, res) => {
    const { tokenId, tokenName } = req.body || {};
    if (!tokenId || typeof tokenId !== 'string') return res.status(400).json({ error: 'tokenId required' });
    if (db?.getToken && !db.getToken(tokenId, req.userId)) return res.status(404).json({ error: 'not found' });
    try {
      const result = await saltFieldService.start(tokenId, req.userId, tokenName);
      res.json(result);
    } catch (e) {
      res.status(500).json({ ok: false, msg: e.message });
    }
  });

  // 停止
  r.post('/stop', (req, res) => {
    const { tokenId } = req.body || {};
    if (!tokenId || typeof tokenId !== 'string') return res.status(400).json({ error: 'tokenId required' });
    if (db?.getToken && !db.getToken(tokenId, req.userId)) return res.status(404).json({ error: 'not found' });
    res.json(saltFieldService.stop(tokenId, req.userId));
  });

  // 当前用户的全部状态
  r.get('/status', (req, res) => {
    res.json(saltFieldService.getAllStatus(req.userId));
  });

  // 获取参与盐场的账号列表
  r.get('/enabled', (req, res) => {
    const list = saltFieldService.getEnabledTokens(req.userId);
    const owned = db?.getToken ? list.filter(id => db.getToken(id, req.userId)) : list;
    res.json({ tokenIds: owned });
  });

  // 设置参与盐场的账号列表
  r.post('/enabled', (req, res) => {
    const { tokenIds } = req.body || {};
    const resolved = db?.getAllTokens
      ? resolveOwnedTokenIds(db, req.userId, tokenIds)
      : { ok: Array.isArray(tokenIds), ids: Array.isArray(tokenIds) ? [...new Set(tokenIds)] : [], status: 400, error: 'tokenIds array required' };
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const list = saltFieldService.setEnabledTokens(req.userId, resolved.ids);
    res.json({ ok: true, tokenIds: list });
  });

  return r;
}
