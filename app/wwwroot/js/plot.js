// Gráficos XY y polares con el formato de Mathcad: escalas lineal/logarítmica, cuadrícula,
// leyenda, título, rótulos y estilo por traza (color, grosor, línea, marcador).
export const COLORS = ['#1f5fae', '#c0392b', '#2e8b57', '#8e44ad', '#d68910', '#16a085', '#7f8c8d', '#e84393'];
const SVGNS = 'http://www.w3.org/2000/svg';

export const DEFAULT_PLOT_FMT = {
  polar: false, xlog: false, ylog: false, grid: true, legend: false, title: '', xlabel: '', ylabel: '',
  traces: []        // [{color, width, dash: 'solid'|'dash'|'dot'|'none', marker: 'none'|'circle'|'square'|'triangle'|'cross', label}]
};

function el(tag, attrs, text) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null) e.setAttribute(k, v);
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

const fmtTick = v => {
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) return v.toExponential(1).replace('e', 'E');
  return String(+v.toFixed(4)).replace('-', '−');
};

// Eje: transforma valores a pantalla, con escala lineal o logarítmica.
function axis(vals, lo, hi, log, p0, len, invert) {
  const finite = vals.filter(v => isFinite(v) && (!log || v > 0));
  let a = lo ?? (finite.length ? Math.min(...finite) : log ? 1 : 0);
  let b = hi ?? (finite.length ? Math.max(...finite) : log ? 10 : 1);
  let ticks;
  if (log) {
    a = Math.max(a, 1e-300); b = Math.max(b, a * 10);
    const d0 = Math.floor(Math.log10(a)), d1 = Math.ceil(Math.log10(b));
    if (lo === undefined) a = Math.pow(10, d0);
    if (hi === undefined) b = Math.pow(10, d1);
    ticks = { major: [], minor: [] };
    for (let d = d0; d <= d1; d++) {
      ticks.major.push(Math.pow(10, d));
      for (let k = 2; k < 10; k++) ticks.minor.push(k * Math.pow(10, d));
    }
    const la = Math.log10(a), lb = Math.log10(b);
    const s = v => p0 + (invert ? len - (Math.log10(v) - la) / (lb - la || 1) * len : (Math.log10(v) - la) / (lb - la || 1) * len);
    return { s, a, b, ticks: { major: ticks.major.filter(v => v >= a * 0.999 && v <= b * 1.001), minor: ticks.minor.filter(v => v >= a && v <= b) } };
  }
  const t = niceTicks(a, b);
  if (lo === undefined) a = t.lo;
  if (hi === undefined) b = t.hi;
  const major = [];
  for (let v = t.lo; v <= t.hi + t.step / 2; v += t.step) if (v >= a - 1e-12 && v <= b + 1e-12) major.push(Math.abs(v) < t.step * 1e-9 ? 0 : v);
  const s = v => p0 + (invert ? len - (v - a) / (b - a || 1) * len : (v - a) / (b - a || 1) * len);
  return { s, a, b, ticks: { major, minor: [] } };
}

function marker(kind, x, y, color, clip) {
  const c = { fill: color, stroke: color, 'clip-path': `url(#${clip})` };
  if (kind === 'circle') return el('circle', { cx: x, cy: y, r: 2.6, ...c });
  if (kind === 'square') return el('rect', { x: x - 2.4, y: y - 2.4, width: 4.8, height: 4.8, ...c });
  if (kind === 'triangle') return el('path', { d: `M${x} ${y - 3}L${x + 3} ${y + 2.4}L${x - 3} ${y + 2.4}Z`, ...c });
  if (kind === 'cross') return el('path', { d: `M${x - 3} ${y - 3}L${x + 3} ${y + 3}M${x - 3} ${y + 3}L${x + 3} ${y - 3}`, fill: 'none', stroke: color, 'stroke-width': 1.4, 'clip-path': `url(#${clip})` });
  return null;
}

const DASH = { solid: null, dash: '6 4', dot: '1.5 3', dashdot: '6 3 1.5 3' };

export function traceStyle(fmt, k) {
  const t = fmt?.traces?.[k] || {};
  return {
    color: t.color || COLORS[k % COLORS.length], width: t.width ?? 1.6, dash: t.dash || 'solid',
    marker: t.marker || 'none', label: t.label || ''
  };
}

export function drawPlot(svg, w, h, out, limits, fmt = {}, labels = []) {
  fmt = { ...DEFAULT_PLOT_FMT, ...fmt };
  svg.replaceChildren();
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const traces = (out?.traces || []).filter(t => t.x && t.y);
  const T = fmt.title ? 24 : 10, B = fmt.xlabel ? 38 : 24, L = fmt.ylabel ? 60 : 46, R = 12;
  const pw = w - L - R, ph = h - T - B;
  const clip = 'clip' + Math.random().toString(36).slice(2, 8);
  const defs = el('defs');
  const cp = el('clipPath', { id: clip });
  cp.append(el('rect', { x: L, y: T, width: pw, height: ph }));
  defs.append(cp);
  svg.append(defs);

  // en polar se grafica r(θ) como x = r·cos θ, y = r·sin θ
  const pts = traces.map(t => fmt.polar
    ? { x: t.y.map((r, i) => r * Math.cos(t.x[i])), y: t.y.map((r, i) => r * Math.sin(t.x[i])) }
    : { x: t.x, y: t.y });
  const allX = pts.flatMap(p => p.x), allY = pts.flatMap(p => p.y);
  let X, Y;
  if (fmt.polar) {
    const rmax = Math.max(1e-12, ...allX.concat(allY).filter(isFinite).map(Math.abs));
    const tk = niceTicks(0, rmax, 4);
    const R0 = tk.hi;
    const side = Math.min(pw, ph);
    const cx = L + pw / 2, cy = T + ph / 2;
    X = { s: v => cx + v / R0 * side / 2 };
    Y = { s: v => cy - v / R0 * side / 2 };
    const g = el('g', { class: 'grid' });
    for (let r = tk.step; r <= R0 + 1e-12; r += tk.step) {
      g.append(el('circle', { cx, cy, r: r / R0 * side / 2, fill: 'none' }));
      svg.append(el('text', { x: cx + 3, y: cy - r / R0 * side / 2 - 2, class: 'tick' }, fmtTick(r)));
    }
    for (let a = 0; a < 360; a += 30) {
      const rad = a * Math.PI / 180;
      g.append(el('line', { x1: cx, y1: cy, x2: cx + Math.cos(rad) * side / 2, y2: cy - Math.sin(rad) * side / 2 }));
      svg.append(el('text', { x: cx + Math.cos(rad) * (side / 2 + 10), y: cy - Math.sin(rad) * (side / 2 + 10) + 4, 'text-anchor': 'middle', class: 'tick' }, a + '°'));
    }
    svg.prepend(g);
    svg.append(el('circle', { cx, cy, r: side / 2, class: 'frame' }));
  } else {
    X = axis(allX, limits?.xmin, limits?.xmax, fmt.xlog, L, pw, false);
    Y = axis(allY, limits?.ymin, limits?.ymax, fmt.ylog, T, ph, true);
    const g = el('g', { class: 'grid' });
    if (fmt.grid) {
      for (const v of X.ticks.minor) g.append(el('line', { x1: X.s(v), x2: X.s(v), y1: T, y2: T + ph, class: 'minor' }));
      for (const v of Y.ticks.minor) g.append(el('line', { x1: L, x2: L + pw, y1: Y.s(v), y2: Y.s(v), class: 'minor' }));
      for (const v of X.ticks.major) g.append(el('line', { x1: X.s(v), x2: X.s(v), y1: T, y2: T + ph }));
      for (const v of Y.ticks.major) g.append(el('line', { x1: L, x2: L + pw, y1: Y.s(v), y2: Y.s(v) }));
    }
    for (const v of X.ticks.major) svg.append(el('text', { x: X.s(v), y: T + ph + 15, 'text-anchor': 'middle', class: 'tick' }, fmtTick(v)));
    for (const v of Y.ticks.major) svg.append(el('text', { x: L - 5, y: Y.s(v) + 4, 'text-anchor': 'end', class: 'tick' }, fmtTick(v)));
    svg.append(g);
    if (!fmt.xlog && X.a < 0 && X.b > 0) svg.append(el('line', { x1: X.s(0), x2: X.s(0), y1: T, y2: T + ph, class: 'axis0' }));
    if (!fmt.ylog && Y.a < 0 && Y.b > 0) svg.append(el('line', { x1: L, x2: L + pw, y1: Y.s(0), y2: Y.s(0), class: 'axis0' }));
    svg.append(el('rect', { x: L, y: T, width: pw, height: ph, class: 'frame' }));
  }

  pts.forEach((p, k) => {
    const st = traceStyle(fmt, k);
    let d = '', pen = false;
    const ok = (x, y) => isFinite(x) && isFinite(y) && (fmt.polar || ((!fmt.xlog || x > 0) && (!fmt.ylog || y > 0)));
    for (let i = 0; i < p.x.length; i++) {
      const x = p.x[i], y = p.y[i];
      if (!ok(x, y)) { pen = false; continue; }
      d += (pen ? 'L' : 'M') + X.s(x).toFixed(2) + ' ' + Y.s(y).toFixed(2);
      pen = true;
    }
    if (st.dash !== 'none')
      svg.append(el('path', { d, fill: 'none', stroke: st.color, 'stroke-width': st.width, 'stroke-dasharray': DASH[st.dash], 'clip-path': `url(#${clip})` }));
    const mk = st.marker !== 'none' ? st.marker : (p.x.length <= 60 && !limits?.sampled && st.dash === 'solid' ? 'circle' : 'none');
    if (mk !== 'none') for (let i = 0; i < p.x.length; i++)
      if (ok(p.x[i], p.y[i])) { const m = marker(mk, X.s(p.x[i]), Y.s(p.y[i]), st.color, clip); if (m) svg.append(m); }
  });

  if (fmt.title) svg.append(el('text', { x: L + pw / 2, y: 15, 'text-anchor': 'middle', class: 'ptitle' }, fmt.title));
  if (fmt.xlabel) svg.append(el('text', { x: L + pw / 2, y: h - 6, 'text-anchor': 'middle', class: 'plabel' }, fmt.xlabel));
  if (fmt.ylabel) svg.append(el('text', { x: 14, y: T + ph / 2, 'text-anchor': 'middle', class: 'plabel', transform: `rotate(-90 14 ${T + ph / 2})` }, fmt.ylabel));
  if (fmt.legend && traces.length) {
    const items = traces.map((_, k) => ({ st: traceStyle(fmt, k), text: traceStyle(fmt, k).label || labels[k] || `Traza ${k + 1}` }));
    const lw = Math.max(...items.map(i => i.text.length)) * 6.2 + 34, lh = items.length * 15 + 6;
    const lx = L + pw - lw - 6, ly = T + 6;
    svg.append(el('rect', { x: lx, y: ly, width: lw, height: lh, class: 'legend' }));
    items.forEach((it, k) => {
      const yy = ly + 12 + k * 15;
      svg.append(el('line', { x1: lx + 6, x2: lx + 24, y1: yy - 4, y2: yy - 4, stroke: it.st.color, 'stroke-width': it.st.width, 'stroke-dasharray': DASH[it.st.dash] }));
      svg.append(el('text', { x: lx + 28, y: yy, class: 'tick' }, it.text));
    });
  }
  const errs = (out?.traces || []).map(t => t.error).filter(Boolean);
  if (errs.length) svg.append(el('text', { x: L + 6, y: T + 16, class: 'perr' }, errs[0]));
  return { xUnit: traces[0]?.xUnit, yUnit: traces[0]?.yUnit };
}
