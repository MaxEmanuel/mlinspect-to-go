// Small, dependency free SVG charts: ratio of the sensitive groups along the pipeline and engine runtimes.
const SVG = 'http://www.w3.org/2000/svg';
export const SERIES = ['--series-1', '--series-2', '--series-3', '--series-4', '--series-5', '--series-6',
  '--series-7', '--series-8'];
const MAX_GROUPS = 7; // the 8th slot folds the remaining groups
const FOLD = '(other values)';

function el(name, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

const fmtPct = (v) => `${(v * 100).toFixed(1)}%`;
const fmtChange = (v) => (v === null || v === undefined ? '–' : `${v > 0 ? '+' : ''}${(v * 100).toFixed(1)}%`);
export const fmtMs = (v) => (v >= 10000 ? `${(v / 1000).toFixed(1)} s` : v >= 1000 ? `${(v / 1000).toFixed(2)} s`
  : v > 0 && v < 10 ? `${+v.toFixed(1)} ms` : `${Math.round(v)} ms`);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------- tooltip
let tooltip;
function tip() {
  if (!tooltip) {
    tooltip = document.createElement('div');
    tooltip.className = 'viz-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    document.body.appendChild(tooltip);
  }
  return tooltip;
}
function showTip(evt, html) {
  const t = tip();
  t.innerHTML = html;
  t.style.display = 'block';
  const pad = 14;
  const { innerWidth, innerHeight } = window;
  const r = t.getBoundingClientRect();
  let x = evt.clientX + pad;
  let y = evt.clientY + pad;
  if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - pad;
  if (y + r.height > innerHeight - 8) y = evt.clientY - r.height - pad;
  t.style.left = `${x}px`;
  t.style.top = `${y}px`;
}
function hideTip() { if (tooltip) tooltip.style.display = 'none'; }

function niceMax(v) {
  if (v <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * exp >= v) return m * exp;
  return 10 * exp;
}

// Stable colors: a group keeps its slot no matter which other groups exist (color follows the entity).
export class ColorRegistry {
  constructor() { this.map = new Map(); }
  slot(column, groups) {
    if (!this.map.has(column)) this.map.set(column, new Map());
    const m = this.map.get(column);
    for (const g of groups) if (!m.has(g) && m.size < SERIES.length) m.set(g, m.size);
    return (g) => SERIES[m.get(g) ?? (SERIES.length - 1)];
  }
}

function legend(container, items) {
  const lg = document.createElement('div');
  lg.className = 'viz-legend';
  for (const it of items) {
    const span = document.createElement('span');
    span.className = 'viz-legend-item';
    span.innerHTML = `<i class="${it.kind || 'line'}" style="--c: var(${it.color})"></i>${esc(it.label)}`;
    lg.appendChild(span);
  }
  container.appendChild(lg);
}

/**
 * One chart per sensitive column: ratio of every group after each operator of the training data lineage.
 * points: output of inspection.evaluate for that column.
 */
export function ratioChart(container, column, points, { colors, threshold, onSelectStep, view = 'change', onView }) {
  container.innerHTML = '';
  if (!points.length) {
    container.innerHTML = `<p class="viz-empty">The column <b>${esc(column)}</b> is not part of the training data lineage.</p>`;
    return;
  }
  // groups ordered by size in the first step, NULL last; fold the tail into "Other"
  const first = points[0].counts;
  let groups = Object.keys(Object.assign({}, ...points.map((p) => p.counts)));
  groups.sort((a, b) => (a === 'NULL') - (b === 'NULL') || (first[b] || 0) - (first[a] || 0));
  let folded = [];
  if (groups.length > MAX_GROUPS + 1) {
    folded = groups.slice(MAX_GROUPS);
    groups = [...groups.slice(0, MAX_GROUPS), FOLD];
  }
  const shareOf = (p, g) => (g === FOLD ? folded.reduce((a, f) => a + (p.ratios[f] || 0), 0) : (p.ratios[g] || 0));
  // 'change': relative change of the group's ratio compared to the input data (indexed to a common base)
  const base = (g) => shareOf(points[0], g);
  const changeOf = (p, g) => (base(g) > 0 ? (shareOf(p, g) - base(g)) / base(g) : 0);
  const ratioOf = view === 'change' ? changeOf : shareOf;
  const plottable = view === 'change' ? groups.filter((g) => g !== 'NULL' && base(g) > 0) : groups;
  const countOf = (p, g) => (g === FOLD ? folded.reduce((a, f) => a + (p.counts[f] || 0), 0) : (p.counts[g] || 0));
  const color = colors.slot(column, groups);

  const flagged = points.filter((p) => p.flagged);
  const head = document.createElement('div');
  head.className = 'viz-head';
  head.innerHTML = `<h3>${esc(column)}</h3>`
    + (flagged.length
      ? `<span class="status critical" title="NoBiasIntroducedFor failed"><b>⚠</b> ${flagged.length} operator${flagged.length > 1 ? 's' : ''} below ${fmtChange(threshold)}</span>`
      : '<span class="status good" title="NoBiasIntroducedFor passed"><b>✓</b> no bias introduced</span>')
    + `<span class="seg" role="group" aria-label="y axis"><button type="button" data-view="change" class="${view === 'change' ? 'active' : ''}" title="relative change of each group's ratio compared to the input data">Δ ratio</button>`
    + `<button type="button" data-view="share" class="${view === 'share' ? 'active' : ''}" title="share of each group">share</button></span>`
    + '<button class="link table-toggle" type="button">Table</button>';
  container.appendChild(head);
  legend(container, plottable.map((g) => ({ label: g, color: color(g) })));
  for (const b of head.querySelectorAll('.seg button')) b.addEventListener('click', () => onView && onView(b.dataset.view));

  const W = Math.max(container.clientWidth || 420, 300);
  const H = 230;
  const m = { top: 22, right: 16, bottom: 46, left: 44 };
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, class: 'viz', role: 'img',
    'aria-label': view === 'change' ? `Relative change of the ratio of the ${column} groups along the pipeline`
      : `Share of the ${column} groups along the pipeline` }, container);
  const values = points.flatMap((p) => plottable.map((g) => ratioOf(p, g)));
  let minY = 0;
  let maxY;
  if (view === 'change') {
    const lo = Math.min(0, ...values);
    const hi = Math.max(0, ...values);
    const step = niceMax(Math.max(hi - lo, 0.1) / 4);
    minY = Math.floor(lo / step) * step;
    maxY = Math.max(Math.ceil(hi / step) * step, minY + 4 * step);
    if (maxY === 0) maxY = step;
  } else {
    maxY = niceMax(Math.max(...values) * 1.05);
  }
  const x = (i) => m.left + (points.length === 1 ? iw / 2 : (i * iw) / (points.length - 1));
  const y = (v) => m.top + ih - ((v - minY) / (maxY - minY)) * ih;
  const tickStep = (maxY - minY) / 4;
  const decimals = tickStep * 100 < 1 ? 2 : tickStep * 100 < 5 && Math.round(tickStep * 100) !== tickStep * 100 ? 1 : 0;
  const fmtAxis = (v) => `${view === 'change' && v > 1e-9 ? '+' : ''}${(v * 100).toFixed(decimals)}%`;
  const band = points.length === 1 ? iw : iw / (points.length - 1);

  // flagged operators: critical wash + icon (never color alone)
  points.forEach((p, i) => {
    if (!p.flagged) return;
    el('rect', { x: x(i) - Math.min(band, 60) / 2, y: m.top, width: Math.min(band, 60), height: ih, class: 'flag-wash' }, svg);
    const t = el('text', { x: x(i), y: m.top - 8, class: 'flag-label', 'text-anchor': 'middle' }, svg);
    t.textContent = `⚠ ${fmtChange(p.minChange)}`;
  });
  // grid + y axis
  const ticks = 4;
  for (let k = 0; k <= ticks; k += 1) {
    const v = minY + ((maxY - minY) * k) / ticks;
    el('line', { x1: m.left, x2: W - m.right, y1: y(v), y2: y(v), class: Math.abs(v) < 1e-9 ? 'axis' : 'grid' }, svg);
    const t = el('text', { x: m.left - 6, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg);
    t.textContent = fmtAxis(v);
  }
  // x labels
  points.forEach((p, i) => {
    const t = el('text', { x: x(i), y: H - m.bottom + 16, class: 'tick', 'text-anchor': 'middle' }, svg);
    t.textContent = `L${p.line}`;
    const t2 = el('text', { x: x(i), y: H - m.bottom + 30, class: 'tick minor', 'text-anchor': 'middle' }, svg);
    t2.textContent = shortOp(p.operator);
  });
  // lines + markers
  for (const g of plottable) {
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(ratioOf(p, g)).toFixed(1)}`).join('');
    el('path', { d, class: 'series-line', style: `stroke: var(${color(g)})` }, svg);
  }
  for (const g of plottable) {
    points.forEach((p, i) => {
      el('circle', { cx: x(i), cy: y(ratioOf(p, g)), r: 4, class: 'series-dot', style: `fill: var(${color(g)})` }, svg);
    });
  }
  // direct label for the group that loses most at the worst operator (the story), placed at the line end
  const worst = flagged.sort((a, b) => a.minChange - b.minChange)[0];
  if (worst && worst.minValue && plottable.includes(worst.minValue)) {
    const last = points.length - 1;
    const yv = y(ratioOf(points[last], worst.minValue));
    const t = el('text', { x: Math.min(x(last), W - m.right) - 6, y: yv > m.top + ih - 14 ? yv - 9 : yv + 16,
      class: 'direct-label', 'text-anchor': 'end' }, svg);
    t.textContent = `${worst.minValue}: ${fmtPct(shareOf(points[0], worst.minValue))} → ${fmtPct(shareOf(points[last], worst.minValue))}`;
  }
  // hover layer: crosshair + tooltip per operator
  const cross = el('line', { y1: m.top, y2: m.top + ih, class: 'crosshair', visibility: 'hidden' }, svg);
  points.forEach((p, i) => {
    const hit = el('rect', { x: x(i) - band / 2, y: m.top, width: band, height: ih + 34, class: 'hit' }, svg);
    hit.addEventListener('mousemove', (evt) => {
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      cross.setAttribute('visibility', 'visible');
      const rows = groups.map((g) => `<tr><td><i class="dot" style="--c: var(${color(g)})"></i>${esc(g)}</td>`
        + `<td class="num">${countOf(p, g).toLocaleString()}</td><td class="num">${fmtPct(shareOf(p, g))}</td>`
        + `<td class="num">${g === 'NULL' ? '' : fmtChange(changeOf(p, g))}</td></tr>`).join('');
      showTip(evt, `<div class="tt-title">${esc(p.label)}</div>`
        + `<table><tr class="th"><td></td><td class="num">rows</td><td class="num">share</td><td class="num">Δ vs input</td></tr>${rows}</table>`
        + `<div class="tt-foot">${p.parent !== null ? `min. relative ratio change: <b>${fmtChange(p.minChange)}</b>${p.minValue ? ` (${esc(p.minValue)})` : ''}` : 'input data'}`
        + `${p.flagged ? '<br><span class="status critical"><b>⚠</b> bias introduced</span>' : ''}</div>`);
    });
    hit.addEventListener('mouseleave', () => { cross.setAttribute('visibility', 'hidden'); hideTip(); });
    hit.addEventListener('click', () => onSelectStep && onSelectStep(p.op_id));
  });

  // table view (accessibility + relief for the low contrast slots)
  const table = document.createElement('div');
  table.className = 'viz-table';
  table.hidden = true;
  table.innerHTML = `<table><thead><tr><th>Operator</th>${groups.map((g) => `<th class="num">${esc(g)}</th>`).join('')}`
    + '<th class="num">min. change</th></tr></thead><tbody>'
    + points.map((p) => `<tr class="${p.flagged ? 'flagged' : ''}"><td>${esc(p.label)}</td>`
      + groups.map((g) => `<td class="num">${fmtPct(shareOf(p, g))}</td>`).join('')
      + `<td class="num">${p.flagged ? '⚠ ' : ''}${fmtChange(p.minChange)}</td></tr>`).join('')
    + '</tbody></table>';
  container.appendChild(table);
  head.querySelector('.table-toggle').addEventListener('click', () => {
    table.hidden = !table.hidden;
    svg.style.display = table.hidden ? '' : 'none';
  });
}

function shortOp(op) {
  return ({ 'Data Source': 'source', Selection: 'select', Join: 'join', 'Projection (Modify)': 'modify',
    Transformer: 'transform', Concatenation: 'concat', 'Train Data': 'train X', 'Train Labels': 'train y',
    'Train Test Split': 'split' })[op] || op;
}

/**
 * Horizontal stacked bars: one row per engine, segments = load / pipeline / inspection.
 * rows: [{engine, label, timings: {load?, pipeline, inspection} | null, note}]
 */
export function runtimeChart(container, rows, { phases }) {
  container.innerHTML = '';
  legend(container, phases.map((p, i) => ({ label: p.label, color: SERIES[i], kind: 'square' })));
  const visible = rows.filter((r) => r.timings);
  const W = Math.max(container.clientWidth || 420, 320);
  const rowH = 34;
  const m = { top: 8, right: 70, bottom: 26, left: 150 };
  const H = m.top + m.bottom + rowH * Math.max(rows.length, 1);
  const iw = W - m.left - m.right;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, class: 'viz', role: 'img',
    'aria-label': 'Runtime per engine' }, container);
  const totalOf = (r) => phases.reduce((a, p) => a + (r.timings[p.key] || 0), 0);
  const maxX = niceMax(Math.max(1, ...visible.map(totalOf)));
  const x = (v) => m.left + (v / maxX) * iw;
  for (let k = 0; k <= 4; k += 1) {
    const v = (maxX * k) / 4;
    el('line', { x1: x(v), x2: x(v), y1: m.top, y2: H - m.bottom, class: k === 0 ? 'axis' : 'grid' }, svg);
    const t = el('text', { x: x(v), y: H - m.bottom + 16, class: 'tick', 'text-anchor': 'middle' }, svg);
    t.textContent = fmtMs(v);
  }
  rows.forEach((r, i) => {
    const cy = m.top + i * rowH + rowH / 2;
    const name = el('text', { x: m.left - 10, y: cy + 4, class: 'row-label', 'text-anchor': 'end' }, svg);
    name.textContent = r.label;
    if (!r.timings) {
      const t = el('text', { x: m.left + 6, y: cy + 4, class: 'tick' }, svg);
      t.textContent = r.note || 'no measurement';
      return;
    }
    const barH = 20;
    let acc = 0;
    const segs = phases.map((p, j) => ({ ...p, j, v: r.timings[p.key] || 0 })).filter((s) => s.v > 0);
    segs.forEach((s, k) => {
      const x0 = x(acc);
      const x1 = x(acc + s.v);
      acc += s.v;
      const gap = k < segs.length - 1 ? 2 : 0; // 2px surface gap between segments
      const w = Math.max(x1 - x0 - gap, 1);
      const isEnd = k === segs.length - 1;
      const rr = Math.min(4, w / 2);
      const top = cy - barH / 2;
      const d = isEnd
        ? `M${x0},${top}h${w - rr}a${rr},${rr} 0 0 1 ${rr},${rr}v${barH - 2 * rr}a${rr},${rr} 0 0 1 -${rr},${rr}h-${w - rr}z`
        : `M${x0},${top}h${w}v${barH}h-${w}z`;
      const seg = el('path', { d, style: `fill: var(${SERIES[s.j]})`, class: 'bar' }, svg);
      const hit = el('rect', { x: x0, y: cy - rowH / 2, width: Math.max(x1 - x0, 6), height: rowH, class: 'hit' }, svg);
      hit.addEventListener('mousemove', (evt) => {
        seg.classList.add('hover');
        showTip(evt, `<div class="tt-title">${esc(r.label)}</div><table>`
          + phases.map((p, j) => `<tr><td><i class="sq" style="--c: var(${SERIES[j]})"></i>${esc(p.label)}</td>`
            + `<td class="num">${r.timings[p.key] !== undefined ? fmtMs(r.timings[p.key]) : '–'}</td></tr>`).join('')
          + `<tr class="sum"><td>total</td><td class="num">${fmtMs(totalOf(r))}</td></tr></table>`
          + (r.note ? `<div class="tt-foot">${esc(r.note)}</div>` : ''));
      });
      hit.addEventListener('mouseleave', () => { seg.classList.remove('hover'); hideTip(); });
    });
    const t = el('text', { x: x(acc) + 6, y: cy + 4, class: 'value-label' }, svg);
    t.textContent = fmtMs(totalOf(r));
  });
}

/**
 * Inspection runtime depending on the number of sensitive columns: one line per engine.
 * columns: the sensitive columns in the order they are added; series: [{label, color, values: [ms | null], note}]
 * (values[k] = runtime with the first k + 1 columns).
 */
export function sweepChart(container, columns, series, { scale = 'log', onScale } = {}) {
  container.innerHTML = '';
  const head = document.createElement('div');
  head.className = 'viz-head';
  head.innerHTML = '<span class="meta">inspection runtime</span>'
    + '<span class="seg" role="group" aria-label="y axis">'
    + `<button type="button" data-scale="linear" class="${scale === 'linear' ? 'active' : ''}">linear</button>`
    + `<button type="button" data-scale="log" class="${scale === 'log' ? 'active' : ''}" title="logarithmic y axis: engines that differ by orders of magnitude">log</button></span>`
    + '<button class="link table-toggle" type="button">Table</button>';
  container.appendChild(head);
  for (const b of head.querySelectorAll('.seg button')) b.addEventListener('click', () => onScale && onScale(b.dataset.scale));
  const visible = series.filter((s) => s.values.some((v) => v !== null && v !== undefined));
  if (visible.length > 1) legend(container, visible.map((s) => ({ label: s.label, color: s.color })));
  if (!visible.length) {
    container.insertAdjacentHTML('beforeend', '<p class="viz-empty">No measurement yet.</p>');
    return;
  }
  const W = Math.max(container.clientWidth || 360, 300);
  const H = 220;
  const m = { top: 14, right: 16, bottom: 54, left: 54 };
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, class: 'viz', role: 'img',
    'aria-label': 'Inspection runtime depending on the number of sensitive columns' }, container);
  const values = visible.flatMap((s) => s.values.filter((v) => v !== null && v !== undefined));
  const n = columns.length;
  const x = (i) => m.left + (n === 1 ? iw / 2 : (i * iw) / (n - 1));
  let y;
  let ticks;
  if (scale === 'log') {
    const lo = 10 ** Math.floor(Math.log10(Math.max(Math.min(...values), 0.1)));
    const hi = 10 ** Math.ceil(Math.log10(Math.max(...values, lo * 10)));
    y = (v) => m.top + ih - ((Math.log10(Math.max(v, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * ih;
    ticks = [];
    for (let v = lo; v <= hi * 1.0001; v *= 10) ticks.push(v);
  } else {
    const maxY = niceMax(Math.max(...values) * 1.05);
    y = (v) => m.top + ih - (v / maxY) * ih;
    ticks = [0, 1, 2, 3, 4].map((k) => (maxY * k) / 4);
  }
  ticks.forEach((v, k) => {
    el('line', { x1: m.left, x2: W - m.right, y1: y(v), y2: y(v), class: k === 0 ? 'axis' : 'grid' }, svg);
    const t = el('text', { x: m.left - 6, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg);
    t.textContent = fmtMs(v);
  });
  // column names in two staggered rows, the outer ones anchored inwards, truncated to the space they have
  const band0 = n === 1 ? iw : iw / (n - 1);
  const chars = Math.max(4, Math.floor((band0 * 1.3) / 6.4));
  columns.forEach((c, i) => {
    const t = el('text', { x: x(i), y: H - m.bottom + 16, class: 'tick', 'text-anchor': 'middle' }, svg);
    t.textContent = String(i + 1);
    const anchor = n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle';
    const t2 = el('text', { x: x(i) + (anchor === 'start' ? -4 : anchor === 'end' ? 4 : 0), y: H - m.bottom + 29 + (i % 2) * 12,
      class: 'tick minor', 'text-anchor': anchor }, svg);
    t2.textContent = `+${c.length > chars ? `${c.slice(0, chars - 1)}…` : c}`;
    const title = el('title', {}, t2);
    title.textContent = c;
  });
  for (const s of visible) {
    const pts = s.values.map((v, i) => [i, v]).filter(([, v]) => v !== null && v !== undefined);
    el('path', { d: pts.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(''),
      class: 'series-line', style: `stroke: var(${s.color})` }, svg);
  }
  for (const s of visible) {
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) return;
      el('circle', { cx: x(i), cy: y(v), r: 4, class: 'series-dot', style: `fill: var(${s.color})` }, svg);
    });
  }
  // direct label: the single series is named by its value at the last point
  if (visible.length === 1) {
    const s = visible[0];
    const last = s.values.length - 1;
    if (s.values[last] !== null && s.values[last] !== undefined) {
      const t = el('text', { x: x(last) - 6, y: y(s.values[last]) - 9, class: 'direct-label', 'text-anchor': 'end' }, svg);
      t.textContent = `${s.label}: ${fmtMs(s.values[last])}`;
    }
  }
  const band = n === 1 ? iw : iw / (n - 1);
  const cross = el('line', { y1: m.top, y2: m.top + ih, class: 'crosshair', visibility: 'hidden' }, svg);
  columns.forEach((c, i) => {
    const hit = el('rect', { x: x(i) - band / 2, y: m.top, width: band, height: ih + 34, class: 'hit' }, svg);
    hit.addEventListener('mousemove', (evt) => {
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      cross.setAttribute('visibility', 'visible');
      showTip(evt, `<div class="tt-title">${i + 1} sensitive column${i ? 's' : ''}</div><table>`
        + visible.map((s) => `<tr><td><i class="dot" style="--c: var(${s.color})"></i>${esc(s.label)}</td>`
          + `<td class="num">${s.values[i] !== null && s.values[i] !== undefined ? fmtMs(s.values[i]) : '–'}</td></tr>`).join('')
        + `</table><div class="tt-foot">${columns.slice(0, i + 1).map(esc).join(', ')}</div>`);
    });
    hit.addEventListener('mouseleave', () => { cross.setAttribute('visibility', 'hidden'); hideTip(); });
  });
  const table = document.createElement('div');
  table.className = 'viz-table';
  table.hidden = true;
  table.innerHTML = `<table><thead><tr><th>Columns</th>${visible.map((s) => `<th class="num">${esc(s.label)}</th>`).join('')}</tr></thead><tbody>`
    + columns.map((c, i) => `<tr><td>${i + 1} (+${esc(c)})</td>${visible.map((s) => `<td class="num">${s.values[i] !== null && s.values[i] !== undefined ? fmtMs(s.values[i]) : '–'}</td>`).join('')}</tr>`).join('')
    + '</tbody></table>';
  container.appendChild(table);
  head.querySelector('.table-toggle').addEventListener('click', () => {
    table.hidden = !table.hidden;
    svg.style.display = table.hidden ? '' : 'none';
  });
}
