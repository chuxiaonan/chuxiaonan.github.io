/**
 * 舍入规则（与页面「数字怎么来的」一致）：
 * 四舍五入，一半远离零。正数与平时说的四舍五入相同；-1.5 进到 -2，不是 Math.round 的 -1。
 * 平均顺位保留两位小数。一位率、二位率、三位率、四位率、连对率保留到整数百分比。
 * 平均素点、平均点差保留到整数点。点差 = 素点 - 25000，单局不舍入。
 *
 * 样本 A：30 局，顺位次数 6/13/7/4
 *   平均顺位 2.30，一位率 20%，二位率 43%，三位率 23%，四位率 13%，连对率 63%。
 * 样本 B：53 局，15/18/13/7
 *   平均顺位 2.23，一位率 28%，二位率 34%，三位率 25%，四位率 13%，连对率 62%。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { parseBackup, planImport, toCsv, toExportObject } from "../public/riichi/js/backup.js";
import { formatPercent, formatPlain, formatRankAverage, formatSigned, parseIntegerField } from "../public/riichi/js/format.js";
import { STARTING_SCORE, computeStats, pointDiff, roundDivHalfAway } from "../public/riichi/js/stats.js";
import {
  addCalendarMonths,
  describeFilter,
  filterGames,
  formatDatetimeLocal,
  fromDatetimeLocal,
  parsePlayedAt,
  shanghaiParts,
  twoMonthRange,
} from "../public/riichi/js/time.js";

let seq = 0;
function game(overrides = {}) {
  seq += 1;
  return {
    id: `g${seq}`,
    playedAt: "2026-06-01T12:00:00+08:00",
    rank: 1,
    rawScore: STARTING_SCORE,
    finalScore: null,
    note: "",
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)).toISOString(),
    updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)).toISOString(),
    ...overrides,
  };
}

function gamesFromCounts(counts, rawScore = STARTING_SCORE) {
  const games = [];
  counts.forEach((count, index) => {
    for (let n = 0; n < count; n += 1) games.push(game({ rank: index + 1, rawScore }));
  });
  return games;
}

test("点差是素点减去 25000", () => {
  assert.equal(STARTING_SCORE, 25000);
  assert.equal(pointDiff(35400), 10400);
  assert.equal(pointDiff(25000), 0);
  assert.equal(pointDiff(18000), -7000);
  assert.equal(pointDiff(0), -25000);
});

test("一半远离零，而不是向正无穷", () => {
  assert.equal(roundDivHalfAway(1, 8, 0), 0);
  assert.equal(roundDivHalfAway(100, 8, 0), 13);
  assert.equal(roundDivHalfAway(-3, 2, 0), -2);
  assert.equal(roundDivHalfAway(89, 40, 2), 2.23);
  assert.equal(roundDivHalfAway(69, 30, 2), 2.3);
});

test("30 局 6/13/7/4", () => {
  const stats = computeStats(gamesFromCounts([6, 13, 7, 4]));
  assert.equal(stats.count, 30);
  assert.equal(stats.averageRank, 2.3);
  assert.equal(formatRankAverage(stats.averageRank), "2.30");
  assert.equal(stats.firstRate, 20);
  assert.equal(stats.secondRate, 43);
  assert.equal(stats.thirdRate, 23);
  assert.equal(stats.fourthRate, 13);
  assert.equal(stats.rentoiRate, 63);
  assert.deepEqual(stats.rankCounts, { 1: 6, 2: 13, 3: 7, 4: 4 });
});

test("53 局 15/18/13/7", () => {
  const stats = computeStats(gamesFromCounts([15, 18, 13, 7]));
  assert.equal(stats.count, 53);
  assert.equal(stats.averageRank, 2.23);
  assert.equal(formatRankAverage(stats.averageRank), "2.23");
  assert.equal(stats.firstRate, 28);
  assert.equal(stats.secondRate, 34);
  assert.equal(stats.thirdRate, 25);
  assert.equal(stats.fourthRate, 13);
  assert.equal(stats.rentoiRate, 62);
});

test("没有对局时比率留空，不是 0%", () => {
  const stats = computeStats([]);
  assert.equal(stats.count, 0);
  assert.equal(stats.averageRank, null);
  assert.equal(stats.firstRate, null);
  assert.equal(stats.rentoiRate, null);
  assert.equal(stats.averagePointDiff, null);
  assert.equal(stats.averageRawScore, null);
  assert.equal(formatPercent(stats.firstRate), "—");
  assert.equal(formatPercent(0), "0%");
});

test("平均素点和平均点差按整数四舍五入，且彼此一致", () => {
  const stats = computeStats([
    game({ rawScore: 35400, rank: 1 }),
    game({ rawScore: 18000, rank: 4 }),
  ]);
  assert.equal(stats.averageRawScore, 26700);
  assert.equal(stats.averagePointDiff, 1700);
  assert.equal(stats.averagePointDiff, stats.averageRawScore - STARTING_SCORE);

  const half = computeStats([
    game({ rawScore: 25001, rank: 2 }),
    game({ rawScore: 25000, rank: 3 }),
  ]);
  assert.equal(half.averageRawScore, 25001);
  assert.equal(half.averagePointDiff, 1);
});

test("无效顺位不进入统计", () => {
  const stats = computeStats([
    game({ rank: 1, rawScore: 35000 }),
    game({ rank: 5, rawScore: 100 }),
  ]);
  assert.equal(stats.count, 1);
  assert.equal(stats.averageRank, 1);
  assert.equal(stats.averageRawScore, 35000);
});

test("北京时间不跟设备时区走", () => {
  const morning = shanghaiParts(new Date("2026-12-07T02:30:00Z"));
  assert.deepEqual(
    { year: morning.year, month: morning.month, day: morning.day, hour: morning.hour, minute: morning.minute },
    { year: 2026, month: 12, day: 7, hour: 10, minute: 30 },
  );
  assert.equal(formatDatetimeLocal(new Date("2026-12-06T16:00:00Z")), "2026-12-07T00:00");
  assert.equal(fromDatetimeLocal("2026-12-07T21:05"), "2026-12-07T21:05:00+08:00");
  assert.equal(fromDatetimeLocal("2026-02-31T10:00"), null);
  assert.equal(parsePlayedAt("2026/12/7 21:05"), "2026-12-07T21:05:00+08:00");
  assert.equal(parsePlayedAt("2026-12-07"), "2026-12-07T12:00:00+08:00");
  assert.equal(parsePlayedAt("2026-12-07T13:00:00Z"), "2026-12-07T21:00:00+08:00");
});

test("近两个月按日历月回溯，含首尾", () => {
  const today = { year: 2026, month: 12, day: 7 };
  const range = twoMonthRange(today);
  assert.equal(range.start, "2026-10-07T00:00:00+08:00");
  assert.equal(range.end, "2026-12-07T23:59:59+08:00");
  assert.deepEqual(addCalendarMonths(2026, 3, 31, -2), { year: 2026, month: 1, day: 31 });
  assert.deepEqual(addCalendarMonths(2026, 5, 31, -2), { year: 2026, month: 3, day: 31 });
  assert.deepEqual(addCalendarMonths(2026, 1, 31, -2), { year: 2025, month: 11, day: 30 });
  assert.deepEqual(addCalendarMonths(2024, 2, 29, -2), { year: 2023, month: 12, day: 29 });

  const games = [
    game({ id: "edge-in", playedAt: "2026-10-07T00:00:00+08:00" }),
    game({ id: "edge-out", playedAt: "2026-10-06T23:59:59+08:00" }),
    game({ id: "today", playedAt: "2026-12-07T23:30:00+08:00" }),
    game({ id: "tomorrow", playedAt: "2026-12-08T00:30:00+08:00" }),
  ];
  const matched = filterGames(games, { type: "twoMonths", today }).map((item) => item.id);
  assert.deepEqual(matched, ["today", "edge-in"]);
});

test("近 30 局按对局时间，不是按写入顺序", () => {
  const games = [];
  for (let n = 0; n < 31; n += 1) {
    games.push(
      game({
        id: `n${n}`,
        playedAt: `2026-01-${String((n % 28) + 1).padStart(2, "0")}T12:00:00+08:00`,
        createdAt: new Date(Date.UTC(2026, 2, 1, 0, 0, n)).toISOString(),
      }),
    );
  }
  const lateButOld = game({
    id: "old",
    playedAt: "2025-01-01T12:00:00+08:00",
    createdAt: "2026-12-01T00:00:00.000Z",
  });
  const matched = filterGames([...games, lateButOld], { type: "last30" });
  assert.equal(matched.length, 30);
  assert.equal(matched.some((item) => item.id === "old"), false);
  assert.equal(describeFilter({ type: "last30" }, 30, 32), "最近 30 局");
  assert.equal(describeFilter({ type: "last30" }, 4, 4), "一共 4 局");
});

test("自定义日期含首尾，颠倒则没有对局", () => {
  const games = [
    game({ id: "a", playedAt: "2026-11-01T00:00:00+08:00" }),
    game({ id: "b", playedAt: "2026-11-30T23:59:00+08:00" }),
    game({ id: "c", playedAt: "2026-12-01T00:00:00+08:00" }),
  ];
  const matched = filterGames(games, { type: "range", from: "2026-11-01", to: "2026-11-30" }).map((item) => item.id);
  assert.deepEqual(matched, ["b", "a"]);
  assert.equal(filterGames(games, { type: "range", from: "2026-12-02", to: "2026-11-01" }).length, 0);
  assert.equal(describeFilter({ type: "range", from: "2026-12-02", to: "2026-11-01" }, 0, 3), "开始日期晚于结束日期。");
});

test("JSON 与 CSV 往返，重复导入不会加倍", () => {
  const original = [
    game({
      id: "fixed",
      playedAt: "2026-12-07T21:05:00+08:00",
      rank: 2,
      rawScore: 35400,
      finalScore: -12000,
      note: '友人场, "周末"',
    }),
    game({ id: "second", rank: 4, rawScore: 18000, note: "" }),
  ];
  const exported = toExportObject(original, "2026-12-07T13:00:00.000Z");
  const parsed = parseBackup(JSON.stringify(exported), { now: "2026-12-08T00:00:00.000Z" });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.games.length, 2);
  const first = parsed.games.find((item) => item.id === "fixed");
  assert.equal(first.rank, 2);
  assert.equal(first.rawScore, 35400);
  assert.equal(first.finalScore, -12000);
  assert.equal(first.note, '友人场, "周末"');
  assert.equal(pointDiff(first.rawScore), 10400);

  const csv = parseBackup(toCsv(original), { now: "2026-12-08T00:00:00.000Z" });
  assert.equal(csv.ok, true);
  assert.equal(csv.games.find((item) => item.id === "fixed").note, '友人场, "周末"');

  const once = planImport([], parsed.games, "merge");
  const twice = planImport(once.games, parsed.games, "merge");
  assert.equal(once.added, 2);
  assert.equal(twice.added, 0);
  assert.equal(twice.skipped, 2);
  assert.equal(twice.games.length, 2);

  const sameHand = planImport(once.games, [{ ...parsed.games[0], id: "another-id" }], "merge");
  assert.equal(sameHand.added, 0);
  assert.equal(sameHand.skipped, 1);
});

test("替换会清掉本机记录；更高的文件版本读不了", () => {
  const existing = [game({ id: "local" })];
  const incoming = [game({ id: "file", rawScore: 30000 })];
  const replaced = planImport(existing, incoming, "replace");
  assert.equal(replaced.removed, 1);
  assert.equal(replaced.games.length, 1);
  assert.equal(replaced.games[0].id, "file");

  const future = parseBackup(JSON.stringify({ schemaVersion: 2, games: [] }));
  assert.equal(future.ok, false);

  const broken = parseBackup("id,时间,顺位,素点\n,2026-12-07T21:05:00+08:00,9,100\n");
  assert.equal(broken.ok, false);
});

test("数字输入接受千分位、全角和正负号", () => {
  assert.deepEqual(parseIntegerField("35,400"), { ok: true, value: 35400, empty: false });
  assert.deepEqual(parseIntegerField("３５４００"), { ok: true, value: 35400, empty: false });
  assert.deepEqual(parseIntegerField("−7,000"), { ok: true, value: -7000, empty: false });
  assert.deepEqual(parseIntegerField("+12"), { ok: true, value: 12, empty: false });
  assert.equal(parseIntegerField("").empty, true);
  assert.equal(parseIntegerField("12.5").ok, false);
  assert.equal(formatSigned(10400), "+10,400");
  assert.equal(formatSigned(-7000), "−7,000");
  assert.equal(formatSigned(0), "0");
  assert.equal(formatPlain(35400), "35,400");
});
