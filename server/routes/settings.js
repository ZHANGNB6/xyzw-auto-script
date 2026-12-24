import { Router } from 'express';

const RESERVED_KEYS = new Set([
  'force-online-tokens',
  'saltfield-enabled-tokens',
  'push_level_state_v1',
]);
const RESERVED_PREFIXES = ['cloud-run:', 'cloud-runs:'];

export function isReservedSettingsKey(key) {
  if (typeof key !== 'string' || !key || key.length > 256) return true;
  return RESERVED_KEYS.has(key) || RESERVED_PREFIXES.some(prefix => key.startsWith(prefix));
}

export function settingsRoutes(db) {
  const r = Router();

  r.get('/:key', (req, res) => {
    if (isReservedSettingsKey(req.params.key)) return res.status(403).json({ error: '不允许访问系统保留配置键' });
    const val = db.getKV(req.params.key, req.userId);
    res.json({ key: req.params.key, value: val !== undefined ? val : null });
  });

  r.put('/:key', (req, res) => {
    if (isReservedSettingsKey(req.params.key)) return res.status(403).json({ error: '不允许修改系统保留配置键' });
    const body = req.body && typeof req.body === 'object' ? req.body : null;
    if (!body || !Object.prototype.hasOwnProperty.call(body, 'value')) return res.status(400).json({ error: 'value required' });
    db.setKV(req.params.key, body.value, req.userId);
    res.json({ ok: true });
  });

  r.delete('/:key', (req, res) => {
    if (isReservedSettingsKey(req.params.key)) return res.status(403).json({ error: '不允许删除系统保留配置键' });
    db.deleteKV(req.params.key, req.userId);
    res.json({ ok: true });
  });

  r.post('/batch', (req, res) => {
    const keys = req.body?.keys;
    if (!Array.isArray(keys)) return res.status(400).json({ error: 'keys array required' });
    if (keys.some(k => isReservedSettingsKey(k))) return res.status(403).json({ error: '不允许访问系统保留配置键' });
    const result = {};
    for (const key of keys) {
      const val = db.getKV(key, req.userId);
      result[key] = val !== undefined ? val : null;
    }
    res.json(result);
  });

  r.put('/batch/save', (req, res) => {
    const items = req.body?.items;
    if (!items || typeof items !== 'object' || Array.isArray(items)) return res.status(400).json({ error: 'items object required' });
    const entries = Object.entries(items);
    if (entries.some(([key]) => isReservedSettingsKey(key))) return res.status(403).json({ error: '不允许修改系统保留配置键' });
    for (const [key, value] of entries) {
      db.setKV(key, value, req.userId);
    }
    res.json({ ok: true });
  });

  return r;
}
