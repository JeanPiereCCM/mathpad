// Gráficos 3D (superficie) y de contorno, dibujados en SVG a partir de la malla z(x, y) del motor.
const SVGNS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs, text) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};

// Mapa de colores tipo "viridis".
const STOPS = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]];
export function colorAt(t) {
  if (!isFinite(t)) return '#ccc';
  t = Math.min(1, Math.max(0, t)) * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(t)), f = t - i;
  const c = STOPS[i].map((v, k) => Math.round(v + (STOPS[i + 1][k] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

const fmt = v => {
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) return v.toExponential(1).replace('e', 'E');
  return String(+v.toFixed(3)).replace('-', '−');
};

function grid(out) {
  const nr = out?.rows || 0, nc = out?.cols || 0;
  const z = [];
  for (let r = 0; r < nr; r++) z.push(out.re.slice(r * nc, r * nc + nc).map(Number));
  const xs = out?.traces?.[0]?.x || [], ys = out?.traces?.[0]?.y || [];
  const all = z.flat().filter(isFinite);
  return { z, xs, ys, nr, nc, zmin: Math.min(...all), zmax: Math.max(...all) };
}

export function drawPlot3D(svg, w, h, out, f = {}) {
  svg.replaceChildren();
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const g = grid(out);
  if (!g.nr || !g.nc || !isFinite(g.zmin)) {
    svg.append(el('text', { x: 10, y: 20, class: 'perr' }, out && !out.ok ? out.error : 'Escriba z = f(x, y) y los rangos de x e y'));
    return;
  }
  if (f.kind === 'contour') contour(svg, w, h, g, f);
  else surface(svg, w, h, g, f);
}

function surface(svg, w, h, g, f) {
  const az = (f.az ?? 35) * Math.PI / 180, elv = (f.el ?? 30) * Math.PI / 180;
  const { z, xs, ys, nr, nc, zmin, zmax } = g;
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const nx = v => (v - x0) / (x1 - x0 || 1) - 0.5, ny = v => (v - y0) / (y1 - y0 || 1) - 0.5, nz = v => (v - zmin) / (zmax - zmin || 1) - 0.5;
  const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(elv), se = Math.sin(elv);
  const scale = Math.min(w, h) * 0.62;
  const P = (x, y, zz) => {
    const X = x * ca - y * sa, Y = x * sa + y * ca;
    return { sx: w / 2 + X * scale, sy: h / 2 + 10 - (zz * ce - Y * se) * scale * 0.9, d: Y * ce + zz * se };
  };
  // caja y ejes
  const corners = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].map(([a, b]) => P(a, b, -0.5));
  svg.append(el('path', { d: 'M' + corners.map(c => `${c.sx} ${c.sy}`).join('L') + 'Z', class: 'p3floor' }));
  const quads = [];
  for (let r = 0; r < nr - 1; r++)
    for (let c = 0; c < nc - 1; c++) {
      const vals = [z[r][c], z[r][c + 1], z[r + 1][c + 1], z[r + 1][c]];
      if (vals.some(v => !isFinite(v))) continue;
      const pts = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]].map(([cc, rr], k) => P(nx(xs[cc]), ny(ys[rr]), nz(vals[k])));
      const zm = vals.reduce((a, b) => a + b) / 4;
      quads.push({ pts, d: pts.reduce((a, p) => a + p.d, 0) / 4, color: colorAt((zm - zmin) / (zmax - zmin || 1)) });
    }
  quads.sort((a, b) => b.d - a.d);
  const gq = el('g', { class: 'p3mesh' });
  for (const q of quads) gq.append(el('path', { d: 'M' + q.pts.map(p => `${p.sx.toFixed(1)} ${p.sy.toFixed(1)}`).join('L') + 'Z', fill: q.color }));
  svg.append(gq);
  const lab = (x, y, zz, t) => { const p = P(x, y, zz); svg.append(el('text', { x: p.sx, y: p.sy, class: 'tick', 'text-anchor': 'middle' }, t)); };
  lab(0.62, -0.5, -0.5, 'x'); lab(-0.5, 0.62, -0.5, 'y');
  lab(-0.55, -0.55, 0.55, 'z ' + fmt(zmax)); lab(-0.55, -0.55, -0.5, fmt(zmin));
  svg.append(el('text', { x: w - 6, y: h - 6, class: 'tick', 'text-anchor': 'end' }, 'Arrastre para girar'));
}

function contour(svg, w, h, g, f) {
  const { z, xs, ys, nr, nc, zmin, zmax } = g;
  const L = 46, R = 58, T = 10, B = 26;
  const pw = w - L - R, ph = h - T - B;
  const x0 = xs[0], x1 = xs[nc - 1], y0 = ys[0], y1 = ys[nr - 1];
  const sx = v => L + (v - x0) / (x1 - x0 || 1) * pw, sy = v => T + ph - (v - y0) / (y1 - y0 || 1) * ph;
  // relleno por celdas
  const cw = pw / (nc - 1), chh = ph / (nr - 1);
  const gf = el('g');
  for (let r = 0; r < nr - 1; r++)
    for (let c = 0; c < nc - 1; c++) {
      const vals = [z[r][c], z[r][c + 1], z[r + 1][c], z[r + 1][c + 1]];
      const m = vals.reduce((a, b) => a + b) / 4;
      gf.append(el('rect', { x: sx(xs[c]), y: sy(ys[r + 1]), width: cw + 0.6, height: chh + 0.6, fill: colorAt((m - zmin) / (zmax - zmin || 1)) }));
    }
  svg.append(gf);
  // curvas de nivel (marching squares)
  const nl = f.levels || 10;
  const gl = el('g', { class: 'p3lines' });
  for (let k = 1; k < nl; k++) {
    const lv = zmin + (zmax - zmin) * k / nl;
    let d = '';
    for (let r = 0; r < nr - 1; r++)
      for (let c = 0; c < nc - 1; c++) {
        const a = z[r][c], b = z[r][c + 1], cc = z[r + 1][c + 1], dd = z[r + 1][c];
        const pts = [];
        const edge = (va, vb, xa, ya, xb, yb) => {
          if ((va < lv) !== (vb < lv) && isFinite(va) && isFinite(vb)) { const t = (lv - va) / (vb - va); pts.push([xa + (xb - xa) * t, ya + (yb - ya) * t]); }
        };
        edge(a, b, xs[c], ys[r], xs[c + 1], ys[r]);
        edge(b, cc, xs[c + 1], ys[r], xs[c + 1], ys[r + 1]);
        edge(cc, dd, xs[c + 1], ys[r + 1], xs[c], ys[r + 1]);
        edge(dd, a, xs[c], ys[r + 1], xs[c], ys[r]);
        for (let i = 0; i + 1 < pts.length; i += 2) d += `M${sx(pts[i][0]).toFixed(1)} ${sy(pts[i][1]).toFixed(1)}L${sx(pts[i + 1][0]).toFixed(1)} ${sy(pts[i + 1][1]).toFixed(1)}`;
      }
    if (d) gl.append(el('path', { d }));
  }
  svg.append(gl);
  svg.append(el('rect', { x: L, y: T, width: pw, height: ph, class: 'frame' }));
  for (let k = 0; k <= 4; k++) {
    const xv = x0 + (x1 - x0) * k / 4, yv = y0 + (y1 - y0) * k / 4;
    svg.append(el('text', { x: sx(xv), y: T + ph + 15, 'text-anchor': 'middle', class: 'tick' }, fmt(xv)));
    svg.append(el('text', { x: L - 5, y: sy(yv) + 4, 'text-anchor': 'end', class: 'tick' }, fmt(yv)));
  }
  // barra de colores
  const bx = L + pw + 12;
  for (let k = 0; k < 40; k++) svg.append(el('rect', { x: bx, y: T + ph - (k + 1) * ph / 40, width: 12, height: ph / 40 + 0.5, fill: colorAt(k / 39) }));
  svg.append(el('text', { x: bx + 15, y: T + 9, class: 'tick' }, fmt(zmax)));
  svg.append(el('text', { x: bx + 15, y: T + ph, class: 'tick' }, fmt(zmin)));
}
