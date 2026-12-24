import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { calibrateServerTime, getDateZeroTime } from "../src/utils/apexRules.js";

test("Apex date zero is Beijing midnight regardless of host timezone", () => {
  assert.equal(getDateZeroTime("2026/11/02"), Date.parse("2026-11-01T16:00:00.000Z"));
  assert.equal(getDateZeroTime("2026/01/01"), Date.parse("2025-12-31T16:00:00.000Z"));
  assert.ok(Number.isNaN(getDateZeroTime("2026-11-02")));
  assert.ok(Number.isNaN(getDateZeroTime("")));
});

test("calibrateServerTime aligns server day while preserving Beijing time of day", () => {
  // 本地瞬间为北京时间 2026-11-02 00:30，服务端日切日期为 11-01，回拨 1 天且保留 00:30
  assert.equal(
    calibrateServerTime(Date.parse("2026-11-01T16:30:00.000Z"), "261101"),
    Date.parse("2026-10-31T16:30:00.000Z"),
  );
  assert.equal(calibrateServerTime(1700000000000, "26/11/1"), 1700000000000);
  assert.equal(calibrateServerTime(1700000000000, ""), 1700000000000);
});

test("Apex schedule rules and voting behave identically across process TZ values", () => {
  const rulesUrl = new URL("../src/utils/apexRules.js", import.meta.url).href;
  const voteUrl = new URL("../src/utils/batch/apexEventTasks.js", import.meta.url).href;
  const childScript = `
    const { getDateZeroTime, calibrateServerTime, checkSupportInTime, getRoundSchedules } = await import(${JSON.stringify(rulesUrl)});
    const { voteInApexEvent } = await import(${JSON.stringify(voteUrl)});
    const now = Date.parse("2026-11-01T16:00:00Z");
    const info = { voteItemCnt: 12, voteMap: {} };
    let writes = 0;
    const inputs = {
      now,
      stopped: () => false,
      rateLimit: (_action, task) => task(0),
      async send(cmd, params) {
        if (cmd === "apex_getroleinfo") return { apexRoleInfo: structuredClone(info) };
        if (cmd === "apex_getvotelist") return { apexVoteList: [{ teamId: "leader", name: "榜首" }] };
        if (cmd !== "apex_vote") throw new Error("unexpected cmd: " + cmd);
        writes++;
        info.voteMap[params.round] = { [params.teamId]: { cnt: params.voteCnt } };
        return { apexRoleInfo: info };
      },
    };
    const firstVote = (await voteInApexEvent(inputs)).status;
    const secondVote = (await voteInApexEvent(inputs)).status;
    // 跨周日/周一零点边界探测 checkSupportInTime，覆盖内部 thisWeekStart 周窗口计算
    const probeRound = getRoundSchedules(6, 1).length ? 6 : 1;
    const probeList = getRoundSchedules(probeRound, 1);
    const weekProbe = [0, 1, 6, 7, 8].map((dayOffset) =>
      checkSupportInTime(probeRound, 1, now + dayOffset * 86400000),
    );
    console.log(JSON.stringify({
      zeroNov2: getDateZeroTime("2026/11/02"),
      calibrated: calibrateServerTime(Date.parse("2026-11-01T16:30:00Z"), "261101"),
      firstVote,
      secondVote,
      writes,
      weekProbe,
      probeCount: probeList.length,
    }));
  `;

  const results = ["UTC", "America/New_York", "Asia/Shanghai", "Pacific/Kiritimati"].map((tz) => {
    const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", childScript], {
      env: { ...process.env, TZ: tz },
      encoding: "utf8",
      timeout: 30000,
    });
    return JSON.parse(stdout.trim());
  });

  const { probeCount, ...comparable } = results[0];
  const expected = {
    zeroNov2: Date.parse("2026-11-01T16:00:00.000Z"),
    calibrated: Date.parse("2026-10-31T16:30:00.000Z"),
    firstVote: "ok",
    secondVote: "skip",
    writes: 1,
  };
  for (const result of results) {
    assert.equal(result.probeCount, probeCount);
    assert.deepEqual(
      Object.fromEntries(Object.entries(result).filter(([key]) => key !== "probeCount")),
      { ...expected, weekProbe: comparable.weekProbe },
    );
  }
});
