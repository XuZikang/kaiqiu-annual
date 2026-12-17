import { AWARD_ROWS, annualAudit } from './breakdown.mjs?v=5';
import { officialWeekStart } from './opponent-matrix.mjs?v=16';

const DAY = 86400000;
const CHINA_OFFSET = 8 * 3600000;
const localDate = (at) => new Date(at + CHINA_OFFSET).toISOString().slice(0, 10);

// Clamp the day at month end (Jan 31 -> Feb 28/29), preserving Beijing time.
function oneMonthLater(at) {
  const date = new Date(at + CHINA_OFFSET);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.valueOf() - CHINA_OFFSET;
}

/** Project existing settled singles only; requirements are cumulative from now. */
export function participationForecast(matches, now = Date.now()) {
  if (!Number.isFinite(now)) throw new Error('预测时点必须是有效时间戳');
  const today = localDate(now);
  const current = annualAudit(matches, {}, today);
  const tiers = AWARD_ROWS.filter((row) => row.award !== null);
  const tier = tiers.find((row) => current.settled >= row.min && (row.max === null || current.settled <= row.max));
  const next = tiers.find((row) => row.min > current.settled) || null;
  const end = oneMonthLater(now);
  // Exclude future-dated records even when they precede a projected update.
  const known = matches.filter((match) => String(match?.date || match?.rawDate || '') <= today);
  const rows = [];
  for (let at = officialWeekStart(now) + 7 * DAY; at <= end; at += 7 * DAY) {
    const date = localDate(at);
    const retained = annualAudit(known, {}, date).settled;
    rows.push({
      at, date, retained, expired: current.settled - retained,
      award: retained >= 20 ? remainingAward(retained) : null,
      maintain: tier ? Math.max(0, tier.min - retained) : null,
      advance: next ? Math.max(0, next.min - retained) : null
    });
  }
  return {
    today, through: localDate(end), count: current.settled, unconfirmed: current.unsettled,
    award: tier?.award ?? null, minimum: tier?.min ?? null,
    nextAward: next?.award ?? null, nextMinimum: next?.min ?? null, rows
  };
}

function remainingAward(count) {
  return AWARD_ROWS.find((row) => count >= row.min && (row.max === null || count <= row.max))?.award ?? null;
}
