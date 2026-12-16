import { pointDiff } from "./stats.js";
import { parsePlayedAt, sortGamesDesc } from "./time.js";
import { parseIntegerField, scoreError } from "./format.js";

export const SCHEMA_VERSION = 1;
export const APP_ID = "riichi-ledger";

const HEADER_KEYS = new Map([
  ["id", "id"],
  ["playedat", "playedAt"],
  ["played_at", "playedAt"],
  ["时间", "playedAt"],
  ["rank", "rank"],
  ["顺位", "rank"],
  ["rawscore", "rawScore"],
  ["raw_score", "rawScore"],
  ["素点", "rawScore"],
  ["pointdiff", "pointDiff"],
  ["point_diff", "pointDiff"],
  ["点差", "pointDiff"],
  ["finalscore", "finalScore"],
  ["final_score", "finalScore"],
  ["得点", "finalScore"],
  ["note", "note"],
  ["备注", "note"],
  ["createdat", "createdAt"],
  ["created_at", "createdAt"],
  ["创建时间", "createdAt"],
  ["updatedat", "updatedAt"],
  ["updated_at", "updatedAt"],
  ["更新时间", "updatedAt"],
]);

function headerKey(name) {
  const trimmed = String(name ?? "").trim();
  return HEADER_KEYS.get(trimmed) || HEADER_KEYS.get(trimmed.toLowerCase()) || null;
}

export function fingerprint(game) {
  return [game.playedAt, game.rank, game.rawScore, game.finalScore ?? "", game.note ?? ""].join("\u001f");
}

function validIso(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return null;
  return value;
}

export function normalizeGame(obj, { newId, now, label }) {
  if (!obj || typeof obj !== "object") return { ok: false, message: `${label}：不是一条对局。` };
  const playedAt = parsePlayedAt(obj.playedAt ?? obj.played_at ?? obj["时间"]);
  if (!playedAt) return { ok: false, message: `${label}：时间无法识别。` };
  const rank = Number(String(obj.rank ?? obj["顺位"] ?? "").trim());
  if (![1, 2, 3, 4].includes(rank)) return { ok: false, message: `${label}：顺位需要是 1 到 4。` };
  const rawParsed = parseIntegerField(obj.rawScore ?? obj.raw_score ?? obj["素点"]);
  if (!rawParsed.ok) return { ok: false, message: `${label}：素点需要是整数。` };
  const rawError = scoreError(rawParsed.value, "素点");
  if (rawError) return { ok: false, message: `${label}：${rawError}` };
  const finalRaw = obj.finalScore ?? obj.final_score ?? obj["得点"];
  let finalScore = null;
  if (finalRaw != null && String(finalRaw).trim() !== "") {
    const parsed = parseIntegerField(finalRaw);
    if (!parsed.ok) return { ok: false, message: `${label}：得点需要是整数，或留空。` };
    const finalError = scoreError(parsed.value, "得点");
    if (finalError) return { ok: false, message: `${label}：${finalError}` };
    finalScore = parsed.value;
  }
  let note = String(obj.note ?? obj["备注"] ?? "").trim();
  if (note.length > 200) note = note.slice(0, 200);
  let id = String(obj.id ?? "").trim();
  if (!id) id = newId();
  if (id.length > 80) id = id.slice(0, 80);
  return {
    ok: true,
    game: {
      id,
      playedAt,
      rank,
      rawScore: rawParsed.value,
      finalScore,
      note,
      createdAt: validIso(obj.createdAt ?? obj.created_at) || now,
      updatedAt: validIso(obj.updatedAt ?? obj.updated_at) || now,
    },
  };
}

function dedupeGames(games, skippedRows) {
  const ids = new Set();
  const prints = new Set();
  const out = [];
  for (const game of games) {
    const print = fingerprint(game);
    if (ids.has(game.id) || prints.has(print)) {
      skippedRows.push({ message: `与文件里更早的一条重复（${game.playedAt.slice(0, 16).replace("T", " ")}），已跳过。` });
      continue;
    }
    ids.add(game.id);
    prints.add(print);
    out.push(game);
  }
  return out;
}

function finish(games, skippedRows) {
  const unique = dedupeGames(games, skippedRows);
  if (unique.length === 0 && skippedRows.length > 0) {
    return { ok: false, message: skippedRows.slice(0, 3).map((row) => row.message).join("；") };
  }
  return { ok: true, games: unique, skippedRows };
}

export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += ch;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => String(value).trim() !== ""));
}

function csvCell(value) {
  const text = value == null ? "" : String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(games) {
  const header = ["id", "时间", "顺位", "素点", "点差", "得点", "备注", "创建时间", "更新时间"];
  const lines = [header.join(",")];
  for (const game of sortGamesDesc(games)) {
    lines.push(
      [
        game.id,
        game.playedAt,
        game.rank,
        game.rawScore,
        pointDiff(game.rawScore),
        game.finalScore ?? "",
        game.note ?? "",
        game.createdAt ?? "",
        game.updatedAt ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}\n`;
}

export function toExportObject(games, exportedAt = new Date().toISOString()) {
  return {
    schemaVersion: SCHEMA_VERSION,
    app: APP_ID,
    exportedAt,
    games: sortGamesDesc(games).map((game) => ({
      id: game.id,
      playedAt: game.playedAt,
      rank: game.rank,
      rawScore: game.rawScore,
      pointDiff: pointDiff(game.rawScore),
      finalScore: game.finalScore,
      note: game.note ?? "",
      createdAt: game.createdAt,
      updatedAt: game.updatedAt,
    })),
  };
}

function parseGameList(list, options) {
  if (!Array.isArray(list)) return { ok: false, message: "文件里没有对局列表。" };
  const games = [];
  const skippedRows = [];
  list.forEach((item, index) => {
    const result = normalizeGame(item, { ...options, label: `第 ${index + 1} 条` });
    if (!result.ok) skippedRows.push({ message: result.message });
    else games.push(result.game);
  });
  return finish(games, skippedRows);
}

export function parseBackup(text, options = {}) {
  const now = options.now || new Date().toISOString();
  const newId = options.newId || (() => crypto.randomUUID());
  const ctx = { now, newId };
  const trimmed = String(text ?? "").replace(/^\uFEFF/, "").trim();
  if (!trimmed) return { ok: false, message: "文件是空的。" };
  if (trimmed.length > 5_000_000) return { ok: false, message: "文件太大了。" };
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    let data;
    try {
      data = JSON.parse(trimmed);
    } catch {
      return { ok: false, message: "这份 JSON 无法解析。" };
    }
    if (Array.isArray(data)) return parseGameList(data, ctx);
    if (!data || typeof data !== "object") return { ok: false, message: "这份 JSON 不是对局备份。" };
    if (data.schemaVersion != null && Number(data.schemaVersion) !== SCHEMA_VERSION) {
      return { ok: false, message: "这个文件来自更新版本的日麻记录，当前页面读不了。" };
    }
    return parseGameList(data.games, ctx);
  }
  const rows = parseCsv(trimmed);
  if (rows.length === 0) return { ok: false, message: "文件是空的。" };
  const keys = rows[0].map(headerKey);
  if (!keys.includes("rank") || !keys.includes("rawScore") || !keys.includes("playedAt")) {
    return { ok: false, message: "CSV 需要表头。请使用本页导出的文件，列里要有时间、顺位和素点。" };
  }
  const games = [];
  const skippedRows = [];
  rows.slice(1).forEach((cells, index) => {
    const obj = {};
    keys.forEach((key, cellIndex) => {
      if (key) obj[key] = cells[cellIndex] ?? "";
    });
    const result = normalizeGame(obj, { ...ctx, label: `第 ${index + 2} 行` });
    if (!result.ok) skippedRows.push({ message: result.message });
    else games.push(result.game);
  });
  return finish(games, skippedRows);
}

export function planImport(existing, incoming, mode) {
  if (mode === "replace") {
    return {
      games: incoming,
      added: incoming.length,
      addedGames: incoming,
      skipped: 0,
      removed: existing.length,
    };
  }
  const ids = new Set(existing.map((game) => game.id));
  const prints = new Set(existing.map(fingerprint));
  const addedGames = [];
  let skipped = 0;
  for (const game of incoming) {
    const print = fingerprint(game);
    if (ids.has(game.id) || prints.has(print)) {
      skipped += 1;
      continue;
    }
    ids.add(game.id);
    prints.add(print);
    addedGames.push(game);
  }
  return {
    games: [...existing, ...addedGames],
    added: addedGames.length,
    addedGames,
    skipped,
    removed: 0,
  };
}
