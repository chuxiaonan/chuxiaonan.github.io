import { parseBackup, planImport, toCsv, toExportObject } from "./js/backup.js";
import { askPersist, deleteGame, getAllGames, putGames, replaceAllGames } from "./js/db.js";
import { formatPercent, formatPlain, formatPlayedAt, formatRankAverage, formatSigned, parseIntegerField, rankLabel, scoreError } from "./js/format.js";
import { computeStats, pointDiff } from "./js/stats.js";
import { addCalendarMonths, describeFilter, filterGames, formatDatetimeLocal, formatYmd, fromDatetimeLocal, shanghaiParts, sortGamesDesc, todayParts } from "./js/time.js";

const $ = (id) => document.getElementById(id);

const els = {
  title: $("app-title"),
  cancelEdit: $("cancel-edit"),
  offline: $("offline-note"),
  dbError: $("db-error"),
  form: $("game-form"),
  playedAt: $("played-at"),
  now: $("now-btn"),
  raw: $("raw-score"),
  diff: $("point-diff"),
  final: $("final-score"),
  note: $("note"),
  error: $("form-error"),
  status: $("form-status"),
  save: $("save-btn"),
  deleteBtn: $("delete-btn"),
  recent: $("recent-list"),
  gotoStats: $("goto-stats"),
  summary: $("filter-summary"),
  rangeFields: $("range-fields"),
  rangeFrom: $("range-from"),
  rangeTo: $("range-to"),
  statsList: $("stats-list"),
  localCount: $("local-count"),
  dataStatus: $("data-status"),
  dialog: $("dialog"),
  dialogTitle: $("dialog-title"),
  dialogBody: $("dialog-body"),
  dialogCancel: $("dialog-cancel"),
  dialogConfirm: $("dialog-confirm"),
  file: $("import-file"),
};

const statEls = {
  count: $("stat-count"),
  averageRank: $("stat-avg-rank"),
  rentoi: $("stat-rentoi"),
  first: $("stat-r1"),
  second: $("stat-r2"),
  third: $("stat-r3"),
  fourth: $("stat-r4"),
  diff: $("stat-avg-diff"),
  raw: $("stat-avg-raw"),
};

const tabs = ["record", "stats", "data"];
const state = {
  games: [],
  ready: false,
  dbError: "",
  editingId: null,
  filter: "last30",
  rangeFrom: "",
  rangeTo: "",
  saving: false,
  tab: "record",
};

let dialogAction = null;
let importMode = "merge";

function reduceMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function rankInputs() {
  return [...document.querySelectorAll('input[name="rank"]')];
}

function selectedRank() {
  const input = rankInputs().find((item) => item.checked);
  return input ? Number(input.value) : null;
}

function setRank(rank) {
  for (const input of rankInputs()) input.checked = input.value === String(rank);
}

function setStatus(text) {
  els.status.textContent = text;
}

function setError(text) {
  els.error.textContent = text;
}

function updatePointDiff() {
  const parsed = parseIntegerField(els.raw.value);
  const strong = els.diff.querySelector("strong");
  if (!parsed.ok || scoreError(parsed.value, "素点")) {
    strong.textContent = "—";
    return;
  }
  strong.textContent = formatSigned(pointDiff(parsed.value));
}

function renderFormMode() {
  const editing = Boolean(state.editingId);
  els.title.textContent = editing ? "修改这一局" : "日麻记录";
  els.save.textContent = state.saving ? "正在保存…" : editing ? "保存修改" : "记下这一局";
  els.save.setAttribute("aria-busy", state.saving ? "true" : "false");
  els.deleteBtn.hidden = !editing;
  els.cancelEdit.hidden = !editing;
}

function fillForm(game) {
  state.editingId = game ? game.id : null;
  els.playedAt.value = game ? game.playedAt.slice(0, 16) : formatDatetimeLocal(new Date());
  if (game) setRank(game.rank);
  else setRank(null);
  els.raw.value = game ? String(game.rawScore) : "";
  els.final.value = game && game.finalScore != null ? String(game.finalScore) : "";
  els.note.value = game ? game.note || "" : "";
  setError("");
  updatePointDiff();
  renderFormMode();
}

function readForm() {
  const playedAt = fromDatetimeLocal(els.playedAt.value);
  const rank = selectedRank();
  const raw = parseIntegerField(els.raw.value);
  const final = parseIntegerField(els.final.value);
  const problems = [];
  if (!playedAt) problems.push("请填写有效的对局时间。");
  if (![1, 2, 3, 4].includes(rank)) problems.push("请选择顺位。");
  if (!raw.ok) problems.push(raw.empty ? "请填写素点。" : "素点需要是整数。");
  else {
    const rawError = scoreError(raw.value, "素点");
    if (rawError) problems.push(rawError);
  }
  let finalScore = null;
  if (!final.empty) {
    if (!final.ok) problems.push("得点需要是整数，或留空。");
    else {
      const finalError = scoreError(final.value, "得点");
      if (finalError) problems.push(finalError);
      else finalScore = final.value;
    }
  }
  if (problems.length) return { ok: false, message: problems.join("") };
  return {
    ok: true,
    value: {
      playedAt,
      rank,
      rawScore: raw.value,
      finalScore,
      note: els.note.value.trim().slice(0, 200),
    },
  };
}

function gameLine(game) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "game";
  const when = formatPlayedAt(game.playedAt);
  const rank = rankLabel(game.rank);
  const raw = formatPlain(game.rawScore);
  const diff = formatSigned(pointDiff(game.rawScore));
  const bits = [`修改 ${when}`, rank, `素点 ${raw}`, `点差 ${diff}`];
  if (game.finalScore != null) bits.push(`得点 ${formatPlain(game.finalScore)}`);
  if (game.note) bits.push(game.note);
  button.setAttribute("aria-label", bits.join("，"));

  const top = document.createElement("span");
  top.className = "game-top";
  const whenEl = document.createElement("span");
  whenEl.className = "game-when";
  whenEl.textContent = when;
  const rankEl = document.createElement("span");
  rankEl.className = "game-rank";
  rankEl.textContent = rank;
  top.append(whenEl, rankEl);

  const bottom = document.createElement("span");
  bottom.className = "game-bottom";
  const rawEl = document.createElement("span");
  rawEl.textContent = raw;
  const diffEl = document.createElement("span");
  diffEl.textContent = diff;
  bottom.append(rawEl, diffEl);
  button.append(top, bottom);

  if (game.note) {
    const note = document.createElement("span");
    note.className = "game-note";
    note.textContent = game.note;
    button.append(note);
  }
  button.addEventListener("click", () => editGame(game.id));
  return button;
}

function renderList(container, games, emptyText) {
  container.replaceChildren();
  if (!state.ready) {
    const pending = document.createElement("p");
    pending.className = "empty";
    pending.textContent = state.dbError || "正在读取…";
    container.append(pending);
    return;
  }
  if (games.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = emptyText;
    container.append(empty);
    return;
  }
  for (const game of games) container.append(gameLine(game));
}

function renderRecent() {
  const games = sortGamesDesc(state.games).slice(0, 5);
  renderList(els.recent, games, "还没有记录。选好顺位，填上素点，再点记下这一局。");
}

function currentFilter() {
  return {
    type: state.filter,
    today: todayParts(new Date()),
    from: state.rangeFrom,
    to: state.rangeTo,
  };
}

function filteredGames() {
  const filter = currentFilter();
  if (filter.type === "range" && (!filter.from || !filter.to || filter.from > filter.to)) {
    return { filter, games: [] };
  }
  return { filter, games: filterGames(state.games, filter) };
}

function renderStats() {
  for (const button of document.querySelectorAll(".filter-btn")) {
    button.setAttribute("aria-pressed", button.dataset.filter === state.filter ? "true" : "false");
  }
  els.rangeFields.hidden = state.filter !== "range";
  if (!state.ready) {
    els.summary.textContent = "";
    els.summary.classList.remove("is-error");
    for (const node of Object.values(statEls)) node.textContent = "—";
    renderList(els.statsList, [], "");
    return;
  }
  const { filter, games } = filteredGames();
  const summary = describeFilter(filter, games.length, state.games.length);
  const invalid = summary.startsWith("请") || summary.startsWith("开始日期");
  els.summary.textContent = summary;
  els.summary.classList.toggle("is-error", invalid);
  const stats = computeStats(invalid ? [] : games);
  statEls.count.textContent = invalid ? "—" : String(stats.count);
  statEls.averageRank.textContent = formatRankAverage(stats.averageRank);
  statEls.rentoi.textContent = formatPercent(stats.rentoiRate);
  statEls.first.textContent = formatPercent(stats.firstRate);
  statEls.second.textContent = formatPercent(stats.secondRate);
  statEls.third.textContent = formatPercent(stats.thirdRate);
  statEls.fourth.textContent = formatPercent(stats.fourthRate);
  statEls.diff.textContent = formatSigned(stats.averagePointDiff);
  statEls.raw.textContent = formatPlain(stats.averageRawScore);
  renderList(els.statsList, invalid ? [] : games, invalid ? "先把日期改好。" : "这个范围里还没有对局。");
}

function renderData() {
  if (!state.ready) {
    els.localCount.textContent = state.dbError || "正在读取…";
    return;
  }
  els.localCount.textContent = state.dbError
    ? state.dbError
    : `这台设备上有 ${state.games.length} 局。`;
}

function renderAll() {
  renderFormMode();
  renderRecent();
  renderStats();
  renderData();
}

function setTab(tab, { updateHash = true } = {}) {
  const next = tabs.includes(tab) ? tab : "record";
  state.tab = next;
  for (const name of tabs) {
    const on = name === next;
    $(`panel-${name}`).hidden = !on;
    const button = $(`tab-${name}`);
    button.setAttribute("aria-selected", on ? "true" : "false");
    button.tabIndex = on ? 0 : -1;
  }
  if (updateHash) {
    const hash = `#${next}`;
    if (location.hash !== hash) history.replaceState(null, "", hash);
  }
  if (next === "stats") renderStats();
  if (next === "data") renderData();
}

function tabFromHash() {
  const name = location.hash.replace("#", "");
  return tabs.includes(name) ? name : "record";
}

function editGame(id) {
  const game = state.games.find((item) => item.id === id);
  if (!game) return;
  fillForm(game);
  setStatus("");
  setTab("record");
  els.playedAt.focus();
  window.scrollTo({ top: 0, behavior: reduceMotion() ? "auto" : "smooth" });
}

function remember(games) {
  state.games = sortGamesDesc(games);
}

async function saveGame() {
  if (state.saving) return;
  if (state.dbError) {
    setError(state.dbError);
    return;
  }
  const read = readForm();
  if (!read.ok) {
    setError(read.message);
    setStatus("");
    return;
  }
  state.saving = true;
  renderFormMode();
  setError("");
  const now = new Date().toISOString();
  const previous = state.editingId ? state.games.find((item) => item.id === state.editingId) : null;
  const game = {
    ...read.value,
    id: previous ? previous.id : crypto.randomUUID(),
    createdAt: previous ? previous.createdAt : now,
    updatedAt: now,
  };
  try {
    await putGames([game]);
    if (previous) {
      remember(state.games.map((item) => (item.id === game.id ? game : item)));
      fillForm(null);
      setStatus("已保存修改。");
    } else {
      remember([...state.games, game]);
      fillForm(null);
      setStatus("已记下。");
      void askPersist();
    }
    renderAll();
  } catch (error) {
    setError(error?.name === "QuotaExceededError" ? "存储空间不够，这次没有保存。请先到「数据」里导出。" : "没有保存成功。请再试一次。");
  } finally {
    state.saving = false;
    renderFormMode();
  }
}

function openDialog({ title, body, confirmLabel, danger, action }) {
  els.dialogTitle.textContent = title;
  els.dialogBody.textContent = body;
  els.dialogConfirm.textContent = confirmLabel;
  els.dialogConfirm.className = danger ? "btn btn-danger" : "btn btn-primary";
  dialogAction = action;
  if (typeof els.dialog.showModal === "function") {
    els.dialog.showModal();
    els.dialogCancel.focus();
    return;
  }
  if (window.confirm(`${title}\n${body}`)) void action();
}

function closeDialog() {
  dialogAction = null;
  if (els.dialog.open) els.dialog.close();
}

async function removeEditing() {
  const game = state.games.find((item) => item.id === state.editingId);
  if (!game) return;
  try {
    await deleteGame(game.id);
    remember(state.games.filter((item) => item.id !== game.id));
    fillForm(null);
    setStatus("已删除。");
    renderAll();
  } catch {
    setError("没有删掉。请再试一次。");
  }
}

function askDelete() {
  const game = state.games.find((item) => item.id === state.editingId);
  if (!game) return;
  openDialog({
    title: "删除这一局？",
    body: `${formatPlayedAt(game.playedAt)}，${rankLabel(game.rank)}，素点 ${formatPlain(game.rawScore)}。删除后无法恢复。`,
    confirmLabel: "删除",
    danger: true,
    action: removeEditing,
  });
}

async function shareOrDownload(filename, content, type) {
  const file = new File([content], filename, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "日麻记录" });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "aborted";
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
  return "downloaded";
}

async function exportBackup(kind) {
  const date = formatYmd(shanghaiParts(new Date()));
  const filename = `riichi-${date}.${kind === "csv" ? "csv" : "json"}`;
  const content = kind === "csv" ? toCsv(state.games) : `${JSON.stringify(toExportObject(state.games), null, 2)}\n`;
  const type = kind === "csv" ? "text/csv" : "application/json";
  const result = await shareOrDownload(filename, content, type);
  if (result === "aborted") return;
  els.dataStatus.textContent = result === "shared" ? "已打开系统分享。保存好文件后再离开。" : `已导出 ${filename}。`;
}

function importSummary(parsed, plan, mode) {
  const parts = [];
  if (mode === "replace") parts.push(`已换成文件中的 ${plan.added} 局。`);
  else parts.push(`新增 ${plan.added} 局，跳过 ${plan.skipped} 局（本机已经有，或文件里重复）。`);
  if (parsed.skippedRows?.length) {
    const extra = parsed.skippedRows.length > 1 ? `等 ${parsed.skippedRows.length} 处` : "";
    parts.push(`有的行没读入${extra}：${parsed.skippedRows[0].message}`);
  }
  return parts.join("");
}

async function applyImport(parsed, mode) {
  const plan = planImport(state.games, parsed.games, mode);
  try {
    if (mode === "replace") await replaceAllGames(plan.games);
    else if (plan.addedGames.length) await putGames(plan.addedGames);
    remember(plan.games);
    if (state.editingId && !state.games.some((game) => game.id === state.editingId)) fillForm(null);
    els.dataStatus.textContent = importSummary(parsed, plan, mode);
    renderAll();
    if (plan.added > 0) void askPersist();
  } catch {
    els.dataStatus.textContent = "没有导入成功。本机记录还在。";
  }
}

async function onFileChosen() {
  const file = els.file.files?.[0];
  els.file.value = "";
  if (!file) return;
  let text = "";
  try {
    text = await file.text();
  } catch {
    els.dataStatus.textContent = "没有读到这个文件。";
    return;
  }
  const parsed = parseBackup(text);
  if (!parsed.ok) {
    els.dataStatus.textContent = parsed.message;
    return;
  }
  if (importMode === "replace") {
    openDialog({
      title: "替换本机记录？",
      body: `文件里有 ${parsed.games.length} 局。替换会删掉这台设备上现有的 ${state.games.length} 局，改成文件中的内容。此操作不能撤销。`,
      confirmLabel: "替换",
      danger: true,
      action: () => applyImport(parsed, "replace"),
    });
    return;
  }
  await applyImport(parsed, "merge");
}

function chooseImport(mode) {
  if (state.dbError) {
    els.dataStatus.textContent = state.dbError;
    return;
  }
  importMode = mode;
  els.file.click();
}

function ensureRangeDefaults() {
  if (state.rangeFrom && state.rangeTo) return;
  const today = todayParts(new Date());
  const start = addCalendarMonths(today.year, today.month, today.day, -2);
  if (!state.rangeFrom) state.rangeFrom = formatYmd(start);
  if (!state.rangeTo) state.rangeTo = formatYmd(today);
  els.rangeFrom.value = state.rangeFrom;
  els.rangeTo.value = state.rangeTo;
}

function selectFilter(type) {
  state.filter = type;
  if (type === "range") ensureRangeDefaults();
  renderStats();
}

function syncOnline() {
  els.offline.hidden = navigator.onLine;
}

function registerWorker() {
  if (!("serviceWorker" in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    location.reload();
  });
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

function bind() {
  els.raw.addEventListener("input", () => {
    updatePointDiff();
    setError("");
    setStatus("");
  });
  els.raw.addEventListener("change", updatePointDiff);
  window.addEventListener("pageshow", updatePointDiff);
  els.form.addEventListener("input", (event) => {
    if (event.target === els.raw) return;
    setError("");
    setStatus("");
  });
  els.form.addEventListener("submit", (event) => {
    event.preventDefault();
    void saveGame();
  });
  els.now.addEventListener("click", () => {
    els.playedAt.value = formatDatetimeLocal(new Date());
    setStatus("");
  });
  els.cancelEdit.addEventListener("click", () => {
    fillForm(null);
    setStatus("");
  });
  els.deleteBtn.addEventListener("click", askDelete);
  els.gotoStats.addEventListener("click", () => setTab("stats"));
  for (const name of tabs) {
    $(`tab-${name}`).addEventListener("click", () => setTab(name));
  }
  for (const button of document.querySelectorAll(".filter-btn")) {
    button.addEventListener("click", () => selectFilter(button.dataset.filter));
  }
  els.rangeFrom.addEventListener("change", () => {
    state.rangeFrom = els.rangeFrom.value;
    renderStats();
  });
  els.rangeTo.addEventListener("change", () => {
    state.rangeTo = els.rangeTo.value;
    renderStats();
  });
  $("export-json").addEventListener("click", () => void exportBackup("json"));
  $("export-csv").addEventListener("click", () => void exportBackup("csv"));
  $("import-merge").addEventListener("click", () => chooseImport("merge"));
  $("import-replace").addEventListener("click", () => chooseImport("replace"));
  els.file.addEventListener("change", () => void onFileChosen());
  els.dialogCancel.addEventListener("click", closeDialog);
  els.dialog.addEventListener("cancel", () => {
    dialogAction = null;
  });
  els.dialogConfirm.addEventListener("click", () => {
    const action = dialogAction;
    closeDialog();
    if (action) void action();
  });
  const tablist = document.querySelector('[role="tablist"]');
  tablist.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const index = tabs.indexOf(state.tab);
    const next = tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    setTab(next);
    $(`tab-${next}`).focus();
  });
  window.addEventListener("hashchange", () => setTab(tabFromHash(), { updateHash: false }));
  window.addEventListener("online", syncOnline);
  window.addEventListener("offline", syncOnline);
}

async function init() {
  bind();
  syncOnline();
  fillForm(null);
  setTab(tabFromHash(), { updateHash: false });
  try {
    remember(await getAllGames());
  } catch {
    state.dbError = "这台浏览器没法把记录存在本地，暂时不能保存。";
    els.dbError.hidden = false;
    els.dbError.textContent = state.dbError;
  }
  state.ready = true;
  renderAll();
  registerWorker();
  // 浏览器会在脚本之后把刷新前的输入填回来，而且不触发 input。点差要跟着当前素点再算一次。
  setTimeout(updatePointDiff, 0);
  setTimeout(updatePointDiff, 300);
}

void init();
