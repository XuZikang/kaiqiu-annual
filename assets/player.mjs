import { fetchJson, replaceContent, searchTerm } from './browser-support.mjs?v=2';
import {resolveRatings, labels as ratingLabels} from './profile-ratings.mjs?v=1';
import { analyzeHistory } from './insights.mjs?v=16';
import { annualAudit } from './breakdown.mjs?v=5';
import { participationForecast } from './participation.mjs?v=1';
import { createPlayerDirectory, playerLabel } from './player-directory.mjs?v=16';
import { showHistoryCharts } from './charts-view.mjs?v=16';
import { showOpponentMatrix, updateOpponentAnnual, getOpponentMatrixSnapshot } from './matrix-view.mjs?v=19';
import { createReportCanvas } from './export-report.mjs?v=1';
import { with104Retry, withQueryRetry, is104Error } from './request-retry.mjs?v=2';
import { createAnnualVideoController } from './annual-video.mjs?v=4';

const LIVE_BASE = 'https://chenlongpingpang-github-io-frontend.vercel.app/api';
const PAGE_SIZE = 30;
const byId = (id) => document.getElementById(id);
const minutes = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});
const dayInShanghai = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
});
let activeRequest;
let history;
let recordPage = 1;
let rivalUid = '';
let rivalAlias = '';
let partnerFilter = '';
let matrixMatches = null;
let people;
let reportContext;
let exportUrl;
const exportButton = byId('export-png');
const filterForm = byId('player-filters');
const searchForm = byId('player-search');
const queryInput = byId('player-query');
const candidates = byId('player-candidates');
const dashboard = byId('player-dashboard');
const initialStatus = byId('player-status').textContent;
const annualVideo = createAnnualVideoController();
const analysisAnchors = ['#annual', '#participation', '#doubles', '#charts', '#opponent-bands', '#player-records'];
const recordPager = [...document.querySelectorAll('[data-record-step]')];
const recordPageLabels = [...document.querySelectorAll('[data-record-page]')];
const recordColumns = [...document.querySelectorAll('#live-table th')].map((column) => column.textContent);

function text(id, value) {
  byId(id).textContent = value;
}

function signed(number) {
  const value = Number(number.toFixed(2));
  return value > 0 ? `+${value}` : String(value);
}

function rating(value) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : '—';
}

function playerRegion(player) {
  const parts = [player.resideprovince || player.province, player.residecity || player.city]
    .map((part) => String(part ?? '').trim())
    .filter((part) => part && part !== '0');
  return [...new Set(parts)].join(' ');
}

function renderRows(id, rows, labels) {
  const fragment = document.createDocumentFragment();
  for (const cells of rows) {
    const row = document.createElement('tr');
    if (labels) {
      row.setAttribute('role', 'row');
      if (cells[3] === '—') row.classList.add('record-singles');
    }
    for (const [index, cell] of cells.entries()) {
      const td = document.createElement('td');
      if (labels) {
        td.dataset.label = labels[index];
        td.setAttribute('role', 'cell');
      }
      if (cell instanceof Node) td.append(cell);
      else td.textContent = cell;
      row.append(td);
    }
    fragment.append(row);
  }
  replaceContent(byId(id),fragment);
}

function status(message, isError = false) {
  text('player-status', message);
  byId('player-status').classList.toggle('error', isError);
}

async function getJson(path, fields, signal, timeout) {
  const url = new URL(`${LIVE_BASE}${path}`);
  for (const [key, value] of Object.entries(fields)) url.searchParams.set(key, value);
  const result = await fetchJson(url, signal, timeout);
  if (!result || typeof result !== 'object' || result.code == null) {
    throw Object.assign(new Error('数据服务返回的内容不完整。'), {retryable:true});
  }
  if (String(result.code) !== '1') throw Object.assign(new Error(result.msg || '暂时无法查询该选手。'), {
    code: result.code, endpoint: path
  });
  if ((path === '/user/lists' && !Array.isArray(result.data?.data)) ||
      (path === '/player' && !result.data)) {
    throw Object.assign(new Error('数据服务没有返回有效资料。'), {retryable:true});
  }
  return result.data;
}

async function searchPlayer(query, signal, { timeout = 10_000, onRetry } = {}) {
  const fields = { key: query, page: 1 };
  const run = onRetry ? withQueryRetry : with104Retry;
  return run(() => getJson('/user/lists', fields, signal, timeout), { signal, onRetry });
}

function namePart(alias, uid) {
  return people.bind(document.createElement('span'), alias, uid);
}

function recordOpponents(match) {
  const names = document.createDocumentFragment();
  names.append(namePart(match.opponent, match.oppUid));
  if (match.doubles && match.opponentTeammate) {
    names.append(' / ', namePart(match.opponentTeammate));
  }
  return names;
}

function recordResult(match) {
  const result = document.createElement('span');
  result.className = 'record-result';
  const won = match.myGames > match.oppGames;
  const badge = document.createElement('span');
  badge.className = won ? 'result-badge result-win' : 'result-badge result-loss';
  badge.textContent = won ? '胜' : '负';
  const score = document.createElement('strong');
  score.textContent = `${match.myGames} : ${match.oppGames}`;
  result.append(badge, score);
  return result;
}

function recordDelta(delta) {
  const node = document.createElement('span');
  node.className = delta > 0 ? 'delta-pos' : delta < 0 ? 'delta-neg' : 'delta-neutral';
  node.textContent = delta === null ? '—' : signed(delta);
  return node;
}

function ymd(date = new Date()) {
  const dateParts = Object.fromEntries(dayInShanghai.formatToParts(date).map((p) => [p.type, p.value]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
}

function recordFilter() {
  const keyword = byId('live-opponent').value.trim().toLocaleLowerCase('zh-CN');
  const type = byId('live-type').value;
  const from = byId('live-from').value;
  const to = byId('live-to').value;
  const datesValid = !from || !to || from <= to;
  const matches = datesValid ? history.matches.filter((game) => (
    (!type || game.doubles === (type === 'doubles')) &&
    (!partnerFilter || game.teammate === partnerFilter) &&
    (!matrixMatches || matrixMatches.has(game.id)) &&
    (!rivalUid || game.oppUid === rivalUid) &&
    (!rivalAlias || game.opponent === rivalAlias) &&
    (!keyword || [game.oppUid, people.known(game.opponent, game.oppUid),
      people.known(game.teammate), people.known(game.opponentTeammate)].some((value) =>
      String(value ?? '').toLocaleLowerCase('zh-CN').includes(keyword))) &&
    (!from || game.date >= from) && (!to || game.date <= to)
  )) : [];
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  recordPage = Math.max(1, Math.min(recordPage, pages));
  const pageStart = (recordPage - 1) * PAGE_SIZE;
  const won = matches.filter((match) => match.myGames > match.oppGames).length;
  const settled = matches.filter((match) => match.delta !== null);
  const net = settled.reduce((sum, match) => sum + match.delta, 0);
  text('live-filter-status', !datesValid ? '结束日期应晚于或等于起始日期。'
    : !matches.length ? '没有符合筛选条件的对局。'
      : `${matches.length} 盘 · ${won} 胜 ${matches.length - won} 负 · ${settled.length} 盘有积分变化字段${settled.length ? `，净变化 ${signed(net)} 分` : ''}`);
  renderRows('live-rows', matches.slice(pageStart, pageStart + PAGE_SIZE).map((match) => [
    match.date, match.title || '赛事名称未返回', recordOpponents(match),
    match.doubles ? namePart(match.teammate) : '—', match.doubles ? '双打' : '单打', recordResult(match), recordDelta(match.delta)
  ]), recordColumns);
  for (const label of recordPageLabels) label.textContent = `${recordPage} / ${pages}`;
  for (const button of recordPager) {
    button.disabled = Number(button.dataset.recordStep) < 0 ? recordPage <= 1 : recordPage >= pages;
  }
}

filterForm.addEventListener('submit', (event) => event.preventDefault());
filterForm.addEventListener('input', (event) => {
  if (!history) return;
  if (event.target.id === 'live-opponent') {
    rivalUid = '';
    rivalAlias = '';
  }
  if (event.target.id === 'live-type' && event.target.value !== 'doubles') clearPartnerFilter();
  if (event.target.id === 'live-type' && event.target.value === 'doubles') clearMatrixFilter();
  recordPage = 1;
  recordFilter();
});
for (const button of recordPager) {
  button.addEventListener('click', () => {
    recordPage += Number(button.dataset.recordStep);
    recordFilter();
    const top = byId('live-pages-top');
    if (!top.contains(button)) {
      top.scrollIntoView({ block: 'start' });
      top.focus({ preventScroll: true });
    }
  });
}

function clearPartnerFilter() {
  partnerFilter = '';
  byId('clear-partner').hidden = true;
}

function clearMatrixFilter() {
  matrixMatches = null;
  byId('clear-matrix').hidden = true;
}

function resetRecordFilters() {
  filterForm.reset();
  rivalUid = '';
  rivalAlias = '';
  clearPartnerFilter();
  clearMatrixFilter();
  recordPage = 1;
}

byId('clear-partner').addEventListener('click', () => {
  clearPartnerFilter();
  recordPage = 1;
  recordFilter();
  byId('live-opponent').focus();
});

byId('clear-matrix').addEventListener('click', () => {
  clearMatrixFilter();
  recordPage = 1;
  recordFilter();
  byId('live-opponent').focus();
});

function openMatrixRecords(ids, label) {
  resetRecordFilters();
  matrixMatches = new Set(ids);
  byId('live-type').value = 'singles';
  const clear = byId('clear-matrix');
  clear.textContent = `清除对手分段筛选 · ${label}`;
  clear.hidden = false;
  recordFilter();
  clear.focus();
}

function openWeekRecords(start, end, type) {
  resetRecordFilters();
  byId('live-type').value = type === 'all' ? '' : type;
  byId('live-from').value = start;
  byId('live-to').value = end;
  recordFilter();
  byId('live-from').focus();
}

function summarizeResults(results) {
  return results.count ? `${results.count} 盘 · ${results.wins} 胜 ${results.losses} 负 · 胜率 ${results.rate}%` : '暂无战绩';
}

function partnerButton(partner) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'link-button';
  people.bind(button, partner);
  button.addEventListener('click', () => {
    resetRecordFilters();
    partnerFilter = partner;
    byId('live-type').value = 'doubles';
    const clear = byId('clear-partner');
    replaceContent(clear, '清除搭档筛选 · ', namePart(partner));
    clear.hidden = false;
    recordFilter();
    clear.focus();
  });
  return button;
}

function renderPartners() {
  const minimum = Number(byId('partner-min').value);
  const eligible = history.partners.filter((partner) => partner.count >= minimum);
  const winRateOrder = (a, b) => b.wins * a.count - a.wins * b.count;
  const sampleOrder = (a, b) => b.count - a.count || a.partner.localeCompare(b.partner, 'zh-CN');
  const ranked = eligible.sort((a, b) => winRateOrder(a, b) || sampleOrder(a, b));
  const best = ranked[0];
  const worst = [...ranked].sort((a, b) => winRateOrder(b, a) || sampleOrder(a, b))[0];
  const comparable = ranked.length > 1 && winRateOrder(best, worst) !== 0;
  for (const [id, partner] of [['partner-best', best], ['partner-worst', worst]]) {
    const target = byId(id);
    replaceContent(target);
    if (comparable) target.append(partnerButton(partner.partner), ` · ${partner.wins} 胜 ${partner.losses} 负 · ${partner.rate}%`);
    else target.textContent = ranked.length < 2 ? '符合门槛的搭档不足两位' : '符合门槛的搭档胜率相同';
  }
  const unknown = history.doubles.count - history.partners.reduce((count, partner) => count + partner.count, 0);
  text('partner-evidence', `${ranked.length} 位达到 ${minimum} 盘门槛 · 同胜率优先列同队盘数更多者。${unknown ? `另有 ${unknown} 盘缺少搭档记录。` : ''}`);
  const rows = ranked.map((partner) => [
    partnerButton(partner.partner), partner.count, `${partner.wins} / ${partner.losses}`, `${partner.rate}%`
  ]);
  renderRows('partner-rows', rows.length ? rows : [['暂无达到门槛的搭档', '—', '—', '—']]);
}

byId('partner-min').addEventListener('change', () => { if (history) renderPartners(); });

function renderRivals(rivals) {
  const directory = people;
  const rows = rivals.slice(0, 6).map((rival) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'link-button';
    directory.bind(button, rival.opponent, rival.oppUid);
    button.addEventListener('click', () => {
      resetRecordFilters();
      byId('live-opponent').value = rival.oppUid || directory.known(rival.opponent) || '';
      byId('live-type').value = 'singles';
      rivalUid = rival.oppUid || '';
      rivalAlias = rivalUid ? '' : rival.opponent;
      recordFilter();
      byId('live-opponent').focus();
    });
    const score = document.createElement('span');
    score.textContent = '—';
    if (rival.opponent && /^\d{1,12}$/u.test(rival.oppUid)) {
      score.textContent = '…';
      void directory.lookup(rival.opponent, rival.oppUid).then((found) => {
        if (people !== directory) return;
        score.textContent = rating(found?.score);
        button.textContent = playerLabel(directory.known(rival.opponent, rival.oppUid), rival.oppUid);
        updateOpponentAnnual(rival.oppUid, found, directory);
      });
    }
    return [button, score, `${rival.wins} / ${rival.losses}`, `${rival.rate}%`];
  });
  renderRows('player-rivals', rows.length ? rows : [['重复交手记录不足', '—', '—', '—']]);
}

function renderParticipation(profile, bundle) {
  const forecast = participationForecast(history.matches);
  const award = (value) => value === null ? '未达计算门槛' : `${value} 分`;
  text('participation-current', award(forecast.award));
  text('participation-count', `${forecast.count} 盘`);
  text('participation-next', forecast.nextAward === null ? '已达最高档' : `${forecast.nextAward} 分 · ${forecast.nextMinimum} 盘`);
  const cards = document.createDocumentFragment();
  for (const row of forecast.rows) {
    const card = document.createElement('article');
    card.className = 'forecast-card';
    const date = document.createElement('h4');
    date.textContent = row.date.slice(5).replace('-', ' / ');
    const when = document.createElement('p');
    when.className = 'status';
    when.textContent = '周二 12:00 更新';
    const stats = document.createElement('dl');
    for (const [label, value, alternate] of [
      ['保住当前档', row.maintain, '当前未达门槛'],
      [row.advance === null ? '升档状态' : '达到下一档', row.advance, '已达顶档']
    ]) {
      const group = document.createElement('div');
      const term = document.createElement('dt'); term.textContent = label;
      const number = document.createElement('dd'); number.textContent = value === null ? alternate : `${value} 盘`;
      group.append(term, number); stats.append(group);
    }
    const note = document.createElement('p'); note.className = 'forecast-expiry';
    note.textContent = `旧记录累计移出 ${row.expired} 盘`;
    card.append(date, when, stats, note); cards.append(card);
  }
  replaceContent(byId('participation-cards'), cards);
  text('participation-summary', `以 ${forecast.today} 的 ${forecast.count} 盘计分单打为基准，预测至 ${forecast.through}。${forecast.unconfirmed ? `另有 ${forecast.unconfirmed} 盘缺少积分变化，暂未计入。` : ''}`);
  renderRows('participation-rows', forecast.rows.map((row) => [
    `${row.date} 周二 12:00`, `${row.retained} 盘`, `${row.expired} 盘`, award(row.award),
    row.maintain === null ? '当前未达门槛' : `${row.maintain} 盘`,
    row.advance === null ? '已达最高档' : `${row.advance} 盘`
  ]));
  const observed = new Date(bundle.meta?.generatedAt);
  const notes = [
    forecast.minimum === null ? '当前不足 20 盘；达到首档需满足 20 盘计算门槛。' : `保档目标固定为当前 ${forecast.award} 分档（至少 ${forecast.minimum} 盘）。`,
    forecast.nextAward === null ? '当前已达 100 分最高档。' : `升档目标固定为 ${forecast.nextAward} 分档（至少 ${forecast.nextMinimum} 盘）。`,
    Number.isFinite(observed.valueOf()) ? `战绩同步于 ${ymd(observed)}，未返回的对局会影响预测。` : '仅按已返回的战绩估算。',
    Number(profile.score) > 2900 ? '当前积分超过 2900 分，按现行规则年度分直接采用当前积分，场次分不参与年度分计算。' : ''
  ];
  text('participation-notes', notes.filter(Boolean).join(''));
}

function renderAnnual(profile, reference) {
  const annualSource = reference.fields.yearMaxScore;
  const peakSource = reference.fields.last12MaxScore;
  const sameTime = annualSource && peakSource && annualSource.asOf === peakSource.asOf;
  const audit = annualAudit(history.matches, profile, sameTime ? annualSource.asOf : ymd());
  const unavailable = audit.direct ? '不适用' : '记录不足';
  text('audit-official', audit.official ?? '资料未返回');
  text('audit-peak', audit.peak ?? '资料未返回');
  text('audit-award', audit.award === null || audit.direct ? unavailable : signed(-audit.award));
  text('audit-adjustment', audit.adjustment === null || audit.direct
    ? audit.status === 'review' ? '需人工审核' : unavailable : signed(audit.adjustment));
  text('audit-residual', audit.direct ? unavailable : !sameTime
    ? annualSource && peakSource ? '资料时点不同' : '资料未返回'
    : audit.residual === null ? '暂无法对账' : signed(audit.residual));
  const sourceNotes = [
    annualSource && `年度积分来自${annualSource.source} ${annualSource.asOf}`,
    peakSource && `近一年最高来自${peakSource.source} ${peakSource.asOf}`
  ].filter(Boolean);
  text('audit-sources', sourceNotes.length ? sourceNotes.join(' · ') : '本次选手资料未返回年度分和近一年最高分。');
  text('audit-participation', `近 365 天 ${audit.count} 盘单打，其中 ${audit.settled} 盘有数值积分变化。`);
  const alternate = audit.unsettled && audit.remaining > audit.unsettled
    ? `若其余 ${audit.unsettled} 盘均获平台计入，则差 ${audit.remaining - audit.unsettled} 盘。` : '';
  const next = audit.next == null ? '已达到最高档。'
    : `${audit.next} 盘档扣减 ${audit.nextReward} 分，按有数值的记录差 ${audit.remaining} 盘净增。${alternate}`;
  text('audit-next', `${next}${audit.expiring ? `未来 30 天有 ${audit.expiring} 盘移出窗口。` : ''}`);
  const review = audit.status === 'insufficient' ? '有数值记录少于 20 盘。'
    : audit.coefficient === null ? '大额失分系数触发人工审核。'
    : `大额失分 ${audit.largeLosses.length} 盘，合计 ${signed(-audit.grossLoss)} 分${audit.ratio === null ? '' : `，盘数比 ${audit.ratio.toFixed(1)}`}，调整系数 ${audit.coefficient}。`;
  text('audit-evidence', audit.direct ? '按当前积分超过 2900 分的规则，直接采用当前积分。'
    : `${review}奖励按页面计分样本对照规则。平台未披露荣誉分和 AI 调整分，页面显示合计差额。`);
  renderRows('audit-thresholds', audit.thresholdRows.map(({ min, max, award }) => [
    max === null ? `${min} 盘及以上` : `${min}–${max} 盘`,
    award === null ? '未达计算门槛' : signed(-award),
    audit.settled >= min && (max === null || audit.settled <= max) ? '当前' : '—'
  ]));
  text('audit-large-summary', `大额失分明细（−30 或更多，共 ${audit.largeLosses.length} 盘）`);
  renderRows('audit-large', audit.largeLosses.map((match) => [
    match.date, match.title || `赛事 ${match.eventId || '—'}`, namePart(match.opponent, match.oppUid), signed(match.delta)
  ]));
}

function showRatings(reference, pending = false) {
  const {profile, fields, missing} = reference;
  const ids = {score:'player-current', yearMaxScore:'player-annual', last12MaxScore:'player-peak', maxScore:'player-best'};
  for (const [key,id] of Object.entries(ids)) {
    text(id, profile[key] ?? (pending ? '…' : '—'));
    byId(id).title = fields[key]?.source || (pending ? '正在补查' : '数据源未返回');
  }
  const fromList = Object.keys(fields).filter(k => fields[k].source === '同 UID 搜索结果');
  const messages = [];
  if (fromList.length) messages.push(fromList.map(k => ratingLabels[k]).join('、') + '来自同 UID 搜索结果。');
  if (missing.length) messages.push((pending ? '正在补查' : '数据源暂未返回') + missing.map(k => ratingLabels[k]).join('、') + '。');
  text('rating-status', messages.join(''));
  byId('rating-feedback').hidden = !messages.length;
  byId('rating-retry').hidden = pending || !missing.length;
}

async function supplement(context, controller, manual = false) {
  const {uid,bundle,profile} = context;
  const current = () => reportContext === context && !controller.signal.aborted;
  const update = pending => {
    if (!current()) return;
    const ref = resolveRatings(bundle, context.directory, context.retry, ymd(), context.reference);
    const changed = profile.score !== ref.profile.score;
    Object.assign(profile, ref.profile);
    context.reference = ref;
    showRatings(ref, pending);
    renderAnnual(profile,ref);
    if (changed) {
      renderParticipation(profile,bundle);
      showHistoryCharts(history.matches,ymd(),ref.current,openWeekRecords);
    }
  };
  showRatings(context.reference,true);
  const keyword = profile.name || profile.nickname || uid;
  if ((!context.directory && context.reference.missing.some(key => key !== 'last12MaxScore')) || manual) {
    try {
      const results = await searchPlayer(keyword,controller.signal);
      if (!current()) return;
      const row = results?.data?.find(item => String(item.uid) === uid);
      if (row) context.directory = row;
    } catch { /* The profile endpoint can still supply the missing fields. */ }
    if (!current()) return;
    update(true);
  }
  if (context.reference.missing.length) {
    try {
      const fresh = await getJson('/player',{uid},controller.signal,60000);
      if (!current()) return;
      if (String(fresh?.uid) === uid && fresh.profile) {
        context.retry = fresh;
      }
    } catch { /* Leave the existing match history and available scores intact. */ }
  }
  update(false);
}

byId('rating-retry').addEventListener('click', () => {
  if (reportContext && activeRequest) void supplement(reportContext,activeRequest,true);
});

function renderHistory(uid, bundle, reference, note = '') {
  const { profile } = reference;
  const rawRows = Array.isArray(bundle.matches) ? bundle.matches : [];
  history = analyzeHistory(rawRows, ymd());
  people.remember(uid, profile.name);
  people.bind(byId('player-name'), profile.name || profile.nickname, uid);
  const observed = new Date(bundle.meta?.generatedAt);
  text('player-meta', [
    `UID ${uid}`, playerRegion(profile), `${history.singles.count} 盘单打 / ${history.doubles.count} 盘双打`,
    Number.isFinite(observed.valueOf()) ? `${minutes.format(observed)} 同步` : ''
  ].filter(Boolean).join(' · '));
  showRatings(reference, reference.missing.length > 0);
  const { rolling, recent, previous } = history;
  text('player-form', recent.count ? `${recent.wins} 胜 ${recent.losses} 负 · ${recent.rate}%` : '暂无单打记录');
  const comparison = previous.count ? `此前 ${previous.count} 盘胜率 ${previous.rate}%` : '';
  const recentDelta = recent.settled ? `近期有分值记录的 ${recent.settled} 盘合计 ${signed(recent.delta)} 分` : '';
  text('player-comparison', [comparison, recentDelta].filter(Boolean).join('。') + (recent.count ? '。' : ''));
  text('player-rolling', `近一年 ${rolling.count} 盘单打`);
  const tiers = rolling.settled >= 20 && rolling.toNext !== null ? `距下一档约差 ${rolling.toNext} 盘净增` : '';
  const expiry = rolling.thresholdsExpire ? `未来 30 天有 ${rolling.thresholdsExpire} 盘移出窗口` : '';
  text('player-rolling-notes', [`其中 ${rolling.settled} 盘有积分变化字段`, tiers, expiry].filter(Boolean).join('。') + '。');
  text('singles-summary', `历史累计 ${summarizeResults(history.singles)}`);
  text('doubles-summary', `历史累计 ${summarizeResults(history.doubles)}`);
  showOpponentMatrix(history.matches, people, activeRequest.signal, openMatrixRecords);
  renderRivals(history.rivals);
  renderPartners();
  renderAnnual(profile, reference);
  renderParticipation(profile, bundle);
  reportContext = { uid, profile, bundle, reference };
  annualVideo.setContext(uid, bundle, profile);
  exportButton.disabled = false;
  resetRecordFilters();
  recordFilter();
  dashboard.hidden = false;
  showHistoryCharts(history.matches, ymd(), reference.current, openWeekRecords);
  const omitted = rawRows.length - history.matches.length;
  status(`${note || '已同步 '}${history.matches.length} 盘可分析战绩${omitted > 0 ? `，另有 ${omitted} 条未用于统计` : ''}。`);
}

const recovery = byId('lookup-recovery');
const retryButton = byId('lookup-retry');
function clearRecovery() {
  recovery.hidden = true;
  retryButton.onclick = null;
  text('lookup-summary', '');
}
queryInput.addEventListener('input', clearRecovery);

function retryLookup(keyword, uid, row, error) {
  const stage = uid ? '战绩同步' : '姓名查询';
  const offline = navigator.onLine === false;
  const message = offline ? '设备当前离线，联网后可重试。'
    : error.name === 'TimeoutError' ? '数据服务响应超时。'
    : is104Error(error) ? '数据服务暂忙（104）。'
    : error.kind === 'connection' ? '浏览器未能连接战绩接口。请尝试切换网络或用系统浏览器打开。'
    : error.message;
  status(`${stage}未完成。${message}`, true);
  const details = [];
  if (uid) {
    details.push(row?.realname || '', 'UID ' + uid);
    if (row && String(row.uid) === uid) {
      const labels = [['当前积分', row.score], ['年度积分', row.maxScoreTheYear], ['历史最高', row.maxscore]];
      for (const [label, value] of labels) {
        if (rating(value) !== '—') details.push(label + ' ' + rating(value));
      }
    }
  }
  text('lookup-summary', uid
    ? details.filter(Boolean).join(' · ') + '。重试会直接按 UID 读取战绩。'
    : '如果知道选手 UID，可以直接输入，跳过姓名查询。');
  retryButton.textContent = uid ? '重新同步战绩' : '重新查找选手';
  retryButton.onclick = () => {
    if (searchTerm(queryInput.value) !== keyword) {
      void queryPlayer(queryInput.value);
      return;
    }
    if (uid) queryInput.value = uid;
    void queryPlayer(uid || keyword, row);
  };
  recovery.hidden = false;
}

async function loadPlayer(uid, controller, directory) {
  const label = directory ? `已找到${directory.realname || '选手'}（UID ${uid}），` : '';
  status(label + '正在同步资料及逐盘战绩，通常需要十几秒。');
  const data = await withQueryRetry(() => getJson('/player', { uid }, controller.signal, 60_000), {
    signal: controller.signal, delays: [1500],
    onRetry: () => {
      if (activeRequest === controller) status(label + '战绩同步中断，正在自动重试（第 2 / 2 次请求）…');
    }
  });
  if (activeRequest !== controller) return;
  if (!data || String(data.uid) !== uid || (!data.profile && !Array.isArray(data.matches))) throw new Error('数据服务未返回对应选手的资料。');
  if (!data.profile) data.profile = {name: directory?.realname, nickname: directory?.username2};
  if (directory?.realname && String(directory.uid) === uid) {
    data.profile.name = directory.realname;
    if (!data.profile.nickname) data.profile.nickname = directory.username2;
  }
  const reference = resolveRatings(data,directory,null,ymd());
  renderHistory(uid,data,reference);
  reportContext.directory = directory;
  if (reference.missing.length) void supplement(reportContext,controller);
}

async function queryPlayer(raw, verifiedRow) {
  const keyword = searchTerm(raw);
  if (!keyword) {
    status('请输入选手真实姓名或 UID。', true);
    return;
  }
  if (/^\d+$/u.test(keyword) && !/^\d{1,12}$/u.test(keyword)) {
    status('请输入有效 UID。', true);
    return;
  }
  clearRecovery();
  activeRequest?.abort();
  annualVideo.clear();
  const controller = new AbortController();
  activeRequest = controller;
  people = createPlayerDirectory((query) => searchPlayer(query, controller.signal), controller.signal);
  dashboard.hidden = true;
  exportButton.disabled = true;
  reportContext = undefined;
  candidates.hidden = true;
  replaceContent(candidates);
  byId('search-empty').hidden = true;
  let uid = '';
  let selected = verifiedRow;
  try {
    if (/^\d+$/u.test(keyword)) {
      uid = keyword;
      people.remember(keyword, verifiedRow?.realname);
      await loadPlayer(keyword, controller, verifiedRow);
      return;
    }
    status('正在查找选手。');
    const results = await searchPlayer(keyword, controller.signal, {
      timeout: 22_000,
      onRetry: ({ attempt, maxAttempts }) => {
        if (activeRequest === controller) status(`姓名查询暂未成功，正在自动重试（第 ${attempt} / ${maxAttempts} 次请求）…`);
      }
    });
    if (activeRequest !== controller) return;
    const rows = Array.isArray(results?.data) ? results.data.filter((row) => /^\d{1,12}$/u.test(String(row.uid))) : [];
    const exact = rows.filter((row) => String(row.realname || '').trim() === keyword);
    const options = [...new Map((exact.length ? exact : rows).map((row) => [String(row.uid), row])).values()];
    if (!options.length) {
      status('未找到选手。可以试试直接输入 UID。', true);
    } else if (options.length === 1) {
      selected = options[0];
      uid = String(selected.uid);
      people.remember(options[0].uid, options[0].realname);
      await loadPlayer(String(options[0].uid), controller, options[0]);
    } else {
      status(`查到 ${options.length} 名选手，请按地区或 UID 确认。`);
      for (const row of options) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary candidate-option';
        const name = document.createElement('strong');
        name.textContent = playerLabel(row.realname);
        const detail = document.createElement('span');
        detail.textContent = `${playerRegion(row) || '地区未提供'} · UID ${row.uid}`;
        button.append(name, ' ', detail);
        button.addEventListener('click', () => {
          queryInput.value = String(row.uid);
          void queryPlayer(queryInput.value, row);
        });
        candidates.append(button);
      }
      candidates.hidden = false;
    }
  } catch (error) {
    if (activeRequest !== controller) return;
    if (error instanceof TypeError) {
      status('浏览器未能处理战绩，请更新浏览器或用系统浏览器打开。', true);
      return;
    }
    retryLookup(keyword, uid, selected, error);
  }
}

function resetSearch(keepInput = false) {
  clearRecovery();
  activeRequest?.abort();
  annualVideo.clear();
  activeRequest = undefined;
  history = undefined;
  if (!keepInput) searchForm.reset();
  candidates.hidden = true;
  replaceContent(candidates);
  dashboard.hidden = true;
  exportButton.disabled = true;
  reportContext = undefined;
  status(initialStatus);
  byId('search-empty').hidden = false;

  const url = new URL(location.href);
  const hasPlayer = url.searchParams.has('player');
  const hasAnalysisAnchor = analysisAnchors.includes(url.hash);
  if (hasPlayer) url.searchParams.delete('player');
  if (hasAnalysisAnchor) url.hash = '';
  if (hasPlayer || hasAnalysisAnchor) window.history.replaceState(window.history.state, '', url);
}

searchForm.addEventListener('submit', (event) => {
  event.preventDefault();
  queryInput.blur();
  void queryPlayer(queryInput.value);
});
// The user may already be typing while mobile connections load the modules.
resetSearch(true);
searchForm.dataset.ready = 'true';
searchForm.querySelector('[type="submit"]').disabled = false;
window.addEventListener('pageshow', (event) => {
  if (event.persisted) resetSearch();
});


const exportDialog = byId('export-dialog');
byId('export-close').addEventListener('click', () => exportDialog.close());
exportDialog.addEventListener('close', () => {
  if (exportUrl) URL.revokeObjectURL(exportUrl);
  exportUrl = undefined;
  byId('export-image').removeAttribute('src');
});
exportButton.addEventListener('click', async () => {
  if (!reportContext || !history) return;
  exportButton.disabled = true;
  const context = reportContext;
  const label = exportButton.textContent;
  exportButton.textContent = '正在生成…';
  text('export-status', '');
  try {
    const canvas = await createReportCanvas({
      name: byId('player-name').textContent, uid: context.uid, profile: context.profile,
      history, forecast: participationForecast(history.matches), matrix: getOpponentMatrixSnapshot(),
      period: byId('chart-period-label').textContent,
      charts: ['win-singles-chart', 'win-doubles-chart', 'rating-chart'].map(byId)
    });
    const blob = await new Promise((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('无法生成图片，请重试。')), 'image/png'));
    if (reportContext !== context) return;
    if (exportUrl) URL.revokeObjectURL(exportUrl);
    exportUrl = URL.createObjectURL(blob);
    byId('export-image').src = exportUrl;
    const link = byId('export-download');
    link.href = exportUrl;
    link.download = `球台数据台-${context.uid}-${ymd()}.png`;
    exportDialog.showModal();
  } catch (error) {
    text('export-status', `导出失败：${error.message}`);
  } finally {
    exportButton.disabled = !reportContext;
    exportButton.textContent = label;
  }
});
