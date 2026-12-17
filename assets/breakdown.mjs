/** Audit the observable pieces of the ChinaTT annual rating. */

const DAY_MS = 24 * 60 * 60 * 1000;

export const AWARD_ROWS = Object.freeze([
  Object.freeze({ min: 0, max: 19, award: null }),
  Object.freeze({ min: 20, max: 29, award: 50 }),
  Object.freeze({ min: 30, max: 119, award: 60 }),
  Object.freeze({ min: 120, max: 239, award: 70 }),
  Object.freeze({ min: 240, max: 359, award: 80 }),
  Object.freeze({ min: 360, max: 479, award: 90 }),
  Object.freeze({ min: 480, max: null, award: 100 })
]);

function text(value) {
  return String(value ?? '').trim();
}

function numberValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const raw = text(value);
  if (!raw || raw === '-') return null;
  const valueAsNumber = Number(raw);
  return Number.isFinite(valueAsNumber) ? valueAsNumber : null;
}

function dateValue(value) {
  const date = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) return null;
  const timestamp = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) {
    return null;
  }
  return date;
}

function addDays(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString().slice(0, 10);
}

function isDoubles(value) {
  if (typeof value === 'boolean') return value;
  return ['true', '1', 'yes'].includes(text(value).toLowerCase());
}

function normalizeMatch(raw, index) {
  if (!raw || typeof raw !== 'object') return null;
  const date = dateValue(raw.date || raw.rawDate);
  const myGames = numberValue(raw.myGames ?? raw.myScore);
  const oppGames = numberValue(raw.oppGames ?? raw.oppScore);
  if (!date || myGames === null || oppGames === null || myGames === oppGames) return null;
  if (myGames < 0 || oppGames < 0) return null;

  const explicitOpponentRating = raw.oppPreRating;
  return {
    id: text(raw.id || raw.gameId) || `row-${index + 1}`,
    eventId: text(raw.eventId || raw.eventid),
    date,
    title: text(raw.title),
    opponent: text(raw.opponent || raw.opponentName),
    oppUid: text(raw.oppUid),
    teammate: text(raw.teammate || raw.teammateName),
    opponentTeammate: text(raw.opponentTeammate || raw.opponentTeammateName),
    doubles: isDoubles(raw.doubles),
    myGames,
    oppGames,
    delta: numberValue(raw.delta ?? raw.scoreChange),
    oppPreRating: numberValue(explicitOpponentRating)
  };
}

function normalizeMatches(matches) {
  if (!Array.isArray(matches)) throw new Error('战绩数据必须是数组');
  return matches.map(normalizeMatch).filter(Boolean);
}

function singles(matches) {
  return matches.filter((match) => !match.doubles);
}

function annualAward(count) {
  const row = AWARD_ROWS.find((item) => count >= item.min && (item.max === null || count <= item.max));
  return row ? row.award : 0;
}

function nextAward(count) {
  const row = AWARD_ROWS.find((item) => item.min > count);
  return row || null;
}

function profileNumber(profile, names) {
  for (const name of names) {
    const value = numberValue(profile?.[name]);
    if (value !== null && value > 0) return value;
  }
  return null;
}

/**
 * Audit the observable pieces of the latest annual score.
 *
 * `residual` is the unexplained official remainder. It combines unpublished
 * honour and AI/manual adjustments and must not be presented as one known
 * component.
 */
export function annualAudit(matches, profile = {}, today) {
  const normalizedToday = dateValue(today || new Date().toISOString().slice(0, 10));
  if (!normalizedToday) throw new Error('年度审计日期必须是有效的 YYYY-MM-DD 日期');
  const cutoff = addDays(normalizedToday, -364);
  const horizon = addDays(cutoff, 29);
  const rows = singles(normalizeMatches(matches)).filter((match) => (
    match.date >= cutoff && match.date <= normalizedToday
  ));
  const settledRows = rows.filter((match) => match.delta !== null);
  const largeLosses = settledRows.filter((match) => match.delta <= -30);
  const count = rows.length;
  const settled = settledRows.length;
  const unsettled = count - settled;
  const grossLoss = largeLosses.reduce((sum, match) => sum - match.delta, 0);
  const ratio = largeLosses.length ? settled / largeLosses.length : null;
  const current = profileNumber(profile, ['score', 'current', 'currentScore']);
  const peak = profileNumber(profile, ['last12MaxScore', 'maxscore12month', 'peak']);
  const official = profileNumber(profile, ['yearMaxScore', 'annual', 'annualScore']);
  const direct = current !== null && current > 2900;
  let coefficient = 0;
  let adjustment = 0;
  let status = 'ok';
  if (settled < 20 && !direct) {
    status = 'insufficient';
    coefficient = null;
    adjustment = null;
  } else if (!direct && largeLosses.length) {
    if (ratio <= 10) {
      status = 'review';
      coefficient = null;
      adjustment = null;
    } else if (ratio > 10 && ratio <= 20) {
      coefficient = 0.6;
      adjustment = coefficient * grossLoss;
    } else if (ratio > 20 && ratio <= 30) {
      coefficient = 0.4;
      adjustment = coefficient * grossLoss;
    } else if (ratio > 30 && ratio < 40) {
      coefficient = 0.2;
      adjustment = coefficient * grossLoss;
    }
  }
  const award = settled >= 20 ? annualAward(settled) : null;
  const next = nextAward(settled);
  const residual = !direct && award !== null && official !== null && peak !== null && adjustment !== null
    ? official - peak - adjustment + award
    : null;
  return {
    count,
    settled,
    unsettled,
    grossLoss,
    largeLosses,
    ratio,
    coefficient,
    adjustment,
    award,
    peak,
    official,
    residual,
    next: next ? next.min : null,
    expiring: settledRows.filter((match) => match.date <= horizon).length,
    nextReward: next ? next.award : null,
    remaining: next ? next.min - settled : null,
    thresholdRows: AWARD_ROWS,
    direct,
    current,
    status,
    cutoff,
    today: normalizedToday
  };
}
