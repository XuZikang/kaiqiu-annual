/**
 * Current-anchored rating history.
 *
 * This module deliberately does not make network requests and does not use
 * the current rating of an opponent.  The caller supplies the player's
 * verified rating at `asOf` (or an archived rating explicitly labelled by
 * the caller), and this module rewinds only the player's own settled singles
 * deltas from that anchor.
 */

function text(value) {
  return String(value ?? '').trim();
}

function numberValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const raw = text(value);
  if (!raw || raw === '-' || raw === '—') return null;
  const number = Number(raw);
  return Number.isFinite(number) ? number : null;
}

function validDate(value) {
  const date = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(timestamp)) return null;
  return new Date(timestamp).toISOString().slice(0, 10) === date ? date : null;
}

function isDoubles(value) {
  if (typeof value === 'boolean') return value;
  return ['true', '1', 'yes'].includes(text(value).toLowerCase());
}

function normalizeMatch(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const date = validDate(raw.date || raw.rawDate);
  const myGames = numberValue(raw.myGames ?? raw.myScore);
  const oppGames = numberValue(raw.oppGames ?? raw.oppScore);
  if (!date || myGames === null || oppGames === null) return null;
  if (myGames < 0 || oppGames < 0 || myGames === oppGames) return null;

  return {
    date,
    doubles: isDoubles(raw.doubles),
    myGames,
    oppGames,
    delta: numberValue(raw.delta ?? raw.scoreChange)
  };
}

function normalizeOptions(options = {}) {
  const reported = numberValue(options.current);
  const current = reported > 0 ? reported : null;
  const asOf = validDate(options.asOf);
  const from = validDate(options.from);
  if (!asOf) throw new Error('asOf 必须是有效的 YYYY-MM-DD 日期');
  if (!from) throw new Error('from 必须是有效的 YYYY-MM-DD 日期');
  if (from > asOf) throw new Error('from 不能晚于 asOf');
  return { current, asOf, from };
}

function inWindow(match, from, asOf) {
  return match.date >= from && match.date <= asOf;
}

function dailyGroups(rows) {
  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.date)) grouped.set(row.date, []);
    grouped.get(row.date).push(row);
  }
  return grouped;
}

function dailySummary(rows) {
  let delta = 0;
  let count = 0;
  let missing = 0;
  for (const row of rows) {
    if (row.delta === null) {
      missing += 1;
      continue;
    }
    delta += row.delta;
    count += 1;
  }
  return { delta, count, missing };
}

function dailyRecords(rows) {
  return Array.from(dailyGroups(rows), ([date, matches]) => ({ date, ...dailySummary(matches) }))
    .sort((left, right) => right.date.localeCompare(left.date));
}

function buildTrend(days, current, from, asOf) {
  let settled = 0;
  let missing = 0;
  let net = 0;
  for (const entry of days) {
    settled += entry.count;
    missing += entry.missing;
    net += entry.delta;
  }
  if (current === null) return { points: [], settled, missing, net };

  // Historical points use the available deltas. The UI identifies them as
  // estimates and reports the number of missing deltas in the interval.
  let anchor = current;
  const pointsDesc = [];
  for (const { date, count, delta } of days) {
    if (count || date === asOf) pointsDesc.push({ date, delta, count, rating: anchor });
    anchor -= delta;
  }
  const points = pointsDesc.reverse();
  if (settled && from !== asOf) points.unshift({ date: from, delta: 0, count: 0, rating: anchor });
  if (points[points.length - 1]?.date !== asOf) {
    points.push({ date: asOf, delta: 0, count: 0, rating: current });
  }

  return { points, settled, missing, net };
}

/** Rewind available singles deltas from the reported endpoint. */
export function analyzeRatings(matches, options = {}) {
  if (!Array.isArray(matches)) throw new Error('战绩数据必须是数组');
  const { current, asOf, from } = normalizeOptions(options);
  const rows = matches.map(normalizeMatch)
    .filter((row) => row && !row.doubles && inWindow(row, from, asOf));
  return buildTrend(dailyRecords(rows), current, from, asOf);
}
