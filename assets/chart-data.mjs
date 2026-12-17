/**
 * Chart-ready summaries for normalized Kaiqiu match history.
 *
 * This module intentionally has no network or DOM dependencies.  The caller
 * supplies the rows already returned by the history normalizer and can use
 * the result for both the monthly heatmap and the trend charts.
 */

const UNKNOWN_EVENTS = new Set(['0', '-', '—', 'unknown', 'null', 'undefined']);
const DAY = 86400000;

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

/**
 * Validate a calendar date without allowing local-timezone normalization.
 */
function validDate(value) {
  const date = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(timestamp)) return null;
  const normalized = new Date(timestamp).toISOString().slice(0, 10);
  return normalized === date ? date : null;
}

function monthKey(date) {
  return date.slice(0, 7);
}

function addDays(date, count) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + count * DAY).toISOString().slice(0, 10);
}

function weekStart(date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

function weekRows(from, to) {
  const result = [];
  for (let monday = weekStart(from); monday <= to; monday = addDays(monday, 7)) {
    const sunday = addDays(monday, 6);
    result.push({
      monday, start: monday < from ? from : monday, end: sunday > to ? to : sunday,
      matches: 0, events: 0
    });
  }
  return result;
}

function addMonths(month, offset) {
  const [year, monthNumber] = month.split('-').map(Number);
  const value = year * 12 + (monthNumber - 1) + offset;
  const nextYear = Math.floor(value / 12);
  const nextMonth = value % 12;
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth + 1).padStart(2, '0')}`;
}

function isDoubles(value) {
  if (typeof value === 'boolean') return value;
  const normalized = text(value).toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

function knownEventId(value) {
  const id = text(value);
  // These values are used by some API/cached rows as a placeholder rather
  // than as an actual event identifier.
  return id && !UNKNOWN_EVENTS.has(id.toLowerCase()) ? id : null;
}

function normalizeRow(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const date = validDate(raw.date || raw.rawDate);
  const myGames = finiteNumber(raw.myGames ?? raw.myScore);
  const oppGames = finiteNumber(raw.oppGames ?? raw.oppScore);
  if (!date || myGames === null || oppGames === null || myGames === oppGames) return null;
  return {
    date,
    eventId: knownEventId(raw.eventId ?? raw.eventid),
    doubles: isDoubles(raw.doubles),
    myGames,
    oppGames,
    delta: finiteNumber(raw.delta ?? raw.scoreChange)
  };
}

function emptyMonth(month) {
  return {
    month,
    events: 0,
    matches: 0,
    singles: { count: 0, wins: 0, losses: 0, rate: null },
    doubles: { count: 0, wins: 0, losses: 0, rate: null }
  };
}

function monthRows(fromMonth, toMonth) {
  const result = [];
  let month = fromMonth;
  while (month <= toMonth) {
    result.push(emptyMonth(month));
    month = addMonths(month, 1);
  }
  return result;
}

function selectedByType(row, type) {
  return type === 'all' || (type === 'singles' && !row.doubles) || (type === 'doubles' && row.doubles);
}

function normalizeMonthLimit(monthLimit) {
  const value = Number(monthLimit);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error('monthLimit 必须是非负整数');
  }
  return value;
}

function normalizeType(type) {
  const value = text(type || 'all').toLowerCase();
  if (!['all', 'singles', 'doubles'].includes(value)) {
    throw new Error('type 必须是 all、singles 或 doubles');
  }
  return value;
}

/**
 * Build weekly heatmap counts and monthly win-rate summaries.
 *
 * `type` changes only `events` and `matches`, which are the heatmap measures;
 * the singles/doubles split remains available for the win-rate chart.
 */
export function buildChartData(
  normalizedRows,
  todayCopy = new Date().toISOString().slice(0, 10),
  monthLimit = 12,
  type = 'all'
) {
  if (!Array.isArray(normalizedRows)) throw new Error('标准化战绩必须是数组');
  const today = validDate(todayCopy);
  if (!today) throw new Error('分析日期必须是有效的 YYYY-MM-DD 日期');
  const limit = normalizeMonthLimit(monthLimit);
  const selectedType = normalizeType(type);
  const rows = normalizedRows.map(normalizeRow).filter(Boolean);
  const visibleRows = rows.filter((row) => row.date <= today);
  const currentMonth = monthKey(today);

  let fromMonth;
  if (limit > 0) {
    fromMonth = addMonths(currentMonth, -(limit - 1));
  } else {
    const firstMonth = visibleRows.reduce((earliest, row) => (
      !earliest || row.date < earliest ? row.date : earliest
    ), '');
    fromMonth = firstMonth ? monthKey(firstMonth) : currentMonth;
  }
  const from = `${fromMonth}-01`;
  const to = today;
  const months = monthRows(fromMonth, currentMonth);
  const monthIndex = new Map(months.map((month, index) => [month.month, index]));
  const eventIds = months.map(() => new Set());
  const weeks = weekRows(from, to);
  const weekIndex = new Map(weeks.map((week, index) => [week.monday, index]));
  const weeklyEvents = weeks.map(() => new Set());

  for (const row of visibleRows) {
    const index = monthIndex.get(monthKey(row.date));
    if (index === undefined) continue;
    const month = months[index];
    const section = row.doubles ? month.doubles : month.singles;
    section.count++;
    if (row.myGames > row.oppGames) section.wins++;
    else section.losses++;
    if (selectedByType(row, selectedType)) {
      month.matches++;
      if (row.eventId) eventIds[index].add(row.eventId);
      const week = weekIndex.get(weekStart(row.date));
      weeks[week].matches++;
      if (row.eventId) weeklyEvents[week].add(row.eventId);
    }
  }
  for (const [index, month] of months.entries()) {
    month.events = eventIds[index].size;
    month.singles.rate = month.singles.count
      ? Number(((month.singles.wins / month.singles.count) * 100).toFixed(1)) : null;
    month.doubles.rate = month.doubles.count
      ? Number(((month.doubles.wins / month.doubles.count) * 100).toFixed(1)) : null;
  }
  weeks.forEach((week, index) => { week.events = weeklyEvents[index].size; });
  return { from, to, months, weeks };
}
