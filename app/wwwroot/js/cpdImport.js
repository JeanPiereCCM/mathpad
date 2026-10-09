// Importa una hoja de Calcpad (.cpd): cada línea pasa a una o varias regiones apiladas.
//   a = 5cm      -> a := 5 cm =   (Calcpad muestra el resultado de las definiciones)
//   'texto       -> región de texto        "Título -> encabezado
//   $Plot{…}     -> gráfico                #hide … #show -> área contraída
// Lo que no tiene equivalente queda como una nota de texto que lo dice.
import { parseRegion, parseLinear } from './linear.js';
import { newRow, rowToJSON, op } from './model.js';

export const GRID = 9.4488;
const PAGE_W = 680;
const PAGE_H = 1009;               // alto útil de una página A4 con márgenes de 1.5 cm
const snapUp = v => Math.ceil(v / GRID - 1e-6) * GRID;
const round2 = v => Math.round(v * 100) / 100;

// ---------- tamaños estimados (para apilar regiones sin que se encimen) ----------
// Alto de una fila de átomos, en "líneas" de ~20 px.
export function rowHeight(items) {
  let h = 1;
  for (const a of items) h = Math.max(h, atomHeight(a));
  return h;
}
function atomHeight(a) {
  if (!a.rows) return 1;
  const H = n => rowHeight(a.rows[n]?.items || []);
  switch (a.k) {
    case 'frac': return H('n') + H('d') + 0.15;
    case 'sup': return 0.55 + H('e') * 0.75;
    case 'sub': case 'idx': return 1.2;
    case 'mat': {
      let s = 0;
      for (let r = 0; r < a.nr; r++) {
        let m = 1;
        for (let c = 0; c < a.nc; c++) m = Math.max(m, H('c' + (r * a.nc + c)));
        s += m;
      }
      return s + 0.3;
    }
    case 'prog': return a.order.reduce((s, n) => s + H(n), 0) + 0.2;
    case 'sum': case 'prod': return Math.max(H('a'), 1.3 + H('v') * 0.6 + H('t') * 0.6);
    case 'int': return Math.max(H('a'), 2.4);
    case 'der': return Math.max(H('a'), 2);
    default: return Math.max(...a.order.map(H), 1) + 0.15;
  }
}

// Ancho aproximado de una fila de átomos, en px.
export function rowWidth(items) {
  let w = 0;
  for (const a of items) w += atomWidth(a);
  return w;
}
function atomWidth(a) {
  if (a.k === 'ch') return /\d/.test(a.v) ? 8 : 9;
  if (a.k === 'op') return a.v === ':=' ? 22 : a.v.length > 2 ? 8 * a.v.length + 10 : 15;
  const W = n => rowWidth(a.rows[n]?.items || []);
  switch (a.k) {
    case 'frac': return Math.max(W('n'), W('d')) + 8;
    case 'sup': case 'sub': case 'idx': return W(a.order[0]) * 0.72 + 2;
    case 'sqrt': return W('a') + 14;
    case 'root': return W('a') + 14 + W('n') * 0.6;
    case 'paren': case 'abs': return W('a') + 12;
    case 'mat': {
      let s = 0;
      for (let c = 0; c < a.nc; c++) {
        let m = 8;
        for (let r = 0; r < a.nr; r++) m = Math.max(m, W('c' + (r * a.nc + c)));
        s += m + 10;
      }
      return s + 14;
    }
    case 'prog': return Math.max(...a.order.map(W)) + 14;
    case 'sum': case 'prod': return Math.max(24, W('v') * 0.7 + W('f') * 0.7) + W('a') + 6;
    case 'int': return 20 + W('a') + W('v') + 16;
    case 'der': return 24 + W('a');
    default: return Math.max(...a.order.map(W), 8) + 8;
  }
}

// Alto (px, en la cuadrícula) que ocupa una región matemática.
export function mathHeight(root, unit = []) {
  const lines = Math.max(rowHeight(root), unit.length ? rowHeight(unit) : 1);
  return snapUp(lines * 19 + 6);
}

// Alto de un texto: por párrafos, ~7 px por carácter.
export function textHeight(html, width = PAGE_W) {
  let h = 0;
  const blocks = html.replace(/<br\s*\/?>/gi, '\n').split(/<\/(?:div|p|h1|h2|h3|li)>|\n/i);
  for (const b of blocks) {
    const tag = /<h1/i.test(b) ? 28 : /<h2/i.test(b) ? 24 : /<h3/i.test(b) ? 22 : 19;
    const plain = b.replace(/<[^>]+>/g, '').replace(/&\w+;/g, ' ');
    if (!plain.trim() && !/<h\d/i.test(b)) continue;
    const per = Math.max(10, Math.floor(width / (tag > 19 ? 9.5 : 7)));
    h += Math.max(1, Math.ceil(plain.length / per)) * tag;
  }
  return snapUp(Math.max(h, 19) + 4);
}

// ---------- texto ----------
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
function textHtml(s) {
  // Calcpad admite HTML en los comentarios; si no hay etiquetas, es texto plano.
  if (/<\/?[a-z][^>]*>/i.test(s)) return s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|\S+)/gi, '');
  return esc(s);
}
const note = s => `<div><span style="color:#8a6d00">${s}</span></div>`;
// Un texto largo lleva ancho fijo para que se ajuste dentro del margen (el relleno de la región suma 10 px).
const textW = (html, x) => html.replace(/<[^>]+>/g, '').length * 7 > PAGE_W - x - 80 ? PAGE_W - x - 10 : null;

// Separa una línea en tramos de código y de texto ('…' y "…" abren y cierran texto).
function segments(line) {
  const out = [];
  let mode = null, buf = '';
  const flush = () => {
    if (buf.trim()) out.push({ type: mode ? (mode === '"' ? 'head' : 'text') : 'code', v: mode ? buf.trim() : buf.trim() });
    buf = '';
  };
  for (const c of line) {
    if (!mode && (c === "'" || c === '"')) { flush(); mode = c; continue; }
    if (mode && c === mode) { flush(); mode = null; continue; }
    buf += c;
  }
  flush();
  return out;
}

// ---------- importación ----------
export function importCpd(text) {
  const settings = { origin: 1, unitSystem: 'none' };
  const regions = [];
  const warnings = [];
  let y = 0;
  let area = null;                 // #hide abierto
  let textRun = null;              // texto de varias líneas seguidas
  let areaSeq = 0;

  // lo que no cabe en lo que queda de la página pasa a la siguiente (dentro de #hide no importa)
  const fit = h => {
    const p = Math.floor(y / PAGE_H);
    if (!area && h < PAGE_H && y + h > (p + 1) * PAGE_H) y = snapUp((p + 1) * PAGE_H);
  };
  const add = (r, h) => {
    fit(h);
    r.y = y;
    if (area) r.area = area.id;
    regions.push(r);
    y = snapUp(y + h);
  };
  const endText = () => { textRun = null; };
  const closeArea = () => {
    area.h = snapUp(Math.max(y - area.y, GRID * 4));
    regions.push(area);
    y = snapUp(area.y + GRID * 2);
    area = null;
    textRun = null;
  };
  const addText = (html, x = 0) => {
    if (textRun && x === 0) {
      const h = textHeight(textRun.html + html);
      const p = Math.floor(textRun.y / PAGE_H);
      if (area || textRun.y + h <= (p + 1) * PAGE_H) {
        textRun.html += html;
        textRun.w = textW(textRun.html, 0);
        y = snapUp(textRun.y + h);
        return;
      }
    }
    const r = { type: 'text', x, y, w: textW(html, x), html };
    add(r, textHeight(html, PAGE_W - x));
    if (x === 0) textRun = r;
  };
  const addNote = s => { endText(); addText(note(s)); endText(); };

  // líneas: une las continuadas con " _"
  const raw = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  const lines = [];
  for (let i = 0; i < raw.length; i++) {
    let l = raw[i];
    while (/\s_\s*$/.test(l) && i + 1 < raw.length) l = l.replace(/\s_\s*$/, ' ') + raw[++i].trim();
    lines.push(l);
  }

  let inMacro = false;
  for (const line of lines) {
    const s = line.trim();
    if (inMacro) {
      if (/^#end\s+def\b/i.test(s)) inMacro = false;
      continue;
    }
    if (!s) { endText(); y = snapUp(y + GRID); continue; }

    if (s.startsWith('#')) {
      endText();
      const m = /^#\s*([a-z]+)(?:\s+(.*))?$/i.exec(s);
      const d = (m?.[1] || '').toLowerCase();
      const arg = (m?.[2] || '').trim();
      if (d === 'deg') settings.degrees = 0;
      else if (d === 'rad') settings.degrees = 1;
      else if (d === 'round' && /^\d+$/.test(arg)) settings.decimals = +arg;
      else if (d === 'hide' && !area) {
        // el área se agrega al cerrar, después de su contenido (así la hoja cuenta sus regiones)
        area = { id: 'cpd' + (++areaSeq), type: 'area', x: 0, y, h: GRID * 4, collapsed: true };
        y = snapUp(y + GRID * 2);
      } else if ((d === 'show' || d === 'post' || d === 'pre') && area) {
        closeArea();
      } else if (d === 'show' || d === 'post') { /* ya visible */ }
      else if (d === 'def') {
        if (!/=/.test(arg) || /=\s*$/.test(arg)) inMacro = true;
        addNote(`Calcpad: <code>${esc(s)}</code> — las macros no tienen equivalente en MathPad; no se importó.`);
      } else if (d === 'if' || d === 'else' || (d === 'end' && /^if\b/i.test(arg))) {
        addNote(`Calcpad: <code>${esc(s)}</code> — MathPad no tiene bloques condicionales; se importan todas las ramas.`);
      } else if (['for', 'repeat', 'while', 'loop', 'break', 'continue'].includes(d)) {
        addNote(`Calcpad: <code>${esc(s)}</code> — sin equivalente en MathPad (los bucles van dentro de un programa).`);
      } else addNote(`Calcpad: <code>${esc(s)}</code> — sin equivalente en MathPad.`);
      continue;
    }

    if (/^\$plot\s*\{/i.test(s)) {
      endText();
      const p = plotRegion(s, y);
      if (p) add(p, snapUp(p.h + 48));
      else { addNote(`Calcpad: <code>${esc(s)}</code> — este gráfico no se pudo convertir.`); warnings.push(s); }
      continue;
    }

    const segs = segments(line);
    if (segs.every(g => g.type !== 'code')) {
      for (const g of segs) {
        if (g.type === 'head') { endText(); addText(`<h2>${textHtml(g.v)}</h2>`); endText(); }
        else addText(`<div>${textHtml(g.v)}</div>`);
      }
      continue;
    }

    // línea con matemáticas (y quizá texto a los lados)
    endText();
    let x = 0, hLine = 0;
    const cells = [];
    for (const g of segs) {
      if (x >= PAGE_W - 40) break;
      if (g.type === 'code') {
        let reg;
        try {
          const r = parseRegion(g.v, { show: true, origin: 1 });
          reg = { type: 'math', x: round2(x), root: rowToJSON(newRow(r.root)), unit: rowToJSON(newRow(r.unit)) };
          const w = rowWidth(r.root) + (r.kind === 'def' || r.kind === 'eval' ? 70 : 0) + rowWidth(r.unit);
          hLine = Math.max(hLine, mathHeight(r.root, r.unit));
          x = snapUp(x + w + GRID * 2);
        } catch (e) {
          warnings.push(g.v + ': ' + e.message);
          const html = note(`No se pudo convertir: <code>${esc(g.v)}</code>`);
          reg = { type: 'text', x: round2(x), w: null, html };
          hLine = Math.max(hLine, textHeight(html));
          x = snapUp(x + g.v.length * 8 + 160);
        }
        cells.push(reg);
      } else {
        const html = g.type === 'head' ? `<h3>${textHtml(g.v)}</h3>` : `<div>${textHtml(g.v)}</div>`;
        cells.push({ type: 'text', x: round2(x), w: null, html });
        hLine = Math.max(hLine, textHeight(html, PAGE_W - x));
        x = snapUp(x + Math.min(g.v.replace(/<[^>]+>/g, '').length * 7 + 12, PAGE_W - x));
      }
    }
    fit(hLine);
    for (const reg of cells) {
      reg.y = y;
      if (area) reg.area = area.id;
      regions.push(reg);
    }
    y = snapUp(y + Math.max(hLine, GRID * 2) + GRID);
  }
  if (area) closeArea();
  return { format: 'mathpad', version: 1, settings, regions, warnings };
}

// $Plot{f(x) & g(x) @ x = a : b}
function plotRegion(s, y) {
  const m = /^\$plot\s*\{(.*)\}\s*$/i.exec(s);
  if (!m) return null;
  const body = m[1];
  const at = body.lastIndexOf('@');
  if (at < 0) return null;
  const fs = body.slice(0, at).split('&').map(t => t.trim()).filter(Boolean);
  const r = /^\s*([^=]+?)\s*=\s*(.+?)\s*:\s*(.+?)\s*$/.exec(body.slice(at + 1));
  if (!r || !fs.length || fs.some(f => f.includes('|'))) return null;
  try {
    const ys = [];
    fs.forEach((f, i) => {
      const a = parseLinear(f, { origin: 1 });
      if (i) ys.push(op(','));
      ys.push(...a);
    });
    const row = a => rowToJSON(newRow(a));
    return {
      type: 'plot', x: 0, y, w: 340, h: 220,
      f: { ys: row(ys), x: row(parseLinear(r[1])), xmin: row(parseLinear(r[2], { origin: 1 })), xmax: row(parseLinear(r[3], { origin: 1 })), ymin: [], ymax: [] }
    };
  } catch {
    return null;
  }
}
