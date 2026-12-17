const WEEK = 7 * 86400000;
const CHINA_OFFSET = 8 * 3600000;
const validUid = (uid) => /^[1-9]\d{0,11}$/u.test(String(uid ?? ''));

export function officialWeekStart(at) {
  const local = new Date(at + CHINA_OFFSET);
  const sinceTuesday = (local.getUTCDay() + 5) % 7;
  const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - sinceTuesday, 12) - CHINA_OFFSET;
  return start > at ? start - WEEK : start;
}

export function currentAnnualRow(raw, now = Date.now()) {
  const annual = Number(raw?.annual);
  const seen = Date.parse(raw?.observedAt);
  if (!Number.isSafeInteger(annual) || annual <= 0 || annual >= 10000 ||
      !Number.isFinite(seen) || seen < officialWeekStart(now) || seen > now + 300000) return null;
  return { name: String(raw.name ?? '').trim(), annual, observedAt: new Date(seen).toISOString() };
}

function roundRate(wins, count) {
  return count ? Number((100 * wins / count).toFixed(1)) : 0;
}

function opponentIdentity(game) {
  const uid = validUid(game.oppUid) ? String(game.oppUid) : '';
  const alias = String(game.opponent ?? '').trim();
  return { key: uid ? `uid:${uid}` : alias ? `alias:${alias}` : `unknown:${game.id}`, uid, alias };
}

export function buildOpponentMatrix(matches, annualRows) {
  const groups = new Map();
  const players = new Map();
  const coverage = { matches: 0, players: 0, annual: 0, unknown: 0 };
  for (const game of matches) {
    if (game.doubles) continue;
    const person = opponentIdentity(game);
    if (!players.has(person.key)) players.set(person.key, { ...person, matches: 0 });
    players.get(person.key).matches++;
    const lookup = annualRows.get(person.uid);
    // The matrix describes each opponent's current annual rating. Historical
    // pre-match ratings are deliberately ignored so one opponent cannot be
    // split across multiple bands as their rating changes over time.
    const value = lookup?.annual;
    const source = value ? 'annual' : 'unknown';
    const low = value ? Math.floor(value / 100) * 100 : null;
    const key = low === null ? 'unknown' : String(low);
    if (!groups.has(key)) groups.set(key, { key, low, label: low === null ? '待核实' : `${low}–${low + 99}`, matches: 0, wins: 0, players: new Map() });
    const group = groups.get(key);
    if (!group.players.has(person.key)) group.players.set(person.key, {
      ...person, name: lookup?.name || '', wins: 0, losses: 0, ids: [], annual: 0, unknown: 0,
      score: null, observedAt: null
    });
    const cell = group.players.get(person.key);
    const won = Number(game.myGames > game.oppGames);
    cell.wins += won;
    cell.losses += 1 - won;
    cell.ids.push(game.id);
    cell[source]++;
    if (value) {
      cell.score = value;
    }
    if (source === 'annual') cell.observedAt = lookup.observedAt;
    group.matches++;
    group.wins += won;
    coverage.matches++;
    coverage[source]++;
  }
  coverage.players = players.size;
  const bands = Array.from(groups.values()).sort((a, b) => (a.low ?? Infinity) - (b.low ?? Infinity))
    .map((group) => ({ ...group, losses: group.matches - group.wins, rate: roundRate(group.wins, group.matches),
      players: Array.from(group.players.values()).sort((a, b) => b.ids.length - a.ids.length || a.key.localeCompare(b.key))
        .map((row) => ({ ...row, rate: roundRate(row.wins, row.ids.length) }))
    }));
  return { bands, coverage, players: Array.from(players.values()).sort((a, b) => b.matches - a.matches) };
}
