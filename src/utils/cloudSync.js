import { authApi, settingsApi, tokenApi } from "@/api/serverApi.js";
import useIndexedDB from "@/hooks/useIndexedDB";
import { gameTokens, selectedTokenId, tokenGroups } from "@/stores/tokenStore";

const { getArrayBuffer, storeArrayBuffer, deleteArrayBuffer, getAllKeys, clearAll } =
  useIndexedDB();

let hydratingFlag = false;
let hydratedUserId = null;
let inFlightHydrate = null;

export function isHydratingFromCloud() {
  return hydratingFlag;
}

export function resetHydrationState() {
  hydratedUserId = null;
  inFlightHydrate = null;
}

/**
 * 从云端拉取全部账号元数据、BIN 文件、分组及每日设置到本地缓存（不自动建立本地游戏 WS 连接）
 */
export async function hydrateFromCloud({ force = false, onProgress } = {}) {
  if (!authApi.isLoggedIn()) {
    return { skipped: true, tokenCount: 0, binCount: 0 };
  }

  const currentUser = authApi.getUser();
  if (!force && hydratedUserId && hydratedUserId === currentUser?.userId) {
    return { skipped: true, tokenCount: gameTokens.value.length, binCount: 0 };
  }

  if (inFlightHydrate) {
    return inFlightHydrate;
  }

  inFlightHydrate = (async () => {
    hydratingFlag = true;
    try {
      onProgress?.("正在验证登录状态...");
      const me = await authApi.me();
      if (me?.userId) {
        localStorage.setItem(
          "auth_user",
          JSON.stringify({ userId: me.userId, username: me.username }),
        );
      }

      onProgress?.("正在从云端拉取账号列表...");
      const [cloudTokens, binIds, cloudGroups] = await Promise.all([
        tokenApi.getAll().catch(() => []),
        tokenApi.getBinIds().catch(() => []),
        tokenApi.getGroups().catch(() => []),
      ]);

      const safeTokens = Array.isArray(cloudTokens) ? cloudTokens : [];
      const cloudIdSet = new Set(safeTokens.map((t) => t.id));
      const binIdSet = new Set(Array.isArray(binIds) ? binIds : []);

      // 合并写入本地 gameTokens（以云端为准，保留本地偶有的辅助字段）
      const prevMap = new Map((gameTokens.value || []).map((t) => [t.id, t]));
      const mergedTokens = safeTokens.map((ct) => {
        const prev = prevMap.get(ct.id) || {};
        return {
          ...prev,
          ...ct,
          isActive: true,
        };
      });
      gameTokens.value = mergedTokens;

      // 静默维护 selectedTokenId（绝不触发本地 WebSocket 自动连接）
      if (!mergedTokens.some((t) => t.id === selectedTokenId.value)) {
        selectedTokenId.value = mergedTokens[0]?.id || "";
      }

      // 同步分组
      if (Array.isArray(cloudGroups) && cloudGroups.length > 0) {
        tokenGroups.value = cloudGroups;
      }

      // 并发下载云端 BIN 文件写入本机 IndexedDB
      const idsToFetch = safeTokens
        .map((t) => t.id)
        .filter((id) => binIdSet.has(id));
      let binCount = 0;

      if (idsToFetch.length > 0) {
        onProgress?.(`正在下载云端 BIN 文件 (0/${idsToFetch.length})...`);
        await Promise.all(
          idsToFetch.map(async (id) => {
            try {
              const buf = await tokenApi.getBin(id);
              if (buf && buf.byteLength > 0) {
                await storeArrayBuffer(id, buf);
                binCount++;
                onProgress?.(
                  `正在下载云端 BIN 文件 (${binCount}/${idsToFetch.length})...`,
                );
              }
            } catch (e) {
              console.warn(`[cloudSync] 下载 BIN 失败 (${id}):`, e?.message || e);
            }
          }),
        );
      }

      // 清理本机 IndexedDB 中云端已删除的旧 BIN
      try {
        const localKeys = await getAllKeys();
        for (const k of localKeys) {
          if (!cloudIdSet.has(k)) {
            await deleteArrayBuffer(k);
          }
        }
      } catch {
        // 忽略清理异常
      }

      // 批量拉取云端账号日常设置与云端保存阵容写入 localStorage
      if (safeTokens.length > 0) {
        onProgress?.("正在同步账号配置与云端阵容...");
        try {
          const dailyKeys = safeTokens.map((t) => `daily-settings:${t.id}`);
          const lineupKeys = safeTokens.map((t) => `saved_lineups:${t.id}`);
          const settingsMap =
            (await settingsApi.batchGet([...dailyKeys, ...lineupKeys])) || {};
          for (const [k, v] of Object.entries(settingsMap)) {
            if (v == null) continue;
            if (k.startsWith("saved_lineups:")) {
              const tid = k.slice("saved_lineups:".length);
              const list = Array.isArray(v)
                ? v.map((item) => ({ ...item, applying: false }))
                : [];
              localStorage.setItem(`saved_lineups_${tid}`, JSON.stringify(list));
              window.dispatchEvent(
                new CustomEvent("saved-lineups-updated", { detail: { tokenId: tid } }),
              );
            } else {
              localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
            }
          }
        } catch {
          // 忽略设置同步异常
        }
      }

      hydratedUserId = me?.userId || currentUser?.userId || "__hydrated__";
      onProgress?.(`同步完成：${mergedTokens.length} 个账号，${binCount} 个 BIN`);
      return {
        skipped: false,
        tokenCount: mergedTokens.length,
        binCount,
        groupCount: Array.isArray(cloudGroups) ? cloudGroups.length : 0,
      };
    } finally {
      hydratingFlag = false;
      inFlightHydrate = null;
    }
  })();

  return inFlightHydrate;
}

export async function ensureHydratedFromCloud() {
  if (!authApi.isLoggedIn()) return false;
  try {
    await hydrateFromCloud({ force: false });
    return true;
  } catch (e) {
    if (e?.response?.status === 401) {
      resetHydrationState();
      return false;
    }
    console.warn("[cloudSync] 云端初始化拉取失败:", e?.message || e);
    return true;
  }
}

const pendingUploads = new Map();

/**
 * 本地新增或更新账号后，自动异步同步到云端（含 BIN）
 */
export function scheduleSyncTokenToCloud(tokenData) {
  if (hydratingFlag || !authApi.isLoggedIn() || !tokenData?.id) return;
  const id = tokenData.id;
  if (pendingUploads.has(id)) {
    clearTimeout(pendingUploads.get(id));
  }
  const timer = setTimeout(async () => {
    pendingUploads.delete(id);
    if (!authApi.isLoggedIn()) return;
    try {
      const latest = gameTokens.value.find((t) => t.id === id) || tokenData;
      if (!latest?.name || !latest?.token) return;
      await tokenApi.add({
        id: latest.id,
        name: latest.name,
        token: latest.token,
        wsUrl: latest.wsUrl || null,
        server: latest.server || "",
        remark: latest.remark || "",
        importMethod: latest.importMethod || "manual",
        sourceUrl: latest.sourceUrl || null,
        avatar: latest.avatar || "",
      });
      const bin = await getArrayBuffer(id);
      if (bin && bin.byteLength > 0) {
        await tokenApi.uploadBin(id, bin);
      }
    } catch (e) {
      console.warn(`[cloudSync] 自动同步账号 ${id} 到云端失败:`, e?.message || e);
    }
  }, 450);
  pendingUploads.set(id, timer);
}

/**
 * 本地删除账号时同步删除云端账号与 BIN
 */
export async function syncRemoveTokenToCloud(tokenId) {
  if (hydratingFlag || !authApi.isLoggedIn() || !tokenId) return;
  try {
    await tokenApi.remove(tokenId);
  } catch (e) {
    console.warn(`[cloudSync] 同步删除云端账号 ${tokenId} 失败:`, e?.message || e);
  }
}

/**
 * 将某个账号的已保存阵容同步到云端 KV（saved_lineups:${tokenId}）
 */
export async function syncSavedLineupsToCloud(tokenId, lineups) {
  if (!authApi.isLoggedIn() || !tokenId) return { ok: false, skipped: true };
  const cleanList = Array.isArray(lineups)
    ? lineups.map(({ applying, ...rest }) => rest)
    : [];
  await settingsApi.put(`saved_lineups:${tokenId}`, cleanList);
  return { ok: true };
}

/**
 * 从云端拉取某个账号的已保存阵容并写入本机 localStorage
 */
export async function pullSavedLineupsFromCloud(tokenId) {
  if (!authApi.isLoggedIn() || !tokenId) return null;
  const val = await settingsApi.get(`saved_lineups:${tokenId}`);
  if (val == null) return null;
  const cleanList = Array.isArray(val)
    ? val.map((item) => ({ ...item, applying: false }))
    : [];
  localStorage.setItem(`saved_lineups_${tokenId}`, JSON.stringify(cleanList));
  window.dispatchEvent(
    new CustomEvent("saved-lineups-updated", { detail: { tokenId } }),
  );
  return cleanList;
}

/**
 * 退出云端登录并仅清理本机浏览器缓存（绝不删除云端数据库里的账号与定时任务）
 */
export async function logoutAndClearLocal(tokenStore) {
  hydratingFlag = true;
  try {
    try {
      tokenStore?.closeAllConnections?.();
    } catch {}
    const idsToClear = (gameTokens.value || []).map((t) => t.id);
    for (const id of idsToClear) {
      localStorage.removeItem(`saved_lineups_${id}`);
    }
    gameTokens.value = [];
    selectedTokenId.value = "";
    tokenGroups.value = [];
    try {
      await clearAll();
    } catch {}
    authApi.logout();
    resetHydrationState();
  } finally {
    hydratingFlag = false;
  }
}
