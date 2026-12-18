import { replaceContent } from './browser-support.mjs?v=1';
import { buildOpponentMatrix, currentAnnualRow } from './opponent-matrix.mjs?v=16';
import { playerLabel } from './player-directory.mjs?v=16';

const CACHE_KEY = 'kqw-opponent-annual-v1';
const PAGE_SIZE = 12;
const byId = (id) => document.getElementById(id);
const matrix = byId('opponent-matrix');
const enrich = byId('matrix-enrich');
const formatDate = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit' });
let active;
let redrawTimer;

function mergeRows(state, values) {
  for (const [uid, raw] of Object.entries(values || {})) {
    if (!/^[1-9]\d{0,11}$/u.test(uid)) continue;
    const row = currentAnnualRow(raw);
    if (!row || (state.annual.get(uid)?.observedAt || '') > row.observedAt) continue;
    state.annual.set(uid, row);
    state.directory.remember(uid, row.name);
  }
}

function storeRows(state) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(state.annual))); } catch { /* browser-only optional cache */ }
}

function playerKey(row) {
  return row.uid ? `uid:${row.uid}` : row.alias ? `alias:${row.alias}` : '';
}

function eligiblePlayers(state) {
  return state.view?.players.filter((row) => playerKey(row)) || [];
}

function pendingPlayers(state) {
  return eligiblePlayers(state).filter((row) => (
    (!row.uid || !state.annual.has(row.uid)) && !state.attempted.has(playerKey(row))
  ));
}

function coverage(state) {
  const players = eligiblePlayers(state);
  const confirmed = players.filter((row) => row.uid && state.annual.has(row.uid)).length;
  return { total: players.length, confirmed, pending: players.length - confirmed };
}

function updateSyncStatus(state) {
  if (active !== state) return;
  const totals = coverage(state);
  const processed = eligiblePlayers(state).filter((row) => (
    (row.uid && state.annual.has(row.uid)) || state.processed.has(playerKey(row))
  )).length;
  const target = byId('matrix-sync-status');
  const progress = byId('matrix-progress');
  progress.max = Math.max(1, totals.total);
  progress.value = processed;
  if (!totals.total) {
    target.textContent = '没有可用于核验的 UID 或姓名。';
  } else if (state.paused) {
    target.textContent = `已暂停年度分核验：已处理 ${processed} / ${totals.total} 位，已确认 ${totals.confirmed} 位。正在进行的请求完成后停止。`;
  } else if (state.fetching) {
    target.textContent = `正在核验当前年度分：已处理 ${processed} / ${totals.total} 位，已确认 ${totals.confirmed} 位。可暂停核验。`;
  } else if (state.complete) {
    target.textContent = totals.pending
      ? `本轮核验完成：已处理 ${processed} / ${totals.total} 位，已确认 ${totals.confirmed} 位；${totals.pending} 位未返回有效当前年度分，可重新核验。`
      : `年度分核验完成：${totals.confirmed} / ${totals.total} 位对手已确认。`;
  } else {
    target.textContent = `准备核验当前年度分：共 ${totals.total} 位对手。`;
  }
}

function updateEnrichControl(state) {
  if (active !== state) return;
  const pending = pendingPlayers(state).length;
  if (state.paused) {
    enrich.disabled = false;
    enrich.textContent = '继续核验';
  } else if (state.fetching) {
    enrich.disabled = false;
    enrich.textContent = '暂停核验';
  } else if (state.complete && coverage(state).pending) {
    enrich.disabled = false;
    enrich.textContent = '重新核验待核实';
  } else if (!pending && state.complete) {
    enrich.disabled = true;
    enrich.textContent = '年度分已核验';
  } else {
    enrich.disabled = false;
    enrich.textContent = '开始核验';
  }
}

function ingestVerified(state, uid, row) {
  if (!row || String(row.uid) !== String(uid)) return false;
  const verified = currentAnnualRow({
    name: row.realname, annual: row.maxScoreTheYear, observedAt: new Date().toISOString()
  });
  if (!verified) return false;
  mergeRows(state, { [uid]: verified });
  return true;
}

function cellButton(state, row) {
  const button = document.createElement('button');
  button.className = 'matrix-player';
  button.classList.add(row.wins > row.losses ? 'matrix-player-majority' : 'matrix-player-other');
  button.type = 'button';
  const name = document.createElement('strong');
  name.textContent = playerLabel(row.name || state.directory.known(row.alias, row.uid), row.uid);
  const results = document.createElement('span');
  results.className = 'matrix-player-result';
  results.textContent = `${row.wins} 胜 · ${row.losses} 负`;
  const rating = document.createElement('small');
  rating.textContent = row.unknown ? '当前年度分待核实' : `${row.score} 分 · 当前年度分（${formatDate.format(new Date(row.observedAt))} 核验）`;
  button.append(name, results, rating);
  button.addEventListener('click', () => state.openRecords(row.ids, name.textContent));
  return button;
}

function drawPage(state, band, target) {
  const totalPages = Math.max(1, Math.ceil(band.players.length / PAGE_SIZE));
  const page = Math.min(state.pages.get(band.key) || 1, totalPages);
  state.pages.set(band.key, page);
  const grid = document.createElement('div');
  grid.className = 'matrix-player-grid';
  grid.append(...band.players.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((row) => cellButton(state, row)));
  replaceContent(target, grid);
  if (totalPages < 2) return;
  const pagination = document.createElement('div');
  pagination.className = 'matrix-pagination';
  const label = document.createElement('span');
  label.textContent = `${page} / ${totalPages} 页`;
  const controls = [[-1, '上一页'], [1, '下一页']].map(([step, text]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = text;
    button.disabled = page + step < 1 || page + step > totalPages;
    button.addEventListener('click', () => {
      state.pages.set(band.key, page + step);
      drawPage(state, band, target);
      const next = target.querySelector(`button[data-step="${step}"]:not(:disabled)`) || target.querySelector('.matrix-player');
      next?.focus({ preventScroll: true });
    });
    button.dataset.step = step;
    return button;
  });
  pagination.append(controls[0], label, controls[1]);
  target.append(pagination);
}

function render(state) {
  if (active !== state) return;
  const view = buildOpponentMatrix(state.matches, state.annual);
  const { coverage } = view;
  state.view = view;
  const people = eligiblePlayers(state);
  const confirmedPeople = people.filter((row) => row.uid && state.annual.has(row.uid)).length;
  byId('bands-coverage').textContent = `${people.length} 位对手 · ${confirmedPeople} 位已核验当前年度分 · ${people.length - confirmedPeople} 位待核验 · ${coverage.matches} 盘单打`;
  replaceContent(matrix);
  if (!view.bands.length) {
    matrix.textContent = '暂无可分析的单打交手记录。';
    updateEnrichControl(state);
    updateSyncStatus(state);
    return;
  }
  if (!state.initialized) {
    const initial = [...view.bands].filter((band) => band.key !== 'unknown').sort((a, b) => b.matches - a.matches)[0];
    if (!state.open.size) state.open.add((initial || view.bands[0]).key);
    state.initialized = true;
  }
  for (const band of view.bands) {
    const details = document.createElement('details');
    details.className = 'matrix-band';
    details.dataset.band = band.key;
    if (band.key === 'unknown') details.classList.add('matrix-band-unknown');
    details.open = state.open.has(band.key);
    const summary = document.createElement('summary');
    const title = document.createElement('strong');
    title.textContent = band.label;
    const totals = document.createElement('span');
    totals.textContent = `${band.players.length} 位 · ${band.matches} 盘`;
    const form = document.createElement('span');
    form.textContent = `${band.wins} 胜 ${band.losses} 负`;
    const rate = document.createElement('span');
    rate.className = 'matrix-band-rate';
    rate.textContent = `${band.rate}%`;
    const track = document.createElement('span');
    track.className = 'matrix-band-track';
    track.setAttribute('aria-hidden', 'true');
    const bar = document.createElement('i');
    bar.style.width = `${band.rate}%`;
    track.append(bar);
    summary.append(title, totals, form, rate, track);
    const body = document.createElement('div');
    body.className = 'matrix-band-body';
    if (details.open) drawPage(state, band, body);
    details.append(summary, body);
    details.addEventListener('toggle', () => {
      if (!details.isConnected) return;
      if (details.open) {
        state.open.add(band.key);
        if (!body.hasChildNodes()) drawPage(state, band, body);
      } else state.open.delete(band.key);
    });
    matrix.append(details);
  }
  updateEnrichControl(state);
  updateSyncStatus(state);
}

async function checkBatch(state) {
  if (active !== state || state.fetching || state.paused || state.signal.aborted) return;
  const batch = pendingPlayers(state).slice(0, 3);
  if (!batch.length) {
    state.complete = true;
    render(state);
    return;
  }
  state.fetching = true;
  batch.forEach((row) => state.attempted.add(playerKey(row)));
  render(state);
  await Promise.all(batch.map(async (row) => {
    const name = state.directory.known(row.alias, row.uid);
    let found = await state.directory.lookup(name || row.alias, row.uid, { refresh: state.refresh });
    if (!found && name && name !== row.alias && !state.signal.aborted) {
      found = await state.directory.lookup(row.alias, row.uid, { refresh: state.refresh });
    }
    state.processed.add(playerKey(row));
    if (active !== state || state.signal.aborted || !found) return;
    const verifiedUid = row.uid || found.uid;
    // A UID-less row can be promoted after an unambiguous alias lookup. This
    // lets the next render place its whole history in the verified band.
    const accepted = ingestVerified(state, verifiedUid, found);
    if (accepted && !row.uid && /^[1-9]\d{0,11}$/u.test(String(verifiedUid))) {
      for (const match of state.matches) {
        if (!match.oppUid && match.opponent === row.alias) match.oppUid = String(verifiedUid);
      }
    }
  }));
  if (active !== state || state.signal.aborted) return;
  state.fetching = false;
  storeRows(state);
  state.complete = !pendingPlayers(state).length;
  render(state);
  if (!state.complete && !state.paused) setTimeout(() => { void checkBatch(state); }, 0);
}

function toggleEnrichment() {
  const state = active;
  if (!state || state.signal.aborted) return;
  if (state.paused) {
    state.paused = false;
    render(state);
    if (!state.fetching) void checkBatch(state);
    return;
  }
  if (state.fetching) {
    state.paused = true;
    updateEnrichControl(state);
    updateSyncStatus(state);
    return;
  }
  if (state.complete) {
    state.attempted.clear();
    state.processed.clear();
    state.refresh = true;
    state.complete = false;
  }
  state.paused = false;
  render(state);
  void checkBatch(state);
}

enrich.addEventListener('click', toggleEnrichment);

export function showOpponentMatrix(matches, directory, signal, openRecords) {
  clearTimeout(redrawTimer);
  const state = { matches, directory, signal, openRecords, annual: new Map(), open: new Set(), pages: new Map(),
    attempted: new Set(), processed: new Set(), refresh: false, fetching: false, paused: false, complete: false, initialized: false };
  active = state;
  byId('matrix-sync-status').textContent = '';
  try { mergeRows(state, JSON.parse(localStorage.getItem(CACHE_KEY) || '{}')); } catch { /* ignore invalid cache */ }
  render(state);
  setTimeout(() => { void checkBatch(state); }, 0);
}

export function updateOpponentAnnual(uid, row, directory) {
  const state = active;
  if (!state || state.directory !== directory || state.signal.aborted || !ingestVerified(state, uid, row)) return;
  clearTimeout(redrawTimer);
  redrawTimer = setTimeout(() => {
    if (active !== state) return;
    storeRows(state);
    render(state);
  }, 180);
}

export function getOpponentMatrixSnapshot() {
  return active?.view || null;
}
