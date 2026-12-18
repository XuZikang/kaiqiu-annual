/**
 * Historical match insights for records returned by the Kaiqiu player API.
 *
 * This module is deliberately independent of the network and UI. It accepts
 * the normalized rows returned by the live player endpoint, so the same
 * analysis can be run on a cached snapshot or in a browser.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const AWARD_THRESHOLDS = Object.freeze([20, 30, 120, 240, 360, 480]);

function text(value) {
  return String(value ?? '').trim();
}

function finiteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const candidate = text(value);
  if (!candidate || candidate === '-') return null;
  const number = Number(candidate);
  return Number.isFinite(number) ? number : null;
}

function integerId(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function isDoubles(value) {
  if (typeof value === 'boolean') return value;
  const normalized = text(value).toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

function validDate(value) {
  const date = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) return null;
  const timestamp = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(timestamp)) return null;
  const normalized = new Date(timestamp).toISOString().slice(0, 10);
  return normalized === date ? date : null;
}

function dateValue(date) {
  return Date.parse(`${date}T00:00:00Z`);
}

function addDays(date, days) {
  return new Date(dateValue(date) + days * DAY_MS).toISOString().slice(0, 10);
}

function stats(rows) {
  let wins = 0;
  let losses = 0;
  let delta = 0;
  let settled = 0;
  for (const row of rows) {
    if (row.myGames > row.oppGames) wins += 1;
    if (row.myGames < row.oppGames) losses += 1;
    if (row.delta !== null) {
      delta += row.delta;
      settled += 1;
    }
  }
  const count = rows.length;
  return {
    count,
    wins,
    losses,
    rate: count ? Number(((wins / count) * 100).toFixed(1)) : 0,
    delta,
    settled
  };
}

function normalize(raw, index) {
  if (!raw || typeof raw !== 'object') return null;
  const date = validDate(raw.date || raw.rawDate);
  const myGames = finiteNumber(raw.myGames ?? raw.myScore);
  const oppGames = finiteNumber(raw.oppGames ?? raw.oppScore);
  if (!date || myGames === null || oppGames === null || myGames === oppGames) return null;
  if (myGames < 0 || oppGames < 0) return null;
  return {
    id: text(raw.id || raw.gameId) || `row-${index + 1}`,
    eventId: text(raw.eventId || raw.eventid),
    date,
    title: text(raw.title),
    opponent: text(raw.opponent || raw.opponentName),
    oppUid: text(raw.oppUid),
    teammate: text(raw.teammate || raw.teammateName),
    opponentTeammate: text(raw.opponentTeammate || raw.opponentTeammateName),
    oppPreRating: Number.isInteger(finiteNumber(raw.oppPreRating)) && Number(raw.oppPreRating) > 0
      ? Number(raw.oppPreRating) : null,
    doubles: isDoubles(raw.doubles),
    myGames,
    oppGames,
    delta: finiteNumber(raw.delta ?? raw.scoreChange)
  };
}

function sortRows(rows) {
  return [...rows].sort((left, right) => (
    right.date.localeCompare(left.date) || integerId(right.id) - integerId(left.id)
  ));
}

function eventSummary(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const key = row.eventId || `${row.date}:${row.title}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  return [...grouped.entries()].map(([eventId, eventRows]) => {
    const first = sortRows(eventRows)[eventRows.length - 1] || eventRows[0];
    return {
      eventId,
      title: first.title,
      date: first.date,
      ...stats(eventRows)
    };
  });
}

function bestOrWorst(rows, pick) {
  const summaries = eventSummary(rows.filter((row) => !row.doubles));
  if (!summaries.length) return null;
  return summaries.sort((left, right) => (
    pick === 'best'
      ? right.delta - left.delta || right.wins - left.wins || right.count - left.count
      : left.delta - right.delta || left.wins - right.wins || right.count - left.count
  ))[0];
}

function monthStats(rows, today) {
  const result = [];
  const currentMonth = Date.parse(`${today.slice(0, 7)}-01T00:00:00Z`);
  for (let offset = 5; offset >= 0; offset -= 1) {
    const monthDate = new Date(currentMonth);
    monthDate.setUTCMonth(monthDate.getUTCMonth() - offset);
    const month = monthDate.toISOString().slice(0, 7);
    result.push({ month, ...stats(rows.filter((row) => row.date.slice(0, 7) === month)) });
  }
  return result;
}

function nextThreshold(count) {
  const threshold = AWARD_THRESHOLDS.find((value) => count < value);
  return threshold === undefined ? null : threshold - count;
}

function rollingStats(singles, today) {
  const cutoff = addDays(today, -364);
  const horizon = addDays(cutoff, 29);
  const rows = singles.filter((row) => row.date >= cutoff && row.date <= today);
  const settledRows = rows.filter((row) => row.delta !== null);
  return {
    count: rows.length,
    settled: settledRows.length,
    largeLosses: settledRows.filter((row) => row.delta <= -30).length,
    toNext: nextThreshold(settledRows.length),
    thresholdsExpire: settledRows.filter((row) => row.date >= cutoff && row.date <= horizon).length
  };
}

function rivalStats(singles) {
  const grouped = new Map();
  for (const row of singles) {
    const key = row.oppUid || row.opponent;
    if (!key) continue;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  return [...grouped.values()]
    .filter((rows) => rows.length > 1)
    .map((rows) => {
      const first = rows[0];
      return { opponent: first.opponent, oppUid: first.oppUid, ...stats(rows) };
    })
    .sort((left, right) => right.count - left.count || right.rate - left.rate || left.opponent.localeCompare(right.opponent, 'zh'));
}

function partnerStats(doubles) {
  const grouped = new Map();
  for (const match of doubles) {
    if (!match.teammate || match.teammate === '0') continue;
    if (!grouped.has(match.teammate)) grouped.set(match.teammate, []);
    grouped.get(match.teammate).push(match);
  }
  return Array.from(grouped, ([partner, rows]) => ({ partner, ...stats(rows) }));
}

/**
 * Analyze normalized Kaiqiu match rows.
 *
 * Rows without a valid date or a decisive score are ignored. A missing score
 * delta remains visible as an unsettled match, allowing the UI to distinguish
 * a recorded result from a settled rating update.
 */
export function analyzeHistory(rawRows, today = new Date().toISOString().slice(0, 10)) {
  if (!Array.isArray(rawRows)) throw new Error('战绩数据必须是数组');
  const currentDate = validDate(today);
  if (!currentDate) throw new Error('分析日期必须是有效的 YYYY-MM-DD 日期');
  const matches = sortRows(rawRows.map(normalize).filter(Boolean));
  const singles = matches.filter((row) => !row.doubles);
  const doubles = matches.filter((row) => row.doubles);
  const recent = singles.slice(0, 20);
  const previous = singles.slice(20, 40);
  const monthRows = monthStats(singles, currentDate);
  return {
    matches,
    total: stats(matches),
    singles: stats(singles),
    doubles: stats(doubles),
    recent: stats(recent),
    previous: stats(previous),
    monthly: monthRows,
    doublesMonthly: monthStats(doubles, currentDate),
    partners: partnerStats(doubles),
    bestEvent: bestOrWorst(singles, 'best'),
    worstEvent: bestOrWorst(singles, 'worst'),
    rolling: rollingStats(singles, currentDate),
    rivals: rivalStats(singles)
  };
}

export function mergeMatchHistory(liveRows, savedRows) {
  const saved = new Map();
  for (const row of savedRows) {
    const id = text(row?.gameId || row?.id);
    if (id && id !== '0') saved.set(id, row);
  }
  const current = new Set();
  const combined = liveRows.map((row) => {
    const id = text(row?.gameId || row?.id);
    if (!id || id === '0') return row;
    current.add(id);
    const prior = saved.get(id);
    const recorded = finiteNumber(row.oppPreRating);
    const pre = finiteNumber(prior?.oppPreRating);
    return !(recorded > 0) && pre > 0 && text(row.oppUid) === text(prior.oppUid)
      ? { ...row, oppPreRating: pre } : row;
  });
  const recovered = [...saved].filter(([id]) => !current.has(id)).map(([, row]) => row);
  return { rows: [...combined, ...recovered], added: recovered.length };
}
