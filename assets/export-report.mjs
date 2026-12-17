const FONT = '"PingFang SC", "Microsoft Yahei", sans-serif';
const numeric = (value) => Number.isFinite(Number(value)) && Number(value) > 0 ? String(value) : '—';

/** Draw a standalone report without external assets or screenshot dependencies. */
export async function createReportCanvas({ name, uid, profile, history, forecast, matrix, period, charts = [] }) {
  await document.fonts.ready;
  const bands = matrix?.bands || [];
  const partners = [...history.partners].sort((a, b) => b.count - a.count).slice(0, 6);
  const height = 1680 + forecast.rows.length * 48 + bands.length * 42 + (partners.length ? 125 + partners.length * 42 : 0);
  const width = 1120;
  const scale = Math.min(2, 16000 / height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器不支持图片导出。');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#f3f2ed'; ctx.fillRect(0, 0, width, height);
  const ink = '#163f32';
  const text = (value, x, y, size = 20, color = ink, weight = 400, maxWidth = 1000) => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    let content = String(value ?? '—');
    while (content.length && ctx.measureText(content).width > maxWidth) content = content.slice(0, -1);
    if (content !== String(value ?? '—')) content = content.slice(0, -1) + '…';
    ctx.fillText(content, x, y);
  };
  const box = (x, y, w, h, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, 9); ctx.fill(); };
  let y = 0;
  ctx.fillStyle = ink; ctx.fillRect(0, 0, width, 215);
  text('球台数据台   /   PLAYER REPORT', 48, 46, 17, '#bdd7c7', 650);
  text(name || `UID ${uid}`, 48, 111, 42, '#ffffff', 750, 920);
  text(`UID ${uid}  ·  导出日期 ${forecast.today}`, 48, 156, 19, '#d8e7db');
  text(`${history.singles.count} 盘单打  /  ${history.doubles.count} 盘双打`, 48, 190, 18, '#d8e7db');
  y = 245;
  const metrics = [['当前积分', profile.score], ['年度积分', profile.yearMaxScore], ['近一年最高', profile.last12MaxScore], ['历史最高', profile.maxScore]];
  metrics.forEach(([label, value], index) => {
    const x = 48 + index * 260;
    box(x, y, 244, 112, '#fffefa');
    text(label, x + 19, y + 33, 17, '#52685b');
    text(numeric(value), x + 19, y + 83, 36, ink, 750);
  });
  y += 146;
  text(`单打胜率 ${history.singles.rate}%   ·   双打胜率 ${history.doubles.rate}%   ·   最近 ${history.recent.count} 盘单打 ${history.recent.wins} 胜 ${history.recent.losses} 负`, 48, y, 20, ink, 600);
  y += 62;
  const heading = (title, subtitle) => {
    text(title, 48, y, 28, ink, 750); y += 31;
    if (subtitle) { text(subtitle, 48, y, 16, '#52685b'); y += 32; }
  };
  const table = (headers, rows, widths, rowHeight = 42) => {
    box(48, y, 1024, 44, '#dfeadd');
    let x = 62;
    headers.forEach((header, index) => { text(header, x, y + 29, 16, ink, 650, widths[index] - 18); x += widths[index]; });
    y += 44;
    for (const cells of rows) {
      ctx.fillStyle = '#fffefa'; ctx.fillRect(48, y, 1024, rowHeight);
      x = 62;
      cells.forEach((cell, index) => { text(cell, x, y + 28, 18, ink, index > 1 ? 600 : 400, widths[index] - 18); x += widths[index]; });
      ctx.fillStyle = '#e1e6dc'; ctx.fillRect(48, y + rowHeight - 1, 1024, 1);
      y += rowHeight;
    }
    y += 25;
  };
  const current = forecast.award === null ? '未达门槛' : `${forecast.award} 分`;
  const next = forecast.nextAward === null ? '已达最高档' : `${forecast.nextAward} 分 / ${forecast.nextMinimum} 盘`;
  heading('场次分 · 未来一个月', `当前 ${current}  ·  计分单打 ${forecast.count} 盘  ·  下一档 ${next}`);
  table(['更新日 · 周二12:00', '剩余单打', '保档需补', '升档需补', '累计移出'], forecast.rows.map(row => [
    row.date, `${row.retained} 盘`, row.maintain === null ? '未达门槛' : `${row.maintain} 盘`, row.advance === null ? '最高档' : `${row.advance} 盘`, `${row.expired} 盘`
  ]), [280, 186, 186, 186, 186], 48);
  text('需补盘数为从今天到该次更新前的累计要求，各周无需相加。', 48, y, 17, '#52685b'); y += 28;
  text('仅按有数值分差（含 0）的单打估算；场次分为年度积分中的参赛奖励扣减。', 48, y, 17, '#52685b'); y += 65;
  heading('参赛与积分趋势', `图表范围 ${period || '当前页面选择'} · 历史积分由已知分差倒推，属于估算`);
  const drawChart = (source, x, top, w, h, label) => {
    box(x, top, w, h, '#fffefa'); text(label, x + 16, top + 30, 19, ink, 650);
    if (source?.width && source?.height) ctx.drawImage(source, x + 12, top + 45, w - 24, h - 59);
    else text('暂无可用图表', x + 20, top + 100, 18, '#52685b');
  };
  drawChart(charts[0], 48, y, 504, 235, '单打月胜率');
  drawChart(charts[1], 568, y, 504, 235, '双打月胜率'); y += 251;
  drawChart(charts[2], 48, y, 1024, 285, '积分走势（估算）'); y += 340;
  const coverage = matrix?.coverage;
  heading('单打对手 · 当前年度分档', coverage ? `${coverage.players} 位对手 · ${coverage.matches} 盘单打 · 年度分已核验 ${coverage.annual} 盘 · 待核实 ${coverage.unknown} 盘` : '年度分核验尚未完成');
  table(['年度积分分段', '对手人数', '单打盘数', '胜 / 负', '胜率'], bands.map(band => [
    band.label, band.players.length, band.matches, `${band.wins} / ${band.losses}`, `${band.rate}%`
  ]), [280, 186, 186, 186, 186]);
  text('只按本期年度分分档。未核验记录保留为待核实，不以历史赛前分替代。', 48, y, 17, '#52685b'); y += 65;
  if (partners.length) {
    heading('常见双打搭档', '按同队盘数排列 · 最多六位');
    table(['搭档', '同队盘数', '胜 / 负', '胜率'], partners.map(partner => [
      partner.partner, partner.count, `${partner.wins} / ${partner.losses}`, `${partner.rate}%`
    ]), [400, 208, 208, 208]);
  }
  text('数据取自本次查询；未返回、未结算的对局可能影响统计。结果以开球网结算为准。', 48, y, 16, '#52685b'); y += 30;
  text(location.host + location.pathname + '  ·  球台数据台', 48, y, 17, ink, 650); y += 45;
  // Crop spare space after all variable-length sections have been drawn.
  const output = document.createElement('canvas');
  output.width = canvas.width;
  output.height = Math.min(canvas.height, Math.ceil(y * scale));
  output.getContext('2d').drawImage(canvas, 0, 0);
  return output;
}
