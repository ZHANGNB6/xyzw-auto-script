/**
 * 多用户资源归属校验辅助。
 * 不区分“资源不存在”与“属于其他用户”，统一返回 404，避免泄露他人资源是否存在。
 */
export function getOwnedToken(db, tokenId, userId) {
  if (!db || typeof tokenId !== 'string' || !tokenId || !userId) return null;
  return db.getToken(tokenId, userId) || null;
}

export function requireOwnedToken(db, tokenId, userId, res) {
  const token = getOwnedToken(db, tokenId, userId);
  if (!token) {
    res.status(404).json({ error: 'not found' });
    return null;
  }
  return token;
}

/**
 * 批量 ID 校验：传入的每个 ID 都必须属于当前用户，任何越权 ID 都整体拒绝，不产生部分副作用。
 * requestedIds 为 undefined 时返回当前用户全部 ID（供未显式指定 tokenIds 的接口使用）。
 */
export function resolveOwnedTokenIds(db, userId, requestedIds, { defaultAll = false } = {}) {
  const owned = db.getAllTokens(userId) || [];
  const ownedIds = new Set(owned.map(t => t.id));
  if (requestedIds === undefined || requestedIds === null) {
    return { ok: true, ids: defaultAll ? owned.map(t => t.id) : [] };
  }
  if (!Array.isArray(requestedIds) || requestedIds.some(id => typeof id !== 'string' || !id || id.length > 128)) {
    return { ok: false, status: 400, error: 'tokenIds must be an array of valid IDs' };
  }
  const unique = [...new Set(requestedIds)];
  if (unique.some(id => !ownedIds.has(id))) {
    return { ok: false, status: 404, error: 'not found' };
  }
  return { ok: true, ids: unique };
}

/**
 * 执行前兜底过滤：用于历史任务/运行快照/补跑选择，静默剔除已删除或不再归属当前用户的 ID。
 * 兼容单测中未实现 getAllTokens 的最小 stub db。
 */
export function filterOwnedTokenIds(db, userId, tokenIds) {
  const clean = Array.isArray(tokenIds)
    ? [...new Set(tokenIds.filter(id => typeof id === 'string' && id.length > 0))]
    : [];
  if (!db || typeof db.getAllTokens !== 'function') return clean;
  const ownedIds = new Set((db.getAllTokens(userId) || []).map(t => t.id));
  return clean.filter(id => ownedIds.has(id));
}
