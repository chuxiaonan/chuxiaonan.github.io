/**
 * 日麻个人成绩的纯计算。
 *
 * 舍入：四舍五入，一半远离零（5 进，负方向同样远离零）。
 * 不用银行家舍入，也不用 Math.round（后者对负数是向 +∞）。
 * 除法用整数余数判断，避免 2.3 * 100 这类二进制误差。
 *
 * - 点差 = 素点 − 25000，单局不另做舍入。
 * - 平均顺位：两位小数。
 * - 一位率、二位率、三位率、四位率、连对率：整数百分比。
 * - 平均素点、平均点差：整数点。
 * - 连对率 = (一位局数 + 二位局数) / 局数。
 * - 不计算和牌率、放铳率等没有采集的指标。
 *
 * 校验样本（只看顺位次数）：
 * 30 局 6/13/7/4 → 平均顺位 2.30，一位率 20%，二位率 43%，三位率 23%，
 *   四位率 13%，连对率 63%。
 * 53 局 15/18/13/7 → 平均顺位 2.23，一位率 28%，二位率 34%，三位率 25%，
 *   四位率 13%，连对率 62%。
 */

export const STARTING_SCORE = 25000;

export function pointDiff(rawScore) {
  return rawScore - STARTING_SCORE;
}

/**
 * 把 numerator / denominator 四舍五入到 digits 位小数。
 * numerator 与 denominator 须为整数（平均分的分子是点数或顺位之和）。
 */
export function roundDivHalfAway(numerator, denominator, digits) {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator) || denominator === 0) {
    return null;
  }
  const factor = 10 ** digits;
  const neg = (numerator < 0) !== (denominator < 0);
  const n = Math.abs(numerator) * factor;
  const d = Math.abs(denominator);
  if (!Number.isSafeInteger(n)) return null;
  const q = Math.floor(n / d);
  const r = n % d;
  const rounded = q + (r * 2 >= d ? 1 : 0);
  return (neg ? -rounded : rounded) / factor;
}

function emptyStats() {
  return {
    count: 0,
    averageRank: null,
    firstRate: null,
    secondRate: null,
    thirdRate: null,
    fourthRate: null,
    rentoiRate: null,
    averagePointDiff: null,
    averageRawScore: null,
    rankCounts: { 1: 0, 2: 0, 3: 0, 4: 0 },
  };
}

export function computeStats(games) {
  const rankCounts = { 1: 0, 2: 0, 3: 0, 4: 0 };
  let rankSum = 0;
  let rawSum = 0;
  let count = 0;
  for (const game of games) {
    const rank = Number(game.rank);
    const raw = Number(game.rawScore);
    if (![1, 2, 3, 4].includes(rank) || !Number.isInteger(raw)) continue;
    rankCounts[rank] += 1;
    rankSum += rank;
    rawSum += raw;
    count += 1;
  }
  if (count === 0) return emptyStats();
  const diffSum = rawSum - STARTING_SCORE * count;
  return {
    count,
    averageRank: roundDivHalfAway(rankSum, count, 2),
    firstRate: roundDivHalfAway(rankCounts[1] * 100, count, 0),
    secondRate: roundDivHalfAway(rankCounts[2] * 100, count, 0),
    thirdRate: roundDivHalfAway(rankCounts[3] * 100, count, 0),
    fourthRate: roundDivHalfAway(rankCounts[4] * 100, count, 0),
    rentoiRate: roundDivHalfAway((rankCounts[1] + rankCounts[2]) * 100, count, 0),
    averagePointDiff: roundDivHalfAway(diffSum, count, 0),
    averageRawScore: roundDivHalfAway(rawSum, count, 0),
    rankCounts,
  };
}
