export const SCORE_MIN = -1000000;
export const SCORE_MAX = 1000000;

const RANK_LABELS = ["", "一位", "二位", "三位", "四位"];

export function rankLabel(rank) {
  return RANK_LABELS[rank] || "";
}

export function groupThousands(n) {
  const neg = n < 0;
  const digits = Math.abs(n).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return neg ? `−${grouped}` : grouped;
}

export function formatPlain(n) {
  if (n == null || Number.isNaN(n)) return "—";
  return groupThousands(n);
}

export function formatSigned(n) {
  if (n == null || Number.isNaN(n)) return "—";
  if (n > 0) return `+${groupThousands(n)}`;
  if (n < 0) return groupThousands(n);
  return "0";
}

export function formatRankAverage(n) {
  if (n == null || Number.isNaN(n)) return "—";
  const neg = n < 0;
  const abs = Math.abs(n).toFixed(2);
  return neg ? `−${abs}` : abs;
}

export function formatPercent(n) {
  if (n == null || Number.isNaN(n)) return "—";
  return `${n}%`;
}

export function formatPlayedAt(stamp) {
  if (!stamp) return "";
  return stamp.slice(0, 16).replace("T", " ");
}

export function parseIntegerField(raw) {
  let s = String(raw ?? "").trim();
  if (s === "") return { ok: false, empty: true };
  s = s.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30));
  s = s.replace(/[－—–−]/g, "-");
  s = s.replace(/,/g, "").replace(/\s/g, "");
  if (s.startsWith("+")) s = s.slice(1);
  if (!/^-?\d+$/.test(s)) return { ok: false, empty: false };
  const value = Number(s);
  if (!Number.isSafeInteger(value)) return { ok: false, empty: false };
  return { ok: true, value, empty: false };
}

export function scoreError(value, label) {
  if (!Number.isInteger(value)) return `${label}需要是整数。`;
  if (value < SCORE_MIN || value > SCORE_MAX) return `${label}太大或太小了。`;
  return "";
}
