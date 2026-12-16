/**
 * 时间一律按 Asia/Shanghai（北京时间，无夏令时）解释。
 * 存盘格式固定为 YYYY-MM-DDTHH:mm:ss+08:00，方便按字符串比较和排序。
 */

const STAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\+08:00$/;

export function shanghaiParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const bag = { year: "1970", month: "01", day: "01", hour: "00", minute: "00", second: "00" };
  for (const part of fmt.formatToParts(date)) {
    if (part.type in bag) bag[part.type] = part.value;
  }
  let hour = Number(bag.hour);
  if (hour === 24) hour = 0;
  return {
    year: Number(bag.year),
    month: Number(bag.month),
    day: Number(bag.day),
    hour,
    minute: Number(bag.minute),
    second: Number(bag.second),
  };
}

export function pad2(n) {
  return String(n).padStart(2, "0");
}

export function formatYmd(parts) {
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

export function formatDatetimeLocal(date = new Date()) {
  const p = shanghaiParts(date);
  return `${formatYmd(p)}T${pad2(p.hour)}:${pad2(p.minute)}`;
}

export function todayParts(date = new Date()) {
  const p = shanghaiParts(date);
  return { year: p.year, month: p.month, day: p.day };
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isValidYmd(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month);
}

/** 日历月加减。目标月没有这一天时，取该月最后一天（3 月 31 日减一个月 → 2 月 28/29 日）。 */
export function addCalendarMonths(year, month, day, delta) {
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth() + 1;
  return { year: y, month: m, day: Math.min(day, daysInMonth(y, m)) };
}

export function stampFromParts(parts, hms) {
  return `${formatYmd(parts)}T${hms}+08:00`;
}

export function fromDatetimeLocal(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (!isValidYmd(year, month, day) || hour > 23 || minute > 59) return null;
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00+08:00`;
}

export function parsePlayedAt(input) {
  if (input == null) return null;
  const trimmed = String(input).trim();
  if (!trimmed) return null;
  if (STAMP.test(trimmed)) {
    const seconds = Number(trimmed.slice(17, 19));
    if (!fromDatetimeLocal(trimmed.slice(0, 16)) || seconds > 59) return null;
    return trimmed;
  }
  const local = fromDatetimeLocal(trimmed);
  if (local) return local;
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(trimmed);
  if (match) {
    const y = match[1];
    const m = pad2(Number(match[2]));
    const d = pad2(Number(match[3]));
    const hh = match[4] == null ? "12" : pad2(Number(match[4]));
    const mm = match[5] == null ? "00" : match[5];
    return fromDatetimeLocal(`${y}-${m}-${d}T${hh}:${mm}`);
  }
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  const p = shanghaiParts(new Date(parsed));
  return stampFromParts(p, `${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}`);
}

export function sortGamesDesc(games) {
  return [...games].sort((a, b) => {
    if (a.playedAt !== b.playedAt) return a.playedAt < b.playedAt ? 1 : -1;
    const ac = a.createdAt || "";
    const bc = b.createdAt || "";
    if (ac !== bc) return ac < bc ? 1 : -1;
    return a.id < b.id ? 1 : -1;
  });
}

export function twoMonthRange(today) {
  const start = addCalendarMonths(today.year, today.month, today.day, -2);
  return {
    start: stampFromParts(start, "00:00:00"),
    end: stampFromParts(today, "23:59:59"),
    startYmd: formatYmd(start),
    endYmd: formatYmd(today),
  };
}

export function filterGames(games, filter) {
  const sorted = sortGamesDesc(games);
  if (filter.type === "all") return sorted;
  if (filter.type === "last30") return sorted.slice(0, 30);
  if (filter.type === "twoMonths") {
    const { start, end } = twoMonthRange(filter.today);
    return sorted.filter((game) => game.playedAt >= start && game.playedAt <= end);
  }
  if (filter.type === "range") {
    if (!filter.from || !filter.to || filter.from > filter.to) return [];
    const start = `${filter.from}T00:00:00+08:00`;
    const end = `${filter.to}T23:59:59+08:00`;
    return sorted.filter((game) => game.playedAt >= start && game.playedAt <= end);
  }
  return sorted;
}

export function describeFilter(filter, matchedCount, totalCount) {
  if (filter.type === "last30") {
    if (totalCount <= 30) return `一共 ${matchedCount} 局`;
    return "最近 30 局";
  }
  if (filter.type === "twoMonths") {
    const range = twoMonthRange(filter.today);
    return `${range.startYmd} 至 ${range.endYmd}`;
  }
  if (filter.type === "all") return `一共 ${matchedCount} 局`;
  if (filter.type === "range") {
    if (!filter.from || !filter.to) return "请把开始和结束日期都填上。";
    if (filter.from > filter.to) return "开始日期晚于结束日期。";
    return `${filter.from} 至 ${filter.to}`;
  }
  return "";
}
