import {
  LEGION_TECH_MAX_LEVEL,
  LEGION_TECH_RESET_TYPE_MAP,
  LEGION_TECH_TYPE_MAP,
} from "./HeroList.js";

export const DEFAULT_COMMAND_DELAY = 20;

export const LEVEL_ORDER_THRESHOLDS = [
  { level: 100, order: 1 },
  { level: 200, order: 2 },
  { level: 300, order: 3 },
  { level: 500, order: 4 },
  { level: 700, order: 5 },
  { level: 900, order: 6 },
  { level: 1100, order: 7 },
  { level: 1300, order: 8 },
  { level: 1500, order: 9 },
  { level: 1800, order: 10 },
  { level: 2100, order: 11 },
  { level: 2400, order: 12 },
  { level: 2800, order: 13 },
  { level: 3200, order: 14 },
  { level: 3600, order: 15 },
  { level: 4000, order: 16 },
  { level: 4500, order: 17 },
  { level: 5000, order: 18 },
  { level: 5500, order: 19 },
];

export const UPGRADE_OPTIONS = [50, 10, 5, 1];

export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function isValidAttachmentUid(val) {
  return (
    val !== undefined &&
    val !== null &&
    val !== "" &&
    val !== 0 &&
    val !== "0" &&
    val !== -1 &&
    val !== "-1"
  );
}

export function isValidId(val) {
  return val !== undefined && val !== null && val !== "" && Number(val) > 0;
}

export function isValidArtifactId(val) {
  return (
    val !== undefined &&
    val !== null &&
    val !== "" &&
    val !== -1 &&
    val !== "-1" &&
    Number(val) > 0
  );
}

export function resolveLiveTeamInfo(role = {}, teamData = {}) {
  const battleTeam = role?.battleTeam;
  if (battleTeam && typeof battleTeam === "object") {
    const hasHero = Object.values(battleTeam).some(
      (entry) => Number(entry?.heroId ?? entry?.id ?? 0) > 0,
    );
    if (hasHero) return battleTeam;
  }
  return teamData?.teamInfo || {};
}

export function resolveLiveWeaponId(role = {}, teamData = {}) {
  if (role?.lordWeaponId !== undefined && role?.lordWeaponId !== null) {
    return Number(role.lordWeaponId);
  }
  if (
    teamData?.lordWeaponId !== undefined &&
    teamData?.lordWeaponId !== null
  ) {
    return Number(teamData.lordWeaponId);
  }
  if (
    teamData?.weapon?.weaponId !== undefined &&
    teamData?.weapon?.weaponId !== null
  ) {
    return Number(teamData.weapon.weaponId);
  }
  return null;
}

export function extractAttachmentUid(heroData = null, teamHeroInfo = null) {
  const candidates = [
    heroData?.attachmentUid,
    heroData?.attachmentUId,
    heroData?.attachUid,
    heroData?.equipSuitUid,
    heroData?.attachmentId,
    teamHeroInfo?.attachmentUid,
    teamHeroInfo?.attachmentUId,
    teamHeroInfo?.attachUid,
  ];
  for (const val of candidates) {
    if (isValidAttachmentUid(val)) return val;
  }
  return null;
}

function fnv1aHex(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + ((h2 << 6) + (h2 >> 2));
    h2 >>>= 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function computeEquipmentSignature(equipment) {
  if (!equipment || typeof equipment !== "object") return null;
  const parts = [];
  let hasQuenchOrExt = false;

  for (const partKey of Object.keys(equipment).sort((a, b) => Number(a) - Number(b))) {
    const equip = equipment[partKey];
    if (!equip || typeof equip !== "object") continue;

    const extParts = [];
    for (const extKey of ["quenchAttackExt", "quenchDefenseExt", "quenchHpExt"]) {
      const extVal = Number(equip[extKey] || 0);
      if (extVal > 0) {
        extParts.push(`${extKey}:${extVal}`);
        hasQuenchOrExt = true;
      }
    }

    const slotParts = [];
    const quenches = equip.quenches && typeof equip.quenches === "object" ? equip.quenches : {};
    for (const slotKey of Object.keys(quenches).sort((a, b) => Number(a) - Number(b))) {
      const slot = quenches[slotKey];
      if (!slot || !slot.attrId) continue;
      slotParts.push(`${slotKey}:${slot.attrId}:${slot.attrNum || 0}:${slot.colorId || 0}`);
      hasQuenchOrExt = true;
    }

    if (slotParts.length > 0 || extParts.length > 0) {
      parts.push(`${partKey}[${slotParts.join(",")}|${extParts.join(",")}]`);
    }
  }

  if (!hasQuenchOrExt) return null;
  return `eq:${fnv1aHex(parts.join(";"))}`;
}

export function hasHeroRefineKey(hero) {
  return Boolean(
    isValidAttachmentUid(hero?.attachmentUid) ||
      (typeof hero?.equipmentSig === "string" && hero.equipmentSig.length > 0),
  );
}

export function hasMissingAttachmentData(lineup) {
  const heroes = Array.isArray(lineup?.heroes) ? lineup.heroes : [];
  return heroes.length > 0 && heroes.every((h) => !hasHeroRefineKey(h));
}

export function getNextOrderLevel(currentLevel) {
  for (const threshold of LEVEL_ORDER_THRESHOLDS) {
    if (currentLevel < threshold.level) {
      return threshold.level;
    }
  }
  return null;
}

export function getOrder(level) {
  let order = 0;
  for (const threshold of LEVEL_ORDER_THRESHOLDS) {
    if (level >= threshold.level) {
      order = threshold.order;
    } else {
      break;
    }
  }
  return order;
}

export function getAvailableTeamIds(presetRoot) {
  const teamsFromGame = presetRoot?.presetTeamInfo || {};
  const ids = Object.keys(teamsFromGame)
    .filter((k) => /^\d+$/.test(k))
    .map(Number)
    .sort((a, b) => a - b);
  return ids.length ? ids : [1, 2, 3, 4, 5, 6];
}

export function findTeamHeroEntry(teamInfo, heroId, preferredPos = null) {
  if (!teamInfo || typeof teamInfo !== "object") return null;
  const targetId = Number(heroId);
  if (preferredPos !== null && preferredPos !== undefined) {
    const direct = teamInfo[preferredPos] ?? teamInfo[String(preferredPos)];
    const directId = Number(direct?.heroId ?? direct?.id ?? 0);
    if (direct && (!targetId || directId === targetId)) {
      return direct;
    }
  }
  for (const entry of Object.values(teamInfo)) {
    const entryId = Number(entry?.heroId ?? entry?.id ?? 0);
    if (entryId === targetId) return entry;
  }
  return null;
}

export function buildArtifactToPearlMap(pearlMap = {}) {
  const map = new Map();
  for (const [pidStr, pdata] of Object.entries(pearlMap || {})) {
    const pid = Number(pidStr);
    if (pid > 0 && isValidArtifactId(pdata?.artifactId)) {
      map.set(Number(pdata.artifactId), pid);
    }
  }
  return map;
}

export function getTeamHeroesList(teamInfo, roleHeroes = {}) {
  if (!teamInfo || typeof teamInfo !== "object") return [];
  return Object.entries(teamInfo)
    .map(([key, hero]) => {
      const heroId = Number(hero?.heroId ?? hero?.id ?? 0);
      const heroData = roleHeroes?.[String(heroId)];
      return {
        position: hero?.battleTeamSlot ?? Number(key),
        heroId,
        level: heroData?.level ?? hero?.level ?? null,
        artifactId: heroData?.artifactId ?? hero?.artifactId ?? null,
        attachmentUid: extractAttachmentUid(heroData, hero),
        equipmentSig: computeEquipmentSignature(heroData?.equipment),
        pearlId: heroData?.pearlId ?? hero?.pearlId ?? null,
        power: heroData?.power ?? null,
        attack: heroData?.attack ?? null,
        hp: heroData?.hp ?? null,
        speed: heroData?.speed ?? null,
      };
    })
    .filter((h) => h.heroId > 0)
    .sort((a, b) => a.position - b.position);
}

export function buildLineupSnapshot({
  id = "",
  name,
  teamId,
  role = {},
  teamData = {},
  sourceHeroes = null,
  savedAt = Date.now(),
}) {
  const legionResearch = { ...(role?.legionResearch || {}) };
  const currentArtifactBooks = role?.artifactBooks || {};
  const currentHeroes = role?.heroes || {};
  const pearlMap = role?.pearlMap || {};
  const teamInfo = resolveLiveTeamInfo(role, teamData);
  const weaponId = resolveLiveWeaponId(role, teamData);

  const list =
    Array.isArray(sourceHeroes) && sourceHeroes.length > 0
      ? sourceHeroes
      : getTeamHeroesList(teamInfo, currentHeroes);

  const fishAssignments = {};
  for (const [fishId, book] of Object.entries(currentArtifactBooks)) {
    if (isValidArtifactId(book?.artifactId)) {
      fishAssignments[Number(book.artifactId)] = Number(fishId);
    }
  }
  const artifactToPearl = buildArtifactToPearlMap(pearlMap);

  const heroes = list
    .map((hero) => {
      const heroId = Number(hero?.heroId ?? hero?.id ?? 0);
      if (!heroId) return null;
      const heroData = currentHeroes[String(heroId)] || {};
      const teamHeroInfo = findTeamHeroEntry(teamInfo, heroId, hero.position);
      const rawArtifactId = heroData.artifactId ?? hero.artifactId ?? null;
      const artifactId = isValidArtifactId(rawArtifactId)
        ? Number(rawArtifactId)
        : null;
      const attachmentUid = extractAttachmentUid(heroData, {
        ...teamHeroInfo,
        attachmentUid: hero.attachmentUid,
      });
      const equipmentSig =
        computeEquipmentSignature(heroData.equipment) ||
        hero.equipmentSig ||
        null;
      const fishId = artifactId ? fishAssignments[artifactId] || null : null;
      // Prefer server-enforced pearlMap binding (artifactId -> pearlId) over potentially stale teamInfo.pearlId
      const boundPearlId = artifactId ? artifactToPearl.get(artifactId) || 0 : 0;
      const rawPearlId =
        boundPearlId ||
        (isValidId(heroData.pearlId) && heroData.pearlId !== -1
          ? heroData.pearlId
          : null) ||
        (isValidId(teamHeroInfo?.pearlId) && teamHeroInfo.pearlId !== -1
          ? teamHeroInfo.pearlId
          : null) ||
        hero.pearlId ||
        null;
      const pearlId =
        rawPearlId && rawPearlId !== -1 && Number(rawPearlId) > 0
          ? Number(rawPearlId)
          : null;
      const pearlData = pearlId ? pearlMap[pearlId] || pearlMap[String(pearlId)] : null;

      return {
        position: Number(hero.position),
        heroId,
        level: heroData.level ?? teamHeroInfo?.level ?? hero.level ?? null,
        attachmentUid: isValidAttachmentUid(attachmentUid) ? attachmentUid : null,
        equipmentSig,
        fishId,
        pearlId,
        skillId: pearlData?.skillId || null,
        slotMap: pearlData?.slotMap || null,
        power: heroData.power ?? null,
        attack: heroData.attack ?? null,
        hp: heroData.hp ?? null,
        speed: heroData.speed ?? null,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.position - b.position);

  return {
    id,
    name,
    heroes,
    teamId: Number(teamId || 1),
    savedAt,
    applying: false,
    legionResearch,
    weaponId,
  };
}

const isRateLimitError = (err) =>
  /200400|400340|操作太快|稍后再试/.test(err?.message || "");

async function sendSafe(send, command, params = {}, delayFn = delay) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await send(command, params);
      if (resp?.code != null && resp.code !== 0) {
        const err = new Error(
          `服务器错误: ${resp.code} - ${resp.hint || resp.error || "未知错误"}`,
        );
        err.code = resp.code;
        if (isRateLimitError(err) && attempt < 2) {
          await delayFn((attempt + 1) * 300);
          continue;
        }
        throw err;
      }
      return resp;
    } catch (err) {
      if (isRateLimitError(err) && attempt < 2) {
        await delayFn((attempt + 1) * 300);
        continue;
      }
      throw err;
    }
  }
}

export function planLegionResearchSync(
  currentResearch = {},
  targetResearch = {},
) {
  const resetTypes = [];
  const effectiveCurrent = {};
  for (const [k, v] of Object.entries(currentResearch || {})) {
    effectiveCurrent[k] = Number(v || 0);
  }

  for (const resetType of [1, 2, 3, 4, 5, 6]) {
    const techIds = LEGION_TECH_RESET_TYPE_MAP[resetType] || [];
    const needsReset = techIds.some((techId) => {
      const cur = Number(effectiveCurrent[techId] || 0);
      const target = Number(targetResearch?.[techId] || 0);
      return cur > target;
    });
    if (needsReset) {
      resetTypes.push(resetType);
      for (const techId of techIds) {
        effectiveCurrent[techId] = 0;
      }
    }
  }

  const upgrades = [];
  for (const type of [1, 2, 3, 4, 5, 6]) {
    const techIds = LEGION_TECH_TYPE_MAP[type] || [];
    for (const techId of techIds) {
      const cur = Number(effectiveCurrent[techId] || 0);
      const target = Number(targetResearch?.[techId] || 0);
      if (target > cur) {
        const maxLevel = LEGION_TECH_MAX_LEVEL[techId];
        if (maxLevel != null && target >= maxLevel) {
          upgrades.push({
            type,
            researchId: techId,
            isMax: true,
            count: 1,
            from: cur,
            to: target,
          });
        } else {
          upgrades.push({
            type,
            researchId: techId,
            isMax: false,
            count: target - cur,
            from: cur,
            to: target,
          });
        }
      }
    }
  }

  const totalSteps =
    resetTypes.length + upgrades.reduce((sum, item) => sum + item.count, 0);
  return { resetTypes, upgrades, totalSteps };
}

export async function syncLegionResearchData({
  send,
  currentResearch = null,
  targetResearch,
  delayFn = delay,
  commandDelay = DEFAULT_COMMAND_DELAY,
}) {
  if (!targetResearch || Object.keys(targetResearch).length === 0) {
    return {
      success: true,
      message: "无科技数据需要同步",
      resetCount: 0,
      researchCount: 0,
      resetFailed: 0,
      researchFailed: 0,
      resetTypes: [],
    };
  }

  let liveResearch = currentResearch;
  if (!liveResearch) {
    const roleInfo = await sendSafe(send, "role_getroleinfo", {}, delayFn);
    if (commandDelay > 0) await delayFn(commandDelay);
    const role = roleInfo?.role || roleInfo;
    liveResearch = role?.legionResearch || {};
  }

  const plan = planLegionResearchSync(liveResearch, targetResearch);
  if (plan.totalSteps === 0) {
    return {
      success: true,
      message: "科技配置已匹配，无需调整",
      resetCount: 0,
      researchCount: 0,
      resetFailed: 0,
      researchFailed: 0,
      resetTypes: [],
    };
  }

  let resetCount = 0;
  let researchCount = 0;
  let resetFailed = 0;
  let researchFailed = 0;
  let lastTechError = "";
  const failedResetTechIds = new Set();

  for (const resetType of plan.resetTypes) {
    try {
      await sendSafe(
        send,
        "legion_resetresearch",
        { advanced: false, type: resetType },
        delayFn,
      );
      resetCount++;
    } catch (err) {
      resetFailed++;
      lastTechError = err?.message || String(err);
      for (const tid of LEGION_TECH_RESET_TYPE_MAP[resetType] || []) {
        failedResetTechIds.add(tid);
      }
    }
    if (commandDelay > 0) await delayFn(commandDelay);
  }

  for (const item of plan.upgrades) {
    if (failedResetTechIds.has(item.researchId)) continue;
    if (item.isMax) {
      try {
        await sendSafe(
          send,
          "legion_research",
          { isMax: true, researchId: item.researchId },
          delayFn,
        );
        researchCount++;
      } catch (err) {
        researchFailed++;
        lastTechError = err?.message || String(err);
      }
      if (commandDelay > 0) await delayFn(commandDelay);
    } else {
      for (let i = 0; i < item.count; i++) {
        try {
          await sendSafe(
            send,
            "legion_research",
            { isMax: false, researchId: item.researchId },
            delayFn,
          );
          researchCount++;
        } catch (err) {
          researchFailed++;
          lastTechError = err?.message || String(err);
          break;
        }
        if (commandDelay > 0) await delayFn(commandDelay);
      }
    }
  }

  if (resetFailed > 0 || researchFailed > 0) {
    return {
      success: false,
      message: `俱乐部科技部分失败（重置失败${resetFailed}项，升级失败${researchFailed}项${lastTechError ? `：${lastTechError}` : ""}）`,
      resetCount,
      researchCount,
      resetFailed,
      researchFailed,
      resetTypes: plan.resetTypes,
    };
  }
  return {
    success: true,
    message: `俱乐部科技已同步（重置${resetCount}类，升级${researchCount}次）`,
    resetCount,
    researchCount,
    resetFailed: 0,
    researchFailed: 0,
    resetTypes: plan.resetTypes,
  };
}

export async function applyHeroLevelPlan({
  send,
  heroId,
  targetLevel,
  currentLevel,
  currentOrder = 0,
  slot = -1,
  delayFn = delay,
  commandDelay = DEFAULT_COMMAND_DELAY,
}) {
  if (!targetLevel || targetLevel <= 0) {
    return { success: true, level: currentLevel, order: currentOrder, changed: false };
  }

  let actualLevel = currentLevel;
  let actualOrder = currentOrder;
  let changed = false;

  if (actualLevel > targetLevel) {
    if (slot >= 0) {
      await sendSafe(send, "hero_gobackbattle", { slot }, delayFn);
      if (commandDelay > 0) await delayFn(commandDelay);
    }
    const result = await sendSafe(send, "hero_rebirth", { heroId }, delayFn);
    changed = true;
    actualLevel = result?.role?.heroes?.[heroId]?.level ?? 1;
    actualOrder = result?.role?.heroes?.[heroId]?.order ?? 0;
    if (commandDelay > 0) await delayFn(commandDelay);
    if (slot >= 0) {
      await sendSafe(send, "hero_gointobattle", { heroId, slot }, delayFn);
      if (commandDelay > 0) await delayFn(commandDelay);
    }
  }

  const expectedOrder = getOrder(actualLevel);
  if (actualOrder < expectedOrder) {
    const result = await sendSafe(
      send,
      "hero_heroupgradeorder",
      { heroId },
      delayFn,
    );
    changed = true;
    actualOrder = result?.role?.heroes?.[heroId]?.order ?? expectedOrder;
    if (commandDelay > 0) await delayFn(commandDelay);
  }

  while (actualLevel < targetLevel) {
    const nextOrderLevel = getNextOrderLevel(actualLevel);
    const maxAllowed = nextOrderLevel
      ? nextOrderLevel - actualLevel
      : targetLevel - actualLevel;
    const stepLimit = Math.min(maxAllowed, targetLevel - actualLevel);
    const upgradeNum = UPGRADE_OPTIONS.find((n) => n <= stepLimit) || 1;

    await sendSafe(
      send,
      "hero_heroupgradelevel",
      { heroId, upgradeNum },
      delayFn,
    );
    actualLevel += upgradeNum;
    changed = true;
    if (commandDelay > 0) await delayFn(commandDelay);

    if (nextOrderLevel && actualLevel >= nextOrderLevel) {
      const result = await sendSafe(
        send,
        "hero_heroupgradeorder",
        { heroId },
        delayFn,
      );
      actualOrder = result?.role?.heroes?.[heroId]?.order ?? actualOrder + 1;
      if (commandDelay > 0) await delayFn(commandDelay);
    }
  }

  return { success: true, level: actualLevel, order: actualOrder, changed };
}

function buildSlotMaps(teamInfo = {}) {
  const slotToHero = new Map();
  const heroToSlot = new Map();
  for (const [key, entry] of Object.entries(teamInfo || {})) {
    const heroId = Number(entry?.heroId ?? entry?.id ?? 0);
    if (!heroId) continue;
    const slot = Number(entry?.battleTeamSlot ?? key);
    if (!Number.isInteger(slot) || slot < 0 || slot > 4) continue;
    slotToHero.set(slot, heroId);
    heroToSlot.set(heroId, slot);
  }
  return { slotToHero, heroToSlot };
}

function cloneHeroesMap(heroes = {}) {
  const out = {};
  for (const [k, v] of Object.entries(heroes || {})) {
    out[String(k)] = v && typeof v === "object" ? { ...v } : v;
  }
  return out;
}

function buildAttachmentToHeroes(heroes = {}) {
  const map = new Map();
  for (const [id, hero] of Object.entries(heroes || {})) {
    const uid = extractAttachmentUid(hero);
    if (!isValidAttachmentUid(uid)) continue;
    const key = String(uid);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(Number(id));
  }
  return map;
}

function buildEquipmentSigToHeroes(heroes = {}) {
  const map = new Map();
  for (const [id, hero] of Object.entries(heroes || {})) {
    const sig = computeEquipmentSignature(hero?.equipment);
    if (!sig) continue;
    if (!map.has(sig)) map.set(sig, []);
    map.get(sig).push(Number(id));
  }
  return map;
}

function buildArtifactAndPearlMaps(heroes = {}, teamInfo = {}, pearlMap = {}) {
  const artifactToHero = new Map();
  const pearlToHero = new Map();
  const heroToPearl = new Map();
  const equippedPearlIds = new Set();

  for (const [id, hero] of Object.entries(heroes || {})) {
    const heroId = Number(id);
    if (isValidArtifactId(hero?.artifactId)) {
      artifactToHero.set(Number(hero.artifactId), heroId);
    }
    if (isValidId(hero?.pearlId) && hero.pearlId !== -1) {
      const pid = Number(hero.pearlId);
      pearlToHero.set(pid, heroId);
      heroToPearl.set(heroId, pid);
      equippedPearlIds.add(pid);
    }
  }
  for (const entry of Object.values(teamInfo || {})) {
    const heroId = Number(entry?.heroId ?? entry?.id ?? 0);
    if (!heroId) continue;
    if (isValidId(entry?.pearlId) && entry.pearlId !== -1) {
      const pid = Number(entry.pearlId);
      if (!pearlToHero.has(pid)) pearlToHero.set(pid, heroId);
      if (!heroToPearl.has(heroId)) heroToPearl.set(heroId, pid);
      equippedPearlIds.add(pid);
    }
  }
  // Crucial: cover benched heroes whose pearlId is only reflected via pearlMap[pid].artifactId
  for (const [pidStr, pdata] of Object.entries(pearlMap || {})) {
    const pid = Number(pidStr);
    const artId = pdata?.artifactId;
    if (!pid || !isValidArtifactId(artId)) continue;
    const holderId = artifactToHero.get(Number(artId));
    if (holderId) {
      if (!pearlToHero.has(pid)) pearlToHero.set(pid, holderId);
      if (!heroToPearl.has(holderId)) heroToPearl.set(holderId, pid);
      equippedPearlIds.add(pid);
    }
  }

  return { artifactToHero, pearlToHero, heroToPearl, equippedPearlIds };
}

export async function applyLineupPlan({
  send,
  lineup,
  currentTeamId = 1,
  delayFn = delay,
  commandDelay = DEFAULT_COMMAND_DELAY,
}) {
  const startTime = Date.now();
  const errors = [];
  const warnings = [];
  const stats = {
    reads: 0,
    exchanges: 0,
    slotMoves: 0,
    levelChanges: 0,
    fishChanges: 0,
    pearlChanges: 0,
    techResets: 0,
    techUpgrades: 0,
    weaponChanged: false,
  };

  const targetHeroes = [...(lineup?.heroes || [])]
    .map((h) => ({ ...h, heroId: Number(h.heroId), position: Number(h.position) }))
    .filter((h) => h.heroId > 0)
    .sort((a, b) => a.position - b.position);

  const targetHeroIds = new Set(targetHeroes.map((h) => h.heroId));

  if (hasMissingAttachmentData(lineup)) {
    warnings.push(
      "该阵容保存时缺少装备洗练数据，本次不会切换洗练；请调整好装备后重新保存一次",
    );
  } else {
    const missingCount = targetHeroes.filter((h) => !hasHeroRefineKey(h)).length;
    if (missingCount > 0) {
      warnings.push(`有 ${missingCount} 名武将缺少洗练数据，将跳过其洗练切换`);
    }
  }

  const readPreset = async () => {
    stats.reads++;
    const resp = await sendSafe(send, "presetteam_getinfo", {}, delayFn);
    if (commandDelay > 0) await delayFn(commandDelay);
    return resp;
  };
  const readRole = async () => {
    stats.reads++;
    const resp = await sendSafe(send, "role_getroleinfo", {}, delayFn);
    if (commandDelay > 0) await delayFn(commandDelay);
    return resp;
  };

  // Phase 0: Read live preset slot and role state once
  let presetResp = await readPreset();
  let presetRoot = presetResp?.presetTeamInfo || {};
  let teamsMap = presetRoot.presetTeamInfo || {};
  const availableTeamIds = getAvailableTeamIds(presetRoot);
  let activeTeamId = Number(presetRoot.useTeamId || currentTeamId || 1);

  if (
    lineup?.teamId != null &&
    Number(lineup.teamId) !== activeTeamId &&
    availableTeamIds.includes(Number(lineup.teamId))
  ) {
    try {
      await sendSafe(
        send,
        "presetteam_saveteam",
        { teamId: Number(lineup.teamId) },
        delayFn,
      );
      if (commandDelay > 0) await delayFn(commandDelay);
      activeTeamId = Number(lineup.teamId);
      presetResp = await readPreset();
      presetRoot = presetResp?.presetTeamInfo || {};
      teamsMap = presetRoot.presetTeamInfo || {};
    } catch (err) {
      errors.push(`切换槽位失败: ${err?.message || err}`);
    }
  }

  let roleResp = await readRole();
  let role = roleResp?.role || roleResp || {};
  let teamData = teamsMap[activeTeamId] || teamsMap[String(activeTeamId)] || {};
  let teamInfo = resolveLiveTeamInfo(role, teamData);
  let heroes = cloneHeroesMap(role.heroes || {});
  let pearlMap = role.pearlMap || {};
  let artifactBooks = role.artifactBooks || {};
  let legionResearch = role.legionResearch || {};
  let { slotToHero, heroToSlot } = buildSlotMaps(teamInfo);

  // Phase 1: Equipment / refinement swaps (hero_exchange) with live map updates
  // Supports both attachmentUid (when provided by server) and equipmentSig fallback
  const attachmentToHeroes = buildAttachmentToHeroes(heroes);
  const sigToHeroes = buildEquipmentSigToHeroes(heroes);
  const lockedRefineHeroes = new Set();

  const matchesRefine = (liveHero, targetHero) => {
    if (isValidAttachmentUid(targetHero.attachmentUid)) {
      const uid = extractAttachmentUid(liveHero);
      return isValidAttachmentUid(uid) && String(uid) === String(targetHero.attachmentUid);
    }
    if (targetHero.equipmentSig) {
      return computeEquipmentSignature(liveHero?.equipment) === targetHero.equipmentSig;
    }
    return true;
  };

  const removeFromIndex = (map, key, heroId) => {
    if (!key || !map.has(key)) return;
    const filtered = map.get(key).filter((id) => id !== heroId);
    if (filtered.length > 0) map.set(key, filtered);
    else map.delete(key);
  };

  const addToIndex = (map, key, heroId) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    const arr = map.get(key);
    if (!arr.includes(heroId)) arr.push(heroId);
  };

  const findHolderForTarget = (targetHero) => {
    const pool = isValidAttachmentUid(targetHero.attachmentUid)
      ? attachmentToHeroes.get(String(targetHero.attachmentUid)) || []
      : targetHero.equipmentSig
        ? sigToHeroes.get(targetHero.equipmentSig) || []
        : [];
    if (pool.includes(targetHero.heroId)) return targetHero.heroId;
    return pool.find((id) => !lockedRefineHeroes.has(id)) ?? pool[0] ?? null;
  };

  // Lock heroes that already wear their target refinement set
  for (const th of targetHeroes) {
    if (!hasHeroRefineKey(th)) continue;
    if (matchesRefine(heroes[String(th.heroId)], th)) {
      lockedRefineHeroes.add(th.heroId);
    }
  }

  let movedForExchange = false;
  for (const targetHero of targetHeroes) {
    if (!hasHeroRefineKey(targetHero)) continue;
    if (lockedRefineHeroes.has(targetHero.heroId)) continue;

    const holderId = findHolderForTarget(targetHero);
    if (!holderId) {
      warnings.push(
        `未找到武将(${targetHero.heroId})的目标洗练套装（可能已重洗，建议重新保存阵容）`,
      );
      continue;
    }
    if (holderId === targetHero.heroId) {
      lockedRefineHeroes.add(targetHero.heroId);
      continue;
    }

    const holderInTeam = heroToSlot.has(holderId);
    const targetInTeam = heroToSlot.has(targetHero.heroId);

    if (!holderInTeam && !targetInTeam) {
      let freeSlot = [0, 1, 2, 3, 4].find((s) => !slotToHero.has(s));
      if (freeSlot === undefined) {
        const neededHolders = new Set();
        for (const th of targetHeroes) {
          if (!hasHeroRefineKey(th) || lockedRefineHeroes.has(th.heroId)) continue;
          const curHolder = findHolderForTarget(th);
          if (curHolder && curHolder !== th.heroId) neededHolders.add(curHolder);
        }
        let victimSlot = [0, 1, 2, 3, 4].find((s) => {
          const hId = slotToHero.get(s);
          return hId && !targetHeroIds.has(hId) && !neededHolders.has(hId);
        });
        if (victimSlot === undefined) {
          victimSlot = [0, 1, 2, 3, 4].find((s) => {
            const hId = slotToHero.get(s);
            return hId && !targetHeroIds.has(hId);
          });
        }
        if (victimSlot === undefined) victimSlot = 0;

        try {
          const victimHeroId = slotToHero.get(victimSlot);
          await sendSafe(
            send,
            "hero_gobackbattle",
            { slot: victimSlot },
            delayFn,
          );
          if (commandDelay > 0) await delayFn(commandDelay);
          slotToHero.delete(victimSlot);
          if (victimHeroId) heroToSlot.delete(victimHeroId);
          freeSlot = victimSlot;
          movedForExchange = true;
        } catch (err) {
          errors.push(`腾出置换槽位失败: ${err?.message || err}`);
          continue;
        }
      }

      try {
        await sendSafe(
          send,
          "hero_gointobattle",
          { heroId: holderId, slot: freeSlot },
          delayFn,
        );
        if (commandDelay > 0) await delayFn(commandDelay);
        slotToHero.set(freeSlot, holderId);
        heroToSlot.set(holderId, freeSlot);
        movedForExchange = true;
      } catch (err) {
        errors.push(`上阵置换武将(${holderId})失败: ${err?.message || err}`);
        continue;
      }
    }

    try {
      const resp = await sendSafe(
        send,
        "hero_exchange",
        { heroId: holderId, targetHeroId: targetHero.heroId },
        delayFn,
      );
      if (commandDelay > 0) await delayFn(commandDelay);
      stats.exchanges++;

      const holderKey = String(holderId);
      const targetKey = String(targetHero.heroId);
      const respHeroes = resp?.role?.heroes;
      const oldHolderAtt = extractAttachmentUid(heroes[holderKey]);
      const oldTargetAtt = extractAttachmentUid(heroes[targetKey]);
      const oldHolderSig = computeEquipmentSignature(heroes[holderKey]?.equipment);
      const oldTargetSig = computeEquipmentSignature(heroes[targetKey]?.equipment);
      if (isValidAttachmentUid(oldHolderAtt)) {
        removeFromIndex(attachmentToHeroes, String(oldHolderAtt), holderId);
      }
      if (isValidAttachmentUid(oldTargetAtt)) {
        removeFromIndex(attachmentToHeroes, String(oldTargetAtt), targetHero.heroId);
      }
      if (oldHolderSig) removeFromIndex(sigToHeroes, oldHolderSig, holderId);
      if (oldTargetSig) removeFromIndex(sigToHeroes, oldTargetSig, targetHero.heroId);

      const prevHolderEquip = heroes[holderKey]?.equipment;
      const prevTargetEquip = heroes[targetKey]?.equipment;
      const prevHolderAtt = heroes[holderKey]?.attachmentUid ?? null;
      const prevTargetAtt = heroes[targetKey]?.attachmentUid ?? null;
      const prevHolderLv = heroes[holderKey]?.level;
      const prevTargetLv = heroes[targetKey]?.level;
      const prevHolderOrd = heroes[holderKey]?.order;
      const prevTargetOrd = heroes[targetKey]?.order;

      heroes[holderKey] = heroes[holderKey] || { heroId: holderId };
      heroes[targetKey] = heroes[targetKey] || { heroId: targetHero.heroId };

      if (respHeroes && (respHeroes[holderKey] || respHeroes[targetKey])) {
        if (respHeroes[holderKey]) {
          heroes[holderKey] = { ...heroes[holderKey], ...respHeroes[holderKey] };
        }
        if (respHeroes[targetKey]) {
          heroes[targetKey] = { ...heroes[targetKey], ...respHeroes[targetKey] };
        }
      }

      // Live hero_exchange returns delta equipment objects (omitting fields like colorId),
      // which changes equipmentSig hashes. Always swap the authoritative pre-exchange
      // equipment/attachmentUid/level/order snapshots locally; Phase 1 ends with readRole().
      heroes[holderKey].attachmentUid = prevTargetAtt;
      heroes[targetKey].attachmentUid = prevHolderAtt;
      if (prevHolderEquip !== undefined || prevTargetEquip !== undefined) {
        heroes[holderKey].equipment = prevTargetEquip;
        heroes[targetKey].equipment = prevHolderEquip;
      }
      if (prevHolderLv !== undefined || prevTargetLv !== undefined) {
        heroes[holderKey].level = prevTargetLv;
        heroes[holderKey].order = prevTargetOrd;
        heroes[targetKey].level = prevHolderLv;
        heroes[targetKey].order = prevHolderOrd;
      }

      const newHolderAtt = extractAttachmentUid(heroes[holderKey]);
      const newTargetAtt = extractAttachmentUid(heroes[targetKey]);
      if (isValidAttachmentUid(newHolderAtt)) {
        addToIndex(attachmentToHeroes, String(newHolderAtt), holderId);
      }
      if (isValidAttachmentUid(newTargetAtt)) {
        addToIndex(attachmentToHeroes, String(newTargetAtt), targetHero.heroId);
      }
      addToIndex(
        sigToHeroes,
        computeEquipmentSignature(heroes[holderKey]?.equipment),
        holderId,
      );
      addToIndex(
        sigToHeroes,
        computeEquipmentSignature(heroes[targetKey]?.equipment),
        targetHero.heroId,
      );

      if (matchesRefine(heroes[targetKey], targetHero)) {
        lockedRefineHeroes.add(targetHero.heroId);
      }
      const holderTarget = targetHeroes.find((th) => th.heroId === holderId);
      if (holderTarget && hasHeroRefineKey(holderTarget) && matchesRefine(heroes[holderKey], holderTarget)) {
        lockedRefineHeroes.add(holderId);
      }
    } catch (err) {
      errors.push(
        `置换武将(${holderId} -> ${targetHero.heroId})失败: ${err?.message || err}`,
      );
    }
  }

  // Authoritative sync once if any hero_exchange occurred (covers server-side slot/artifact swaps)
  if (stats.exchanges > 0 || movedForExchange) {
    roleResp = await readRole();
    role = roleResp?.role || roleResp || {};
    const hasLiveBT =
      role?.battleTeam &&
      typeof role.battleTeam === "object" &&
      Object.values(role.battleTeam).some(
        (e) => Number(e?.heroId ?? e?.id ?? 0) > 0,
      );
    if (!hasLiveBT) {
      presetResp = await readPreset();
      presetRoot = presetResp?.presetTeamInfo || {};
      teamsMap = presetRoot.presetTeamInfo || {};
      teamData = teamsMap[activeTeamId] || teamsMap[String(activeTeamId)] || {};
    }
    teamInfo = resolveLiveTeamInfo(role, teamData);
    heroes = cloneHeroesMap(role.heroes || {});
    pearlMap = role.pearlMap || {};
    artifactBooks = role.artifactBooks || {};
    legionResearch = role.legionResearch || {};
    ({ slotToHero, heroToSlot } = buildSlotMaps(teamInfo));

    const mismatched = targetHeroes.filter((th) => {
      if (!hasHeroRefineKey(th)) return false;
      return !matchesRefine(heroes[String(th.heroId)], th);
    });
    if (mismatched.length > 0) {
      warnings.push(
        `有 ${mismatched.length} 名武将的装备洗练套装未能与目标完全一致`,
      );
    }
  }

  // Phase 2: Collision-free positioning that NEVER leaves 0 heroes on the battle team
  const targetSlotByHero = new Map();
  const targetSlotSet = new Set();
  for (const th of targetHeroes) {
    targetSlotByHero.set(th.heroId, th.position);
    targetSlotSet.add(th.position);
  }

  const removeFromSlot = async (slot) => {
    const heroId = slotToHero.get(slot);
    if (!heroId) return false;
    await sendSafe(send, "hero_gobackbattle", { slot }, delayFn);
    if (commandDelay > 0) await delayFn(commandDelay);
    slotToHero.delete(slot);
    heroToSlot.delete(heroId);
    stats.slotMoves++;
    return true;
  };

  const placeInSlot = async (heroId, slot) => {
    await sendSafe(send, "hero_gointobattle", { heroId, slot }, delayFn);
    if (commandDelay > 0) await delayFn(commandDelay);
    slotToHero.set(slot, heroId);
    heroToSlot.set(heroId, slot);
    stats.slotMoves++;
  };

  const getMisplacedSlots = () =>
    [...slotToHero.entries()]
      .filter(([slot, heroId]) => targetSlotByHero.get(heroId) !== slot)
      .map(([slot]) => slot);

  const placeReadyTargets = async () => {
    let placedAny = false;
    for (const th of targetHeroes) {
      if (heroToSlot.has(th.heroId)) continue;
      if (slotToHero.has(th.position)) continue;
      try {
        await placeInSlot(th.heroId, th.position);
        placedAny = true;
      } catch (err) {
        errors.push(
          `上阵武将(${th.heroId})到槽位${th.position + 1}失败: ${err?.message || err}`,
        );
      }
    }
    return placedAny;
  };

  // Step 2a: Remove misplaced heroes while keeping at least 1 hero on the team
  for (const slot of getMisplacedSlots()) {
    if (slotToHero.size <= 1) break;
    try {
      await removeFromSlot(slot);
    } catch (err) {
      errors.push(`下阵槽位${slot + 1}失败: ${err?.message || err}`);
    }
  }

  // Step 2b: Place all target heroes whose wanted slots are currently empty
  await placeReadyTargets();

  // Step 2c: Resolve any remaining anchor/cycle without ever emptying the team
  for (let guard = 0; guard < 12; guard++) {
    const misplaced = getMisplacedSlots();
    if (misplaced.length === 0) break;

    if (slotToHero.size <= 1) {
      // Temporarily field one unplaced target hero on a free slot (prefer non-target slot)
      const unplaced = targetHeroes.find((th) => !heroToSlot.has(th.heroId));
      if (!unplaced) break;
      const freeSlots = [0, 1, 2, 3, 4].filter((s) => !slotToHero.has(s));
      if (freeSlots.length === 0) break;
      const tempSlot =
        freeSlots.find((s) => !targetSlotSet.has(s)) ?? freeSlots[0];
      try {
        await placeInSlot(unplaced.heroId, tempSlot);
      } catch (err) {
        errors.push(
          `临时上阵武将(${unplaced.heroId})到槽位${tempSlot + 1}失败: ${err?.message || err}`,
        );
        break;
      }
    }

    const updatedMisplaced = getMisplacedSlots();
    if (updatedMisplaced.length === 0) break;
    // Prefer removing a hero that is not part of the target lineup first
    const slotToRemove =
      updatedMisplaced.find((s) => !targetSlotByHero.has(slotToHero.get(s))) ??
      updatedMisplaced[0];
    try {
      await removeFromSlot(slotToRemove);
    } catch (err) {
      errors.push(`下阵槽位${slotToRemove + 1}失败: ${err?.message || err}`);
      break;
    }

    await placeReadyTargets();
  }

  // Note: do NOT call presetteam_saveteam({ teamId: activeTeamId }) here;
  // live game server returns 200020 when saving onto the already-active slot,
  // and role.battleTeam already reflects every hero_gobackbattle/hero_gointobattle move.

  // Phase 3: Hero level adjustments (uses in-memory heroes map)
  for (const targetHero of targetHeroes) {
    if (!targetHero.level || targetHero.level <= 0) continue;
    const heroKey = String(targetHero.heroId);
    const heroData = heroes[heroKey] || {};
    const curLevel = Number(heroData.level || 1);
    const curOrder = Number(heroData.order || 0);
    if (curLevel !== Number(targetHero.level)) {
      try {
        const res = await applyHeroLevelPlan({
          send,
          heroId: targetHero.heroId,
          targetLevel: Number(targetHero.level),
          currentLevel: curLevel,
          currentOrder: curOrder,
          slot: targetHero.position,
          delayFn,
          commandDelay,
        });
        if (res.changed) {
          stats.levelChanges++;
          heroes[heroKey] = {
            ...heroData,
            level: res.level,
            order: res.order,
          };
        }
      } catch (err) {
        errors.push(
          `调整武将(${targetHero.heroId})等级失败: ${err?.message || err}`,
        );
      }
    }
  }

  // Phase 4: Fish / Artifact & Pearl mounting (two-pass: unload conflicts first, then load)
  const hasFishData = targetHeroes.some((h) => h.pearlId || h.fishId);
  if (hasFishData) {
    const { artifactToHero, pearlToHero, heroToPearl, equippedPearlIds } =
      buildArtifactAndPearlMaps(heroes, teamInfo, pearlMap);

    const fishToArtifact = new Map();
    for (const [fishId, book] of Object.entries(artifactBooks || {})) {
      if (isValidArtifactId(book?.artifactId)) {
        fishToArtifact.set(Number(fishId), Number(book.artifactId));
      }
    }
    const artifactToPearl = buildArtifactToPearlMap(pearlMap);
    const mismatchedPearlIds = new Set();

    const unloadedHeroes = new Set();
    const unloadHeroArtifact = async (hId) => {
      if (!hId || unloadedHeroes.has(hId)) return;
      const hKey = String(hId);
      const rawArt = heroes[hKey]?.artifactId;
      const oldArt = isValidArtifactId(rawArt) ? Number(rawArt) : null;
      const rawPearl = heroToPearl.get(hId) ?? heroes[hKey]?.pearlId ?? 0;
      const oldPearl = isValidId(rawPearl) ? Number(rawPearl) : 0;
      if (!oldArt && !oldPearl) return;

      await sendSafe(send, "artifact_unload", { heroId: hId }, delayFn);
      if (commandDelay > 0) await delayFn(commandDelay);
      unloadedHeroes.add(hId);

      if (oldArt && artifactToHero.get(oldArt) === hId) {
        artifactToHero.delete(oldArt);
      }
      if (oldPearl && pearlToHero.get(oldPearl) === hId) {
        pearlToHero.delete(oldPearl);
        equippedPearlIds.delete(oldPearl);
      }
      heroToPearl.delete(hId);
      if (heroes[hKey]) {
        heroes[hKey].artifactId = -1;
        heroes[hKey].pearlId = 0;
      }
    };

    const fishTasks = [];
    for (const targetHero of targetHeroes) {
      if (!targetHero.fishId && !targetHero.pearlId) continue;
      let targetArtifactId = null;
      const savedPearlId = targetHero.pearlId ? Number(targetHero.pearlId) : 0;

      if (targetHero.fishId) {
        targetArtifactId = fishToArtifact.get(Number(targetHero.fishId)) || null;
      }
      if (!targetArtifactId && savedPearlId) {
        const pd = pearlMap[savedPearlId] || pearlMap[String(savedPearlId)];
        if (isValidArtifactId(pd?.artifactId)) {
          targetArtifactId = Number(pd.artifactId);
        }
      }
      if (!targetArtifactId) {
        warnings.push(`未找到武将(${targetHero.heroId})的目标鱼灵`);
        continue;
      }

      // Server enforces 1-to-1 binding between artifactId and pearlMap[pid].artifactId:
      // loading a fish with pearlId=0 or a different fish's pearlId always returns 200020.
      const boundPearlId = artifactToPearl.get(targetArtifactId) || 0;
      let targetPearlId = savedPearlId;
      if (boundPearlId !== savedPearlId) {
        if (savedPearlId > 0) {
          mismatchedPearlIds.add(targetHero.heroId);
        }
        targetPearlId = boundPearlId;
      }

      const heroKey = String(targetHero.heroId);
      const heroData = heroes[heroKey] || {};
      const rawCurArt = heroData.artifactId;
      const curArt = isValidArtifactId(rawCurArt) ? Number(rawCurArt) : null;
      const rawCurPearl =
        heroToPearl.get(targetHero.heroId) ?? heroData.pearlId ?? 0;
      const curPearl = isValidId(rawCurPearl) ? Number(rawCurPearl) : 0;

      if (curArt === targetArtifactId && curPearl === targetPearlId) {
        continue;
      }

      fishTasks.push({
        heroId: targetHero.heroId,
        fishId: targetHero.fishId,
        targetArtifactId,
        targetPearlId,
        curArt,
        curPearl,
      });
    }

    if (mismatchedPearlIds.size > 0) {
      warnings.push(
        `有 ${mismatchedPearlIds.size} 条鱼灵的旧版鱼珠ID与实际绑定不一致，已按鱼灵实际绑定的鱼珠装配（请在当前阵容下重存一次以更新鱼珠快照）`,
      );
    }

    // Pass 4a: Unload every hero involved in any conflicting fish/pearl/slot FIRST
    const toUnload = new Set();
    for (const task of fishTasks) {
      if (task.curArt || task.curPearl) toUnload.add(task.heroId);
      const artHolderId = artifactToHero.get(task.targetArtifactId);
      if (artHolderId) toUnload.add(artHolderId);
      if (task.targetPearlId) {
        const pearlHolderId = pearlToHero.get(task.targetPearlId);
        if (pearlHolderId) toUnload.add(pearlHolderId);
        const pd =
          pearlMap[task.targetPearlId] || pearlMap[String(task.targetPearlId)];
        if (isValidArtifactId(pd?.artifactId)) {
          const boundArtHolder = artifactToHero.get(Number(pd.artifactId));
          if (boundArtHolder) toUnload.add(boundArtHolder);
        }
      }
    }
    for (const hId of toUnload) {
      try {
        await unloadHeroArtifact(hId);
      } catch (err) {
        const isNotEquipped =
          String(err?.code ?? "") === "400150" ||
          /400150/.test(err?.message || "");
        if (!isNotEquipped) {
          errors.push(`卸载鱼灵(${hId})失败: ${err?.message || err}`);
        }
      }
    }

    // Pass 4b: Equip every target fish + pearl cleanly
    for (const task of fishTasks) {
      const heroKey = String(task.heroId);
      const heroData = heroes[heroKey] || {};
      try {
        try {
          await sendSafe(
            send,
            "artifact_load",
            {
              heroId: task.heroId,
              itemId: task.targetArtifactId,
              pearlId: task.targetPearlId,
            },
            delayFn,
          );
        } catch (firstErr) {
          const is200020 = String(firstErr?.code ?? "") === "200020" ||
            /200020/.test(firstErr?.message || "");
          if (is200020 && task.targetPearlId > 0) {
            // Two-step rebind fallback: mount fish bare first, then attach pearl
            await sendSafe(
              send,
              "artifact_load",
              {
                heroId: task.heroId,
                itemId: task.targetArtifactId,
                pearlId: 0,
              },
              delayFn,
            );
            if (commandDelay > 0) await delayFn(commandDelay);
            await sendSafe(
              send,
              "artifact_load",
              {
                heroId: task.heroId,
                itemId: task.targetArtifactId,
                pearlId: task.targetPearlId,
              },
              delayFn,
            );
          } else {
            throw firstErr;
          }
        }
        if (commandDelay > 0) await delayFn(commandDelay);

        heroes[heroKey] = {
          ...heroData,
          heroId: task.heroId,
          artifactId: task.targetArtifactId,
          pearlId: task.targetPearlId,
        };
        artifactToHero.set(task.targetArtifactId, task.heroId);
        if (task.targetPearlId) {
          pearlToHero.set(task.targetPearlId, task.heroId);
          heroToPearl.set(task.heroId, task.targetPearlId);
          equippedPearlIds.add(task.targetPearlId);
        }
        stats.fishChanges++;
      } catch (err) {
        const pd = task.targetPearlId
          ? pearlMap[task.targetPearlId] || pearlMap[String(task.targetPearlId)]
          : null;
        errors.push(
          `装备鱼灵(${task.heroId})失败 [fish=${task.fishId || "-"},item=${task.targetArtifactId},pearl=${task.targetPearlId},pArt=${pd?.artifactId ?? "-"}]: ${err?.message || err}`,
        );
      }
    }

    // Phase 5: Pearl skill swaps with live latestPearlMap updates
    const livePearlMap = {};
    for (const [pid, data] of Object.entries(pearlMap || {})) {
      livePearlMap[String(pid)] = data && typeof data === "object" ? { ...data } : {};
    }

    const targetSkillByPearl = new Map();
    for (const th of targetHeroes) {
      if (mismatchedPearlIds.has(th.heroId)) continue;
      if (!isValidId(th.pearlId)) continue;
      const pid = Number(th.pearlId);
      if (!targetSkillByPearl.has(pid)) {
        targetSkillByPearl.set(pid, th.skillId || null);
      }
    }

    const getSkill = (pid) => livePearlMap[String(pid)]?.skillId || null;
    const setSkill = (pid, skillId) => {
      const key = String(pid);
      livePearlMap[key] = { ...(livePearlMap[key] || {}), skillId: skillId || null };
    };

    const lockedPearlIds = new Set();
    for (const [pid, wantSkill] of targetSkillByPearl.entries()) {
      if (wantSkill && getSkill(pid) === wantSkill) {
        lockedPearlIds.add(pid);
      }
    }

    const checkAndLock = (pid) => {
      if (!targetSkillByPearl.has(pid)) return;
      const want = targetSkillByPearl.get(pid);
      if (want && getSkill(pid) === want) {
        lockedPearlIds.add(pid);
      }
    };

    // Pass 5a: Non-null target skills first so needed skills aren't prematurely unloaded
    for (const [pearlId, targetSkillId] of targetSkillByPearl.entries()) {
      if (!targetSkillId) continue;
      if (lockedPearlIds.has(pearlId) || getSkill(pearlId) === targetSkillId) {
        lockedPearlIds.add(pearlId);
        continue;
      }

      const candidatePids = Object.keys(livePearlMap)
        .map(Number)
        .filter((pid) => {
          if (pid === pearlId) return false;
          if (lockedPearlIds.has(pid)) return false;
          return getSkill(pid) === targetSkillId;
        });

      const donorPid =
        candidatePids.find((pid) => !equippedPearlIds.has(pid)) ??
        candidatePids.find((pid) => !targetSkillByPearl.has(pid)) ??
        candidatePids[0] ??
        null;

      if (donorPid !== null) {
        try {
          await sendSafe(
            send,
            "pearl_exchangeskill",
            { pearlId1: pearlId, pearlId2: donorPid },
            delayFn,
          );
          if (commandDelay > 0) await delayFn(commandDelay);
          const s1 = getSkill(pearlId);
          const s2 = getSkill(donorPid);
          setSkill(pearlId, s2);
          setSkill(donorPid, s1);
          checkAndLock(pearlId);
          checkAndLock(donorPid);
          stats.pearlChanges += 2;
        } catch (err) {
          errors.push(
            `交换鱼珠技能(${pearlId} <-> ${donorPid})失败: ${err?.message || err}`,
          );
        }
      } else {
        try {
          await sendSafe(
            send,
            "pearl_replaceskill",
            { pearlId, skillId: targetSkillId },
            delayFn,
          );
          if (commandDelay > 0) await delayFn(commandDelay);
          setSkill(pearlId, targetSkillId);
          lockedPearlIds.add(pearlId);
          stats.pearlChanges++;
        } catch (err) {
          errors.push(
            `替换鱼珠技能(${pearlId})失败: ${err?.message || err}`,
          );
        }
      }
    }

    // Pass 5b: Null target skills (unload)
    for (const [pearlId, targetSkillId] of targetSkillByPearl.entries()) {
      if (targetSkillId) continue;
      if (!getSkill(pearlId)) continue;
      try {
        await sendSafe(send, "pearl_unloadskill", { pearlId }, delayFn);
        if (commandDelay > 0) await delayFn(commandDelay);
        setSkill(pearlId, null);
        stats.pearlChanges++;
      } catch (err) {
        errors.push(`卸载鱼珠技能(${pearlId})失败: ${err?.message || err}`);
      }
    }
  }

  // Phase 6: Club tech sync (reuses already-fetched legionResearch, minimal resets)
  if (
    lineup?.legionResearch &&
    Object.keys(lineup.legionResearch).length > 0
  ) {
    const techRes = await syncLegionResearchData({
      send,
      currentResearch: legionResearch,
      targetResearch: lineup.legionResearch,
      delayFn,
      commandDelay,
    });
    stats.techResets = techRes.resetCount || 0;
    stats.techUpgrades = techRes.researchCount || 0;
    if (!techRes.success) {
      errors.push(techRes.message);
    }
  }

  // Phase 7: Weapon / Toy (use authoritative role.lordWeaponId; NEVER send { lordWeaponId } which resets to 0!)
  if (lineup?.weaponId !== undefined && lineup?.weaponId !== null) {
    const currentWeaponId = resolveLiveWeaponId(role, teamData);
    const targetWeaponId = Number(lineup.weaponId);
    if (currentWeaponId === null || currentWeaponId !== targetWeaponId) {
      try {
        let resp;
        try {
          resp = await sendSafe(
            send,
            "lordweapon_changedefaultweapon",
            { weaponId: targetWeaponId },
            delayFn,
          );
        } catch (firstErr) {
          const is200020 =
            String(firstErr?.code ?? "") === "200020" ||
            /200020/.test(firstErr?.message || "");
          if (is200020) {
            await delayFn(250);
            resp = await sendSafe(
              send,
              "lordweapon_changedefaultweapon",
              { weaponId: targetWeaponId },
              delayFn,
            );
          } else {
            throw firstErr;
          }
        }
        const newWeaponId = resp?.role?.lordWeaponId;
        if (
          newWeaponId !== undefined &&
          newWeaponId !== null &&
          Number(newWeaponId) !== targetWeaponId
        ) {
          throw new Error(
            `服务器返回的玩具ID为 ${newWeaponId}，与目标 ${targetWeaponId} 不一致`,
          );
        }
        if (commandDelay > 0) await delayFn(commandDelay);
        stats.weaponChanged = true;
      } catch (err) {
        errors.push(
          `切换玩具失败 [from=${currentWeaponId ?? "-"},to=${targetWeaponId}]: ${err?.message || err}`,
        );
      }
    }
  }

  return {
    success: errors.length === 0,
    activeTeamId,
    errors,
    warnings,
    stats,
    elapsedMs: Date.now() - startTime,
  };
}
