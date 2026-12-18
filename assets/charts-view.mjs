import { replaceContent } from './browser-support.mjs?v=1';
import { buildChartData } from './chart-data.mjs?v=14';
import { analyzeRatings } from './rating-analysis.mjs?v=16';

const element = (id) => document.getElementById(id);
const winCanvases = { singles: element('win-singles-chart'), doubles: element('win-doubles-chart') };
const ratingCanvas = element('rating-chart');
const slider = element('curve-position');
const palette = ['#eef3ec', '#d4ead7', '#a6d1af', '#5b9d76', '#246546'];
const singlesColor = '#087d68';
const doublesColor = '#9b4a2b';
const day = (date) => Date.parse(`${date}T00:00:00Z`) / 86400000;
const signed = (value) => value > 0 ? `+${value}` : String(value);
const percent = (value) => value === null ? '—' : `${value}%`;
const shortMonth = (month) => month.slice(2).replace('-', '/');
const shortDate = (date) => date.slice(5).replace('-', '/');

let input;
let model;
let monthSelection = '';
let weekSelection = '';
let ratings;
let curveSelection = 0;
const heatButtons = new Map();
const scales = new WeakMap();

function put(id, value) {
  element(id).textContent = value;
}

function scaleColor(count, step) {
  return count === 0 ? 0 : Math.min(4, Math.ceil(count / step));
}

function renderHeatmap(unit) {
  const max = Math.max(0, ...model.weeks.map((week) => week[unit]));
  const step = Math.max(1, Math.ceil(max / 4));
  const map = element('week-heatmap');
  const legend = element('heat-legend');
  const unitName = unit === 'events' ? '场' : '盘';
  replaceContent(map);
  replaceContent(legend);
  heatButtons.clear();
  let year = '';
  let row;
  for (const week of model.weeks) {
    const weekYear = week.start.slice(0, 4);
    if (year !== weekYear) {
      year = weekYear;
      const section = document.createElement('div');
      section.className = 'heat-year';
      const heading = document.createElement('span');
      heading.textContent = year;
      row = document.createElement('div');
      row.className = 'heat-weeks';
      section.append(heading, row);
      map.append(section);
    }
    const count = week[unit];
    const level = scaleColor(count, step);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'heat-tile';
    button.style.setProperty('--heat-bg', palette[level]);
    button.style.setProperty('--heat-text', level === 4 ? '#fff' : '#163a2b');
    button.setAttribute('aria-label', `${week.start} 至 ${week.end}，${count} ${unitName}`);
    const label = document.createElement('span');
    label.textContent = shortDate(week.start);
    const value = document.createElement('strong');
    value.textContent = count;
    button.append(label, value);
    button.addEventListener('click', () => selectWeek(week.monday));
    heatButtons.set(week.monday, button);
    row.append(button);
  }
  for (let index = 0; index <= Math.min(4, Math.ceil(max / step)); index++) {
    const item = document.createElement('span');
    const key = document.createElement('i');
    key.className = 'heat-key';
    key.setAttribute('aria-hidden', 'true');
    key.style.setProperty('--heat-bg', palette[index]);
    const start = (index - 1) * step + 1;
    const end = Math.min(max, index * step);
    item.append(key, !index ? `0 ${unitName}` : start === end ? `${end} ${unitName}` : `${start}–${end} ${unitName}`);
    legend.append(item);
  }
}

function renderTable() {
  const body = element('chart-month-rows');
  replaceContent(body, ...[...model.months].reverse().map((month) => {
    const row = document.createElement('tr');
    const values = [
      month.month, `${month.events} / ${month.matches}`,
      `${month.singles.wins} / ${month.singles.losses} · ${percent(month.singles.rate)}`,
      `${month.doubles.wins} / ${month.doubles.losses} · ${percent(month.doubles.rate)}`
    ];
    for (const value of values) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    return row;
  }));
}

function selectWeek(key) {
  const week = model?.weeks.find((row) => row.monday === key);
  if (!week) return;
  weekSelection = key;
  for (const [entry, button] of heatButtons) button.setAttribute('aria-pressed', String(entry === key));
  put('chart-week-title', `${week.start} 至 ${week.end}`);
  put('chart-week-summary', `${week.events} 场赛事 · ${week.matches} 盘对局`);
  element('chart-week-records').disabled = week.matches === 0;
}

function selectMonth(key, draw = true) {
  const selected = model?.months.find((month) => month.month === key);
  if (!selected) return;
  monthSelection = key;
  for (const type of Object.keys(winCanvases)) {
    const result = selected[type];
    put(`${type}-month-rate`, percent(result.rate));
    const stats = result.count ? `${result.count} 盘 · ${result.wins} 胜 ${result.losses} 负` : '该月无战绩';
    put(`win-${type}-reading`, `${key} · ${stats}`);
  }
  if (draw) drawWins();
}

function selectCurve(index, draw = true) {
  const point = ratings?.points[index];
  if (!point) return;
  curveSelection = index;
  slider.value = index;
  slider.setAttribute('aria-valuetext', `${point.date}，积分 ${point.rating}`);
  const last = index === ratings.points.length - 1;
  const detail = last ? input.reference.label : '历史估算';
  put('curve-reading', `${point.date} · ${point.rating} 分（${detail}）${point.count ? ` · 当日已记录 ${signed(point.delta)} 分` : ''}`);
  if (draw) drawRating();
}

function geometry(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  if (width < 60 || height < 60) return null;
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.font = '11px ui-monospace, monospace';
  return { ctx, width, height, left: 43, right: width - 14, top: 11, bottom: height - 24 };
}

function plot(canvas, { series, xMin, xMax, yMin, yMax, labels, ticks, selected, empty, bars = false, gridLabel }) {
  const view = geometry(canvas);
  if (!view) return;
  const { ctx, width, height, left, right, top, bottom } = view;
  const span = Math.max(1, xMax - xMin);
  const x = (value) => xMax === xMin ? (left + right) / 2 : left + (value - xMin) / span * (right - left);
  const y = (value) => bottom - (value - yMin) / (yMax - yMin) * (bottom - top);
  scales.set(canvas, { left, right, xMin, span });
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  for (const tick of ticks) {
    const position = y(tick);
    ctx.beginPath();
    ctx.strokeStyle = '#dde6db';
    ctx.lineWidth = 1;
    ctx.moveTo(left, position);
    ctx.lineTo(right, position);
    ctx.stroke();
    ctx.fillStyle = '#53655a';
    ctx.fillText(gridLabel(tick), left - 6, position);
  }
  const labelCount = Math.min(width < 390 ? 4 : 6, labels.length);
  const positions = new Set(Array.from({ length: labelCount }, (_, index) =>
    Math.round(index * (labels.length - 1) / Math.max(1, labelCount - 1))));
  ctx.textAlign = 'center';
  for (const index of positions) {
    const label = labels[index];
    ctx.fillText(label.text, Math.min(width - 19, Math.max(20, x(label.x))), height - 7);
  }
  const hasPoints = series.some((line) => line.points.some((point) => point.y !== null));
  if (!hasPoints) {
    ctx.font = '14px sans-serif';
    ctx.fillText(empty, width / 2, (top + bottom) / 2);
    return;
  }
  if (selected !== null) {
    const cursor = x(selected);
    ctx.beginPath();
    ctx.strokeStyle = '#98a99a';
    ctx.moveTo(cursor, top);
    ctx.lineTo(cursor, bottom);
    ctx.stroke();
  }
  if (bars) {
    const cell = (right - left) / Math.max(1, xMax - xMin + 1);
    const bar = Math.max(1.5, Math.min(24, cell * 0.6));
    for (const line of series) {
      ctx.fillStyle = line.color;
      for (const point of line.points) {
        if (point.y === null) continue;
        const px = x(point.x) - bar / 2;
        const py = y(point.y);
        ctx.fillRect(px, Math.min(py, bottom - 2), bar, Math.max(2, bottom - py));
      }
    }
    return;
  }
  for (const line of series) {
    ctx.strokeStyle = line.color;
    ctx.fillStyle = line.color;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(line.estimated ? [5, 4] : []);
    ctx.beginPath();
    let connected = false;
    for (const point of line.points) {
      if (point.y === null) { connected = false; continue; }
      if (connected) ctx.lineTo(x(point.x), y(point.y));
      else ctx.moveTo(x(point.x), y(point.y));
      connected = true;
    }
    ctx.stroke();
    ctx.setLineDash([]);
    for (const point of line.points) {
      if (point.y === null || (!line.markers && selected !== point.x)) continue;
      ctx.beginPath();
      ctx.arc(x(point.x), y(point.y), selected === point.x ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawWins() {
  if (!model) return;
  const labels = model.months.map((month, index) => ({ x: index + 0.5, text: shortMonth(month.month) }));
  const selected = Math.max(0, model.months.findIndex((row) => row.month === monthSelection)) + 0.5;
  for (const [type, canvas] of Object.entries(winCanvases)) {
    const color = type === 'singles' ? singlesColor : doublesColor;
    const points = model.months.map((month, index) => ({ x: index + 0.5, y: month[type].rate }));
    plot(canvas, {
      series: [{ color, points }], xMin: 0, xMax: labels.length, yMin: 0, yMax: 100, labels,
      ticks: [0, 25, 50, 75, 100], selected, bars: true,
      empty: '暂无可计算胜率的月份', gridLabel: percent
    });
  }
}

function drawRating() {
  if (!model) return;
  const points = ratings.points;
  const values = points.map((point) => point.rating);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  const magnitude = Math.max(1, 10 ** Math.floor(Math.log10(Math.max(1, (max - min) / 4))));
  const step = [1, 2, 5, 10].map((value) => value * magnitude).find((value) => value >= (max - min) / 4) || magnitude;
  const yMin = min === max ? min - 10 : Math.floor(min / step) * step;
  const yMax = min === max ? max + 10 : Math.ceil(max / step) * step;
  const gridStep = min === max ? 5 : step;
  const ticks = Array.from({ length: Math.round((yMax - yMin) / gridStep) + 1 }, (_, index) => yMin + index * gridStep);
  const xMin = day(model.from);
  const xMax = day(model.to);
  const labelCount = Math.min(6, xMax - xMin + 1);
  const dated = Array.from({ length: labelCount }, (_, index) => {
    const x = Math.round(xMin + index * (xMax - xMin) / Math.max(1, labelCount - 1));
    return { x, text: shortDate(new Date(x * 86400000).toISOString().slice(0, 10)) };
  });
  const active = points[curveSelection];
  plot(ratingCanvas, {
    series: [{ color: singlesColor, estimated: true, points: points.map((point) => ({ x: day(point.date), y: point.rating })) }],
    xMin, xMax, yMin, yMax, labels: dated, ticks, selected: active ? day(active.date) : null,
    empty: '暂无可核对的当前积分', gridLabel: String
  });
}

function xAt(event, canvas) {
  const range = scales.get(canvas);
  if (!range) return null;
  const cursor = event.clientX - canvas.getBoundingClientRect().left;
  const percentage = Math.min(1, Math.max(0, (cursor - range.left) / (range.right - range.left)));
  return range.xMin + percentage * range.span;
}

function render() {
  if (!input) return;
  const previousPoint = ratings?.points[curveSelection];
  const type = element('heat-type').value;
  model = buildChartData(input.matches, input.today, Number(element('chart-period').value), type);
  const usable = input.reference.asOf && input.reference.asOf >= model.from;
  ratings = analyzeRatings(input.matches, {
    current: usable ? input.reference.current : null,
    asOf: usable ? input.reference.asOf : model.to, from: model.from
  });
  put('chart-period-label', `${model.from} 至 ${model.to}`);
  renderHeatmap(element('heat-unit').value);
  renderTable();
  const week = model.weeks.find((row) => row.monday === weekSelection)
    || [...model.weeks].reverse().find((row) => row.matches > 0) || model.weeks[model.weeks.length - 1];
  if (week) selectWeek(week.monday);
  const month = model.months.find((row) => row.month === monthSelection)
    || [...model.months].reverse().find((row) => row.singles.count + row.doubles.count > 0) || model.months[model.months.length - 1];
  if (month) selectMonth(month.month, false);
  slider.max = Math.max(0, ratings.points.length - 1);
  element('curve-control').hidden = ratings.points.length < 2;
  const anchor = ratings.points[ratings.points.length - 1];
  put('rating-chart-summary', anchor
    ? `${input.reference.label} ${anchor.rating} 分 · ${ratings.settled} 盘有分差${ratings.missing ? ` · ${ratings.missing} 盘缺分差` : ''}`
    : '选定区间没有可核对的当前积分作为锚点。');
  put('curve-reading', '');
  if (anchor) {
    const previousIndex = previousPoint ? ratings.points.findIndex((point) =>
      point.date === previousPoint.date && point.count === previousPoint.count) : -1;
    selectCurve(previousIndex < 0 ? ratings.points.length - 1 : previousIndex, false);
  }
  drawWins();
  drawRating();
}

for (const id of ['chart-period', 'heat-unit', 'heat-type']) element(id).addEventListener('change', render);
slider.addEventListener('input', () => selectCurve(Number(slider.value)));
for (const canvas of Object.values(winCanvases)) {
  canvas.addEventListener('pointermove', (event) => {
    const index = xAt(event, canvas);
    if (index === null) return;
    const month = model.months[Math.min(model.months.length - 1, Math.floor(index))];
    if (month?.month !== monthSelection) selectMonth(month?.month);
  });
}
ratingCanvas.addEventListener('pointermove', (event) => {
  const date = xAt(event, ratingCanvas);
  if (date === null || !ratings?.points.length) return;
  const points = ratings.points;
  let closest = 0;
  for (let index = 1; index < points.length; index++) {
    if (Math.abs(day(points[index].date) - date) <= Math.abs(day(points[closest].date) - date)) closest = index;
  }
  if (closest !== curveSelection) selectCurve(closest);
});
element('chart-week-records').addEventListener('click', () => {
  const week = model?.weeks.find((row) => row.monday === weekSelection);
  if (input && week) input.openWeek(week.start, week.end, element('heat-type').value);
});
function redrawCharts() { if (input) { drawWins(); drawRating(); } }
if (typeof ResizeObserver === 'function') {
  const resize = new ResizeObserver(redrawCharts);
  for (const canvas of Object.values(winCanvases)) resize.observe(canvas);
  resize.observe(ratingCanvas);
} else {
  window.addEventListener('resize', redrawCharts);
}

export function showHistoryCharts(matches, today, reference, openWeek) {
  input = { matches, today, reference, openWeek };
  model = null;
  ratings = null;
  monthSelection = '';
  weekSelection = '';
  render();
}
