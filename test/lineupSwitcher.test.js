import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyHeroLevelPlan,
  applyLineupPlan,
  buildLineupSnapshot,
  computeEquipmentSignature,
  getTeamHeroesList,
  hasMissingAttachmentData,
  planLegionResearchSync,
  syncLegionResearchData,
} from "../src/utils/lineupSwitcher.js";
import {
  LEGION_TECH_MAX_LEVEL,
  LEGION_TECH_RESET_TYPE_MAP,
} from "../src/utils/HeroList.js";

function createMockGameServer(initial = {}) {
  const {
    onSend,
    exchangeAlsoSwapsArtifact,
    exchangeOmitsRespHeroes,
    ...data
  } = initial;
  const state = structuredClone({
    useTeamId: 1,
    weaponId: 8,
    heroes: {},
    teams: {
      1: { weapon: { weaponId: 8 }, teamInfo: {} },
      2: { weapon: { weaponId: 2 }, teamInfo: {} },
    },
    artifactBooks: {},
    pearlMap: {},
    legionResearch: {},
    ...data,
  });

  const calls = [];
  const counts = {};

  const syncTeamInfoFromHeroes = () => {
    const team = state.teams[state.useTeamId];
    if (!team) return;
    for (const entry of Object.values(team.teamInfo)) {
      const h = state.heroes[String(entry.heroId)];
      if (h) {
        entry.level = h.level;
        entry.pearlId = h.pearlId || 0;
      }
    }
  };

  const send = async (cmd, params = {}) => {
    calls.push({ cmd, params: structuredClone(params) });
    counts[cmd] = (counts[cmd] || 0) + 1;

    if (onSend) {
      const override = await onSend(cmd, params, state, calls);
      if (override !== undefined) return override;
    }

    if (cmd === "presetteam_getinfo") {
      syncTeamInfoFromHeroes();
      return {
        presetTeamInfo: {
          useTeamId: state.useTeamId,
          presetTeamInfo: structuredClone(state.teams),
        },
      };
    }
    if (cmd === "presetteam_saveteam") {
      state.useTeamId = Number(params.teamId);
      return {};
    }
    if (cmd === "role_getroleinfo") {
      return {
        role: {
          heroes: structuredClone(state.heroes),
          artifactBooks: structuredClone(state.artifactBooks),
          pearlMap: structuredClone(state.pearlMap),
          legionResearch: structuredClone(state.legionResearch),
          lordWeaponId: state.weaponId,
        },
      };
    }
    if (cmd === "hero_exchange") {
      const a = state.heroes[String(params.heroId)];
      const b = state.heroes[String(params.targetHeroId)];
      assert.ok(a && b, `hero_exchange missing hero: ${params.heroId}, ${params.targetHeroId}`);
      const teamInfo = state.teams[state.useTeamId].teamInfo;
      const inTeam = Object.values(teamInfo).some(
        (e) => Number(e.heroId) === Number(params.heroId) || Number(e.heroId) === Number(params.targetHeroId),
      );
      assert.ok(inTeam, "hero_exchange requires at least one hero in battle team");
      for (const field of ["attachmentUid", "level", "order"]) {
        const tmp = a[field];
        a[field] = b[field];
        b[field] = tmp;
      }
      if (exchangeAlsoSwapsArtifact) {
        const tmpArt = a.artifactId;
        const tmpPearl = a.pearlId;
        a.artifactId = b.artifactId;
        a.pearlId = b.pearlId;
        b.artifactId = tmpArt;
        b.pearlId = tmpPearl;
      }
      if (exchangeOmitsRespHeroes) return {};
      return {
        role: {
          heroes: {
            [String(params.heroId)]: structuredClone(a),
            [String(params.targetHeroId)]: structuredClone(b),
          },
        },
      };
    }
    if (cmd === "hero_gobackbattle") {
      assert.ok(params.slot >= 0 && params.slot <= 4, `invalid goback slot: ${params.slot}`);
      const teamInfo = state.teams[state.useTeamId].teamInfo;
      const occupiedCount = Object.keys(teamInfo).length;
      if (occupiedCount <= 1 && teamInfo[String(params.slot)]) {
        return { code: 200020, hint: "出了点小问题，请尝试重启游戏解决～" };
      }
      delete teamInfo[String(params.slot)];
      return {};
    }
    if (cmd === "hero_gointobattle") {
      assert.ok(params.slot >= 0 && params.slot <= 4, `invalid gointo slot: ${params.slot}`);
      const teamInfo = state.teams[state.useTeamId].teamInfo;
      assert.equal(teamInfo[String(params.slot)], undefined, `slot ${params.slot} already occupied`);
      const h = state.heroes[String(params.heroId)];
      teamInfo[String(params.slot)] = {
        heroId: Number(params.heroId),
        battleTeamSlot: Number(params.slot),
        level: h?.level || 1,
        pearlId: h?.pearlId || 0,
      };
      return {};
    }
    if (cmd === "hero_rebirth") {
      const h = state.heroes[String(params.heroId)];
      h.level = 1;
      h.order = 0;
      return { role: { heroes: { [params.heroId]: structuredClone(h) } } };
    }
    if (cmd === "hero_heroupgradelevel") {
      const h = state.heroes[String(params.heroId)];
      h.level += Number(params.upgradeNum);
      return {};
    }
    if (cmd === "hero_heroupgradeorder") {
      const h = state.heroes[String(params.heroId)];
      h.order = (h.order || 0) + 1;
      return { role: { heroes: { [params.heroId]: structuredClone(h) } } };
    }
    if (cmd === "artifact_unload") {
      const h = state.heroes[String(params.heroId)];
      if (h) {
        // Real game server preserves pearlMap[pid].artifactId binding on artifact_unload
        h.artifactId = -1;
        h.pearlId = 0;
      }
      return {};
    }
    if (cmd === "artifact_load") {
      const h = state.heroes[String(params.heroId)];
      for (const [hid, other] of Object.entries(state.heroes)) {
        if (Number(hid) !== Number(params.heroId)) {
          assert.notEqual(other.artifactId, params.itemId, `artifact ${params.itemId} still on hero ${hid}`);
          if (params.pearlId) {
            assert.notEqual(other.pearlId, params.pearlId, `pearl ${params.pearlId} still on hero ${hid}`);
          }
        }
      }
      h.artifactId = params.itemId;
      h.pearlId = params.pearlId || 0;
      if (params.pearlId) {
        state.pearlMap[params.pearlId] = {
          ...(state.pearlMap[params.pearlId] || {}),
          artifactId: params.itemId,
        };
      }
      return {};
    }
    if (cmd === "pearl_exchangeskill") {
      const p1 = state.pearlMap[params.pearlId1];
      const p2 = state.pearlMap[params.pearlId2];
      assert.ok(p1 && p2, `missing pearl for exchange: ${params.pearlId1}, ${params.pearlId2}`);
      const tmp = p1.skillId;
      p1.skillId = p2.skillId;
      p2.skillId = tmp;
      return {};
    }
    if (cmd === "pearl_replaceskill") {
      const p = state.pearlMap[params.pearlId] || {};
      p.skillId = params.skillId;
      state.pearlMap[params.pearlId] = p;
      return {};
    }
    if (cmd === "pearl_unloadskill") {
      const p = state.pearlMap[params.pearlId];
      if (p) p.skillId = null;
      return {};
    }
    if (cmd === "legion_resetresearch") {
      const ids = LEGION_TECH_RESET_TYPE_MAP[params.type];
      assert.ok(ids, `invalid reset type ${params.type}`);
      for (const id of ids) {
        state.legionResearch[id] = 0;
      }
      return {};
    }
    if (cmd === "legion_research") {
      const max = LEGION_TECH_MAX_LEVEL[params.researchId];
      if (params.isMax) {
        state.legionResearch[params.researchId] = max;
      } else {
        state.legionResearch[params.researchId] =
          (state.legionResearch[params.researchId] || 0) + 1;
      }
      return {};
    }
    if (cmd === "lordweapon_changedefaultweapon") {
      state.weaponId = params.weaponId;
      state.teams[state.useTeamId].weapon = { weaponId: params.weaponId };
      return {};
    }
    throw new Error(`Unexpected command: ${cmd}`);
  };

  return { state, calls, counts, send };
}

function makeTechPresetTenHall() {
  const r = {};
  for (let id = 101; id <= 108; id++) r[id] = LEGION_TECH_MAX_LEVEL[id];
  for (let id = 201; id <= 208; id++) r[id] = id === 206 ? 10 : LEGION_TECH_MAX_LEVEL[id];
  for (let id = 301; id <= 308; id++) r[id] = LEGION_TECH_MAX_LEVEL[id];
  r[309] = 19;
  r[310] = 17;
  for (let id = 401; id <= 408; id++) r[id] = LEGION_TECH_MAX_LEVEL[id];
  r[501] = 60;
  r[502] = 2;
  for (let id = 601; id <= 608; id++) r[id] = LEGION_TECH_MAX_LEVEL[id];
  return r;
}

function makeTechPresetPvP() {
  const r = {};
  for (let id = 101; id <= 114; id++) r[id] = LEGION_TECH_MAX_LEVEL[id];
  for (let id = 201; id <= 213; id++) r[id] = LEGION_TECH_MAX_LEVEL[id];
  r[214] = 13;
  for (let id = 301; id <= 308; id++) r[id] = LEGION_TECH_MAX_LEVEL[id];
  r[309] = 19;
  r[310] = 17;
  for (let id = 401; id <= 408; id++) r[id] = LEGION_TECH_MAX_LEVEL[id];
  r[501] = 60;
  r[502] = 2;
  return r;
}

test("buildLineupSnapshot captures attachmentUid from role.heroes even when teamInfo omits it", () => {
  const role = {
    heroes: {
      110: { heroId: 110, level: 6000, attachmentUid: "att-110", artifactId: 5001, power: 100 },
      120: { heroId: 120, level: 6000, attachmentUid: "att-120", artifactId: 5002, power: 200 },
    },
    artifactBooks: {
      1121: { artifactId: 5001 },
      1113: { artifactId: 5002 },
    },
    pearlMap: {
      8: { skillId: 1033011, slotMap: {} },
      3: { skillId: 1033009, slotMap: {} },
    },
    legionResearch: { 101: 60 },
  };
  const teamData = {
    weapon: { weaponId: 8 },
    teamInfo: {
      0: { heroId: 110, battleTeamSlot: 0, pearlId: 8 }, // no attachmentUid!
      1: { heroId: 120, battleTeamSlot: 1, pearlId: 3 },
    },
  };

  const list = getTeamHeroesList(teamData.teamInfo, role.heroes);
  assert.equal(list[0].attachmentUid, "att-110");
  assert.equal(list[1].attachmentUid, "att-120");

  const snap = buildLineupSnapshot({ name: "10殿", teamId: 1, role, teamData });
  assert.equal(hasMissingAttachmentData(snap), false);
  assert.equal(snap.heroes[0].attachmentUid, "att-110");
  assert.equal(snap.heroes[0].fishId, 1121);
  assert.equal(snap.heroes[0].pearlId, 8);
  assert.equal(snap.heroes[0].skillId, 1033011);
  assert.equal(snap.weaponId, 8);
});

test("legacy lineup with all null attachmentUid warns explicitly instead of silently skipping", async () => {
  const srv = createMockGameServer({
    heroes: {
      110: { heroId: 110, level: 6000, attachmentUid: "att-1", artifactId: 9001, pearlId: 8 },
      116: { heroId: 116, level: 6000, attachmentUid: "att-2", artifactId: 9002, pearlId: 1 },
    },
    teams: {
      1: {
        weapon: { weaponId: 8 },
        teamInfo: { 0: { heroId: 110, battleTeamSlot: 0, pearlId: 8 } },
      },
    },
    artifactBooks: { 1121: { artifactId: 9001 }, 1110: { artifactId: 9002 } },
    pearlMap: { 8: { skillId: 1033011, artifactId: 9001 }, 1: { skillId: 1033014, artifactId: 9002 } },
  });
  const legacyLineup = {
    name: "PvP",
    teamId: 1,
    weaponId: 3,
    heroes: [{ position: 0, heroId: 116, level: 6000, attachmentUid: null, fishId: 1110, pearlId: 1, skillId: 1033014 }],
  };
  assert.equal(hasMissingAttachmentData(legacyLineup), true);
  const res = await applyLineupPlan({ send: srv.send, lineup: legacyLineup, commandDelay: 0 });
  assert.equal(res.success, true);
  assert.equal(res.warnings.length, 1);
  assert.match(res.warnings[0], /洗练/);
  assert.equal(srv.counts.hero_exchange || 0, 0);
  // Only initial reads (no exchange happened)
  assert.equal(srv.counts.presetteam_getinfo, 1);
  assert.equal(srv.counts.role_getroleinfo, 1);
});

test("minimal-reset club tech planner skips 1xx/2xx resets when upgrading 10殿 -> PvP, resets cleanly on PvP -> 10殿", () => {
  const tenHall = makeTechPresetTenHall();
  const pvp = makeTechPresetPvP();

  const toPvP = planLegionResearchSync(tenHall, pvp);
  // Only 6xx decreases (reset type 2)! 1xx and 2xx are strict upgrades.
  assert.deepEqual(toPvP.resetTypes, [2]);
  // Upgrades: 109-114 (6 isMax), 206 (1 isMax), 209-213 (5 isMax), 214 (13 single calls)
  assert.equal(toPvP.upgrades.filter((u) => u.isMax).length, 12);
  const u214 = toPvP.upgrades.find((u) => u.researchId === 214);
  assert.deepEqual({ isMax: u214.isMax, count: u214.count }, { isMax: false, count: 13 });
  assert.equal(toPvP.totalSteps, 1 + 12 + 13);

  const backToTen = planLegionResearchSync(pvp, tenHall);
  // 1xx (reset type 1) and 2xx (reset type 4) decrease and must reset; 6xx just upgrades!
  assert.deepEqual(backToTen.resetTypes, [1, 4]);
  assert.equal(backToTen.upgrades.find((u) => u.researchId === 206).count, 10);
});

test("full 10殿 -> PvP -> 推关 -> 10殿 switches preserve exact refinements, positions, fish, duplicate pearl skills, tech, weapon and minimize roundtrips", async () => {
  const tenHallTech = makeTechPresetTenHall();
  const pvpTech = makeTechPresetPvP();
  const srv = createMockGameServer({
    useTeamId: 1,
    weaponId: 8,
    exchangeAlsoSwapsArtifact: true,
    exchangeOmitsRespHeroes: true, // exercises local cyclic map update without resp.role.heroes!
    heroes: {
      110: { heroId: 110, level: 6000, order: 19, attachmentUid: "att-A", artifactId: 901, pearlId: 8 },
      120: { heroId: 120, level: 6000, order: 19, attachmentUid: "att-B", artifactId: 902, pearlId: 3 },
      113: { heroId: 113, level: 6000, order: 19, attachmentUid: "att-C", artifactId: 903, pearlId: 4 },
      106: { heroId: 106, level: 6000, order: 19, attachmentUid: "att-D", artifactId: 904, pearlId: 7 },
      104: { heroId: 104, level: 6000, order: 19, attachmentUid: "att-E", artifactId: 905, pearlId: 5 },
      116: { heroId: 116, level: 1, order: 0, attachmentUid: null, artifactId: null, pearlId: 0 },
      112: { heroId: 112, level: 1, order: 0, attachmentUid: null, artifactId: null, pearlId: 0 },
      102: { heroId: 102, level: 1, order: 0, attachmentUid: null, artifactId: null, pearlId: 0 },
      107: { heroId: 107, level: 1, order: 0, attachmentUid: null, artifactId: null, pearlId: 0 },
    },
    teams: {
      1: {
        weapon: { weaponId: 8 },
        teamInfo: {
          0: { heroId: 110, battleTeamSlot: 0, level: 6000, pearlId: 8 },
          1: { heroId: 120, battleTeamSlot: 1, level: 6000, pearlId: 3 },
          2: { heroId: 113, battleTeamSlot: 2, level: 6000, pearlId: 4 },
          3: { heroId: 106, battleTeamSlot: 3, level: 6000, pearlId: 7 },
          4: { heroId: 104, battleTeamSlot: 4, level: 6000, pearlId: 5 },
        },
      },
    },
    artifactBooks: {
      1121: { artifactId: 901 },
      1113: { artifactId: 902 },
      1115: { artifactId: 903 },
      1106: { artifactId: 904 },
      1206: { artifactId: 905 },
      1110: { artifactId: 906 },
      1209: { artifactId: 907 },
      1119: { artifactId: 908 },
    },
    pearlMap: {
      1: { skillId: 1033007, artifactId: 906 }, // intentionally scrambled skills, 1-to-1 fish bindings!
      2: { skillId: 1033014, artifactId: 907 },
      3: { skillId: 1033009, artifactId: 902 },
      4: { skillId: 1033010, artifactId: 903 },
      5: { skillId: 1033012, artifactId: 905 },
      6: { skillId: 1033014, artifactId: 908 },
      7: { skillId: null, artifactId: 904 },
      8: { skillId: 1033011, artifactId: 901 },
      9: { skillId: 1033007, artifactId: -1 },
    },
    legionResearch: tenHallTech,
  });

  const tenHallLineup = {
    name: "10殿",
    teamId: 1,
    weaponId: 8,
    legionResearch: tenHallTech,
    heroes: [
      { position: 0, heroId: 110, level: 6000, attachmentUid: "att-A", fishId: 1121, pearlId: 8, skillId: 1033011 },
      { position: 1, heroId: 120, level: 6000, attachmentUid: "att-B", fishId: 1113, pearlId: 3, skillId: 1033009 },
      { position: 2, heroId: 113, level: 6000, attachmentUid: "att-C", fishId: 1115, pearlId: 4, skillId: 1033010 },
      { position: 3, heroId: 106, level: 6000, attachmentUid: "att-D", fishId: 1106, pearlId: 7, skillId: null },
      { position: 4, heroId: 104, level: 6000, attachmentUid: "att-E", fishId: 1206, pearlId: 5, skillId: 1033012 },
    ],
  };
  const pvpLineup = {
    name: "PvP",
    teamId: 1,
    weaponId: 3,
    legionResearch: pvpTech,
    heroes: [
      { position: 0, heroId: 116, level: 6000, attachmentUid: "att-A", fishId: 1110, pearlId: 1, skillId: 1033014 },
      { position: 1, heroId: 112, level: 6000, attachmentUid: "att-B", fishId: 1209, pearlId: 2, skillId: 1033014 },
      { position: 2, heroId: 102, level: 6000, attachmentUid: "att-C", fishId: 1115, pearlId: 4, skillId: 1033010 },
      { position: 3, heroId: 107, level: 6000, attachmentUid: "att-E", fishId: 1119, pearlId: 6, skillId: 1033007 },
      { position: 4, heroId: 106, level: 6000, attachmentUid: "att-D", fishId: 1106, pearlId: 7, skillId: 1033007 },
    ],
  };
  const pushLineup = {
    name: "推关",
    teamId: 1,
    weaponId: 2,
    legionResearch: tenHallTech,
    heroes: [
      { position: 0, heroId: 110, level: 6000, attachmentUid: "att-B", fishId: 1110, pearlId: 1, skillId: 1033014 },
      { position: 1, heroId: 120, level: 6000, attachmentUid: "att-C", fishId: 1119, pearlId: 6, skillId: 1033007 },
      { position: 2, heroId: 113, level: 6000, attachmentUid: "att-A", fishId: 1115, pearlId: 4, skillId: 1033010 },
      { position: 3, heroId: 106, level: 6000, attachmentUid: "att-E", fishId: 1113, pearlId: 3, skillId: 1033009 },
      { position: 4, heroId: 104, level: 6000, attachmentUid: "att-D", fishId: 1121, pearlId: 8, skillId: 1033011 },
    ],
  };

  const assertMatches = (lineup) => {
    const teamInfo = srv.state.teams[srv.state.useTeamId].teamInfo;
    assert.equal(srv.state.weaponId, lineup.weaponId);
    for (const h of lineup.heroes) {
      assert.equal(teamInfo[String(h.position)]?.heroId, h.heroId, `${lineup.name} slot ${h.position}`);
      const live = srv.state.heroes[String(h.heroId)];
      assert.equal(live.attachmentUid, h.attachmentUid, `${lineup.name} hero ${h.heroId} att`);
      assert.equal(live.artifactId, srv.state.artifactBooks[h.fishId].artifactId, `${lineup.name} hero ${h.heroId} fish`);
      assert.equal(live.pearlId, h.pearlId, `${lineup.name} hero ${h.heroId} pearl`);
      assert.equal(srv.state.pearlMap[h.pearlId].skillId || null, h.skillId || null, `${lineup.name} pearl ${h.pearlId} skill`);
    }
    for (const [k, v] of Object.entries(lineup.legionResearch)) {
      assert.equal(srv.state.legionResearch[k], v, `${lineup.name} tech ${k}`);
    }
  };

  // 10殿 -> PvP
  const r1 = await applyLineupPlan({ send: srv.send, lineup: pvpLineup, commandDelay: 0 });
  assert.equal(r1.success, true, r1.errors.join("; "));
  assert.deepEqual(r1.warnings, []);
  assertMatches(pvpLineup);
  // Only 2 presetteam_getinfo + 2 role_getroleinfo = 4 reads total (down from ~18!)
  assert.equal(srv.counts.presetteam_getinfo, 2);
  assert.equal(srv.counts.role_getroleinfo, 2);
  assert.equal(srv.counts.legion_resetresearch, 1);

  // PvP -> 推关 (cyclic att rotation!)
  const r2 = await applyLineupPlan({ send: srv.send, lineup: pushLineup, commandDelay: 0 });
  assert.equal(r2.success, true, r2.errors.join("; "));
  assertMatches(pushLineup);

  // 推关 -> 10殿 (cyclic 3-way rotation + duplicate skills back to null)
  const r3 = await applyLineupPlan({ send: srv.send, lineup: tenHallLineup, commandDelay: 0 });
  assert.equal(r3.success, true, r3.errors.join("; "));
  assertMatches(tenHallLineup);
  assert.equal(srv.state.pearlMap[7].skillId, null);
});

test("off-team holder exchange on full 5-hero team frees a valid slot 0..4 without collision", async () => {
  const srv = createMockGameServer({
    heroes: {
      1: { heroId: 1, level: 6000, attachmentUid: "a1" },
      2: { heroId: 2, level: 6000, attachmentUid: "a2" },
      3: { heroId: 3, level: 6000, attachmentUid: "a3" },
      4: { heroId: 4, level: 6000, attachmentUid: "a4" },
      5: { heroId: 5, level: 6000, attachmentUid: "a5" },
      6: { heroId: 6, level: 1, attachmentUid: "a6" }, // benched holder
      7: { heroId: 7, level: 1, attachmentUid: null }, // benched target
    },
    teams: {
      1: {
        weapon: { weaponId: 1 },
        teamInfo: {
          0: { heroId: 1, battleTeamSlot: 0 },
          1: { heroId: 2, battleTeamSlot: 1 },
          2: { heroId: 3, battleTeamSlot: 2 },
          3: { heroId: 4, battleTeamSlot: 3 },
          4: { heroId: 5, battleTeamSlot: 4 },
        },
      },
    },
  });

  const lineup = {
    name: "Swap",
    teamId: 1,
    weaponId: 1,
    heroes: [
      { position: 0, heroId: 7, attachmentUid: "a6" },
      { position: 1, heroId: 2, attachmentUid: "a2" },
      { position: 2, heroId: 3, attachmentUid: "a3" },
      { position: 3, heroId: 4, attachmentUid: "a4" },
      { position: 4, heroId: 5, attachmentUid: "a5" },
    ],
  };

  const res = await applyLineupPlan({ send: srv.send, lineup, commandDelay: 0 });
  assert.equal(res.success, true, res.errors.join("; "));
  assert.equal(srv.state.heroes["7"].attachmentUid, "a6");
  assert.equal(srv.state.teams[1].teamInfo["0"].heroId, 7);
});

test("transient 200400 rate limit is retried and hard errors are reported instead of swallowed", async () => {
  let techAttempts = 0;
  const srv = createMockGameServer({
    legionResearch: { 101: 0 },
    async onSend(cmd) {
      if (cmd === "legion_research" && techAttempts === 0) {
        techAttempts++;
        return { code: 200400, hint: "操作太快" };
      }
      if (cmd === "lordweapon_changedefaultweapon") {
        return { code: 500001, hint: "武器未解锁" };
      }
    },
  });

  const techRes = await syncLegionResearchData({
    send: srv.send,
    currentResearch: { 101: 0 },
    targetResearch: { 101: 60 },
    delayFn: async () => {},
    commandDelay: 0,
  });
  assert.equal(techRes.success, true);
  assert.equal(srv.state.legionResearch[101], 60);

  const planRes = await applyLineupPlan({
    send: srv.send,
    lineup: { name: "Err", teamId: 1, weaponId: 99, heroes: [] },
    delayFn: async () => {},
    commandDelay: 0,
  });
  assert.equal(planRes.success, false);
  assert.match(planRes.errors[0], /武器未解锁/);
});

test("applyHeroLevelPlan upgrades across order thresholds and supports rebirth downgrade", async () => {
  const srv = createMockGameServer({
    heroes: { 101: { heroId: 101, level: 250, order: 2 } },
  });
  const res = await applyHeroLevelPlan({
    send: srv.send,
    heroId: 101,
    targetLevel: 120,
    currentLevel: 250,
    currentOrder: 2,
    slot: 0,
    commandDelay: 0,
  });
  assert.equal(res.success, true);
  assert.equal(srv.state.heroes["101"].level, 120);
  assert.equal(srv.state.heroes["101"].order, 1);
});

test("pearl null-target unload runs after non-null exchanges so needed skills are reused", async () => {
  const srv = createMockGameServer({
    heroes: {
      1: { heroId: 1, level: 6000, artifactId: 101, pearlId: 10 },
      2: { heroId: 2, level: 6000, artifactId: 102, pearlId: 20 },
    },
    teams: {
      1: {
        weapon: { weaponId: 1 },
        teamInfo: {
          0: { heroId: 1, battleTeamSlot: 0, pearlId: 10 },
          1: { heroId: 2, battleTeamSlot: 1, pearlId: 20 },
        },
      },
    },
    artifactBooks: { 1: { artifactId: 101 }, 2: { artifactId: 102 } },
    pearlMap: {
      10: { skillId: 999, artifactId: 101 },
      20: { skillId: null, artifactId: 102 },
    },
  });

  const res = await applyLineupPlan({
    send: srv.send,
    lineup: {
      name: "Reuse",
      teamId: 1,
      weaponId: 1,
      heroes: [
        { position: 0, heroId: 1, fishId: 1, pearlId: 10, skillId: null },
        { position: 1, heroId: 2, fishId: 2, pearlId: 20, skillId: 999 },
      ],
    },
    commandDelay: 0,
  });
  assert.equal(res.success, true);
  assert.equal(srv.state.pearlMap[10].skillId, null);
  assert.equal(srv.state.pearlMap[20].skillId, 999);
  assert.equal(srv.counts.pearl_unloadskill || 0, 0);
  assert.equal(srv.counts.pearl_exchangeskill, 1);
});

test("duplicate-slot position swap runs collision-free goback then gointo", async () => {
  const srv = createMockGameServer({
    heroes: {
      1: { heroId: 1, level: 6000, attachmentUid: "att-1" },
      2: { heroId: 2, level: 6000, attachmentUid: "att-2" },
    },
    teams: {
      1: {
        weapon: { weaponId: 1 },
        teamInfo: {
          0: { heroId: 1, battleTeamSlot: 0 },
          1: { heroId: 2, battleTeamSlot: 1 },
        },
      },
    },
  });

  const res = await applyLineupPlan({
    send: srv.send,
    lineup: {
      name: "Flip",
      teamId: 1,
      weaponId: 1,
      heroes: [
        { position: 0, heroId: 2 },
        { position: 1, heroId: 1 },
      ],
    },
    commandDelay: 0,
  });
  assert.equal(res.success, true);
  assert.equal(srv.state.teams[1].teamInfo["0"].heroId, 2);
  assert.equal(srv.state.teams[1].teamInfo["1"].heroId, 1);
});

test("equipmentSig fallback swaps refinements cyclically even when server omits attachmentUid", async () => {
  const equipA = { 1: { level: 6000, quenchAttackExt: 100, quenches: { 1: { attrId: 5, attrNum: 15, colorId: 5 } } } };
  const equipB = { 1: { level: 6000, quenchAttackExt: 80, quenches: { 1: { attrId: 10, attrNum: 12, colorId: 5 } } } };
  const equipC = { 1: { level: 6000, quenchAttackExt: 50, quenches: { 1: { attrId: 4, attrNum: 10, colorId: 4 } } } };

  const srv = createMockGameServer({
    exchangeOmitsRespHeroes: true,
    heroes: {
      110: { heroId: 110, level: 6000, order: 19, equipment: equipA },
      120: { heroId: 120, level: 6000, order: 19, equipment: equipB },
      113: { heroId: 113, level: 6000, order: 19, equipment: equipC },
      116: { heroId: 116, level: 1, order: 0, equipment: {} },
    },
    teams: {
      1: {
        weapon: { weaponId: 8 },
        teamInfo: {
          0: { heroId: 110, battleTeamSlot: 0 },
          1: { heroId: 120, battleTeamSlot: 1 },
          2: { heroId: 113, battleTeamSlot: 2 },
        },
      },
    },
    onSend(cmd, params, state) {
      if (cmd === "hero_exchange") {
        const a = state.heroes[String(params.heroId)];
        const b = state.heroes[String(params.targetHeroId)];
        const tmpEq = a.equipment;
        a.equipment = b.equipment;
        b.equipment = tmpEq;
        const tmpLv = a.level;
        a.level = b.level;
        b.level = tmpLv;
        return {};
      }
    },
  });

  // Save current 10殿 snapshot with zero attachmentUid on any hero!
  const tenHallSnap = buildLineupSnapshot({
    name: "十殿",
    teamId: 1,
    role: { heroes: srv.state.heroes },
    teamData: srv.state.teams[1],
  });
  assert.equal(hasMissingAttachmentData(tenHallSnap), false);
  assert.equal(tenHallSnap.heroes[0].attachmentUid, null);
  assert.equal(tenHallSnap.heroes[0].equipmentSig, computeEquipmentSignature(equipA));

  // Build PvP lineup wanting equipA on 116, equipB on 110, equipC on 120 (cyclic!)
  const pvpLineup = {
    name: "PvP",
    teamId: 1,
    weaponId: 8,
    heroes: [
      { position: 0, heroId: 116, equipmentSig: computeEquipmentSignature(equipA) },
      { position: 1, heroId: 110, equipmentSig: computeEquipmentSignature(equipB) },
      { position: 2, heroId: 120, equipmentSig: computeEquipmentSignature(equipC) },
    ],
  };

  const res = await applyLineupPlan({ send: srv.send, lineup: pvpLineup, commandDelay: 0 });
  assert.equal(res.success, true, res.errors.join("; "));
  assert.deepEqual(res.warnings, []);
  assert.equal(computeEquipmentSignature(srv.state.heroes["116"].equipment), computeEquipmentSignature(equipA));
  assert.equal(computeEquipmentSignature(srv.state.heroes["110"].equipment), computeEquipmentSignature(equipB));
  assert.equal(computeEquipmentSignature(srv.state.heroes["120"].equipment), computeEquipmentSignature(equipC));

  // Now switch back to tenHallSnap!
  const backRes = await applyLineupPlan({ send: srv.send, lineup: tenHallSnap, commandDelay: 0 });
  assert.equal(backRes.success, true, backRes.errors.join("; "));
  assert.deepEqual(backRes.warnings, []);
  assert.equal(computeEquipmentSignature(srv.state.heroes["110"].equipment), computeEquipmentSignature(equipA));
  assert.equal(computeEquipmentSignature(srv.state.heroes["120"].equipment), computeEquipmentSignature(equipB));
  assert.equal(computeEquipmentSignature(srv.state.heroes["113"].equipment), computeEquipmentSignature(equipC));
});

test("two-pass artifact unload enforces pearlMap 1-to-1 binding and corrects stale saved pearlIds", async () => {
  const srv = createMockGameServer({
    heroes: {
      110: { heroId: 110, level: 6000, artifactId: 906 }, // currently holds fish 1110 (pearl 1)
      116: { heroId: 116, level: 6000, artifactId: 901 }, // benched holder of fish 1121 (pearl 8)
      106: { heroId: 106, level: 6000, artifactId: 904, pearlId: 7 }, // holds fish 1106 (pearl 7)
      107: { heroId: 107, level: 6000, artifactId: -1 },
    },
    teams: {
      1: {
        weapon: { weaponId: 2 },
        teamInfo: {
          0: { heroId: 110, battleTeamSlot: 0 },
          1: { heroId: 106, battleTeamSlot: 1 },
        },
      },
    },
    artifactBooks: {
      1121: { artifactId: 901 },
      1106: { artifactId: 904 },
      1110: { artifactId: 906 },
    },
    pearlMap: {
      1: { skillId: 1033014, artifactId: 906 },
      7: { skillId: 1033007, artifactId: 904 },
      8: { skillId: 1033011, artifactId: 901 },
    },
    onSend(cmd, params, state) {
      if (cmd === "artifact_load") {
        const bound = Object.entries(state.pearlMap).find(
          ([, p]) => p.artifactId === params.itemId,
        );
        const expectedPearlId = bound ? Number(bound[0]) : 0;
        if (Number(params.pearlId || 0) !== expectedPearlId) {
          return { code: 200020, hint: "出了点小问题" };
        }
      }
    },
  });

  // Legacy saved lineup mistakenly recorded stale pearlId=1 on fish 1121 (bound to pearl 8) and pearlId=1's skill
  const res = await applyLineupPlan({
    send: srv.send,
    lineup: {
      name: "十殿",
      teamId: 1,
      weaponId: 2,
      heroes: [
        { position: 0, heroId: 110, fishId: 1121, pearlId: 1, skillId: 1033014 },
        { position: 1, heroId: 106, fishId: 1106, pearlId: 7, skillId: 1033007 },
      ],
    },
    commandDelay: 0,
  });

  assert.equal(res.success, true, res.errors.join("; "));
  assert.equal(srv.state.heroes["110"].artifactId, 901);
  assert.equal(srv.state.heroes["110"].pearlId, 8); // corrected to real bound pearl 8!
  assert.equal(srv.state.heroes["106"].artifactId, 904);
  assert.equal(srv.state.heroes["106"].pearlId, 7);
  assert.equal(srv.state.pearlMap[8].skillId, 1033011); // stale pearl 1 skill NOT wrongly swapped onto pearl 8!
  assert.ok(res.warnings.some((w) => /旧版鱼珠ID/.test(w)));

  // Snapshot builder also prefers pearlMap binding over stale teamInfo.pearlId!
  const snap = buildLineupSnapshot({
    name: "十殿-重存",
    teamId: 1,
    role: {
      heroes: {
        110: { heroId: 110, level: 6000, artifactId: 901, pearlId: 8 },
      },
      artifactBooks: { 1121: { artifactId: 901 } },
      pearlMap: {
        1: { skillId: 1033014, artifactId: 906 },
        8: { skillId: 1033011, artifactId: 901 },
      },
    },
    teamData: {
      teamInfo: { 0: { heroId: 110, battleTeamSlot: 0, pearlId: 1 } }, // stale teamInfo.pearlId=1!
    },
  });
  assert.equal(snap.heroes[0].pearlId, 8);
  assert.equal(snap.heroes[0].skillId, 1033011);
});

test("artifact_unload ignores 400150, skips bare artifactId=-1 heroes, and weapon never sends lordWeaponId", async () => {
  let weaponCalls = 0;
  const sentWeaponParams = [];
  const unloadedHeroes = [];
  const srv = createMockGameServer({
    weaponId: 2,
    heroes: {
      110: { heroId: 110, level: 6000, artifactId: 901, pearlId: 1 },
      104: { heroId: 104, level: 6000, artifactId: -1, pearlId: 0 }, // bare hero with truthy -1!
    },
    teams: {
      1: {
        weapon: { weaponId: 2 },
        teamInfo: {
          0: { heroId: 110, battleTeamSlot: 0, pearlId: 1 },
          1: { heroId: 104, battleTeamSlot: 1, pearlId: 0 },
        },
      },
    },
    artifactBooks: { 1121: { artifactId: 901 }, 1110: { artifactId: 902 } },
    pearlMap: { 1: { skillId: 1033014, artifactId: 901 } },
    onSend(cmd, params, state) {
      if (cmd === "artifact_unload") {
        unloadedHeroes.push(params.heroId);
        state.heroes[String(params.heroId)].artifactId = -1;
        state.heroes[String(params.heroId)].pearlId = 0;
        if (params.heroId === 110) {
          state.pearlMap[1].artifactId = -1;
          return { code: 400150, hint: "未装备" };
        }
      }
      if (cmd === "lordweapon_changedefaultweapon") {
        weaponCalls++;
        sentWeaponParams.push(structuredClone(params));
        if (weaponCalls === 1) {
          return { code: 200020, hint: "出了点小问题" };
        }
        assert.equal(params.lordWeaponId, undefined, "must never send lordWeaponId!");
        state.weaponId = params.weaponId;
        state.teams[1].weapon = { weaponId: params.weaponId };
        return { role: { lordWeaponId: params.weaponId } };
      }
    },
  });

  const res = await applyLineupPlan({
    send: srv.send,
    lineup: {
      name: "PvP",
      teamId: 1,
      weaponId: 3,
      heroes: [
        { position: 0, heroId: 110, fishId: 1110, pearlId: 1, skillId: 1033014 },
        { position: 1, heroId: 104, fishId: 1121, pearlId: 0, skillId: null },
      ],
    },
    delayFn: async () => {},
    commandDelay: 0,
  });

  assert.equal(res.success, true, res.errors.join("; "));
  assert.deepEqual(unloadedHeroes, [110]); // 104 had artifactId=-1 and must NOT be unloaded!
  assert.equal(srv.state.heroes["110"].artifactId, 902);
  assert.equal(srv.state.heroes["104"].artifactId, 901);
  assert.equal(srv.state.weaponId, 3);
  assert.deepEqual(sentWeaponParams, [{ weaponId: 3 }, { weaponId: 3 }]);
  assert.equal(res.stats.weaponChanged, true);
});

test("role.battleTeam and role.lordWeaponId override stale presetTeamInfo and skip same-slot saveteam", async () => {
  const srv = createMockGameServer({
    useTeamId: 1,
    weaponId: 3, // real active weapon is 3
    heroes: {
      116: { heroId: 116, level: 6000, battleTeamSlot: 0, attachmentUid: "att-116", artifactId: 11105, pearlId: 1 },
      112: { heroId: 112, level: 6000, battleTeamSlot: 1, attachmentUid: "att-112", artifactId: 12095, pearlId: 2 },
      110: { heroId: 110, level: 6000, battleTeamSlot: -1, artifactId: -1, pearlId: 0 },
      120: { heroId: 120, level: 6000, battleTeamSlot: -1, artifactId: -1, pearlId: 0 },
    },
    teams: {
      1: {
        weapon: { weaponId: 2 }, // STALE slot weapon!
        teamInfo: {
          0: { heroId: 110, battleTeamSlot: 0 }, // STALE preset team!
          1: { heroId: 120, battleTeamSlot: 1 },
        },
      },
    },
    artifactBooks: { 1110: { artifactId: 11105 }, 1209: { artifactId: 12095 } },
    pearlMap: {
      1: { skillId: 1033014, artifactId: 11105 },
      2: { skillId: 1033014, artifactId: 12095 },
    },
    onSend(cmd, params, state) {
      if (cmd === "role_getroleinfo") {
        return {
          role: {
            heroes: structuredClone(state.heroes),
            battleTeam: {
              0: { heroId: 116 },
              1: { heroId: 112 },
            },
            artifactBooks: structuredClone(state.artifactBooks),
            pearlMap: structuredClone(state.pearlMap),
            legionResearch: structuredClone(state.legionResearch),
            lordWeaponId: state.weaponId,
          },
        };
      }
      if (cmd === "presetteam_saveteam") {
        return { code: 200020, hint: "same slot fails on live server" };
      }
      if (cmd === "lordweapon_changedefaultweapon") {
        return { code: 200020, hint: "same weapon fails on live server" };
      }
    },
  });

  // Snapshot must pick up real battleTeam (116, 112) and real lordWeaponId (3), NOT stale preset (110, 120, weapon 2)
  const roleResp = await srv.send("role_getroleinfo", {});
  const presetResp = await srv.send("presetteam_getinfo", {});
  const snap = buildLineupSnapshot({
    name: "PvP",
    teamId: 1,
    role: roleResp.role,
    teamData: presetResp.presetTeamInfo.presetTeamInfo[1],
  });
  assert.equal(snap.weaponId, 3);
  assert.deepEqual(snap.heroes.map((h) => h.heroId), [116, 112]);

  // Applying the already-active lineup must be a clean 0-command no-op (no same-slot saveteam, no same-weapon switch!)
  const res = await applyLineupPlan({ send: srv.send, lineup: snap, commandDelay: 0 });
  assert.equal(res.success, true, res.errors.join("; "));
  assert.deepEqual(res.warnings, []);
  assert.equal(res.stats.slotMoves, 0);
  assert.equal(res.stats.weaponChanged, false);
  assert.equal(srv.counts.presetteam_saveteam || 0, 0);
  assert.equal(srv.counts.lordweapon_changedefaultweapon || 0, 0);
});

test("hero move never invokes presetteam_saveteam on the already-active slot", async () => {
  const srv = createMockGameServer({
    useTeamId: 1,
    heroes: {
      1: { heroId: 1, level: 6000, attachmentUid: "att-1" },
      2: { heroId: 2, level: 6000, attachmentUid: "att-2" },
    },
    teams: {
      1: {
        weapon: { weaponId: 1 },
        teamInfo: { 0: { heroId: 1, battleTeamSlot: 0 } },
      },
    },
    onSend(cmd) {
      if (cmd === "presetteam_saveteam") {
        return { code: 200020, hint: "same slot fails on live server" };
      }
    },
  });

  const res = await applyLineupPlan({
    send: srv.send,
    lineup: {
      name: "Move",
      teamId: 1,
      weaponId: 1,
      heroes: [{ position: 0, heroId: 2, attachmentUid: "att-2" }],
    },
    commandDelay: 0,
  });
  assert.equal(res.success, true, res.errors.join("; "));
  assert.deepEqual(res.warnings, []);
  assert.equal(srv.counts.presetteam_saveteam || 0, 0);
});

test("hero_exchange delta response omitting colorId does not break cyclic equipmentSig tracking", async () => {
  const equipA = { 1: { quenchAttackExt: 100, quenches: { 1: { attrId: 1, attrNum: 95, colorId: 6 } } } };
  const equipD = { 1: { quenchAttackExt: 200, quenches: { 1: { attrId: 5, attrNum: 50, colorId: 5 } } } };
  const equipE = { 1: { quenchAttackExt: 300, quenches: { 1: { attrId: 9, attrNum: 40, colorId: 4 } } } };
  const stripColorId = (eq) => {
    const copy = structuredClone(eq);
    for (const part of Object.values(copy)) {
      for (const q of Object.values(part.quenches || {})) {
        if (q) delete q.colorId;
      }
    }
    return copy;
  };

  const srv = createMockGameServer({
    heroes: {
      110: { heroId: 110, level: 6000, equipment: equipA },
      106: { heroId: 106, level: 6000, equipment: equipD },
      104: { heroId: 104, level: 6000, equipment: equipE },
    },
    teams: {
      1: {
        weapon: { weaponId: 2 },
        teamInfo: {
          0: { heroId: 110, battleTeamSlot: 0 },
          1: { heroId: 106, battleTeamSlot: 1 },
          2: { heroId: 104, battleTeamSlot: 2 },
        },
      },
    },
    onSend(cmd, params, state) {
      if (cmd === "hero_exchange") {
        const a = state.heroes[String(params.heroId)];
        const b = state.heroes[String(params.targetHeroId)];
        const tmp = a.equipment;
        a.equipment = b.equipment;
        b.equipment = tmp;
        // Simulate live server omitting colorId in hero_exchange delta response!
        return {
          role: {
            heroes: {
              [String(params.heroId)]: { equipment: stripColorId(a.equipment) },
              [String(params.targetHeroId)]: { equipment: stripColorId(b.equipment) },
            },
          },
        };
      }
    },
  });

  const res = await applyLineupPlan({
    send: srv.send,
    lineup: {
      name: "推关",
      teamId: 1,
      weaponId: 2,
      heroes: [
        { position: 0, heroId: 110, equipmentSig: computeEquipmentSignature(equipD) },
        { position: 1, heroId: 106, equipmentSig: computeEquipmentSignature(equipE) },
        { position: 2, heroId: 104, equipmentSig: computeEquipmentSignature(equipA) },
      ],
    },
    commandDelay: 0,
  });

  assert.equal(res.success, true, res.errors.join("; "));
  assert.deepEqual(res.warnings, []);
  assert.equal(computeEquipmentSignature(srv.state.heroes["110"].equipment), computeEquipmentSignature(equipD));
  assert.equal(computeEquipmentSignature(srv.state.heroes["106"].equipment), computeEquipmentSignature(equipE));
  assert.equal(computeEquipmentSignature(srv.state.heroes["104"].equipment), computeEquipmentSignature(equipA));
});



