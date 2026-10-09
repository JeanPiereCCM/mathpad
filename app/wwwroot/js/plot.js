// Gráfico XY: dibuja las trazas que devuelve el motor.
const COLORS = ['#1f5fbf', '#c0392b', '#2e8b57', '#8e44ad', '#d68910', '#16a085'];
const SVGNS = 'http://www.w3.org/2000/svg';

function el(tag, attrs, text) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

function niceTicks(lo, hi, n = 6) {
  if (!isFinite(lo) || !isFinite(hi)) return { lo: 0, hi: 1, step: 0.2 };
  if (lo === hi) { lo -= Math.abs(lo) * 0.1 || 1; hi += Math.abs(hi) * 0.1 || 1; }
  const raw = (hi - lo) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw) || mag * 10;
  return { lo: Math.floor(lo / step + 1e-9) * step, hi: Math.ceil(hi / step - 1e-9) * step, step };
}

const fmt = v => {
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) return v.toExponential(1).replace('e', 'E');
  return String(+v.toFixed(4)).replace('-', '−');
};

export function drawPlot(svg, w, h, out, limits) {
  svg.replaceChildren();
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const L = 46, R = 10, T = 10, B = 24;
  const pw = w - L - R, ph = h - T - B;
  const traces = (out?.traces || []).filter(t => t.x && t.y);
  let xs = [], ys = [];
  for (const t of traces) { xs.push(...t.x.filter(isFinite)); ys.push(...t.y.filter(isFinite)); }
  const xmin = limits?.xmin ?? Math.min(...xs), xmax = limits?.xmax ?? Math.max(...xs);
  const ymin = limits?.ymin ?? Math.min(...ys), ymax = limits?.ymax ?? Math.max(...ys);
  const xt = niceTicks(xs.length ? xmin : 0, xs.length ? xmax : 1);
  const yt = niceTicks(ys.length ? ymin : 0, ys.length ? ymax : 1);
  const X0 = limits?.xmin ?? xt.lo, X1 = limits?.xmax ?? xt.hi;
  const Y0 = limits?.ymin ?? yt.lo, Y1 = limits?.ymax ?? yt.hi;
  const sx = v => L + (v - X0) / (X1 - X0 || 1) * pw;
  const sy = v => T + ph - (v - Y0) / (Y1 - Y0 || 1) * ph;

  const g = el('g', { class: 'grid' });
  for (let v = xt.lo; v <= xt.hi + xt.step / 2; v += xt.step) {
    if (v < X0 - 1e-12 || v > X1 + 1e-12) continue;
    g.append(el('line', { x1: sx(v), x2: sx(v), y1: T, y2: T + ph }));
    svg.append(el('text', { x: sx(v), y: T + ph + 15, 'text-anchor': 'middle', class: 'tick' }, fmt(v)));
  }
  for (let v = yt.lo; v <= yt.hi + yt.step / 2; v += yt.step) {
    if (v < Y0 - 1e-12 || v > Y1 + 1e-12) continue;
    g.append(el('line', { x1: L, x2: L + pw, y1: sy(v), y2: sy(v) }));
    svg.append(el('text', { x: L - 5, y: sy(v) + 4, 'text-anchor': 'end', class: 'tick' }, fmt(v)));
  }
  svg.append(g);
  if (X0 < 0 && X1 > 0) svg.append(el('line', { x1: sx(0), x2: sx(0), y1: T, y2: T + ph, class: 'axis0' }));
  if (Y0 < 0 && Y1 > 0) svg.append(el('line', { x1: L, x2: L + pw, y1: sy(0), y2: sy(0), class: 'axis0' }));
  svg.append(el('rect', { x: L, y: T, width: pw, height: ph, class: 'frame' }));

  const clip = 'clip' + Math.random().toString(36).slice(2, 8);
  const defs = el('defs');
  const cp = el('clipPath', { id: clip });
  cp.append(el('rect', { x: L, y: T, width: pw, height: ph }));
  defs.append(cp);
  svg.append(defs);
  traces.forEach((t, k) => {
    let d = '', pen = false;
    for (let i = 0; i < t.x.length; i++) {
      const x = t.x[i], y = t.y[i];
      if (!isFinite(x) || !isFinite(y)) { pen = false; continue; }
      d += (pen ? 'L' : 'M') + sx(x).toFixed(2) + ' ' + sy(y).toFixed(2);
      pen = true;
    }
    const color = COLORS[k % COLORS.length];
    svg.append(el('path', { d, fill: 'none', stroke: color, 'stroke-width': 1.6, 'clip-path': `url(#${clip})` }));
    if (t.x.length <= 60) for (let i = 0; i < t.x.length; i++)
      if (isFinite(t.x[i]) && isFinite(t.y[i]) && !limits?.sampled)
        svg.append(el('circle', { cx: sx(t.x[i]), cy: sy(t.y[i]), r: 2.2, fill: color, 'clip-path': `url(#${clip})` }));
  });
  const errs = (out?.traces || []).map(t => t.error).filter(Boolean);
  if (errs.length) svg.append(el('text', { x: L + 6, y: T + 16, class: 'perr' }, errs[0]));
  const xu = traces[0]?.xUnit, yu = traces[0]?.yUnit;
  return { xUnit: xu, yUnit: yu, color: COLORS };
}
