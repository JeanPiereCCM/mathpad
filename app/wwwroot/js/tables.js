// Tablas con cálculo (hoja de cálculo dentro de MathPad): cada columna es un vector con el nombre
// del encabezado («P (kN)» → P en kN); las celdas pueden ser números, texto o fórmulas «=P*L/4»
// escritas en la misma sintaxis lineal que las ecuaciones. Dentro de una fórmula, el nombre de una
// columna es el valor de esa columna en la misma fila; «P[2]» el de otra fila; «B3» al estilo Excel;
// «max(P)» la columna completa; y cualquier variable definida arriba en la hoja.
// La tabla con nombre («Cargas») también es una matriz para la hoja.
import { atomsFromText } from './model.js';
import { tr, unitExpr, stringValue } from './translate.js';
import { valueNode, m } from './render.js';

export function newTableData(rows = 3, cols = 2) {
  const names = ['x', 'y', 'z', 'u', 'v', 'w'];
  return Array.from({ length: cols }, (_, j) => ({ name: names[j] || `c${j + 1}`, unit: '', vals: Array(rows).fill('') }));
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const nameHtml = n => {
  const [b, ...sub] = String(n || '').split('_');
  return `<i>${esc(b)}</i>${sub.length ? `<sub>${esc(sub.join(','))}</sub>` : ''}`;
};
const unitHtml = u => esc(u || '').replace(/\^(\d+)/g, '<sup>$1</sup>').replace(/\*/g, '·');

export const isFormula = v => String(v ?? '').trim().startsWith('=');
export const isNumber = v => /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(String(v ?? '').trim());
const blank = v => !String(v ?? '').trim();
const VALID_NAME = /^[\p{L}][\p{L}\d_′.]*$/u;
const prefix = r => 'tbl' + String(r.id).replace(/[^A-Za-z0-9]/g, '');
const cellVar = (r, i, j) => `${prefix(r)}_c${j}_r${i}`;
const normName = n => String(n || '').trim();
const colLetters = c => { let s = ''; for (c++; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; };
const colIndex = s => { let c = 0; for (const ch of s.toUpperCase()) c = c * 26 + (ch.charCodeAt(0) - 64); return c - 1; };
const AGG = new Set(['max', 'min', 'sum', 'sumsq', 'srss', 'average', 'mean', 'count', 'len', 'sort', 'rsort', 'reverse', 'cumsum', 'norm', 'norm_1', 'norm_2', 'norm_e', 'norm_i', 'median', 'mode', 'range', 'var', 'stdev', 'product']);

export function tableRows(r) { return Math.max(...r.cols.map(c => c.vals.length), 1); }

// Encabezado «P (kN)» → { name: 'P', unit: 'kN' }
export function parseHeader(text) {
  const mm = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(String(text || '').trim());
  return mm ? { name: mm[1].trim(), unit: mm[2].trim() } : { name: String(text || '').trim(), unit: '' };
}
export const headerText = c => c.unit?.trim() ? `${c.name} (${c.unit})` : (c.name || '');

function colVar(r, j, ctx) {
  const c = r.cols[j];
  const n = normName(c.name);
  if (VALID_NAME.test(n)) { try { return tr(atomsFromText(n), ctx); } catch { } }
  return `${prefix(r)}_c${j}`;
}
const publicName = c => { const n = normName(c.name); return VALID_NAME.test(n) ? n.replace(/\./g, '_') : ''; };

// Sustituye en el texto de una fórmula las referencias a columnas y celdas por variables del motor.
// Devuelve { text, deps:[{i,j}|{col:j}], error }.
function resolveRefs(r, i, j, text, origin) {
  const cols = r.cols, n = tableRows(r);
  const deps = [];
  let error = null;
  const re = /[\p{L}][\p{L}\d_′]*(?:\.[\p{L}\d]+)*(?:\s*\[\s*(-?\d+)\s*\])?/gu;
  const out = text.replace(re, (tok, idx, pos) => {
    const after = text.slice(pos + tok.length);
    if (/^\s*\(/.test(after)) return tok;                      // nombre de función
    const base = tok.replace(/\s*\[.*$/, '');
    let cj = cols.findIndex(c => normName(c.name) === base);
    if (cj < 0 && base.includes('.')) cj = cols.findIndex(c => normName(c.name) === base.replace(/\./g, '_'));
    let ri;
    if (cj >= 0) {
      if (idx !== undefined) ri = +idx - origin;
      else {
        const before = text.slice(0, pos);
        const fn = /([\p{L}_][\p{L}\d_]*)\s*\(\s*$/u.exec(before);
        if (fn && AGG.has(fn[1].toLowerCase()) && /^\s*[),]/.test(after)) { deps.push({ col: cj }); return `COLREF${cj}`; }
        ri = i;
      }
    } else if (/^[A-Za-z]{1,2}\d+$/.test(tok) && colIndex(tok.replace(/\d+$/, '')) < cols.length) {
      cj = colIndex(tok.replace(/\d+$/, ''));
      ri = +tok.replace(/^[A-Za-z]+/, '') - 1;
    } else return tok;
    if (ri === i && cj === j) { error = 'La celda se refiere a sí misma.'; return '0'; }
    if (ri < 0 || ri >= n) { error = `La fila ${ri + origin} no existe.`; return '0'; }
    if (blank(cols[cj].vals[ri])) return '0';
    deps.push({ i: ri, j: cj });
    return `CELLREF${ri}_${cj}`;
  });
  return { text: out, deps, error };
}

// Valor literal de una celda como expresión del motor.
function literalExpr(r, c, v, ctx) {
  const s = String(v).trim();
  if (isNumber(s)) {
    const num = tr(atomsFromText(s), ctx);
    const unit = c.unit?.trim() ? unitExpr(atomsFromText(c.unit.trim()), ctx) : '';
    return unit ? `(${num})*${unit}` : num;
  }
  return `(${stringValue(s)})`;
}

// Pedidos al motor: celdas con fórmula, celdas a las que se hace referencia, un vector por columna,
// totales y la matriz de la tabla, en orden de dependencia.
export function tableItems(r, ctx) {
  const origin = ctx.origin ?? 0;
  const n = tableRows(r);
  const cols = r.cols;
  const P = prefix(r);
  const items = [];
  const errors = {};         // 'i,j' -> error propio de la celda (circular, fila inexistente, sintaxis)
  r.cellErrors = errors;
  const nodes = new Map();   // clave -> { deps: [claves], emit() }
  const colUnit = c => c.unit?.trim() ? unitExpr(atomsFromText(c.unit.trim()), ctx) : '';
  const cv = j => colVar(r, j, ctx);
  const formulaCells = [];
  cols.forEach((c, j) => c.vals.forEach((v, i) => {
    if (blank(v)) return;
    const key = `${i},${j}`;
    if (isFormula(v)) {
      formulaCells.push(key);
      const res = resolveRefs(r, i, j, String(v).trim().slice(1), origin);
      nodes.set(key, {
        deps: res.deps.map(d => d.col !== undefined ? `c${d.col}` : `${d.i},${d.j}`),
        emit() {
          if (res.error) { errors[key] = res.error; return { id: `${r.id}:f${i}_${j}`, type: 'math', expr: '?' }; }
          let expr;
          try {
            expr = tr(atomsFromText(res.text), ctx)
              .replace(/CELLREF(\d+)_(\d+)/g, (_, a, b) => cellVar(r, +a, +b))
              .replace(/COLREF(\d+)/g, (_, a) => cv(+a));
          } catch (e) { errors[key] = 'No se entiende la fórmula: ' + (e.message || e); return { id: `${r.id}:f${i}_${j}`, type: 'math', expr: '?' }; }
          let unit = '';
          try { unit = colUnit(c); } catch { }
          return { id: `${r.id}:f${i}_${j}`, type: 'math', expr: `${cellVar(r, i, j)} = ${expr}${unit ? '|' + unit : ''}` };
        }
      });
    } else {
      nodes.set(key, { deps: [], emit() { try { return { id: `${r.id}:l${i}_${j}`, type: 'math', expr: `${cellVar(r, i, j)} = ${literalExpr(r, c, v, ctx)}` }; } catch { return null; } } });
    }
  }));
  // vectores por columna (hasta la última celda con contenido)
  cols.forEach((c, j) => {
    let last = c.vals.length - 1;
    while (last >= 0 && blank(c.vals[last])) last--;
    if (last < 0) return;
    const deps = [];
    for (let i = 0; i <= last; i++) if (isFormula(c.vals[i])) deps.push(`${i},${j}`);
    nodes.set(`c${j}`, {
      deps,
      emit() {
        const elems = [];
        for (let i = 0; i <= last; i++) {
          const v = c.vals[i];
          if (blank(v)) { let u = ''; try { u = colUnit(c); } catch { } elems.push(u ? `0*${u}` : '0'); }
          else if (isFormula(v)) elems.push(cellVar(r, i, j));
          else { try { elems.push(literalExpr(r, c, v, ctx)); } catch { elems.push('0'); } }
        }
        return { id: `${r.id}:c${j}`, type: 'math', expr: `${cv(j)} = [${elems.join('; ')}]` };
      }
    });
    if (c.total) nodes.set(`t${j}`, {
      deps: [`c${j}`],
      emit() { let unit = ''; try { unit = colUnit(c); } catch { } return { id: `${r.id}:t${j}`, type: 'math', expr: `${P}_t${j} = sum(${cv(j)})${unit ? '|' + unit : ''}` }; }
    });
  });
  const tname = normName(r.name);
  if (VALID_NAME.test(tname)) {
    // solo columnas numéricas (las de texto no entran en la matriz)
    const vecs = cols.map((c, j) => nodes.has(`c${j}`) && c.vals.every(v => blank(v) || isFormula(v) || isNumber(v)) ? j : -1).filter(j => j >= 0);
    if (vecs.length) nodes.set('m', {
      deps: vecs.map(j => `c${j}`),
      emit() {
        let name;
        try { name = tr(atomsFromText(tname), ctx); } catch { return null; }
        const expr = vecs.map(j => cv(j)).reduce((a, b) => `augment(${a}; ${b})`);
        return { id: `${r.id}:m`, type: 'math', expr: `${name} = ${expr}` };
      }
    });
  }
  // orden por dependencias (ciclo → error en la celda)
  const state = new Map();
  const visit = key => {
    const node = nodes.get(key);
    if (!node) return;
    const st = state.get(key);
    if (st === 2) return;
    if (st === 1) { node.cycle = true; return; }
    state.set(key, 1);
    for (const d of node.deps) { visit(d); if (nodes.get(d)?.cycle && /,/.test(key)) node.cycle = true; }
    state.set(key, 2);
    let it;
    if (node.cycle && /,/.test(key)) { errors[key] = 'Referencia circular entre celdas.'; it = { id: `${r.id}:f${key.replace(',', '_')}`, type: 'math', expr: '?' }; }
    else it = node.emit();
    if (it) items.push(it);
  };
  for (const key of nodes.keys()) visit(key);
  return items;
}

export function tableNames(r) {
  const out = r.cols.map(publicName).filter(Boolean);
  const t = normName(r.name);
  if (VALID_NAME.test(t)) out.push(t.replace(/\./g, '_'));
  return out;
}

// ---------- dibujo ----------
const fmtPlain = x => isFinite(x) ? String(+x.toPrecision(15)) : '';

export function renderTable(r, te, results, fmt) {
  const n = tableRows(r) + (te ? 1 : 0);
  const origin = fmt?.origin ?? 0;
  const wrap = document.createElement('div');
  wrap.className = 'tblwrap';
  if (te) wrap.tabIndex = 0;
  const err = id => { const o = results?.get(id); return o && !o.ok ? o.error : null; };
  const name = document.createElement('div');
  name.className = 'tblname';
  if (te) name.innerHTML = `<input class="tname" value="${esc(r.name || '')}" placeholder="nombre de la tabla" spellcheck="false" title="Nombre de la tabla: también es una matriz para la hoja">`;
  else if (r.name) name.innerHTML = nameHtml(r.name) + ' <span class="defop">≔</span>';
  const merr = err(`${r.id}:m`);
  if (merr) { name.classList.add('err'); name.title = merr; }
  if (r.link) { const l = document.createElement('span'); l.className = 'tlink'; l.textContent = '⛓ ' + String(r.link.path || '').split(/[\\/]/).pop() + (r.link.sheet ? ' · ' + r.link.sheet : ''); l.title = 'Vinculada con ' + r.link.path + (r.link.error ? '\n' + r.link.error : ''); if (r.link.error) l.classList.add('err'); name.append(l); }
  if (te || r.name || r.link) wrap.append(name);
  const t = document.createElement('table');
  t.className = 'mptable' + (te ? ' editing' : '');
  const head = document.createElement('tr');
  head.append(Object.assign(document.createElement('th'), { className: 'corner' }));
  r.cols.forEach((c, j) => {
    const th = document.createElement('th');
    th.dataset.j = j; th.dataset.i = -1;
    th.innerHTML = `<span class="hname">${nameHtml(c.name)}</span>${c.unit?.trim() ? ` <span class="hunit">(${unitHtml(c.unit)})</span>` : ''}${te ? '<span class="grip"></span>' : ''}`;
    if (c.w) th.style.width = c.w + 'px';
    const e = err(`${r.id}:c${j}`);
    if (e) { th.classList.add('err'); th.title = e; }
    head.append(th);
  });
  t.append(head);
  const cellFmt = c => c.dec !== undefined && c.dec !== null && c.dec !== '' ? { ...fmt, decimals: +c.dec } : fmt;
  const resultCell = (td, id, c, own) => {
    if (own) { td.classList.add('err'); td.title = own; td.innerHTML = '<span class="ph">?</span>'; return; }
    const o = results?.get(id);
    if (!o) { td.innerHTML = '<span class="ph">…</span>'; return; }
    if (!o.ok) { td.classList.add('err'); td.title = o.error || ''; td.innerHTML = '<span class="ph">?</span>'; return; }
    const math = m('math', { class: 'mp' });
    const node = valueNode(o, cellFmt(c), !c.unit?.trim());
    if (node) math.append(node);
    td.replaceChildren(math);
  };
  for (let i = 0; i < n; i++) {
    const row = document.createElement('tr');
    const rn = document.createElement('th');
    rn.className = 'rowno';
    rn.textContent = origin + i;
    rn.dataset.i = i;
    row.append(rn);
    r.cols.forEach((c, j) => {
      const td = document.createElement('td');
      td.dataset.i = i; td.dataset.j = j;
      const v = c.vals[i] ?? '';
      if (isFormula(v)) { td.classList.add('fx'); resultCell(td, `${r.id}:f${i}_${j}`, c, r.cellErrors?.[`${i},${j}`]); if (!td.classList.contains('err')) td.title = String(v).trim(); }
      else if (isNumber(v)) td.textContent = String(v).trim();
      else { td.classList.add('txt'); td.textContent = String(v); }
      row.append(td);
    });
    t.append(row);
  }
  if (r.cols.some(c => c.total)) {
    const row = document.createElement('tr');
    row.className = 'total';
    const rn = document.createElement('th'); rn.className = 'rowno'; rn.textContent = 'Σ'; row.append(rn);
    r.cols.forEach((c, j) => {
      const td = document.createElement('td');
      td.dataset.j = j; td.dataset.i = 'sum';
      if (c.total) resultCell(td, `${r.id}:t${j}`, c);
      row.append(td);
    });
    t.append(row);
  }
  wrap.append(t);
  if (te) { const fh = document.createElement('div'); fh.className = 'fillh'; fh.title = 'Arrastre para rellenar (serie o copia de la fórmula)'; wrap.append(fh); }
  return wrap;
}

export function addColumn(r, at) {
  const j = at === undefined ? r.cols.length : at;
  r.cols.splice(j, 0, { name: '', unit: '', vals: Array(tableRows(r)).fill('') });
}
export function removeColumn(r, j) { if (r.cols.length > 1) r.cols.splice(j, 1); }
export function insertRow(r, i) { for (const c of r.cols) { while (c.vals.length < i) c.vals.push(''); c.vals.splice(i, 0, ''); } }
export function removeRow(r, i) { for (const c of r.cols) if (i < c.vals.length) c.vals.splice(i, 1); trimRows(r); }
export function trimRows(r) {
  let n = tableRows(r);
  while (n > 1 && r.cols.every(c => blank(c.vals[n - 1]))) { n--; for (const c of r.cols) c.vals.length = Math.min(c.vals.length, n); }
}
export function setCell(r, i, j, v) {
  const c = r.cols[j];
  if (!c) return;
  while (c.vals.length <= i) c.vals.push('');
  c.vals[i] = v;
}

// Ajusta las referencias de fila de una fórmula al copiarla d filas más abajo (B3 → B4, P[2] → P[3]).
export function shiftFormula(text, d, r) {
  if (!d || !isFormula(text)) return text;
  const names = new Set(r.cols.map(c => normName(c.name)));
  return text.replace(/([\p{L}][\p{L}\d_′.]*)\s*\[\s*(-?\d+)\s*\]|(?<![\p{L}\d_])([A-Za-z]{1,2})(\d+)(?![\p{L}\d_(])/gu, (tok, nm, k, col, row) => {
    if (nm !== undefined) return names.has(nm) ? `${nm}[${+k + d}]` : tok;
    if (names.has(tok)) return tok;
    return colIndex(col) < r.cols.length ? `${col}${Math.max(1, +row + d)}` : tok;
  });
}

// ---------- edición tipo hoja de cálculo ----------
let lastCopy = null;   // { tsv, cells, i0 } para pegar con fórmulas dentro de MathPad
let menuEl = null;
function closeMenu() { menuEl?.remove(); menuEl = null; }
document.addEventListener('mousedown', e => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);

function showMenu(x, y, items) {
  closeMenu();
  const el = document.createElement('div');
  el.className = 'tblmenu';
  for (const it of items) {
    if (it === '-') { el.append(Object.assign(document.createElement('div'), { className: 'sep' })); continue; }
    const d = document.createElement('div');
    d.className = 'mi';
    if (it.html) { d.innerHTML = it.html; it.ready?.(d); }
    else { d.textContent = (it.checked ? '✓ ' : '') + it.label; d.onclick = () => { closeMenu(); it.action(); }; }
    el.append(d);
  }
  el.style.left = Math.min(x, window.innerWidth - 230) + 'px';
  el.style.top = Math.min(y, window.innerHeight - 20 - items.length * 24) + 'px';
  document.body.append(el);
  menuEl = el;
}

export class TableEditor {
  constructor(sheet, r) {
    this.sheet = sheet;
    this.r = r;
    this.cur = { i: 0, j: 0 };
    this.anchor = null;      // esquina opuesta de la selección (null = solo la celda actual)
    this.edit = null;        // { i, j, mode: 'enter'|'edit', value }
  }

  get wrap() { return this.r.el.querySelector('.tblwrap'); }
  get table() { return this.r.el.querySelector('table.mptable'); }
  td(i, j) { return this.table?.querySelector(`[data-i="${i}"][data-j="${j}"]`); }
  rows() { return tableRows(this.r); }
  range() {
    const a = this.anchor || this.cur;
    return { i0: Math.min(a.i, this.cur.i), i1: Math.max(a.i, this.cur.i), j0: Math.min(a.j, this.cur.j), j1: Math.max(a.j, this.cur.j) };
  }

  redraw() { this.sheet.renderTableRegion(this.r); }
  changed(group = true) { this.sheet.commit(group ? this.r.id : undefined); this.sheet.requestCalc(); this.redraw(); this.sheet.layout(); }

  // Enlaza los eventos con el DOM recién dibujado.
  bind(el) {
    const wrap = el.querySelector('.tblwrap');
    if (!wrap) return;
    wrap.addEventListener('keydown', e => this.key(e));
    wrap.addEventListener('mousedown', e => this.mouse(e));
    wrap.addEventListener('dblclick', e => {
      const c = e.target.closest?.('[data-j]');
      if (c && c.dataset.i !== 'sum') { this.select(+c.dataset.i, +c.dataset.j); this.startEdit('edit'); }
    });
    wrap.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); this.menu(e); });
    wrap.addEventListener('copy', e => this.copy(e, false));
    wrap.addEventListener('cut', e => this.copy(e, true));
    wrap.addEventListener('paste', e => this.paste(e));
    const tn = wrap.querySelector('input.tname');
    if (tn) {
      tn.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); tn.blur(); wrap.focus(); } });
      tn.addEventListener('change', () => { this.r.name = tn.value.trim(); this.changed(false); });
      tn.addEventListener('mousedown', e => e.stopPropagation());
    }
    this.applySelection();
    if (this.edit) this.placeInput();
    else if (!wrap.contains(document.activeElement)) wrap.focus({ preventScroll: true });
  }

  applySelection() {
    const t = this.table;
    if (!t) return;
    for (const c of t.querySelectorAll('.sel, .cur')) c.classList.remove('sel', 'cur');
    const { i0, i1, j0, j1 } = this.range();
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) this.td(i, j)?.classList.add('sel');
    const cur = this.td(this.cur.i, this.cur.j);
    cur?.classList.add('cur');
    const fh = this.wrap?.querySelector('.fillh');
    const last = this.td(i1, j1);
    if (fh && last) {
      const wb = this.wrap.getBoundingClientRect(), b = last.getBoundingClientRect(), z = this.sheet.zoom || 1;
      fh.style.left = (b.right - wb.left) / z - 4 + 'px';
      fh.style.top = (b.bottom - wb.top) / z - 4 + 'px';
    }
  }

  select(i, j, extend = false) {
    const n = this.rows() + 1;   // fila extra para crecer
    i = Math.max(-1, Math.min(n - 1, i));
    j = Math.max(0, Math.min(this.r.cols.length - 1, j));
    if (extend) { if (!this.anchor) this.anchor = { ...this.cur }; } else this.anchor = null;
    this.cur = { i, j };
    this.applySelection();
  }

  move(di, dj, extend) { this.select(this.cur.i + di, this.cur.j + dj, extend); }

  cellText(i, j) { return i < 0 ? headerText(this.r.cols[j]) : (this.r.cols[j]?.vals[i] ?? ''); }

  write(i, j, v) {
    if (i < 0) { Object.assign(this.r.cols[j], parseHeader(v)); return; }
    setCell(this.r, i, j, v);
  }

  startEdit(mode, initial) {
    if (this.cur.i === undefined) return;
    this.edit = { i: this.cur.i, j: this.cur.j, mode, value: initial !== undefined ? initial : this.cellText(this.cur.i, this.cur.j) };
    this.placeInput();
  }

  placeInput() {
    const cell = this.td(this.edit.i, this.edit.j);
    if (!cell) { this.edit = null; return; }
    const inp = document.createElement('input');
    inp.className = 'cellinput';
    inp.value = this.edit.value;
    inp.spellcheck = false;
    inp.style.width = Math.max(60, cell.clientWidth - 8) + 'px';
    cell.replaceChildren(inp);
    cell.classList.add('editcell');
    inp.addEventListener('input', () => { this.edit.value = inp.value; });
    inp.addEventListener('mousedown', e => e.stopPropagation());
    inp.focus();
    if (this.edit.mode === 'edit') inp.setSelectionRange(inp.value.length, inp.value.length);
    else inp.select();
    this.input = inp;
  }

  commitEdit() {
    if (!this.edit) return false;
    const { i, j } = this.edit;
    let v = this.input ? this.input.value : this.edit.value;
    this.edit = null; this.input = null;
    const before = this.cellText(i, j);
    if (v === before) { this.redraw(); return false; }
    this.write(i, j, v);
    trimRows(this.r);
    this.changed();
    return true;
  }

  cancelEdit() { this.edit = null; this.input = null; this.redraw(); }

  key(e) {
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, shift = e.shiftKey;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (this.edit) {
      if (k === 'Escape') { stop(); this.cancelEdit(); return; }
      if (k === 'Enter') { stop(); this.commitEdit(); this.move(shift ? -1 : 1, 0); return; }
      if (k === 'Tab') { stop(); this.commitEdit(); this.move(0, shift ? -1 : 1); return; }
      if (k === 'F2') { stop(); this.edit.mode = 'edit'; return; }
      if (k.startsWith('Arrow') && this.edit.mode === 'enter') {
        stop(); this.commitEdit();
        this.move(k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0, k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0);
        return;
      }
      e.stopPropagation();   // el resto lo maneja el cuadro de texto
      return;
    }
    if (k === 'Escape') { if (this.anchor) { stop(); this.anchor = null; this.applySelection(); } return; }   // sin selección: termina la edición (la hoja)
    if (k.startsWith('Arrow')) {
      stop();
      if (ctrl) { const n = this.rows(); return this.select(k === 'ArrowDown' ? n - 1 : k === 'ArrowUp' ? 0 : this.cur.i, k === 'ArrowRight' ? this.r.cols.length - 1 : k === 'ArrowLeft' ? 0 : this.cur.j, shift); }
      return this.move(k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0, k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0, shift);
    }
    if (k === 'Enter') { stop(); return this.move(shift ? -1 : 1, 0); }
    if (k === 'Tab') { stop(); return this.move(0, shift ? -1 : 1); }
    if (k === 'Home') { stop(); return this.select(ctrl ? 0 : this.cur.i, 0, shift); }
    if (k === 'End') { stop(); return this.select(ctrl ? this.rows() - 1 : this.cur.i, this.r.cols.length - 1, shift); }
    if (k === 'F2') { stop(); return this.startEdit('edit'); }
    if (k === 'Delete' || k === 'Backspace') { stop(); return this.clearSelection(); }
    if (ctrl && !e.altKey && k.toLowerCase() === 'a') { stop(); this.anchor = { i: 0, j: 0 }; this.cur = { i: this.rows() - 1, j: this.r.cols.length - 1 }; return this.applySelection(); }
    if (ctrl && !e.altKey && (k === '+' || k === '-')) { stop(); return k === '+' ? this.insertRows(this.cur.i, 1) : this.deleteRows(); }
    if (ctrl) return;   // Ctrl+C/X/V llegan como eventos copy/cut/paste; Ctrl+Z/Y los maneja la hoja
    if (k.length === 1 && !e.altKey) { e.stopPropagation(); this.startEdit('enter', ''); }   // el carácter cae en el cuadro nuevo
  }

  mouse(e) {
    if (e.button !== 0) return;
    const wrap = this.wrap;
    if (e.target.classList?.contains('grip')) return this.resizeColumn(e, +e.target.closest('th').dataset.j);
    if (e.target.classList?.contains('fillh')) return this.fillDrag(e);
    const cell = e.target.closest?.('[data-j]');
    if (!cell || !wrap.contains(cell)) return;
    e.preventDefault(); e.stopPropagation();
    if (this.edit && this.input) this.commitEdit();
    wrap.focus({ preventScroll: true });
    if (cell.dataset.i === 'sum') return;
    const i = +cell.dataset.i, j = +cell.dataset.j;
    this.select(i, j, e.shiftKey);
    const move = ev => {
      const c = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('[data-j]');
      if (c && this.table.contains(c) && c.dataset.i !== 'sum') { const ni = +c.dataset.i, nj = +c.dataset.j; if (ni !== this.cur.i || nj !== this.cur.j) this.select(ni, nj, true); }
    };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  resizeColumn(e, j) {
    e.preventDefault(); e.stopPropagation();
    const th = this.table.querySelector(`th[data-j="${j}"]`);
    const w0 = th.getBoundingClientRect().width / (this.sheet.zoom || 1), x0 = e.clientX;
    const move = ev => { this.r.cols[j].w = Math.max(30, Math.round(w0 + (ev.clientX - x0) / (this.sheet.zoom || 1))); th.style.width = this.r.cols[j].w + 'px'; this.applySelection(); };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); this.sheet.commit(); this.sheet.layout(); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  // Arrastre de la esquina: rellena hacia abajo (serie 1,2,3…, copia, o fórmula con filas ajustadas).
  fillDrag(e) {
    e.preventDefault(); e.stopPropagation();
    const { i1 } = this.range();
    let target = i1;
    const move = ev => {
      const c = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('td[data-i]');
      if (!c || !this.table.contains(c) || c.dataset.i === 'sum') return;
      target = Math.max(i1, +c.dataset.i);
      for (const x of this.table.querySelectorAll('.fillto')) x.classList.remove('fillto');
      const { j0, j1 } = this.range();
      for (let i = i1 + 1; i <= target; i++) for (let j = j0; j <= j1; j++) this.td(i, j)?.classList.add('fillto');
    };
    const up = () => {
      window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
      if (target > i1) this.fillDown(target);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  fillDown(toRow) {
    const { i0, i1, j0, j1 } = this.range();
    if (i0 < 0) return;
    for (let j = j0; j <= j1; j++) {
      const src = [];
      for (let i = i0; i <= i1; i++) src.push(this.cellText(i, j));
      const nums = src.map(v => isNumber(v) ? +v : null);
      const series = nums.length >= 2 && nums.every(v => v !== null);
      const step = series ? (nums[nums.length - 1] - nums[0]) / (nums.length - 1) : 0;
      for (let i = i1 + 1; i <= toRow; i++) {
        const k = (i - i0) % src.length, v = src[k];
        if (series) setCell(this.r, i, j, fmtPlain(nums[nums.length - 1] + step * (i - i1)));
        else setCell(this.r, i, j, shiftFormula(v, i - (i0 + k), this.r));
      }
    }
    this.anchor = { i: i0, j: j0 }; this.cur = { i: toRow, j: j1 };
    this.changed(false);
  }

  clearSelection() {
    const { i0, i1, j0, j1 } = this.range();
    for (let i = Math.max(0, i0); i <= i1; i++) for (let j = j0; j <= j1; j++) if (i < this.r.cols[j].vals.length) this.r.cols[j].vals[i] = '';
    if (i0 < 0) for (let j = j0; j <= j1; j++) { this.r.cols[j].name = ''; this.r.cols[j].unit = ''; }
    trimRows(this.r);
    this.changed(false);
  }

  // Copia la selección como texto separado por tabuladores (lo que Excel pega como tabla).
  copy(e, cut) {
    if (this.edit) return;   // el cuadro de texto copia lo suyo
    e.preventDefault(); e.stopPropagation();
    const { i0, i1, j0, j1 } = this.range();
    const lines = [], cells = [];
    for (let i = i0; i <= i1; i++) {
      const row = [], raw = [];
      for (let j = j0; j <= j1; j++) {
        const v = this.cellText(i, j);
        raw.push(v);
        if (i >= 0 && isFormula(v)) { const o = this.sheet.results.get(`${this.r.id}:f${i}_${j}`); row.push(o?.ok && o.kind === 'scalar' ? fmtPlain(o.re[0]) : v); }
        else row.push(v);
      }
      lines.push(row.join('\t')); cells.push(raw);
    }
    const tsv = lines.join('\r\n');
    e.clipboardData.setData('text/plain', tsv);
    lastCopy = { tsv, cells, i0 };
    if (cut) this.clearSelection();
  }

  paste(e) {
    if (this.edit) return;
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!text) return;
    e.preventDefault(); e.stopPropagation();
    this.pasteText(text);
  }

  pasteText(text) {
    const useRaw = lastCopy && (text === lastCopy.tsv || text.replace(/\r\n/g, '\n') === lastCopy.tsv.replace(/\r\n/g, '\n'));
    const rows = useRaw ? lastCopy.cells : text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(l => l.split('\t'));
    const d = this.cur.i - (useRaw ? lastCopy.i0 : 0);
    rows.forEach((row, di) => row.forEach((v, dj) => {
      const i = this.cur.i + di, j = this.cur.j + dj;
      while (j >= this.r.cols.length) addColumn(this.r);
      const val = useRaw ? shiftFormula(v, d, this.r) : v.trim();
      if (i < 0) Object.assign(this.r.cols[j], parseHeader(val));
      else setCell(this.r, i, j, val);
    }));
    this.anchor = { ...this.cur };
    this.cur = { i: this.cur.i + rows.length - 1, j: this.cur.j + Math.max(...rows.map(r => r.length)) - 1 };
    trimRows(this.r);
    this.changed(false);
  }

  insertRows(at, count) { for (let k = 0; k < count; k++) insertRow(this.r, Math.max(0, at)); this.changed(false); }
  deleteRows() { const { i0, i1 } = this.range(); for (let i = i1; i >= Math.max(0, i0); i--) removeRow(this.r, i); this.select(Math.max(0, i0), this.cur.j); this.changed(false); }
  insertCols(at) { addColumn(this.r, at); this.select(this.cur.i, at); this.changed(false); }
  deleteCols() { const { j0, j1 } = this.range(); for (let j = j1; j >= j0; j--) removeColumn(this.r, j); this.select(this.cur.i, Math.min(j0, this.r.cols.length - 1)); this.changed(false); }

  menu(e) {
    const cell = e.target.closest?.('[data-j]');
    if (cell && cell.dataset.i !== 'sum') { const i = +cell.dataset.i, j = +cell.dataset.j; const { i0, i1, j0, j1 } = this.range(); if (i < i0 || i > i1 || j < j0 || j > j1) this.select(i, j); }
    const { i0, i1, j0, j1 } = this.range();
    const col = this.r.cols[this.cur.j];
    const nr = i1 - Math.max(0, i0) + 1, nc = j1 - j0 + 1;
    const dec = col.dec ?? '';
    showMenu(e.clientX, e.clientY, [
      { label: 'Insertar fila arriba', action: () => this.insertRows(this.cur.i, 1) },
      { label: 'Insertar fila abajo', action: () => this.insertRows(this.cur.i + 1, 1) },
      { label: nr > 1 ? `Eliminar ${nr} filas` : 'Eliminar fila', action: () => this.deleteRows() },
      '-',
      { label: 'Insertar columna a la izquierda', action: () => this.insertCols(this.cur.j) },
      { label: 'Insertar columna a la derecha', action: () => this.insertCols(this.cur.j + 1) },
      { label: nc > 1 ? `Eliminar ${nc} columnas` : 'Eliminar columna', action: () => this.deleteCols() },
      '-',
      { label: 'Fila de suma (Σ)', checked: !!col.total, action: () => { const v = !col.total; for (let j = j0; j <= j1; j++) this.r.cols[j].total = v; this.changed(false); } },
      { html: `Decimales de la columna <input type="number" min="0" max="15" value="${esc(dec)}" placeholder="auto" style="width:52px">`, ready: d => {
        const inp = d.querySelector('input');
        inp.addEventListener('mousedown', ev => ev.stopPropagation());
        inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') { inp.blur(); closeMenu(); } });
        inp.addEventListener('change', () => { for (let j = j0; j <= j1; j++) { if (inp.value === '') delete this.r.cols[j].dec; else this.r.cols[j].dec = +inp.value; } this.changed(false); });
      } },
      '-',
      { label: 'Vaciar celdas', action: () => this.clearSelection() },
      ...(this.r.link ? [{ label: 'Quitar el vínculo con Excel', action: () => { delete this.r.link; this.changed(false); } }] : [])
    ]);
  }

  // Se llama al terminar la edición de la región.
  finish() {
    if (this.edit) { const { i, j } = this.edit; const v = this.input ? this.input.value : this.edit.value; this.edit = null; this.input = null; if (v !== this.cellText(i, j)) this.write(i, j, v); }
    const tn = this.wrap?.querySelector('input.tname');
    if (tn) this.r.name = tn.value.trim();
    trimRows(this.r);
    closeMenu();
  }
}

// ---------- Excel ----------
const api = () => window.mathpad;

// Lee un libro: { path, sheets: [{ name, rows: [[celda…]] }] } (celda = número | texto | {f, v} | null).
export async function readWorkbook(path) {
  if (api()?.host) return api().call('readExcel', path);
  const r = await fetch('/api/excel?path=' + encodeURIComponent(path));
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

// Vuelca una hoja de Excel en una tabla: encabezados «P (kN)» de la primera fila si se pide.
export function fillFromRows(r, rows, { headers = true, range = '' } = {}) {
  let r0 = 0, c0 = 0, r1 = rows.length - 1, c1 = Math.max(0, ...rows.map(x => x.length)) - 1;
  const mm = /^\s*\$?([A-Za-z]{1,3})\$?(\d+)\s*(?::\s*\$?([A-Za-z]{1,3})\$?(\d+))?\s*$/.exec(range || '');
  if (mm) { c0 = colIndex(mm[1]); r0 = +mm[2] - 1; c1 = mm[3] ? colIndex(mm[3]) : c0; r1 = mm[4] ? +mm[4] - 1 : r0; }
  const first = headers ? r0 + 1 : r0;   // primera fila de datos en Excel (0-based)
  const cellText = c => c === null || c === undefined ? '' : typeof c === 'object' ? (c.f ? excelFormula(c.f, -first, -c0) : cellText(c.v)) : typeof c === 'number' ? fmtPlain(c) : String(c);
  const cols = [];
  for (let c = c0; c <= c1; c++) {
    const col = { name: headers ? '' : colLetters(c - c0), unit: '', vals: [] };
    if (headers) { Object.assign(col, parseHeader(cellText(rows[r0]?.[c]))); if (!col.name) col.name = colLetters(c - c0); }
    for (let i = first; i <= r1; i++) col.vals.push(cellText(rows[i]?.[c]));
    cols.push(col);
  }
  if (!cols.length) throw new Error('El rango no tiene celdas.');
  // conserva anchos y formato de columnas ya existentes
  cols.forEach((c, j) => { const old = r.cols[j]; if (old) { if (old.w) c.w = old.w; if (old.dec !== undefined) c.dec = old.dec; if (old.total) c.total = true; } });
  r.cols = cols;
  trimRows(r);
}

// Fórmula de Excel → sintaxis de MathPad: A1 relativo a la tabla (la fila de encabezados y las
// columnas anteriores al rango se descuentan), funciones en minúscula, sin $.
function excelFormula(f, dRow = 0, dCol = 0) {
  let s = String(f).trim();
  if (!s.startsWith('=')) s = '=' + s;
  const FN = { AVERAGE: 'average', PROMEDIO: 'average', SUMA: 'sum', SUM: 'sum', MAX: 'max', MIN: 'min', IF: 'if', SI: 'if', SQRT: 'sqrt', RAIZ: 'sqrt', ABS: 'abs', ROUND: 'round', REDONDEAR: 'round', EXP: 'exp', LN: 'ln', LOG: 'log', LOG10: 'log', SIN: 'sin', COS: 'cos', TAN: 'tan', SENO: 'sin', POWER: 'pow', POTENCIA: 'pow' };
  s = s.replace(/\$/g, '').replace(/\bPI\(\)/gi, 'π');
  s = s.replace(/([A-Z][A-Z0-9_.]*)\s*\(/gi, (_, n) => (FN[n.toUpperCase()] || n.toLowerCase()) + '(');
  return s.replace(/(?<![A-Za-z\d_])([A-Z]{1,2})(\d+)(?![A-Za-z\d_(])/g, (t, c, rw) => {
    const col = colIndex(c) + dCol, row = +rw + dRow;
    return col >= 0 && row >= 1 ? `${colLetters(col)}${row}` : t;
  });
}

// Filas para escribir en Excel: encabezados + datos; las fórmulas simples se traducen a Excel y el
// resto se exporta como valor calculado.
export function tableToRows(r, results) {
  const n = tableRows(r);
  const rows = [r.cols.map(headerText)];
  const XL = new Set(['max', 'min', 'sum', 'average', 'mean', 'abs', 'sqrt', 'exp', 'ln', 'log', 'sin', 'cos', 'tan', 'if', 'round']);
  const names = r.cols.map(c => normName(c.name));
  const toExcel = (v, i) => {
    let ok = true;
    let s = String(v).trim().slice(1).replace(/[·×]/g, '*').replace(/−/g, '-');
    s = s.replace(/[\p{L}][\p{L}\d_′.]*(?:\s*\[\s*(-?\d+)\s*\])?/gu, (tok, k, pos, whole) => {
      if (/^\s*\(/.test(whole.slice(pos + tok.length))) { const fn = tok.toLowerCase(); if (!XL.has(fn)) ok = false; return fn === 'mean' ? 'AVERAGE' : fn.toUpperCase(); }
      const base = tok.replace(/\s*\[.*$/, '');
      const j = names.indexOf(base);
      if (j >= 0) {
        if (k !== undefined) return `${colLetters(j)}${+k - (r.origin || 0) + 2}`;
        const before = whole.slice(0, pos);
        if (/[A-Z]+\(\s*$/i.test(before) && /^\s*[),]/.test(whole.slice(pos + tok.length))) return `${colLetters(j)}2:${colLetters(j)}${n + 1}`;
        return `${colLetters(j)}${i + 2}`;
      }
      if (/^[A-Za-z]{1,2}\d+$/.test(tok) && colIndex(tok.replace(/\d+$/, '')) < r.cols.length) return tok.replace(/\d+$/, d => +d + 1);
      if (/^(π|pi)$/i.test(tok)) return 'PI()';
      ok = false; return tok;
    });
    return ok ? '=' + s : null;
  };
  for (let i = 0; i < n; i++) rows.push(r.cols.map((c, j) => {
    const v = c.vals[i] ?? '';
    if (isFormula(v)) {
      const f = toExcel(v, i);
      if (f) return f;
      const o = results?.get(`${r.id}:f${i}_${j}`);
      return o?.ok && o.kind === 'scalar' ? o.re[0] : '';
    }
    return isNumber(v) ? +v : v;
  }));
  if (r.cols.some(c => c.total)) rows.push(r.cols.map((c, j) => c.total ? `=SUM(${colLetters(j)}2:${colLetters(j)}${n + 1})` : ''));
  return rows;
}

// Relee los archivos vinculados (al recalcular).
export async function refreshLinkedTables(sheet) {
  const now = Date.now();
  for (const r of sheet.regions) {
    if (r.type !== 'table' || !r.link?.path || (r.linkRead && now - r.linkRead < 1500)) continue;
    r.linkRead = now;
    try {
      const wb = await readWorkbook(r.link.path);
      const sh = wb.sheets.find(s => s.name === r.link.sheet) || wb.sheets[0];
      if (!sh) throw new Error('El libro no tiene hojas.');
      const before = JSON.stringify(r.cols);
      fillFromRows(r, sh.rows, { headers: r.link.headers !== false, range: r.link.range });
      delete r.link.error;
      if (JSON.stringify(r.cols) !== before) sheet.renderRegion(r);
    } catch (e) {
      r.link.error = e.message || String(e);
      sheet.renderRegion(r);
    }
  }
}

// ---------- botones de la cinta (para engancharlos en app.js) ----------
function sheetOf() { return api()?.sheet || window.sheet; }
function currentTable() {
  const s = sheetOf();
  return s.editing?.table ? s.editing.region : [...s.selected].find(x => x.type === 'table');
}

export function insertTableDialog() {
  const a = api(), s = sheetOf();
  a.openModal(`<h2>Insertar tabla</h2>
    <div class="row">Filas <input type="number" id="t-r" value="5" min="1" max="500" style="width:64px"> Columnas <input type="number" id="t-c" value="3" min="1" max="50" style="width:64px"></div>
    <div class="row">Nombre de la tabla (opcional) <input id="t-n" placeholder="Cargas" style="width:120px"></div>
    <p style="color:#6b7280;max-width:420px">Encabezados «P (kN)»: nombre de la columna y unidad. Celdas con «=» son fórmulas: =P·L/4, =max(P), =B3. Cada columna es un vector para la hoja.</p>
    <div class="actions"><button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="yes">Insertar</button></div>`, (d, close) => {
    d.querySelector('[data-a=no]').onclick = close;
    d.querySelector('[data-a=yes]').onclick = () => {
      const nr = Math.max(1, +d.querySelector('#t-r').value || 1), nc = Math.max(1, +d.querySelector('#t-c').value || 1);
      close();
      s.finishEditing();
      const r = s.newTable(s.crosshair.x, s.crosshair.y);
      r.cols = newTableData(nr, nc);
      r.name = d.querySelector('#t-n').value.trim();
      s.renderRegion(r); s.commit(); s.requestCalc(); s.layout();
    };
  });
}

async function importExcelDialog(link) {
  const a = api(), s = sheetOf();
  if (!a?.host) { a?.toast?.('Importar de Excel solo funciona en el programa de escritorio.'); return; }
  let wb;
  try { wb = await a.call('pickExcel'); } catch (e) { a.alertDialog(e.message); return; }
  if (!wb) return;
  const opts = wb.sheets.map((sh, k) => `<option value="${k}">${a.escapeHtml(sh.name)}</option>`).join('');
  a.openModal(`<h2>${link ? 'Vincular con Excel' : 'Importar de Excel'}</h2>
    <p style="color:#6b7280">${a.escapeHtml(wb.path)}</p>
    <div class="row">Hoja <select id="x-s">${opts}</select> Rango <input id="x-r" placeholder="todo (o A1:D20)" style="width:130px"></div>
    <div class="row"><label><input type="checkbox" id="x-h" checked> La primera fila son los encabezados («P (kN)»)</label></div>
    <div class="row"><label><input type="checkbox" id="x-l" ${link ? 'checked' : ''}> Vincular: la tabla se relee del archivo al recalcular</label></div>
    <div class="actions"><button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="yes">Aceptar</button></div>`, (d, close) => {
    d.querySelector('[data-a=no]').onclick = close;
    d.querySelector('[data-a=yes]').onclick = () => {
      const sh = wb.sheets[+d.querySelector('#x-s').value];
      const o = { headers: d.querySelector('#x-h').checked, range: d.querySelector('#x-r').value.trim() };
      close();
      let r = currentTable();
      s.finishEditing();
      if (!r) r = s.newTable(s.crosshair.x, s.crosshair.y);
      try { fillFromRows(r, sh.rows, o); } catch (e) { a.alertDialog(e.message); return; }
      if (d.querySelector('#x-l').checked) r.link = { path: wb.path, sheet: sh.name, range: o.range, headers: o.headers };
      r.linkRead = Date.now();
      s.finishEditing();
      s.renderRegion(r); s.commit(); s.requestCalc(); s.layout();
    };
  });
}

async function exportExcel() {
  const a = api(), s = sheetOf();
  const r = currentTable();
  if (!r) { a?.toast?.('Haga clic en una tabla.'); return; }
  if (s.editing?.table) s.finishEditing();
  const rows = tableToRows(r, s.results);
  if (!a?.host) { console.log(rows); a?.toast?.('Exportar a Excel solo funciona en el programa de escritorio.'); return; }
  try { await a.call('writeExcel', { suggested: (r.name || 'tabla') + '.xlsx', rows }); } catch (e) { a.alertDialog(e.message); }
}

export function tableRibbonItems() {
  const s = () => sheetOf();
  const t = () => api()?.toast?.('Haga clic en una tabla.');
  const ed = () => s().editing?.table ? s().editing.ed : null;
  return [
    { t: 'smt', label: 'Insertar tabla…', title: 'Tabla con filas y columnas: encabezados con unidad, celdas con fórmulas (=P·L/4)', action: () => insertTableDialog() },
    { t: 'smt', label: 'Importar de Excel…', title: 'Trae una hoja o un rango de un libro .xlsx como tabla', action: () => importExcelDialog(false) },
    { t: 'smt', label: 'Vincular con Excel…', title: 'La tabla se vuelve a leer del archivo .xlsx cada vez que se recalcula', action: () => importExcelDialog(true) },
    { t: 'smt', label: 'Exportar tabla a Excel…', title: 'Guarda la tabla seleccionada como .xlsx (fórmulas sencillas incluidas)', action: () => exportExcel() },
    { t: 'smt', label: 'Fila de suma', title: 'Suma de la columna actual (Σ)', action: () => { const e = ed(); if (!e) return t(); const c = e.r.cols[e.cur.j]; c.total = !c.total; e.changed(false); } },
    { t: 'smt', label: 'Insertar fila', title: 'Encima de la fila actual (Ctrl++)', action: () => { const e = ed(); e ? e.insertRows(e.cur.i, 1) : t(); } },
    { t: 'smt', label: 'Eliminar fila', title: 'Las filas seleccionadas (Ctrl+-)', action: () => { const e = ed(); e ? e.deleteRows() : t(); } }
  ];
}
