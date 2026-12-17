// Browser-side counterpart of annual_stats.py and annual/story.py.
// It intentionally accepts the already-minimized video payload so a static
// Pages build can calculate the same annual profile without a server.

export const THRESHOLD = [70, 75, 70, 50];

const TYPE_NAMES = {
  STAR: '逆风追分手', STAP: '孤勇远征者', STFR: '宿敌终结者', STFP: '球馆修行者',
  SBAR: '闪电突击手', SBAP: '流浪挑战者', SBFR: '复仇剑客', SBFP: '随缘球侠',
  DTAR: '团战领航员', DTAP: '球馆外交家', DTFR: '团队定海针', DTFP: '黄金搭档',
  DBAR: '团战奇兵', DBAP: '快乐组局王', DBFR: '默契猎手', DBFP: '松弛感大师'
};

const COMMENTS = {
  STAR: ['你的超能力，是无论输赢，', '都愿意再打一场。'],
  STAP: ['陌生对手，都是路标。', '你在远征中蓄力。'],
  STFR: ['熟面孔，也有新答案。', '你的反弹来自较量。'],
  STFP: ['重复交手，慢慢升级。', '稳定本身就是力量。'],
  SBAR: ['登场不多，冲击很强。', '每次出手都带着火花。'],
  SBAP: ['自由出发，随处挑战。', '下一站仍有新对手。'],
  SBFR: ['老对手，等你翻盘。', '下次见面再过几招。'],
  SBFP: ['偶尔出场，也有故事。', '熟悉的球馆很舒服。'],
  DTAR: ['并肩作战，也敢远征。', '低谷过后又见涨分。'],
  DTAP: ['换个搭档，再开一局。', '隔着球网也能交朋友。'],
  DTFR: ['默契，是反弹的底牌。', '老搭档让你更稳。'],
  DTFP: ['好搭档，值得慢慢磨。', '默契要在球台上生长。'],
  DBAR: ['偶尔组队，也能突击。', '你是团队的奇兵。'],
  DBAP: ['约球先于输赢。', '热闹本身就是收获。'],
  DBFR: ['老搭档，一起再战。', '熟悉配合也能猎分。'],
  DBFP: ['轻松组局，快乐开打。', '球友就是最好的奖杯。']
};

const text = (value) => String(value || '').trim();

function number(value) {
  if (typeof value === 'boolean') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const raw = text(value);
  if (!raw || ['-', '—', 'null', 'None'].includes(raw)) return null;
  const result = Number(raw);
  return Number.isFinite(result) ? result : null;
}

function integer(value) {
  const result = number(value);
  return result !== null && Number.isInteger(result) ? result : null;
}

function validDate(value) {
  const raw = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [year, month, day] = raw.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day) return null;
  return raw;
}

function bool(value) {
  if (typeof value === 'boolean') return value;
  return new Set(['1', 'true', 'yes', 'y', '是']).has(text(value).toLowerCase());
}

function clone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function normalizeRows(data, cutoff) {
  const rawRows = data && Array.isArray(data.matches) ? data.matches : [];
  const cutoffYear = Number(cutoff.slice(0, 4));
  const unique = new Map();
  const fallbackSeen = new Set();
  rawRows.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
    const parsed = validDate(raw.date || raw.rawDate);
    if (!parsed || Number(parsed.slice(0, 4)) !== cutoffYear || parsed > cutoff) return;
    const mine = number(raw.myScore);
    const theirs = number(raw.oppScore);
    if (mine === null || theirs === null || !Number.isInteger(mine) || !Number.isInteger(theirs)
      || mine < 0 || theirs < 0 || mine === theirs) return;
    const row = clone(raw);
    row.date = parsed;
    row.doubles = bool(raw.doubles);
    row.win = mine > theirs;
    row.scoreChange = integer(raw.scoreChange);
    row.myScore = mine;
    row.oppScore = theirs;
    const gameId = text(raw.gameId || raw.id);
    if (gameId) {
      const key = `id:${gameId}`;
      if (unique.has(key)) return;
      unique.set(key, row);
      return;
    }
    const fallback = JSON.stringify([
      parsed, row.doubles, row.myScore, row.oppScore,
      text(raw.oppUid || raw.opponentName), text(raw.selfName)
    ]);
    if (fallbackSeen.has(fallback)) return;
    fallbackSeen.add(fallback);
    row.gameId = `row-${index + 1}`;
    unique.set(`row:${index + 1}`, row);
  });
  return [...unique.values()].sort((a, b) => {
    const dateOrder = a.date.localeCompare(b.date);
    return dateOrder || text(a.gameId).localeCompare(text(b.gameId));
  });
}

function monthlyDelta(rows, monthCount) {
  return Array.from({ length: monthCount }, (_, index) => {
    const month = index + 1;
    const changes = rows.filter((row) => !row.doubles && Number(row.date.slice(5, 7)) === month)
      .map((row) => row.scoreChange);
    return changes.some((value) => value === null) ? null : changes.reduce((sum, value) => sum + value, 0);
  });
}

function lastDay(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function shortRecovery(delta, cutoff) {
  const year = Number(cutoff.slice(0, 4));
  const month = Number(cutoff.slice(5, 7));
  const day = Number(cutoff.slice(8, 10));
  const complete = month - (day < lastDay(year, month) ? 1 : 0);
  const losses = [];
  for (let index = 0; index < Math.max(0, complete - 1); index += 1) {
    const value = delta[index];
    const next = delta[index + 1];
    if (value !== null && value < 0 && next !== null) {
      losses.push([-value, Math.min(-value, Math.max(next, 0))]);
    }
  }
  return {
    recovered: losses.reduce((sum, pair) => sum + pair[1], 0),
    lost: losses.reduce((sum, pair) => sum + pair[0], 0),
    months: losses.length,
    observedLossMonths: delta.filter((value) => value !== null && value < 0).length
  };
}

function commentary(code) {
  return code.includes('?') ? ['样本还在积累中，', '再多打几场就会更清晰。']
    : [...(COMMENTS[code] || ['你的球风已经显现，', '下一场继续写下去。'])];
}

function title(code, rows) {
  return code.includes('?') || rows.length < 20 ? '探索期球员' : (TYPE_NAMES[code] || '探索期球员');
}

function short(value, length = 14) {
  const result = String(value || '').trim().split(/\s+/).filter(Boolean).join(' ');
  return result.length <= length ? result : `${result.slice(0, length - 1)}…`;
}

function positiveInteger(value) {
  const result = number(value);
  return result !== null && Number.isInteger(result) && result > 0 ? result : null;
}

function monthDay(day) {
  return `${Number(day.slice(5, 7))} 月 ${Number(day.slice(8, 10))} 日`;
}

function record(rows) {
  const wins = rows.reduce((sum, row) => sum + (row.win ? 1 : 0), 0);
  return `${wins} 胜 ${rows.length - wins} 负`;
}

function net(rows) {
  if (!rows.length || rows.some((row) => row.scoreChange === null)) return null;
  return rows.reduce((sum, row) => sum + row.scoreChange, 0);
}

function story(info) {
  const profile = info.profile || {};
  const year = info.cutoff.slice(0, 4);
  const name = short(profile.name || profile.nickname || '球友', 12);
  const nickname = short(profile.nickname, 12);
  const rows = info.rows;
  const singles = rows.filter((row) => !row.doubles);
  const doubles = rows.filter((row) => row.doubles);
  const wins = rows.reduce((sum, row) => sum + (row.win ? 1 : 0), 0);
  const days = new Set(rows.map((row) => row.date)).size;
  const months = new Set(rows.map((row) => row.date.slice(0, 7))).size;
  const first = monthDay(rows[0].date);
  const last = monthDay(rows[rows.length - 1].date);
  const cues = [];
  const word = (a, b, y, line, size = 55, kind = 'body', tint = false) => {
    cues.push([a, b, y, line, size, kind, tint]);
  };
  word(-1, 4.65, 183, `${name}  /  开球网年度回顾`, 45);
  word(-0.52, 4.5, 422, '这一球，', 133, 'title');
  word(0.42, 5.25, 587, `飞过了 ${year}`, 124, 'title');
  word(2, 6.8, 1745, `第一场比赛，打在 ${first}。`, 48);
  word(4.65, 9.1, 265, '这一年，你有', 61);
  word(5.05, 9.24, 477, `${days} 天`, 138, 'title', true);
  word(5.55, 9.53, 600, '在球台前度过。', 62);
  word(7.15, 12.92, 1710, `${wins} 胜，${rows.length - wins} 负。`, 53);
  word(9.53, 13.75, 385, String(rows.length), 245, 'num', true);
  word(9.8, 14.08, 526, `盘比赛，跨过 ${months} 个月。`, 62, 'title');
  const groups = new Map();
  for (const row of (singles.length ? singles : doubles)) {
    const key = `${row.date}\u0000${row.eventId ?? ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const grouped = [...groups.values()];
  const eligible = singles.length ? grouped.filter((group) => net(group) !== null) : [];
  const best = eligible.length ? eligible.reduce((a, b) => net(a) >= net(b) ? a : b)
    : grouped.reduce((a, b) => a.length >= b.length ? a : b);
  const others = grouped.filter((group) => group !== best);
  if (!others.length) others.push(best);
  const perfect = others.filter((group) => group.length >= 3 && group.every((row) => row.win));
  const strongestPool = perfect.length ? perfect : others;
  const strongest = strongestPool.reduce((a, b) => {
    const scoreA = [a.reduce((s, row) => s + (row.win ? 1 : 0), 0), -a.length];
    const scoreB = [b.reduce((s, row) => s + (row.win ? 1 : 0), 0), -b.length];
    return scoreA[0] > scoreB[0] || (scoreA[0] === scoreB[0] && scoreA[1] >= scoreB[1]) ? a : b;
  });
  const category = singles.length ? '单打' : '双打';
  const bestDate = monthDay(best[0].date);
  const bestNet = net(best);
  const scored = eligible.length > 0 && bestNet > 0;
  word(14, 18, 266, bestDate, 64);
  word(14.4, 18.7, 404, scored ? '这一天，单打净赚了' : `记住这一场${category}`, 58, 'title');
  word(15, 20.14, 662, scored ? `${bestNet >= 0 ? '+' : ''}${bestNet}` : `${best.length} 盘`, 178, scored ? 'num' : 'title', true);
  word(16.65, 21.35, 1723, `${category} · ${record(best)}`, 55);
  const opponents = new Set(singles.filter((row) => row.oppUid).map((row) => row.oppUid));
  word(19.4, 24.4, 276, '球网的另一边', 65);
  word(20.18, 24.95, 472, opponents.size && singles.every((row) => row.oppUid)
    ? `${opponents.size} 位单打对手` : `${category} ${singles.length || doubles.length} 盘`, 93, 'title', true);
  const selected = singles.length ? singles : doubles;
  word(21.4, 25.8, 606, `${category} ${selected.length} 盘，胜率 ${(100 * selected.filter((row) => row.win).length / selected.length).toFixed(1)}%`, 51);
  word(22.35, 26.6, 1724, record(selected), 56);
  const partners = new Map();
  doubles.filter((row) => row.teammateName).forEach((row) => partners.set(row.teammateName, (partners.get(row.teammateName) || 0) + 1));
  const partnerEntries = [...partners.entries()];
  partnerEntries.sort((a, b) => b[1] - a[1]);
  let lines;
  if (partnerEntries.length) {
    const [who, count] = partnerEntries[0];
    const withPartner = doubles.filter((row) => row.teammateName === who);
    lines = ['球网这一边，', '最常与你并肩的是', short(who, 11), `${doubles.length} 盘双打，和 TA 搭档了 ${count} 盘。`, `你们一起赢下 ${withPartner.filter((row) => row.win).length} 盘。`];
  } else {
    const points = rows.reduce((sum, row) => sum + row.myScore, 0);
    lines = ['一局又一局，', '这一年你赢下了', `${points} 局`, `单打 ${singles.length} 盘，双打 ${doubles.length} 盘。`, `最近一次上场在 ${last}。`];
  }
  const linePositions = [[25.4, 30.15, 249, 67], [26.1, 30.55, 380, 66], [26.65, 31.35, 570, 126], [27.68, 32.8, 1696, 49], [28.62, 33.1, 1780, 48]];
  linePositions.forEach(([a, b, y, size], index) => word(a, b, y, lines[index], size, y === 570 ? 'title' : 'body', y === 570));
  const monthCounts = new Map();
  rows.forEach((row) => {
    const month = Number(row.date.slice(5, 7));
    monthCounts.set(month, (monthCounts.get(month) || 0) + 1);
  });
  const [peakMonth, peakCount] = [...monthCounts.entries()].reduce((a, b) => a[1] >= b[1] ? a : b);
  const peak = rows.filter((row) => Number(row.date.slice(5, 7)) === peakMonth);
  word(31.47, 35.82, 270, `${peakMonth} 月，打了 ${peakCount} 盘。`, 78, 'title');
  word(31.92, 36.02, 419, `这个月，你上场了 ${new Set(peak.map((row) => row.date)).size} 天。`, 56, 'body', true);
  word(32.62, 36.28, 543, '参赛盘数最多的月份', 43);
  word(35.92, 40.78, 236, `${monthDay(strongest[0].date)}  ·  ${category}`, 51);
  word(36.4, 40.94, 425, strongest.every((row) => row.win) ? `${strongest.length} 战全胜` : record(strongest), 107, 'title', true);
  word(37.16, 41.03, 552, `这一站，打了 ${strongest.length} 盘${category}。`, 54);
  const strongestNet = net(strongest);
  word(37.6, 41.2, 1720, singles.length && strongestNet !== null ? `单打净变化 ${strongestNet >= 0 ? '+' : ''}${strongestNet} 分` : '每一盘，都算数。', 50);
  const current = positiveInteger(profile.score);
  const annual = positiveInteger(profile.yearMaxScore);
  return {
    name,
    identity: name + (nickname && nickname !== name ? `  /  ${nickname}` : ''),
    current: `当前积分  ${current || '暂无'}`,
    annual: `年度积分  ${annual || '暂无'}`,
    fact: scored ? `${bestDate}，单站单打净加 ${bestNet} 分。` : `${days} 个比赛日，留下 ${rows.length} 盘战绩。`,
    cues,
    days,
    months,
    record: record(rows)
  };
}

export function analyze(data, cutoff) {
  const parsedCutoff = validDate(cutoff);
  if (!parsedCutoff) throw new Error('cutoff must be YYYY-MM-DD');
  const rows = normalizeRows(data, parsedCutoff);
  if (!rows.length) throw new Error('no valid annual matches');
  const monthCount = Number(parsedCutoff.slice(5, 7));
  const singles = rows.filter((row) => !row.doubles);
  const doubles = rows.filter((row) => row.doubles);
  const delta = monthlyDelta(rows, monthCount);
  const activeMonths = new Set(rows.map((row) => row.date.slice(0, 7))).size;
  const knownOpponents = new Set(singles.filter((row) => text(row.oppUid)).map((row) => text(row.oppUid)));
  const recovery = shortRecovery(delta, parsedCutoff);
  const rawScores = [
    100 * singles.length / rows.length,
    100 * activeMonths / monthCount,
    singles.length >= 10 && singles.every((row) => text(row.oppUid)) ? 100 * knownOpponents.size / singles.length : null,
    recovery.lost ? 100 * recovery.recovered / recovery.lost : null
  ];
  const scores = rawScores.map((score) => score === null ? null : Math.round(score * 10) / 10);
  const codeParts = [
    rawScores[0] >= THRESHOLD[0] ? 'S' : 'D',
    rawScores[1] >= THRESHOLD[1] ? 'T' : 'B',
    rawScores[2] !== null && rawScores[2] >= THRESHOLD[2] ? 'A' : (rawScores[2] === null ? '?' : 'F'),
    rawScores[3] === null || rawScores[3] >= THRESHOLD[3] ? 'R' : 'P'
  ];
  if (rawScores[3] === null && (recovery.observedLossMonths || delta.includes(null) || !singles.length)) codeParts[3] = '?';
  if (rows.length < 20) codeParts[2] = '?';
  const code = codeParts.join('');
  const result = {
    rows,
    delta,
    scores,
    code,
    title: title(code, rows),
    comment: commentary(code),
    descs: [
      `单打${singles.length}盘/总${rows.length}盘`,
      `${activeMonths}个月有比赛`,
      code[2] !== '?' ? `对手${knownOpponents.size}人/单打${singles.length}盘` : '对局或对手资料不足',
      recovery.lost ? `次月追回 ${recovery.recovered}/${recovery.lost} 分` : (code.endsWith('R') ? '无失分月，按规则记 R' : '暂无可比失分月')
    ],
    threshold: [...THRESHOLD],
    year: Number(parsedCutoff.slice(0, 4)),
    cutoff: parsedCutoff,
    profile: clone(data && data.profile && typeof data.profile === 'object' ? data.profile : {}),
    recovery: {
      recovered: recovery.recovered,
      losses: recovery.lost,
      months: recovery.months,
      observed_loss_months: recovery.observedLossMonths
    },
    counts: { total: rows.length, singles: singles.length, doubles: doubles.length }
  };
  result.story = story(result);
  return result;
}

export { normalizeRows, monthlyDelta, shortRecovery, story };
