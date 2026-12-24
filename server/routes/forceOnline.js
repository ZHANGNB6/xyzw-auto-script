import { Router } from 'express';
import { resolveOwnedTokenIds } from '../lib/resourceAccess.js';

export function forceOnlineRoutes(forceOnlineService, db = forceOnlineService.db) {
  const r = Router();

  // 获取开启强制在线的账号列表（过滤已删除账号）
  r.get('/enabled', (req, res) => {
    const list = forceOnlineService.getEnabledTokens(req.userId);
    const owned = db?.getAllTokens ? list.filter(id => db.getToken(id, req.userId)) : list;
    res.json({ tokenIds: owned });
  });

  // 批量设置开启强制在线的账号列表
  r.post('/enabled', (req, res) => {
    const { tokenIds } = req.body || {};
    const resolved = db?.getAllTokens
      ? resolveOwnedTokenIds(db, req.userId, tokenIds)
      : { ok: Array.isArray(tokenIds), ids: Array.isArray(tokenIds) ? [...new Set(tokenIds)] : [], status: 400, error: 'tokenIds array required' };
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const list = forceOnlineService.setEnabledTokens(req.userId, resolved.ids);
    for (const id of list) forceOnlineService.ensureOnline(id).catch(() => {});
    res.json({ ok: true, tokenIds: list });
  });

  // 开/关单个账号
  r.post('/set', async (req, res) => {
    const { tokenId, enabled, tokenName } = req.body || {};
    if (!tokenId || typeof tokenId !== 'string') return res.status(400).json({ error: 'tokenId required' });
    if (db?.getToken && !db.getToken(tokenId, req.userId)) return res.status(404).json({ error: 'not found' });
    try {
      const result = await forceOnlineService.setOne(tokenId, req.userId, !!enabled, tokenName);
      res.json(result);
    } catch (e) {
      res.status(500).json({ ok: false, msg: e.message });
    }
  });

  // 当前用户的全部状态
  r.get('/status', (req, res) => {
    res.json(forceOnlineService.getAllStatus(req.userId));
  });

  return r;
}
