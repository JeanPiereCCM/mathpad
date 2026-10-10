// La hoja: páginas A4, regiones (matemáticas, texto, gráfico, imagen), cruz de inserción,
// selección, arrastre, deshacer y recálculo automático.
import { newRow, box, program, rowToJSON, rowFromJSON, isLetter, tokenizeChars } from './model.js';
import { renderRow, valueNode, unitNode, m } from './render.js';
import { regionExpr, tr, splitTop } from './translate.js';
import { MathEditor } from './editor.js';
import { drawPlot } from './plot.js';
import { makeControl, openControl } from './controls.js';
import { evaluateSymbolic, toCas } from './cas.js';
import { drawPlot3D } from './plot3d.js';
import { newTableData, renderTable, readTable, tableItems, tableNames, addColumn, removeColumn } from './tables.js';
import { spanishError } from './i18n.js';
import { pageMetrics, applyStyles, fillFields, setPrintPageSize, DEFAULT_PAGE, DEFAULT_STYLES, DEFAULT_HEADER, DEFAULT_FOOTER, mergeStyles } from './docstyle.js';

export const PAGE = { ...pageMetrics(DEFAULT_PAGE), gap: 28 };
export const GRID = 9.4488;            // 0,25 cm, como Mathcad Prime
const snap = v => Math.round(v / GRID) * GRID;

let idSeq = 1;
const newId = () => 'r' + (idSeq++).toString(36) + Math.random().toString(36).slice(2, 6);

export const DEFAULT_SETTINGS = {
  decimals: 3, expThreshold: 3, trailingZeros: false, zeroThreshold: 15,
  origin: 0, degrees: 1, autoCalc: true, grid: true, unitSystem: 'si', notation: 'general', imag: 'i',
  author: '', project: '',
  page: DEFAULT_PAGE, styles: DEFAULT_STYLES, header: DEFAULT_HEADER, footer: DEFAULT_FOOTER
};

// Copia profunda de ajustes (los predeterminados del usuario encima de los de fábrica).
export function mergeSettings(...list) {
  const out = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  for (const s of list) {
    if (!s) continue;
    for (const [k, v] of Object.entries(s)) {
      if (k === 'styles') out.styles = mergeStyles({ ...out.styles, ...v });
      else if (k === 'page') out.page = { ...out.page, ...v, margins: { ...out.page.margins, ...(v?.margins || {}) } };
      else if (k === 'header' || k === 'footer') out[k] = { ...out[k], ...v };
      else out[k] = JSON.parse(JSON.stringify(v));
    }
  }
  if (out.resultUnits === 'input') out.unitSystem = 'none';
  delete out.resultUnits;
  return out;
}

const PLOT_FIELDS = ['ys', 'x', 'xmin', 'xmax', 'ymin', 'ymax'];
const SOLVE_FIELDS = ['g', 'c', 's'];
const SOLVE_LABELS = { g: 'Valores de prueba', c: 'Restricciones', s: 'Solucionador' };
const OWNER_TYPES = new Set(['plot', 'solve', 'plot3d']);
const P3_FIELDS = ['z', 'x', 'xmin', 'xmax', 'y', 'ymin', 'ymax'];

// Líneas de una sección del bloque de solución (cada sección es un programa sin barra).
export function sectionLines(row) {
  const p = row.items.find(a => a.k === 'prog');
  return p ? p.order.map(n => p.rows[n]) : [row];
}

export class Sheet {
  constructor(scroller, bridge, ui) {
    this.scroller = scroller;
    this.bridge = bridge;
    this.ui = ui;
    this.paper = document.createElement('div');
    this.paper.id = 'paper';
    this.pagesEl = document.createElement('div');
    this.layer = document.createElement('div');
    this.layer.id = 'layer';
    this.cross = document.createElement('div');
    this.cross.id = 'crosshair';
    this.marquee = document.createElement('div');
    this.marquee.id = 'marquee';
    this.paper.append(this.pagesEl, this.layer, this.cross, this.marquee);
    scroller.append(this.paper);
    this.zoom = 1;
    this.undoStack = [];
    this.redoStack = [];
    this.bindEvents();
    this.newDoc();
  }

  // ---------- documento ----------
  newDoc() {
    this.finishEditing();
    this.regions = [];
    this.settings = mergeSettings(this.userDefaults);
    this.results = new Map();
    this.kinds = new Map();
    this.selected = new Set();
    this.layer.replaceChildren();
    this.crosshair = { x: 0, y: 0 };
    this.undoStack = [];
    this.redoStack = [];
    this.snapshot = this.serialize();
    this.dirty = false;
    this.applyPage();
    this.layout();
    this.placeCrosshair();
    this.requestCalc();
    this.ui.onSettings?.(this.settings);
  }

  // Papel, márgenes y estilos del documento.
  applyPage() {
    Object.assign(PAGE, pageMetrics(this.settings.page));
    setPrintPageSize(PAGE);
    this.paper.style.width = PAGE.w + 'px';
    for (const [k, v] of Object.entries({ pw: PAGE.w, ph: PAGE.h, ml: PAGE.ml, mr: PAGE.mr, mt: PAGE.mt, mb: PAGE.mb }))
      this.paper.style.setProperty('--' + k, v + 'px');
    this.styles = applyStyles(this.paper, this.settings.styles);
    this.pageCount = -1;
    for (const r of this.regions) { this.placeRegion(r); this.renderRegion(r); }
    this.layout();
  }

  setSettings(patch, recalc = true) {
    this.settings = mergeSettings(this.settings, patch);
    this.applyPage();
    this.commit();
    if (recalc) this.recalc();
    this.ui.onSettings?.(this.settings);
  }

  serialize() {
    return JSON.stringify({ format: 'mathpad', version: 1, settings: this.settings, regions: this.regions.map(r => this.regionToJSON(r)) });
  }

  regionToJSON(r) {
    const base = {
      id: r.id, type: r.type, x: +r.x.toFixed(2), y: +r.y.toFixed(2), ...(r.area ? { area: r.area } : {}),
      ...(r.style && Object.keys(r.style).length ? { style: r.style } : {}),
      ...(r.fmt && Object.keys(r.fmt).length ? { fmt: r.fmt } : {}), ...(r.disabled ? { disabled: true } : {})
    };
    if (r.type === 'math') return { ...base, root: rowToJSON(r.root), unit: rowToJSON(r.unit) };
    if (r.type === 'text') return { ...base, w: r.w, html: r.html };
    if (r.type === 'plot') return { ...base, w: r.w, h: r.h, f: Object.fromEntries(PLOT_FIELDS.map(k => [k, rowToJSON(r.f[k])])), ...(r.pf ? { pf: r.pf } : {}) };
    if (r.type === 'solve') return { ...base, f: Object.fromEntries(SOLVE_FIELDS.map(k => [k, rowToJSON(r.f[k])])) };
    if (r.type === 'plot3d') return { ...base, w: r.w, h: r.h, pf3: r.pf3, f: Object.fromEntries(P3_FIELDS.map(k => [k, rowToJSON(r.f[k])])) };
    if (r.type === 'image') return { ...base, w: r.w, h: r.h, src: r.src };
    if (r.type === 'area') return { ...base, h: r.h, collapsed: !!r.collapsed, ...(r.locked ? { locked: true } : {}) };
    if (r.type === 'table') return { ...base, cols: r.cols };
    return base;
  }

  regionFromJSON(j) {
    const r = { id: j.id || newId(), type: j.type, x: j.x || 0, y: j.y || 0, area: j.area, style: j.style, fmt: j.fmt, disabled: !!j.disabled };
    if (r.type === 'math') { r.root = rowFromJSON(j.root); r.unit = rowFromJSON(j.unit); }
    if (r.type === 'text') { r.w = j.w; r.html = j.html || ''; }
    if (r.type === 'plot') { r.w = j.w || 300; r.h = j.h || 200; r.f = Object.fromEntries(PLOT_FIELDS.map(k => [k, rowFromJSON(j.f?.[k])])); r.pf = j.pf; }
    if (r.type === 'plot3d') { r.w = j.w || 340; r.h = j.h || 260; r.pf3 = j.pf3 || { kind: 'surface' }; r.f = Object.fromEntries(P3_FIELDS.map(k => [k, rowFromJSON(j.f?.[k])])); }
    if (r.type === 'solve') r.f = Object.fromEntries(SOLVE_FIELDS.map(k => [k, j.f?.[k] ? rowFromJSON(j.f[k]) : newRow([program([newRow()])])]));
    if (r.type === 'image') { r.w = j.w; r.h = j.h; r.src = j.src; }
    if (r.type === 'area') { r.h = j.h || 40; r.collapsed = !!j.collapsed; r.locked = !!j.locked; }
    if (r.type === 'table') r.cols = j.cols?.length ? JSON.parse(JSON.stringify(j.cols)) : newTableData();
    return r;
  }

  load(text, keepHistory = false) {
    const doc = typeof text === 'string' ? JSON.parse(text) : text;
    if (doc.format !== 'mathpad') throw new Error('El archivo no es una hoja de MathPad.');
    this.finishEditing();
    this.regions = [];
    this.selected = new Set();
    this.layer.replaceChildren();
    this.settings = mergeSettings(doc.settings);
    this.applyPage();
    this.results = new Map();
    this.kinds = new Map();
    for (const j of doc.regions || []) this.addRegion(this.regionFromJSON(j), false);
    for (const r of this.regions) { this.placeRegion(r); if (r.type === 'area') this.renderArea(r); }
    if (!keepHistory) {
      this.undoStack = [];
      this.redoStack = [];
      this.snapshot = this.serialize();
      this.dirty = false;
    }
    this.layout();
    this.placeCrosshair();
    this.recalc();
    this.ui.onSettings?.(this.settings);
  }

  // Registra un estado para deshacer. Los cambios seguidos en la misma región se agrupan.
  commit(groupKey) {
    const now = Date.now();
    const cur = this.serialize();
    if (cur === this.snapshot) return;
    if (!(groupKey && groupKey === this.lastGroup && now - this.lastCommit < 900)) {
      this.undoStack.push(this.snapshot);
      if (this.undoStack.length > 300) this.undoStack.shift();
    }
    this.redoStack = [];
    this.snapshot = cur;
    this.lastGroup = groupKey;
    this.lastCommit = now;
    this.setDirty(true);
  }

  setDirty(d) {
    this.dirty = d;
    this.ui.onDirty?.(d);
  }

  undo() {
    this.finishEditing(false);
    this.commit();
    if (!this.undoStack.length) return;
    this.redoStack.push(this.snapshot);
    this.restore(this.undoStack.pop());
  }

  redo() {
    this.finishEditing(false);
    if (!this.redoStack.length) return;
    this.undoStack.push(this.snapshot);
    this.restore(this.redoStack.pop());
  }

  restore(s) {
    this.snapshot = s;
    this.lastGroup = null;
    this.load(s, true);
    this.setDirty(true);
  }

  // ---------- coordenadas ----------
  toScreen(x, y) {
    const p = Math.max(0, Math.floor(y / PAGE.ch));
    return { left: PAGE.ml + x, top: p * (PAGE.h + PAGE.gap) + PAGE.mt + (y - p * PAGE.ch) };
  }

  fromScreen(sx, sy) {
    const p = Math.max(0, Math.floor(sy / (PAGE.h + PAGE.gap)));
    const local = Math.min(Math.max(sy - p * (PAGE.h + PAGE.gap) - PAGE.mt, 0), PAGE.ch - 1);
    return { x: Math.min(Math.max(sx - PAGE.ml, 0), PAGE.cw - 4), y: p * PAGE.ch + local };
  }

  eventPoint(e) {
    const b = this.paper.getBoundingClientRect();
    return { sx: (e.clientX - b.left) / this.zoom, sy: (e.clientY - b.top) / this.zoom };
  }

  layout() {
    let maxY = this.crosshair?.y || 0;
    for (const r of this.regions) if (!this.isHidden(r)) maxY = Math.max(maxY, r.y + (r.el?.offsetHeight || 30));
    const pages = Math.max(1, Math.ceil((maxY + 60) / PAGE.ch));
    const hfKey = JSON.stringify([this.settings.header, this.settings.footer, this.settings.author, this.settings.project, this.ui.title?.()]);
    if (this.pageCount !== pages || this.pagesEl.dataset.grid !== String(this.settings.grid) || this.pagesEl.dataset.hf !== hfKey) {
      this.pagesEl.replaceChildren();
      this.pagesEl.dataset.hf = hfKey;
      const hasFooter = Object.values(this.settings.footer || {}).some(Boolean);
      for (let i = 0; i < pages; i++) {
        const p = document.createElement('div');
        p.className = 'page' + (this.settings.grid ? ' grid' : '');
        p.style.top = i * (PAGE.h + PAGE.gap) + 'px';
        const fctx = { page: i + 1, pages, file: this.ui.title?.() || '', author: this.settings.author, project: this.settings.project };
        for (const [cls, hf] of [['hdr', this.settings.header], ['ftr', this.settings.footer]]) {
          if (!hf || !Object.values(hf).some(Boolean)) continue;
          const d = document.createElement('div');
          d.className = 'hf ' + cls;
          for (const k of ['l', 'c', 'r']) {
            const sp = document.createElement('span');
            sp.textContent = fillFields(hf[k], fctx);
            d.append(sp);
          }
          p.append(d);
        }
        if (!hasFooter) {
          const n = document.createElement('div');
          n.className = 'pnum';
          n.textContent = `${i + 1}`;
          p.append(n);
        }
        this.pagesEl.append(p);
      }
      this.pageCount = pages;
      this.pagesEl.dataset.grid = String(this.settings.grid);
      this.paper.style.height = pages * (PAGE.h + PAGE.gap) + 'px';
    }
    this.ui.onPages?.(pages);
  }

  // Para imprimir/PDF: páginas pegadas (sin separación) y sin cuadrícula.
  setPrintMode(on) {
    PAGE.gap = on ? 0 : 28;
    this.printing = on;
    this.pageCount = -1;
    const grid = this.settings.grid;
    if (on) this.settings.grid = false;
    this.layout();
    this.settings.grid = grid;
    if (!on) { this.pageCount = -1; this.layout(); }
    for (const r of this.regions) this.placeRegion(r);
    this.placeCrosshair();
  }

  setZoom(z) {
    this.zoom = Math.min(4, Math.max(0.25, z));
    this.paper.style.zoom = this.zoom;
    this.ui.onZoom?.(this.zoom);
    this.redrawCaret();
  }

  placeCrosshair() {
    const s = this.toScreen(this.crosshair.x, this.crosshair.y);
    this.cross.style.left = s.left + 'px';
    this.cross.style.top = s.top + 'px';
    this.cross.style.display = this.editing || this.selected.size ? 'none' : 'block';
  }

  scrollIntoView(el) {
    const b = el.getBoundingClientRect(), s = this.scroller.getBoundingClientRect();
    if (b.bottom > s.bottom - 20) this.scroller.scrollTop += b.bottom - s.bottom + 60;
    else if (b.top < s.top + 20) this.scroller.scrollTop -= s.top - b.top + 60;
  }

  // ---------- regiones ----------
  addRegion(r, edit = true) {
    r.el = document.createElement('div');
    r.el.className = 'region ' + r.type;
    r.el.dataset.id = r.id;
    this.layer.append(r.el);
    this.regions.push(r);
    this.renderRegion(r);
    this.placeRegion(r);
    if (edit) this.startEditing(r);
    return r;
  }

  placeRegion(r) {
    const s = this.toScreen(r.x, r.y);
    r.el.style.left = s.left + 'px';
    r.el.style.top = s.top + 'px';
    r.el.style.display = this.isHidden(r) ? 'none' : '';
  }

  // ---------- áreas plegables ----------
  areaOf(r) { return r.area ? this.regions.find(a => a.id === r.area && a.type === 'area') : null; }

  isHidden(r) {
    for (let a = this.areaOf(r); a; a = this.areaOf(a)) if (a.collapsed) return true;
    return false;
  }

  // Orden de cálculo: lo de un área contraída se calcula en la línea del área.
  sortKey(r) {
    let top = null;
    for (let a = this.areaOf(r); a; a = this.areaOf(a)) if (a.collapsed) top = a;
    return top ? top.y + (r.y - top.y) * 1e-6 : r.y;
  }

  // Áreas bloqueadas: lo que está dentro no se edita, ni se mueve, ni se borra.
  isLocked(r) {
    if (r.type === 'area' && r.locked) return true;
    for (let a = this.areaOf(r); a; a = this.areaOf(a)) if (a.locked) return true;
    return false;
  }

  toggleLock(a) {
    a.locked = !a.locked;
    this.renderArea(a);
    this.commit();
  }

  inArea(r, area) {
    for (let a = this.areaOf(r); a; a = this.areaOf(a)) if (a === area) return true;
    return false;
  }

  // Lo que se mueve con el área: lo asignado a ella y, si está abierta, lo que queda entre sus líneas.
  areaChildren(a) {
    return this.regions.filter(r => r !== a && (this.inArea(r, a) || (!a.collapsed && !r.area && r.type !== 'area' && r.y > a.y && r.y < a.y + a.h)));
  }

  toggleArea(a) {
    this.finishEditing();
    if (!a.collapsed) {
      // al contraer, el área se queda con lo que está entre sus dos líneas
      for (const r of this.regions)
        if (r !== a && r.type !== 'area' && (r.area === a.id || (r.y > a.y && r.y < a.y + a.h && !r.area))) r.area = a.id;
    }
    const dy = a.collapsed ? a.h : -a.h;
    for (const r of this.regions)
      if (r !== a && !this.inArea(r, a) && r.y > a.y + 0.5) r.y = Math.max(0, r.y + dy);
    a.collapsed = !a.collapsed;
    for (const r of this.regions) { this.placeRegion(r); if (r.type === 'area') this.renderArea(r); }
    this.commit();
    this.requestCalc();
    this.layout();
  }

  newArea() {
    this.finishEditing();
    const a = this.addRegion({ id: newId(), type: 'area', x: 0, y: this.crosshair.y, h: GRID * 6, collapsed: false }, false);
    for (const r of this.regions) if (r !== a && r.y >= a.y) { r.y += GRID * 2; this.placeRegion(r); }
    this.commit();
    this.layout();
    return a;
  }

  renderArea(a) {
    const n = this.regions.filter(r => r.area === a.id).length;
    a.el.innerHTML = '';
    const b = document.createElement('button');
    b.className = 'areatoggle';
    b.textContent = (a.collapsed ? '▸ ' : '▾ ') + (a.collapsed ? `Área contraída (${n} ${n === 1 ? 'región' : 'regiones'})` : 'Área');
    b.title = a.collapsed ? 'Expandir el área' : 'Contraer el área';
    b.addEventListener('mousedown', e => { e.stopPropagation(); e.preventDefault(); });
    b.addEventListener('click', () => this.toggleArea(a));
    const bar = document.createElement('div');
    bar.className = 'areabar';
    bar.append(b);
    a.el.append(bar);
    const lk = document.createElement('button');
    lk.className = 'arealock' + (a.locked ? ' on' : '');
    lk.textContent = a.locked ? '🔒' : '🔓';
    lk.title = a.locked ? 'Área bloqueada: clic para desbloquear' : 'Bloquear el área (no se podrá editar, mover ni borrar)';
    lk.addEventListener('mousedown', e => { e.stopPropagation(); e.preventDefault(); });
    lk.addEventListener('click', () => this.toggleLock(a));
    bar.append(lk);
    a.el.style.width = PAGE.cw + 'px';
    a.el.style.height = a.collapsed ? '0' : a.h + 'px';
    a.el.classList.toggle('open', !a.collapsed);
    // las líneas del área son lo único que se agarra para moverla (lo de dentro se mueve aparte)
    const edge = cls => { const d = document.createElement('div'); d.className = 'areaedge ' + cls; d.title = 'Arrastre para mover el área con su contenido'; a.el.append(d); };
    edge('top');
    if (!a.collapsed) {
      edge('bottom');
      const h = document.createElement('div');
      h.className = 'resize areah';
      h.title = 'Arrastre para cambiar el alto del área';
      a.el.append(h);
    }
  }

  removeRegion(r) {
    if (r.type === 'area') {
      if (r.collapsed) this.toggleArea(r);
      for (const c of this.regions) if (c.area === r.id) c.area = r.area;
    }
    r.el?.remove();
    this.regions = this.regions.filter(x => x !== r);
    this.selected.delete(r);
    this.results.delete(r.id);
  }

  regionOf(el) {
    const e = el?.closest?.('.region');
    return e ? this.regions.find(r => r.id === e.dataset.id) : null;
  }

  newMath(x, y) {
    return this.addRegion({ id: newId(), type: 'math', x, y, root: newRow(), unit: newRow() });
  }

  newText(x, y, html = '') {
    return this.addRegion({ id: newId(), type: 'text', x, y, html, w: null });
  }

  newPlot(x, y, polar) {
    const f = Object.fromEntries(PLOT_FIELDS.map(k => [k, newRow()]));
    return this.addRegion({ id: newId(), type: 'plot', x, y, w: polar ? 260 : 320, h: polar ? 260 : 210, f, pf: polar ? { polar: true } : undefined });
  }

  newTable(x, y) {
    return this.addRegion({ id: newId(), type: 'table', x, y, cols: newTableData() });
  }

  renderTableRegion(r) {
    const editing = this.editing?.table && this.editing.region === r;
    r.el.replaceChildren(renderTable(r, editing, this.results));
    const err = [...this.results].some(([k, v]) => k.startsWith(r.id + ':') && !v.ok);
    r.el.classList.toggle('err', err);
    this.applyRegionStyle(r);
    if (!editing) return;
    for (const inp of r.el.querySelectorAll('input')) {
      inp.addEventListener('input', () => {
        readTable(r, r.el);
        this.commit(r.id);
        this.requestCalc(300);
        // al escribir en la última fila aparece otra vacía
        const i = +inp.dataset.i;
        if (inp.dataset.kind === 'val' && i === Math.max(...r.cols.map(c => c.vals.length)) - 1 && inp.value) this.refocusTable(r, inp);
      });
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const j = +inp.dataset.j, kind = inp.dataset.kind, i = inp.dataset.i === undefined ? (kind === 'name' ? -2 : -1) : +inp.dataset.i;
          const ni = i + (e.key === 'ArrowUp' ? -1 : 1);
          const sel = ni === -2 ? `input[data-kind=name][data-j="${j}"]` : ni === -1 ? `input[data-kind=unit][data-j="${j}"]` : `input[data-kind=val][data-j="${j}"][data-i="${ni}"]`;
          r.el.querySelector(sel)?.focus();
        }
      });
    }
  }

  refocusTable(r, inp) {
    const key = { kind: inp.dataset.kind, j: inp.dataset.j, i: inp.dataset.i, pos: inp.selectionStart };
    this.renderTableRegion(r);
    const el = r.el.querySelector(`input[data-kind=${key.kind}][data-j="${key.j}"]${key.i !== undefined ? `[data-i="${key.i}"]` : ''}`);
    if (el) { el.focus(); el.setSelectionRange(key.pos, key.pos); }
  }

  tableColumn(add) {
    const r = this.editing?.table ? this.editing.region : [...this.selected].find(x => x.type === 'table');
    if (!r) return false;
    if (this.editing?.table) readTable(r, r.el);
    if (add) addColumn(r);
    else removeColumn(r, r.cols.length - 1);
    this.renderRegion(r);
    this.commit();
    this.requestCalc();
    return true;
  }

  newPlot3D(x, y, kind) {
    const f = Object.fromEntries(P3_FIELDS.map(k => [k, newRow()]));
    return this.addRegion({ id: newId(), type: 'plot3d', x, y, w: 340, h: 260, pf3: { kind: kind || 'surface', az: 35, el: 30 }, f });
  }

  renderPlot3D(r) {
    const editingField = this.editing?.plot === r ? this.editing.region.field : null;
    const active = this.selected.has(r) || editingField;
    const wrap = document.createElement('div');
    wrap.className = 'p3wrap';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('psvg', 'p3svg');
    const bar = document.createElement('div');
    bar.className = 'p3fields';
    const fld = (k, label) => {
      const d = document.createElement('span');
      d.className = 'pf';
      d.dataset.field = k;
      if (label) d.append(Object.assign(document.createElement('span'), { className: 'p3lab', textContent: label }));
      if (r.f[k].items.length || active) d.append(m('math', { class: 'mp' }, renderRow(r.f[k], this.ctx())));
      return d;
    };
    bar.append(fld('z', 'z ='), fld('x', 'x:'), fld('xmin', 'de'), fld('xmax', 'a'), fld('y', 'y:'), fld('ymin', 'de'), fld('ymax', 'a'));
    const tog = document.createElement('button');
    tog.className = 'p3kind';
    tog.textContent = r.pf3?.kind === 'contour' ? 'Contorno ▾' : 'Superficie ▾';
    tog.title = 'Cambiar entre superficie 3D y contorno';
    tog.addEventListener('mousedown', e => { e.stopPropagation(); e.preventDefault(); });
    tog.addEventListener('click', () => { r.pf3 = { ...r.pf3, kind: r.pf3?.kind === 'contour' ? 'surface' : 'contour' }; this.renderRegion(r); this.commit(); });
    bar.append(tog);
    wrap.append(svg, bar);
    const h = document.createElement('div');
    h.className = 'resize';
    r.el.replaceChildren(wrap, h);
    drawPlot3D(svg, r.w, r.h, this.results.get(r.id), r.pf3);
    if (editingField) this.redrawCaret();
  }

  newSolve(x, y) {
    const f = Object.fromEntries(SOLVE_FIELDS.map(k => [k, newRow([program([newRow()])])]));
    return this.addRegion({ id: newId(), type: 'solve', x, y, f });
  }

  newImage(x, y, src, w, h) {
    const max = PAGE.cw - x;
    if (w > max) { h = h * max / w; w = max; }
    const r = this.addRegion({ id: newId(), type: 'image', x, y, src, w, h }, false);
    this.commit();
    this.requestCalc();
    return r;
  }

  // ---------- dibujo ----------
  renderRegion(r) {
    if (r.type === 'math') this.renderMath(r);
    else if (r.type === 'text') this.renderText(r);
    else if (r.type === 'plot') this.renderPlot(r);
    else if (r.type === 'solve') this.renderSolve(r);
    else if (r.type === 'plot3d') this.renderPlot3D(r);
    else if (r.type === 'image') this.renderImage(r);
    else if (r.type === 'area') this.renderArea(r);
    else if (r.type === 'table') this.renderTableRegion(r);
  }

  ctx(extra) { return { defined: this.defined || new Set(), styles: this.styles, ...extra }; }

  renderMath(r) {
    const editing = this.editing?.region === r;
    const math = m('math', { class: 'mp' });
    math.append(renderRow(r.root, this.ctx()));
    const it = r.root.items;
    const isEval = it.length && it[it.length - 1].k === 'op' && it[it.length - 1].v === '=';
    const out = this.results.get(r.id);
    r.unit.el = null;
    if (isEval) {
      const hasUnit = r.unit.items.length > 0;
      if (out?.ok && out.kind !== 'function' && !r.disabled) math.append(valueNode(out, { ...this.settings, ...r.fmt, styles: this.styles }, !hasUnit));
      else if (out && !out.ok) math.append(m('mi', { class: 'ph', mathvariant: 'normal' }, '?'));
      if (hasUnit || editing) {
        const u = renderRow(r.unit, { units: true, styles: this.styles });
        u.classList.add('unitrow', 'gap');
        if (!hasUnit) u.classList.add('empty');
        math.append(u);
        // Mathcad completa la unidad escrita con lo que falta: 694.13 kgf/cm² · m^0.5·s/kg^0.5
        if (hasUnit && out?.ok && out.unitRem) math.append(m('mo', { class: 'unit' }, '·'), unitNode(out.unitRem, this.styles));
      }
    }
    if (it.some(a => a.k === 'op' && a.v === '→')) this.appendSymbolic(r, math);
    const err = (out && !out.ok) || r.sym?.error;
    r.el.classList.toggle('err', !!err);
    this.applyRegionStyle(r);
    r.el.classList.toggle('disabled', !!r.disabled);
    let msg = r.el.querySelector('.errmsg');
    const wrap = document.createElement('div');
    wrap.className = 'mwrap';
    wrap.append(math);
    r.el.replaceChildren(wrap);
    if (err) {
      msg = document.createElement('div');
      msg.className = 'errmsg';
      msg.textContent = spanishError(out.error);
      r.el.append(msg);
    }
    if (editing && this.editing.editor) this.redrawCaret();
  }

  // Resultado simbólico: se calcula aparte (cas.js) y se guarda en r.sym.
  appendSymbolic(r, math) {
    const funcs = this.symbolicFunctions(r);
    const key = JSON.stringify([rowToJSON(r.root), funcs]);
    if (r.sym?.key === key) {
      if (r.sym.atoms) math.append(renderRow(newRow(r.sym.atoms), this.ctx()));
      else if (r.sym.error) math.append(m('mtext', { class: 'lerr' }, '  ' + r.sym.error));
      return;
    }
    math.append(m('mi', { class: 'ph', mathvariant: 'normal' }, '…'));
    if (r.symPending === key) return;
    r.symPending = key;
    evaluateSymbolic(r.root.items, funcs).then(atoms => { r.sym = { key, atoms }; })
      .catch(e => { r.sym = { key, error: 'No se pudo resolver: ' + (e.message || e) }; })
      .finally(() => { r.symPending = null; if (this.regions.includes(r)) this.renderMath(r); });
  }

  // Funciones definidas antes de la región (f(x) := …) para el motor simbólico.
  symbolicFunctions(r) {
    const out = [];
    for (const q of this.regions) {
      if (q === r || q.type !== 'math' || this.sortKey(q) > this.sortKey(r)) continue;
      const it = q.root.items;
      const k = it.findIndex(a => a.k === 'op' && a.v === ':=');
      if (k < 2 || it[k - 1].k !== 'paren') continue;
      try {
        const name = toCas(it.slice(0, k - 1));
        const params = splitTop(it[k - 1].rows.a.items).map(p => toCas(p));
        const end = it[it.length - 1]?.k === 'op' && it[it.length - 1].v === '=' ? it.length - 1 : it.length;
        out.push({ name, params, body: toCas(it.slice(k + 1, end)) });
      } catch { }
    }
    return out;
  }

  renderText(r) {
    this.applyRegionStyle(r);
    if (this.editing?.region === r) return;
    const d = document.createElement('div');
    d.className = 'tx';
    d.innerHTML = r.html || '';
    if (r.w) d.style.width = r.w + 'px';
    d.style.maxWidth = (PAGE.cw - r.x) + 'px';
    r.el.replaceChildren(d);
  }

  // Formato propio de una región: resaltado, fuente, tamaño y color.
  applyRegionStyle(r) {
    const st = r.style || {};
    const el = r.el;
    el.style.background = st.bg || '';
    for (const k of ['variable', 'unit', 'constant', 'function', 'number']) {
      if (st.font) el.style.setProperty(`--${k}-font`, `"${st.font}", "Cambria Math", serif`); else el.style.removeProperty(`--${k}-font`);
      if (st.color && k !== 'unit') el.style.setProperty(`--${k}-color`, st.color); else el.style.removeProperty(`--${k}-color`);
    }
    if (st.size) el.style.setProperty('--m-size', st.size + 'px'); else el.style.removeProperty('--m-size');
    if (st.bold) el.style.setProperty('--variable-weight', 'bold'); else el.style.removeProperty('--variable-weight');
  }

  // Regiones sobre las que actúan los botones de formato: la que se edita o las seleccionadas.
  targets(type) {
    const list = this.editing ? [this.editing.plot || this.editing.region] : [...this.selected];
    return list.filter(r => r && !r.owner && (!type || r.type === type));
  }

  setRegionStyle(patch, type) {
    const list = this.targets(type);
    for (const r of list) {
      r.style = { ...(r.style || {}), ...patch };
      for (const [k, v] of Object.entries(r.style)) if (v === null || v === '' || v === false) delete r.style[k];
      this.renderRegion(r);
    }
    if (list.length) { this.commit(); this.redrawCaret(); this.layout(); }
    return list.length;
  }

  setRegionFormat(patch) {
    const list = this.targets('math');
    for (const r of list) {
      r.fmt = { ...(r.fmt || {}), ...patch };
      for (const [k, v] of Object.entries(r.fmt)) if (v === null) delete r.fmt[k];
      this.renderRegion(r);
    }
    if (list.length) { this.commit(); this.recalc(); }
    return list.length;
  }

  toggleDisabled() {
    const list = this.targets('math').concat(this.targets('plot'));
    if (!list.length) return 0;
    const on = !list.every(r => r.disabled);
    for (const r of list) r.disabled = on;
    this.commit();
    this.recalc();
    return list.length;
  }

  // Alinear y separar regiones (como en Mathcad).
  alignSelected(dir) {
    const list = [...this.selected];
    if (list.length < 2) return false;
    if (dir === 'left') { const x = Math.min(...list.map(r => r.x)); list.forEach(r => r.x = x); }
    else { const y = Math.min(...list.map(r => r.y)); list.forEach(r => r.y = y); }
    list.forEach(r => this.placeRegion(r));
    this.commit();
    this.requestCalc();
    return true;
  }

  separateRegions() {
    const list = this.regions.filter(r => r.type !== 'area' && !this.isHidden(r)).sort((a, b) => a.y - b.y || a.x - b.x);
    let moved = false;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const aw = a.el.offsetWidth, ah = a.el.offsetHeight;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const overlapX = b.x < a.x + aw && b.x + b.el.offsetWidth > a.x;
        if (overlapX && b.y < a.y + ah && b.y >= a.y) {
          b.y = snap(a.y + ah + GRID / 2);
          this.placeRegion(b);
          moved = true;
        }
      }
      list.sort((p, q) => p.y - q.y || p.x - q.x);
    }
    if (moved) { this.commit(); this.requestCalc(); this.layout(); }
    return moved;
  }

  // Salto de página: lo que está debajo de la cruz pasa a la página siguiente.
  pageBreak() {
    const y0 = this.crosshair.y;
    const next = (Math.floor(y0 / PAGE.ch) + 1) * PAGE.ch;
    const dy = next - y0;
    for (const r of this.regions) if (r.y >= y0) { r.y += dy; this.placeRegion(r); }
    this.crosshair.y = next;
    this.placeCrosshair();
    this.commit();
    this.requestCalc();
    this.layout();
  }

  // ---------- buscar y reemplazar ----------
  // Busca en nombres de las regiones matemáticas y en el texto de las regiones de texto.
  find(query, opts = {}) {
    if (!query) return [];
    const q = opts.matchCase ? query : query.toLowerCase();
    const norm = s => opts.matchCase ? s : s.toLowerCase();
    const hits = [];
    for (const r of this.regions.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
      if (r.type === 'math') {
        const text = this.atomsToText(r.root.items).replace(/_/g, '');
        const names = text.match(/[\p{L}][\p{L}\d′º]*/gu) || [];
        if (opts.whole ? names.some(n => norm(n) === q) : norm(text).includes(q)) hits.push(r);
      } else if (r.type === 'text') {
        const d = document.createElement('div');
        d.innerHTML = r.html;
        if (norm(d.textContent).includes(q)) hits.push(r);
      }
    }
    return hits;
  }

  // Reemplaza en textos y renombra variables (nombre completo, con o sin subíndice: "A_s" o "As").
  replaceAll(query, repl, opts = {}) {
    let n = 0;
    const flags = opts.matchCase ? 'g' : 'gi';
    const esc = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const r of this.regions) {
      if (r.type === 'text') {
        const d = document.createElement('div');
        d.innerHTML = r.html;
        const walker = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
        let changed = false;
        for (let t = walker.nextNode(); t; t = walker.nextNode()) {
          const nv = t.nodeValue.replace(new RegExp(esc, flags), () => { n++; changed = true; return repl; });
          t.nodeValue = nv;
        }
        if (changed) { r.html = d.innerHTML; this.renderText(r); }
      } else if (r.type === 'math') {
        if (this.renameInRow(r.root, query, repl, opts)) { n++; this.renderMath(r); }
      }
    }
    if (n) { this.commit(); this.recalc(); }
    return n;
  }

  renameInRow(row, from, to, opts) {
    let changed = false;
    const [fromBase, fromSub] = from.split('_');
    const [toBase, toSub] = to.split('_');
    const eq = (a, b) => opts.matchCase ? a === b : a.toLowerCase() === b.toLowerCase();
    const it = row.items;
    let i = 0;
    while (i < it.length) {
      if (it[i].k === 'ch') {
        let j = i;
        while (j < it.length && it[j].k === 'ch') j++;
        for (const t of tokenizeChars(it.slice(i, j)).reverse()) {
          if (t.type !== 'id') continue;
          const s = i + t.s, e = i + t.e;
          const name = it.slice(s, e).map(a => a.v).join('');
          const sub = e === j && it[j]?.k === 'sub' ? it[j] : null;
          const subName = sub ? sub.rows.s.items.map(a => a.v || '').join('') : '';
          if (eq(name, fromBase) && (fromSub === undefined ? true : eq(subName, fromSub))) {
            it.splice(s, e - s, ...[...toBase].map(c => { const a = { k: 'ch', v: c, parent: row }; return a; }));
            if (sub && toSub !== undefined) sub.rows.s.items = [...toSub].map(c => ({ k: 'ch', v: c, parent: sub.rows.s }));
            else if (!sub && toSub) {
              const b = box('sub', { s: [...toSub].map(c => ({ k: 'ch', v: c, parent: null })) });
              b.parent = row;
              it.splice(s + toBase.length, 0, b);
            } else if (sub && toSub === undefined && fromSub !== undefined) it.splice(s + toBase.length, 1);
            changed = true;
          }
        }
        i = j;
        while (i < it.length && it[i].k === 'ch') i++;
        continue;
      }
      if (it[i].rows) for (const n of it[i].order) if (this.renameInRow(it[i].rows[n], from, to, opts)) changed = true;
      i++;
    }
    return changed;
  }


  renderImage(r) {
    const img = document.createElement('img');
    img.src = r.src;
    img.style.width = r.w + 'px';
    img.style.height = r.h + 'px';
    img.draggable = false;
    const h = document.createElement('div');
    h.className = 'resize';
    r.el.replaceChildren(img, h);
  }

  renderPlot(r) {
    const editingField = this.editing?.region?.owner === r ? this.editing.region.field : null;
    const active = this.selected.has(r) || this.editing?.region?.owner === r;
    const field = (k, cls) => {
      const row = r.f[k];
      const d = document.createElement('div');
      d.className = 'pf ' + cls + (row.items.length ? '' : ' empty');
      d.dataset.field = k;
      if (row.items.length || active) {
        const mm = m('math', { class: 'mp' }, renderRow(row, this.ctx()));
        d.append(mm);
      }
      return d;
    };
    const grid = document.createElement('div');
    grid.className = 'plotgrid';
    const left = document.createElement('div');
    left.className = 'pleft';
    left.append(field('ymax', 'lim'), field('ys', 'axis'), field('ymin', 'lim'));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('psvg');
    const bottom = document.createElement('div');
    bottom.className = 'pbottom';
    bottom.append(field('xmin', 'lim'), field('x', 'axis'), field('xmax', 'lim'));
    const corner = document.createElement('div');
    grid.append(left, svg, corner, bottom);
    const h = document.createElement('div');
    h.className = 'resize';
    r.el.replaceChildren(grid, h);
    const out = this.results.get(r.id);
    const lim = this.plotLimits(r);
    drawPlot(svg, r.w, r.h, out, lim, r.pf, splitTop(r.f.ys.items).map(p => this.atomsToText(p)));
    if (editingField) {
      this.editing.fieldEl = r.el.querySelector(`[data-field="${editingField}"]`);
      this.redrawCaret();
    }
  }

  renderSolve(r) {
    const editingField = this.editing?.plot === r ? this.editing.region.field : null;
    const box = document.createElement('div');
    box.className = 'solveblock';
    for (const k of SOLVE_FIELDS) {
      const d = document.createElement('div');
      d.className = 'sf';
      d.dataset.field = k;
      const lab = document.createElement('div');
      lab.className = 'slabel';
      lab.textContent = SOLVE_LABELS[k];
      const ctx = this.ctx({ lineResult: row => this.solveLineNode(r, k, row) });
      d.append(lab, m('math', { class: 'mp' }, renderRow(r.f[k], ctx)));
      box.append(d);
    }
    r.el.replaceChildren(box);
    const err = SOLVE_FIELDS.some(k => sectionLines(r.f[k]).some((_, i) => this.results.get(`${r.id}:${k}:${i}`)?.ok === false));
    r.el.classList.toggle('err', err);
    if (editingField) this.redrawCaret();
  }

  solveLineNode(r, k, row) {
    const i = sectionLines(r.f[k]).indexOf(row);
    const out = this.results.get(`${r.id}:${k}:${i}`);
    if (!out) return null;
    if (!out.ok) return m('mtext', { class: 'lerr' }, '   ' + spanishError(out.error));
    const last = row.items[row.items.length - 1];
    if (last?.k === 'op' && last.v === '=' && out.kind !== 'function')
      return valueNode(out, { ...this.settings, ...r.fmt, styles: this.styles }, true);
    return null;
  }

  // Bloque de solución -> pedido al motor: valores de prueba, restricciones y solucionadores.
  solveItem(r, ctx) {
    const strip = items => items.length && items[items.length - 1].k === 'op' && items[items.length - 1].v === '=' ? items.slice(0, -1) : items;
    const guesses = [], constraints = [], solvers = [];
    sectionLines(r.f.g).forEach((row, i) => {
      const it = strip(row.items);
      const k = it.findIndex(a => a.k === 'op' && a.v === ':=');
      if (k > 0) guesses.push({ id: `${r.id}:g:${i}`, expr: `${tr(it.slice(0, k), ctx)} = ${tr(it.slice(k + 1), ctx)}` });
    });
    for (const row of sectionLines(r.f.c)) {
      const it = strip(row.items);
      const k = it.findIndex(a => a.k === 'op' && ['≡', '=', '<', '>', '≤', '≥'].includes(a.v));
      if (k > 0) constraints.push({ lhs: tr(it.slice(0, k), ctx), rhs: tr(it.slice(k + 1), ctx), op: it[k].v === '≡' ? '=' : it[k].v });
    }
    sectionLines(r.f.s).forEach((row, i) => {
      const it = strip(row.items);
      const show = it.length !== row.items.length;
      const k = it.findIndex(a => a.k === 'op' && a.v === ':=');
      const lhs = k > 0 ? it.slice(0, k) : [];
      const rhs = k > 0 ? it.slice(k + 1) : it;
      const p = rhs.findIndex(a => a.k === 'paren');
      if (p < 1) return;
      const fn = rhs.slice(0, p).map(a => a.v || '').join('').toLowerCase();
      const args = splitTop(rhs[p].rows.a.items).filter(x => x.length).map(x => tr(x, ctx));
      const mat = lhs.length === 1 && lhs[0].k === 'mat' ? lhs[0] : null;
      const targets = mat ? mat.order.map(n => tr(mat.rows[n].items, ctx)) : lhs.length ? [tr(lhs, ctx)] : [];
      const opt = fn === 'maximize' || fn === 'minimize';
      solvers.push({
        id: `${r.id}:s:${i}`, fn, targets, objective: opt ? args[0] : null, vars: opt ? args.slice(1) : args,
        system: show && this.settings.unitSystem !== 'none' ? this.settings.unitSystem : null
      });
    });
    return { id: r.id, type: 'solve', guesses, constraints, solvers };
  }

  plotLimits(r) {
    const out = this.results.get(r.id);
    const num = k => {
      const v = out?.limits?.[k];
      return v === undefined || v === null || !isFinite(v) ? undefined : v;
    };
    return { xmin: num('xmin'), xmax: num('xmax'), ymin: num('ymin'), ymax: num('ymax'), sampled: out?.sampled };
  }

  // ---------- edición ----------
  startEditing(r, point) {
    if (this.editing?.region === r) return;
    if (this.isLocked(r)) { this.ui.toast?.('Esta región está en un área bloqueada (🔒). Desbloquéela para editarla.'); return; }
    this.finishEditing();
    this.selected.clear();
    this.refreshSelection();
    if (r.type === 'math') {
      const editor = new MathEditor(this, r);
      this.editing = { region: r, editor };
      r.el.classList.add('editing');
      this.renderMath(r);
      if (point) editor.clickAt(point.x, point.y);
      this.redrawCaret();
    } else if (r.type === 'text') {
      this.editing = { region: r, text: true };
      r.el.classList.add('editing');
      const d = document.createElement('div');
      d.className = 'tx';
      d.contentEditable = 'true';
      d.spellcheck = true;
      d.innerHTML = r.html || '';
      d.style.maxWidth = (PAGE.cw - r.x) + 'px';
      if (r.w) d.style.width = r.w + 'px';
      r.el.replaceChildren(d);
      d.focus();
      placeCaret(d, point);
      d.addEventListener('input', () => { r.html = d.innerHTML; this.commit(r.id); this.layout(); });
    } else if (r.type === 'table') {
      this.editing = { region: r, table: true };
      r.el.classList.add('editing');
      this.renderTableRegion(r);
      const target = point ? document.elementFromPoint(point.x, point.y) : null;
      (target?.tagName === 'INPUT' ? target : r.el.querySelector('input[data-kind=val]'))?.focus();
    } else if (OWNER_TYPES.has(r.type)) {
      this.selected.add(r);
      this.refreshSelection();
      this.renderRegion(r);
      const fieldEl = point ? document.elementsFromPoint(point.x, point.y).find(e => e.dataset?.field) : null;
      this.editPlotField(r, fieldEl?.dataset.field || (r.type === 'plot' ? 'ys' : r.type === 'plot3d' ? 'z' : 'g'), point);
    } else {
      this.selected.add(r);
      this.refreshSelection();
    }
    this.placeCrosshair();
    this.ui.onContext?.(this.contextKind());
  }

  editPlotField(r, field, point) {
    if (this.editing?.editor) this.editing.editor = null;
    const pseudo = { id: r.id + ':' + field, root: r.f[field], unit: newRow(), owner: r, field };
    const editor = new MathEditor(this, pseudo);
    this.editing = { region: pseudo, editor, plot: r };
    r.el.classList.add('editing');
    // en el bloque de solución se escribe dentro de las líneas de la sección
    const prog = pseudo.root.items.find(a => a.k === 'prog');
    if (prog) { const last = prog.rows[prog.order[prog.order.length - 1]]; editor.set(last, last.items.length); }
    this.renderRegion(r);
    if (point) editor.clickAt(point.x, point.y);
    this.redrawCaret();
  }

  finishEditing(moveBelow = false) {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    this.hideCaret();
    const r = ed.plot || ed.region;
    r.el?.classList.remove('editing');
    if (ed.table) {
      readTable(r, r.el);
      this.renderTableRegion(r);
      this.commit();
      this.requestCalc();
      this.layout();
      this.placeCrosshair();
      this.ui.onContext?.(this.contextKind());
      return;
    }
    if (ed.text) {
      const d = r.el.querySelector('.tx');
      r.html = cleanHtml(d?.innerHTML || '');
      if (!d?.textContent.trim() && !r.html.includes('<img')) { this.removeRegion(r); this.commit(); this.layout(); return; }
      this.renderText(r);
    } else if (r.type === 'math') {
      if (!r.root.items.length) { this.removeRegion(r); this.commit(); this.requestCalc(); this.layout(); return; }
      this.renderMath(r);
    } else if (OWNER_TYPES.has(r.type)) {
      this.selected.delete(r);
      this.renderRegion(r);
      this.refreshSelection();
    }
    this.commit();
    if (moveBelow) {
      const h = r.el.offsetHeight;
      this.crosshair = { x: r.x, y: snap(r.y + h + GRID) };
      this.placeCrosshair();
      this.scrollIntoView(this.cross);
    }
    this.placeCrosshair();
    this.layout();
    this.ui.onContext?.(this.contextKind());
  }

  contextKind() {
    if (this.editing?.text) return 'text';
    if (this.editing?.plot) return 'plot';
    if (this.editing?.editor) return 'math';
    return 'none';
  }

  // Llamado por el editor después de cada cambio.
  mathChanged(region) {
    if (region.owner) this.renderRegion(region.owner);
    else this.renderMath(region);
    this.commit(region.owner?.id || region.id);
    this.requestCalc();
    this.layout();
  }

  hideCaret() {
    this.caretEl?.remove();
    this.ulineEl?.remove();
    this.selEl?.remove();
    this.caretEl = this.ulineEl = this.selEl = null;
  }

  redrawCaret() {
    const ed = this.editing?.editor;
    if (!ed) return this.hideCaret();
    const host = this.editing.plot ? this.editing.plot.el : this.editing.region.el;
    if (!this.caretEl) {
      this.caretEl = document.createElement('div');
      this.caretEl.className = 'caret';
      this.ulineEl = document.createElement('div');
      this.ulineEl.className = 'uline';
      this.selEl = document.createElement('div');
      this.selEl.className = 'selbox';
    }
    if (this.caretEl.parentNode !== host) host.append(this.selEl, this.caretEl, this.ulineEl);
    const g = ed.caretGeometry();
    const hb = host.getBoundingClientRect();
    const z = this.zoom;
    const X = v => (v - hb.left) / z, Y = v => (v - hb.top) / z;
    const top = Y(g.top), bottom = Y(g.bottom);
    Object.assign(this.caretEl.style, { left: X(g.x) + 'px', top: top + 'px', height: Math.max(12, bottom - top) + 'px' });
    const ul = X(g.left), ur = X(g.right);
    Object.assign(this.ulineEl.style, { left: Math.min(ul, X(g.x)) + 'px', top: bottom + 1 + 'px', width: Math.max(Math.abs(ur - ul), 6) + 'px' });
    this.ulineEl.classList.toggle('selected', !!g.selected);
    // selección explícita (ratón, Shift+flechas): fondo azul como Mathcad
    Object.assign(this.selEl.style, { display: g.selected ? 'block' : 'none', left: ul - 1 + 'px', top: top - 1 + 'px', width: ur - ul + 2 + 'px', height: bottom - top + 2 + 'px' });
    this.caretEl.classList.remove('blink');
    void this.caretEl.offsetWidth;
    this.caretEl.classList.add('blink');
  }

  // ---------- selección de regiones ----------
  refreshSelection() {
    for (const r of this.regions) r.el.classList.toggle('sel', this.selected.has(r));
    this.placeCrosshair();
  }

  selectAll() {
    this.finishEditing();
    this.selected = new Set(this.regions);
    this.refreshSelection();
  }

  deleteSelected() {
    if (!this.selected.size) return;
    for (const r of [...this.selected]) if (!this.isLocked(r)) this.removeRegion(r);
    this.selected.clear();
    this.commit();
    this.refreshSelection();
    this.requestCalc();
    this.layout();
  }

  copySelected(cut) {
    if (!this.selected.size) return false;
    const regs = [...this.selected];
    const minX = Math.min(...regs.map(r => r.x)), minY = Math.min(...regs.map(r => r.y));
    this.regionClipboard = regs.map(r => ({ ...this.regionToJSON(r), x: r.x - minX, y: r.y - minY, id: undefined }));
    try { navigator.clipboard?.writeText(regs.map(r => this.regionText(r)).join('\n')); this.lastCopiedText = null; } catch { }
    if (cut) this.deleteSelected();
    return true;
  }

  pasteRegions() {
    if (!this.regionClipboard?.length) return false;
    this.finishEditing();
    this.selected.clear();
    for (const j of this.regionClipboard) {
      const r = this.addRegion(this.regionFromJSON({ ...j, id: newId(), x: this.crosshair.x + j.x, y: this.crosshair.y + j.y }), false);
      this.selected.add(r);
    }
    this.refreshSelection();
    this.commit();
    this.requestCalc();
    this.layout();
    return true;
  }

  regionText(r) {
    if (r.type === 'math') return this.atomsToText(r.root.items);
    if (r.type === 'text') { const d = document.createElement('div'); d.innerHTML = r.html; return d.textContent; }
    return '';
  }

  atomsToText(atoms) {
    try { return tr(atoms, this.calcCtx()); } catch { return ''; }
  }

  findAtom(r, pred) {
    const rows = [r.root, r.unit, ...(r.f ? Object.values(r.f) : [])].filter(Boolean);
    const walk = row => {
      for (const a of row.items) {
        if (pred(a)) return a;
        if (a.rows) for (const n of a.order) { const f = walk(a.rows[n]); if (f) return f; }
      }
      return null;
    };
    for (const row of rows) { const f = walk(row); if (f) return f; }
    return null;
  }

  // Inserta o quita espacio vertical debajo de la cruz.
  shiftBelow(dy) {
    const y0 = this.crosshair.y;
    if (dy < 0) {
      const blockers = this.regions.filter(r => r.y >= y0 + dy && r.y < y0 + 0.5);
      if (blockers.length) return;
    }
    for (const r of this.regions) if (r.y >= y0) { r.y = Math.max(0, r.y + dy); this.placeRegion(r); }
    this.commit();
    this.requestCalc();
    this.layout();
  }

  // ---------- cálculo ----------
  calcCtx() {
    return { origin: this.settings.origin, kinds: this.kinds, defined: this.defined || new Set(), seen: new Set(), ranges: new Set() };
  }

  definedNames() {
    const set = new Set();
    this.definedVars = new Set();
    for (const r of this.regions) if (r.type === 'table') for (const n of tableNames(r)) { set.add(n); this.definedVars.add(n); }
    for (const r of this.regions) {
      if (r.type !== 'math') continue;
      const it = r.root.items;
      const k = it.findIndex(a => a.k === 'op' && a.v === ':=');
      if (k <= 0) continue;
      let name = '';
      try { name = tr(it.slice(0, k), { origin: 0 }); } catch { continue; }
      const base = name.split('(')[0].trim();
      set.add(base);
      if (!name.includes('(')) this.definedVars.add(base);
      if (name.includes('(')) {
        const args = name.slice(name.indexOf('(') + 1, name.lastIndexOf(')')).split(';').map(s => s.trim());
        args.forEach(a => set.add(a));
      }
    }
    return set;
  }

  requestCalc(delay = 90) {
    if (!this.settings.autoCalc) return;
    clearTimeout(this.calcTimer);
    this.calcTimer = setTimeout(() => this.recalc(), delay);
  }

  async recalc(pass = 0) {
    const seq = ++this.calcSeq || (this.calcSeq = 1);
    this.defined = this.definedNames();
    const ctx = this.calcCtx();
    const ordered = this.regions.filter(r => r.type === 'math' || r.type === 'table' || OWNER_TYPES.has(r.type))
      .sort((a, b) => (this.sortKey(a) - this.sortKey(b)) || (a.x - b.x));
    const items = [];
    const defs = new Map();
    for (const r of ordered) {
      try {
        if (r.type === 'math') {
          ctx.odes = [];
          const t = regionExpr(r, ctx);
          for (const o of ctx.odes) items.push(o);
          if (!t) continue;
          if (t.define) defs.set(r.id, t.name.split('(')[0].trim());
          if (r.disabled) continue;
          const sys = r.fmt?.unitSystem || this.settings.unitSystem;
          items.push({ id: r.id, type: 'math', expr: t.expr, system: t.show && !r.unit.items.length && sys !== 'none' ? sys : null });
        } else if (r.type === 'table') {
          if (!r.disabled) for (const it of tableItems(r, ctx)) { items.push(it); defs.set(it.id, it.expr.split(' = ')[0]); }
        } else if (r.type === 'plot3d' && !r.disabled) {
          const t = k => r.f[k].items.length ? tr(r.f[k].items, ctx) : '';
          if (r.f.z.items.length) items.push({ id: r.id, type: 'plot3d', grid: { z: t('z'), x: t('x'), y: t('y'), xMin: t('xmin') || '-5', xMax: t('xmax') || '5', yMin: t('ymin') || '-5', yMax: t('ymax') || '5', n: r.pf3?.kind === 'contour' ? 60 : 32 } });
        } else if (r.type === 'solve' && !r.disabled) {
          items.push(this.solveItem(r, ctx));
        } else if (!r.disabled) {
          ctx.odes = [];
          const p = this.plotItem(r, ctx);
          for (const o of ctx.odes) items.push(o);
          if (p) items.push(p);
        }
      } catch (e) {
        items.push({ id: r.id, type: 'math', expr: '?' });
      }
    }
    this.ui.onCalc?.('busy');
    let outs;
    try {
      outs = await this.bridge.calc({ settings: { degrees: this.settings.degrees, complex: !!this.settings.complex, prelude: ['g = 9.80665m/s^2'], baseDir: this.docDir || null }, items });
    } catch (e) {
      this.ui.onCalc?.('error', String(e.message || e));
      return;
    }
    if (seq !== this.calcSeq) return;
    const prev = this.results;
    this.results = new Map(outs.map(o => [o.id, o]));
    for (const p of items) if (p.type === 'plot') this.results.get(p.id).limits = p.limits, this.results.get(p.id).sampled = p.sampled;
    const kinds = new Map();
    for (const [id, name] of defs) { const o = this.results.get(id); if (o?.ok) kinds.set(name, o.kind); }
    const kindsChanged = [...kinds].some(([k, v]) => this.kinds.get(k) !== v);
    this.kinds = kinds;
    if (kindsChanged && pass < 1) return this.recalc(pass + 1);
    for (const r of this.regions) {
      if (r.type !== 'math' && r.type !== 'plot' && r.type !== 'solve' && r.type !== 'table' && r.type !== 'plot3d') continue;
      const pick = map => r.type === 'solve' || r.type === 'table' ? [...map].filter(([k]) => k.startsWith(r.id + ':')) : map.get(r.id) ?? null;
      const a = JSON.stringify(pick(prev)), b = JSON.stringify(pick(this.results));
      if (a !== b || r.renderedDefined !== this.definedKey()) {
        r.renderedDefined = this.definedKey();
        if (this.editing?.plot === r) this.renderRegion(r);
        else this.renderRegion(r);
      }
    }
    const errors = outs.filter(o => !o.ok).length + outs.filter(o => o.traces?.some(t => t.error)).length;
    this.ui.onCalc?.(errors ? 'errors' : 'ok', errors);
    this.layout();
  }

  definedKey() { return [...(this.defined || [])].join('|'); }

  plotItem(r, ctx) {
    const ys = splitTop(r.f.ys.items).filter(p => p.length).map(p => tr(p, ctx));
    if (!ys.length) return null;
    const x = r.f.x.items.length ? tr(r.f.x.items, ctx) : '';
    const val = k => r.f[k].items.length ? tr(r.f[k].items, ctx) : '';
    const num = s => { const v = parseFloat(s.replace(/[−–]/g, '-')); return /^-?[\d.]+(e-?\d+)?$/i.test(s.trim()) ? v : undefined; };
    const limits = { xmin: num(val('xmin')), xmax: num(val('xmax')), ymin: num(val('ymin')), ymax: num(val('ymax')) };
    const free = x && /^[\p{L}][\p{L}\d_′]*$/u.test(x) && !this.definedVars.has(x);
    if (free) {
      const xmin = val('xmin') || '-10', xmax = val('xmax') || '10';
      return { id: r.id, type: 'plot', ys, x, xMin: xmin, xMax: xmax, samples: Math.max(80, Math.round(r.w * 1.5)), limits, sampled: true };
    }
    return { id: r.id, type: 'plot', ys, x, limits };
  }

  // ---------- eventos ----------
  bindEvents() {
    this.paper.addEventListener('mousedown', e => this.onMouseDown(e));
    this.paper.addEventListener('mousemove', e => this.onHover(e));
    this.paper.addEventListener('dblclick', e => {
      const r = this.regionOf(e.target);
      if (r?.type === 'text' && this.editing?.region !== r) this.startEditing(r, { x: e.clientX, y: e.clientY });
      if (r?.type === 'plot' && !e.target.closest?.('[data-field]')) import('./plotfmt.js').then(m => m.plotFormatDialog(this, r, window.mathpad));
    });
    this.scroller.addEventListener('wheel', e => {
      if (e.ctrlKey) { e.preventDefault(); this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }
    }, { passive: false });
  }

  onMouseDown(e) {
    if (e.button !== 0) return;
    const pt = this.eventPoint(e);
    const r = this.regionOf(e.target);
    const ctlEl = e.target.closest?.('.ctl');
    if (r && ctlEl) {
      const a = this.findAtom(r, x => x.el === ctlEl);
      if (a) { e.preventDefault(); e.stopPropagation(); openControl(this, r, a, ctlEl, window.mathpad); return; }
    }
    const resize = e.target.classList?.contains('resize');
    // girar la superficie 3D arrastrando
    if (r?.type === 'plot3d' && e.target.closest?.('.p3svg') && r.pf3?.kind !== 'contour') {
      e.preventDefault();
      const start = { x: e.clientX, y: e.clientY, az: r.pf3.az ?? 35, el: r.pf3.el ?? 30 };
      const svg = r.el.querySelector('.p3svg');
      const move = ev => {
        r.pf3.az = start.az + (ev.clientX - start.x) * 0.6;
        r.pf3.el = Math.max(-10, Math.min(89, start.el + (ev.clientY - start.y) * 0.4));
        drawPlot3D(svg, r.w, r.h, this.results.get(r.id), r.pf3);
      };
      const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); this.commit(); };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      return;
    }
    if (resize && r) return this.startResize(e, r, pt);

    // Región en edición: dentro se coloca el cursor o se selecciona; en el borde se arrastra.
    const edited = this.editing ? (this.editing.plot || this.editing.region) : null;
    const onEdge = r && this.onEdge(e, r);
    if (r && r === edited && !onEdge) {
      if (this.editing.text || this.editing.table) return;   // lo maneja el navegador
      const f = e.target.closest?.('[data-field]');
      if (this.editing.plot && f && this.editing.region.field !== f.dataset.field) {
        e.preventDefault();
        return this.editPlotField(r, f.dataset.field, { x: e.clientX, y: e.clientY });
      }
      if (!this.editing.plot || f) return this.startMathSelect(e, this.editing.editor);
      // fondo de un gráfico en edición: se arrastra como cualquier región
    }
    e.preventDefault();
    if (r) {
      if ((e.shiftKey || e.ctrlKey) && !onEdge) {
        this.finishEditing();
        this.selected.has(r) ? this.selected.delete(r) : this.selected.add(r);
        this.refreshSelection();
        return;
      }
      let group = this.selected.has(r) && this.selected.size > 1 ? [...this.selected] : [r];
      if (r.type === 'area') group = [r, ...this.areaChildren(r)];
      const onClick = r === edited ? null : () => this.startEditing(r, { x: e.clientX, y: e.clientY });
      this.dragRegions(e, group, pt, onClick);
      return;
    }
    this.finishEditing();
    this.selected.clear();
    this.refreshSelection();
    this.startMarquee(e, pt);
  }

  // ¿El puntero está en la banda del borde de la región (donde se agarra para moverla)?
  onEdge(e, r) {
    if (e.target.classList?.contains('resize') || e.target.closest?.('.areabar')) return false;
    if (r.type === 'area') return !!e.target.closest?.('.areaedge');
    const b = r.el.getBoundingClientRect();
    const x = e.clientX, y = e.clientY;
    if (x < b.left || x > b.right || y < b.top || y > b.bottom) return false;
    const band = Math.min(6 * this.zoom, b.height * 0.3);
    return x < b.left + band || x > b.right - band || y < b.top + band || y > b.bottom - band;
  }

  // Cursor "mover" cuando el puntero pasa por el borde de una región.
  onHover(e) {
    const r = this.regionOf(e.target);
    const edge = r && r.type !== 'area' && !e.buttons && this.onEdge(e, r);
    if (this.edgeEl && this.edgeEl !== r?.el) { this.edgeEl.classList.remove('edge'); this.edgeEl = null; }
    if (r) r.el.classList.toggle('edge', !!edge);
    this.edgeEl = edge ? r.el : null;
  }

  // Clic, arrastre, Shift+clic, doble y triple clic dentro de la expresión en edición.
  startMathSelect(e, ed) {
    e.preventDefault();
    const x = e.clientX, y = e.clientY;
    if (e.detail >= 3) return ed.selectAll();
    if (e.detail === 2) return ed.selectOperandAt(x, y);
    if (e.shiftKey) return ed.extendTo(x, y);
    ed.clickAt(x, y);
    ed.sel = null;
    this.redrawCaret();
    const anchor = { row: ed.row, pos: ed.pos };
    let moved = false;
    const move = ev => {
      if (!moved && Math.hypot(ev.clientX - x, ev.clientY - y) < 3) return;
      moved = true;
      if (this.editing?.editor === ed) ed.extendTo(ev.clientX, ev.clientY, anchor);
    };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  dragRegions(e, group, start, onClick) {
    group = group.filter(r => !this.isLocked(r));
    if (!group.length) return onClick?.();
    const orig = group.map(r => ({ r, x: r.x, y: r.y, s: this.toScreen(r.x, r.y) }));
    let moved = false, last = e;
    const apply = () => {
      const p = this.eventPoint(last);
      const dx = p.sx - start.sx, dy = p.sy - start.sy;
      for (const o of orig) {
        const c = this.fromScreen(o.s.left + dx, o.s.top + dy);
        o.r.x = snap(c.x); o.r.y = snap(c.y);
        this.placeRegion(o.r);
      }
      if (this.editing) this.redrawCaret();
    };
    const move = ev => {
      last = ev;
      const p = this.eventPoint(ev);
      if (!moved && Math.hypot(p.sx - start.sx, p.sy - start.sy) < 4) return;
      if (!moved) {
        moved = true;
        const cur = this.editing && (this.editing.plot || this.editing.region);
        if (cur && !group.includes(cur)) this.finishEditing();
        for (const s of [...this.selected]) if (!group.includes(s)) this.selected.delete(s);
        this.refreshSelection();
        document.body.classList.add('dragging');
      }
      apply();
    };
    // cerca del borde de la ventana, la hoja se desplaza sola
    const tick = () => {
      if (!moved) return;
      const s = this.scroller.getBoundingClientRect(), m = 30;
      let d = 0;
      if (last.clientY > s.bottom - m) d = Math.min(30, last.clientY - (s.bottom - m));
      else if (last.clientY < s.top + m) d = -Math.min(30, s.top + m - last.clientY);
      if (!d) return;
      const before = this.scroller.scrollTop;
      this.scroller.scrollTop += d;
      if (this.scroller.scrollTop !== before) apply();
      else if (d > 0) this.paper.style.height = (this.paper.offsetHeight + 40) + 'px';   // deja sitio para seguir bajando
    };
    const timer = setInterval(tick, 40);
    const up = () => {
      clearInterval(timer);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.classList.remove('dragging');
      if (moved) {
        if (!this.editing && !this.selected.size) { this.selected.add(group[0]); this.refreshSelection(); }
        this.pageCount = -1;
        this.commit(); this.requestCalc(); this.layout();
      } else onClick?.();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  startResize(e, r, start) {
    e.preventDefault();
    const w0 = r.w, h0 = r.h;
    const move = ev => {
      const p = this.eventPoint(ev);
      if (r.type !== 'area') r.w = Math.max(60, Math.round(w0 + p.sx - start.sx));
      r.h = Math.max(r.type === 'area' ? 10 : 40, Math.round(h0 + p.sy - start.sy));
      if (r.type === 'image' && !ev.shiftKey) r.h = Math.round(r.w * h0 / w0);
      this.renderRegion(r);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      this.commit();
      this.requestCalc();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  startMarquee(e, start) {
    let moved = false;
    const mq = this.marquee;
    const move = ev => {
      const p = this.eventPoint(ev);
      if (!moved && Math.hypot(p.sx - start.sx, p.sy - start.sy) < 4) return;
      moved = true;
      const l = Math.min(p.sx, start.sx), t = Math.min(p.sy, start.sy);
      const w = Math.abs(p.sx - start.sx), h = Math.abs(p.sy - start.sy);
      Object.assign(mq.style, { display: 'block', left: l + 'px', top: t + 'px', width: w + 'px', height: h + 'px' });
      this.selected = new Set(this.regions.filter(r => !this.isHidden(r)).filter(r => {
        const x = r.el.offsetLeft, y = r.el.offsetTop, rw = r.el.offsetWidth, rh = r.el.offsetHeight;
        return x < l + w && x + rw > l && y < t + h && y + rh > t;
      }));
      this.refreshSelection();
      this.cross.style.display = 'none';
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      mq.style.display = 'none';
      if (!moved) {
        const c = this.fromScreen(start.sx, start.sy);
        this.crosshair = { x: snap(c.x), y: snap(c.y) };
        this.placeCrosshair();
      }
      this.ui.onContext?.(this.contextKind());
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  // ---------- teclado ----------
  onKeyDown(e) {
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    if (this.editing?.table) {
      if (k === 'Escape') { e.preventDefault(); this.finishEditing(); }
      return;
    }
    if (this.editing?.text) {
      if (k === 'Escape') { e.preventDefault(); this.finishEditing(); }
      return;
    }
    if (this.editing?.editor) return this.mathKey(e);
    if (this.selected.size) {
      if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); return this.deleteSelected(); }
      if (k === 'Escape') { this.selected.clear(); this.refreshSelection(); return; }
      if (k.startsWith('Arrow')) { e.preventDefault(); return this.nudge([...this.selected], k, e.shiftKey); }
      if (k === 'Enter' && this.selected.size === 1) { e.preventDefault(); return this.startEditing([...this.selected][0]); }
      if (!ctrl && k.length === 1) { this.selected.clear(); this.refreshSelection(); }
      else return;
    }
    // modo cruz
    const c = this.crosshair;
    if (k.startsWith('Arrow') && !ctrl) {
      e.preventDefault();
      const d = GRID * (e.shiftKey ? 4 : 2);
      if (k === 'ArrowLeft') c.x = Math.max(0, c.x - d);
      if (k === 'ArrowRight') c.x = Math.min(PAGE.cw - 10, c.x + d);
      if (k === 'ArrowUp') c.y = Math.max(0, c.y - d);
      if (k === 'ArrowDown') c.y += d;
      c.x = snap(c.x); c.y = snap(c.y);
      this.placeCrosshair();
      this.scrollIntoView(this.cross);
      this.layout();
      return;
    }
    if (k === 'Enter' && ctrl) { e.preventDefault(); return this.shiftBelow(GRID * 2); }
    if (k === 'Backspace' && ctrl) { e.preventDefault(); return this.shiftBelow(-GRID * 2); }
    if (k === 'Enter') { e.preventDefault(); c.y = snap(c.y + GRID * 3); this.placeCrosshair(); this.layout(); this.scrollIntoView(this.cross); return; }
    if (ctrl && !e.altKey) {
      const kl = k.toLowerCase();
      if (kl === 't') { e.preventDefault(); return this.newText(c.x, c.y); }
      if (kl === 'm') { e.preventDefault(); this.newMath(c.x, c.y); return this.ui.matrixDialog?.(); }
      return;
    }
    if (k === '"') { e.preventDefault(); return this.newText(c.x, c.y); }
    if (k === '@') { e.preventDefault(); return this.newPlot(c.x, c.y); }
    if (k.length === 1 && k !== ' ') {
      e.preventDefault();
      this.newMath(c.x, c.y);
      return this.mathKey(e);
    }
  }

  // Mueve regiones un paso de rejilla (Ctrl+flechas; con Shift, cuatro pasos).
  nudge(list, key, big) {
    list = list.filter(r => !this.isLocked(r));
    if (!list.length) return;
    const d = (big ? 4 : 1) * GRID;
    const all = new Set(list);
    for (const r of list) if (r.type === 'area') for (const c of this.areaChildren(r)) if (!this.isLocked(c)) all.add(c);
    for (const r of all) {
      if (key === 'ArrowLeft') r.x = Math.max(0, r.x - d);
      if (key === 'ArrowRight') r.x = Math.min(PAGE.cw - 10, r.x + d);
      if (key === 'ArrowUp') r.y = Math.max(0, r.y - d);
      if (key === 'ArrowDown') r.y += d;
      this.placeRegion(r);
    }
    if (this.editing) this.redrawCaret();
    this.commit('nudge');
    this.requestCalc();
    this.layout();
    this.scrollIntoView(list[0].el);
  }

  mathKey(e) {
    const ed = this.editing.editor;
    const k = e.key;
    const ctrl = e.ctrlKey || e.metaKey;
    const alt = e.altKey;
    const printable = k.length === 1 && (!ctrl || alt);
    const consume = () => e.preventDefault();
    // AltGr+{ (teclado latinoamericano) es ^: WebView2 lo reporta como '{' con Ctrl+Alt, no como tecla muerta
    if (ctrl && alt && (e.code === 'Quote' || k === '{')) { consume(); return ed.wrap('sup'); }

    if (ctrl && !alt && k === 'Enter') { consume(); return ed.matrixOp(e.shiftKey ? 'addCol' : 'addRow') || this.finishEditing(true); }
    if (ctrl && !alt && k.startsWith('Arrow')) { consume(); return this.nudge([this.editing.plot || this.editing.region], k, e.shiftKey); }
    if (ctrl && !alt && k.length > 1) return;
    if (ctrl && !alt) {
      const kl = k.toLowerCase();
      const code = e.code;
      if (e.shiftKey && code === 'Digit4') { consume(); return ed.insertBox('sum'); }
      if (e.shiftKey && code === 'Digit3') { consume(); return ed.insertBox('prod'); }
      if (e.shiftKey && kl === 'p') { consume(); return ed.insertProgram(); }
      if (e.shiftKey && kl === 'i') { consume(); return ed.insertBox('int'); }
      if (e.shiftKey && kl === 'd') { consume(); return ed.insertBox('der'); }
      switch (kl) {
        case 'g': consume(); return ed.greek();
        case '.': consume(); return ed.symbolic();
        case '1': consume(); ed.wrap('sup'); ed.insertOp('T'); return ed.right();
        case 'm': consume(); return this.ui.matrixDialog?.();
        case '=': consume(); return ed.insertOp('≡');
        case '9': consume(); return ed.insertOp('≤');
        case '0': consume(); return ed.insertOp('≥');
        case '3': consume(); return ed.insertOp('≠');
        case '8': consume(); return ed.insertOp('×');
        case '6': consume(); return ed.wrap('sup');
        case '-': consume(); return ed.literalSubscript();
        case '\\': consume(); return ed.wrap('root');
        case '/': consume(); return ed.insertOp('/');
        case 'c': if (ed.copy(false)) consume(); return;
        case 'x': if (ed.copy(true)) consume(); return;
        case 'v': consume(); return this.pasteInto(ed);
        case '_': consume(); return ed.wrap('vec');
        case 'a': consume(); return ed.selectAll();
      }
      return;
    }
    switch (k) {
      case 'Escape': consume(); return this.finishEditing();
      case 'Enter':
        consume();
        if (ed.addProgramLine()) return;
        return this.finishEditing(true);
      case 'Tab': consume(); return ed.nextPlaceholder(e.shiftKey ? -1 : 1);
      case 'Backspace': consume(); return this.mathBackspace(ed);
      case 'Delete': consume(); return ed.del();
      case 'ArrowLeft': consume(); return ed.left(e.shiftKey);
      case 'ArrowRight': consume(); return ed.right(e.shiftKey);
      case 'ArrowUp': consume(); if (!ed.vertical(-1) && this.editing.plot) this.cyclePlotField(-1); return;
      case 'ArrowDown': consume(); if (!ed.vertical(1) && this.editing.plot) this.cyclePlotField(1); return;
      case 'Home': consume(); return ed.home();
      case 'End': consume(); return ed.end();
      case 'Dead':
      case 'Process':
        // tecla muerta: se consume siempre (si no, el navegador compone y llega basura).
        // ^ es tecla muerta en español: Latinoamérica AltGr+{ (Quote), España Shift+` (BracketLeft)
        consume();
        if ((e.code === 'Quote' && ctrl && alt) || (e.code === 'BracketLeft' && e.shiftKey) || (e.code === 'Digit6' && e.shiftKey)) return ed.wrap('sup');
        return;
    }
    if (!printable) return;
    consume();
    if (this.editing.plot?.type === 'plot' && k === ',' && ed.row === ed.root && ed.region.field !== 'ys') return;
    if (ed.row.parent?.k === 'str' && k !== '"') return ed.insertChar(k);
    switch (k) {
      case ' ': return this.mathSpace(ed);
      case ':': return ed.insertOp(':=');
      case '=':
        if (this.editing.plot?.type === 'solve') return ed.region.field === 'c' ? ed.insertOp('≡') : this.lineEvaluate(ed);
        return this.editing.plot ? null : ed.evaluate();
      case '+': return ed.insertOp('+');
      case '-': return ed.insertOp('−');
      case '*': return ed.insertOp('·');
      case '<': return ed.insertOp('<');
      case '>': return ed.insertOp('>');
      case ',': return ed.insertOp(',');
      case '!': return ed.insertOp('!');
      case ';': return ed.insertOp('..');
      case '{': return ed.insertOp('←');
      case '/': return ed.wrap('frac');
      case '^': return ed.wrap('sup');
      case '\\': return ed.wrap('sqrt');
      case '(': { ed.leaveSub(); if (ed.sel) return ed.wrap('paren'); const b = makeBox('paren'); return ed.insertAtoms([b], b.rows.a); }
      case ')': return this.closeParen(ed);
      case '|': { ed.leaveSub(); if (ed.sel) return ed.wrap('abs'); const b = makeBox('abs'); return ed.insertAtoms([b], b.rows.a); }
      case '[': return ed.wrap('idx');
      case ']': return this.closeParen(ed, 'idx');
      case '\'': return isLetterBefore(ed) ? ed.insertChar('′') : ed.wrap('paren');
      case '.': case '_': return isLetterBefore(ed) ? ed.literalSubscript() : ed.insertChar(k === '.' ? '.' : '_');
      case '&': return ed.insertBox('int');
      case '?': return ed.insertBox('der');
      case '$': return ed.insertBox('sum');
      case '#': return ed.insertBox('prod');
      case '"':
        if (ed.row.parent?.k === 'str') { const c = ed.row.parent; ed.set(c.parent, c.parent.items.indexOf(c) + 1); return this.redrawCaret(); }
        return ed.root.items.length ? ed.insertString() : this.convertTo('text');
      case '@': return this.convertTo('plot');
    }
    if (k === '`' || k === '´' || k === '¨') return;
    return ed.insertChar(k);
  }

  pasteInto(ed) {
    navigator.clipboard?.readText?.().then(t => ed.paste(t)).catch(() => ed.paste(''));
  }

  closeParen(ed, kind = 'paren') {
    let r = ed.row;
    while (r && r.parent) {
      if (r.parent.k === kind || (kind === 'paren' && r.parent.k === 'abs')) {
        const c = r.parent;
        ed.set(c.parent, c.parent.items.indexOf(c) + 1);
        return this.redrawCaret();
      }
      r = r.parent.parent;
    }
  }

  mathBackspace(ed) {
    if (!ed.root.items.length && !this.editing.plot) {
      const r = this.editing.region;
      this.finishEditing();
      this.crosshair = { x: r.x, y: r.y };
      this.placeCrosshair();
      return;
    }
    ed.backspace();
  }

  // Una sola palabra + espacio = región de texto (como en Mathcad Prime).
  mathSpace(ed) {
    const it = ed.root.items;
    if (!this.editing.plot && ed.row === ed.root && it.length >= 2 && it.every(a => a.k === 'ch' && isLetter(a.v)) && !ed.sel) {
      const word = it.map(a => a.v).join('');
      return this.convertTo('text', word + '&nbsp;');
    }
    ed.expand();
  }

  convertTo(type, html = '') {
    const r = this.editing?.region;
    if (!r || r.owner) return;
    if (r.root.items.length && type !== 'text') return;
    const { x, y } = r;
    this.editing = null;
    this.hideCaret();
    this.removeRegion(r);
    if (type === 'text') this.newText(x, y, html);
    else this.newPlot(x, y);
  }

  // "=" al final de una línea del bloque de solución: muestra su resultado.
  lineEvaluate(ed) {
    const p = ed.ancestor('prog');
    const line = p ? p.row : ed.root;
    const last = line.items[line.items.length - 1];
    if (!(last?.k === 'op' && last.v === '=')) line.items.push({ k: 'op', v: '=', parent: line });
    ed.set(line, line.items.length);
    this.mathChanged(ed.region);
  }

  cyclePlotField(dir) {
    if (this.editing.plot?.type === 'plot3d') {
      const cur = this.editing.region.field;
      return this.editPlotField(this.editing.plot, P3_FIELDS[(P3_FIELDS.indexOf(cur) + dir + P3_FIELDS.length) % P3_FIELDS.length]);
    }
    if (this.editing.plot?.type === 'solve') {
      const cur = this.editing.region.field;
      return this.editPlotField(this.editing.plot, SOLVE_FIELDS[(SOLVE_FIELDS.indexOf(cur) + dir + 3) % 3]);
    }
    const order = ['ymax', 'ys', 'ymin', 'xmin', 'x', 'xmax'];
    const cur = this.editing.region.field;
    const next = order[(order.indexOf(cur) + dir + order.length) % order.length];
    this.editPlotField(this.editing.plot, next);
  }

  // ---------- comandos de la cinta ----------
  ensureMath() {
    if (this.editing?.editor) return this.editing.editor;
    if (this.selected.size) { this.selected.clear(); this.refreshSelection(); }
    this.newMath(this.crosshair.x, this.crosshair.y);
    return this.editing.editor;
  }

  command(name, ...args) {
    const ed = () => this.ensureMath();
    switch (name) {
      case 'text': this.finishEditing(); return this.newText(this.crosshair.x, this.crosshair.y);
      case 'math': this.finishEditing(); return this.newMath(this.crosshair.x, this.crosshair.y);
      case 'plot': this.finishEditing(); return this.newPlot(this.crosshair.x, this.crosshair.y);
      case 'plot3d': this.finishEditing(); return this.newPlot3D(this.crosshair.x, this.crosshair.y, args[0]);
      case 'polar': this.finishEditing(); return this.newPlot(this.crosshair.x, this.crosshair.y, true);
      case 'solve': this.finishEditing(); return this.newSolve(this.crosshair.x, this.crosshair.y);
      case 'table': this.finishEditing(); return this.newTable(this.crosshair.x, this.crosshair.y);
      case 'tableCol': return this.tableColumn(args[0]);
      case 'op': return ed().insertOp(args[0]);
      case 'wrap': return ed().wrap(args[0]);
      case 'box': return ed().insertBox(args[0]);
      case 'char': return ed().insertChar(args[0]);
      case 'chars': { const e = ed(); for (const c of args[0]) e.insertChar(c); return; }
      case 'eval': return ed().evaluate();
      case 'define': return ed().insertOp(':=');
      case 'matrix': return ed().insertMatrix(args[0], args[1]);
      case 'matrixOp': return this.editing?.editor?.matrixOp(args[0]);
      case 'program': return ed().insertProgram();
      case 'keyword': return ed().insertKeyword(args[0]);
      case 'loop': return ed().insertLoop(args[0]);
      case 'string': return ed().insertString();
      case 'symbolic': return ed().symbolic(args[0]);
      case 'column': {
        const e = ed();
        e.wrap('sup');
        e.insertOp('<');
        e.insertOp('>');
        e.left();
        return;
      }
      case 'control': {
        const e = ed();
        if (!e.hasDefine()) { e.insertOp(':='); }
        e.insertAtoms([makeControl(args[0])]);
        return;
      }
      case 'line': return this.editing?.editor?.addProgramLine();
      case 'func': {
        const e = ed();
        for (const c of args[0]) e.insertChar(c);
        e.insertAtoms([makeBox('paren')]);
        const p = e.items[e.pos - 1];
        e.set(p.rows.a, 0);
        const n = args[1] || 1;
        for (let i = 1; i < n; i++) { e.insertOp(','); }
        e.set(p.rows.a, 0);
        return this.redrawCaret();
      }
      case 'unit': {
        const e = ed();
        if (e.row === e.region.unit) { e.row.items.length = 0; e.pos = 0; }
        for (const c of args[0]) e.insertChar(c);
        return;
      }
    }
  }

  // ---------- exportar ----------
  toCalcpad() {
    const ctx = this.calcCtx();
    const lines = ['"' + (this.ui.title?.() || 'Hoja'), ''];
    const ordered = this.regions.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
    for (const r of ordered) {
      if (r.type === 'text') {
        const d = document.createElement('div');
        d.innerHTML = r.html;
        for (const l of d.innerText.split('\n')) if (l.trim()) lines.push("'" + l.replace(/'/g, '’'));
      } else if (r.type === 'math') {
        const t = regionExpr(r, ctx);
        if (t) lines.push(t.expr);
      } else if (r.type === 'plot') {
        const p = this.plotItem(r, ctx);
        if (p?.xMin) lines.push(`$Plot{${p.ys[0]} @ ${p.x} = ${p.xMin} : ${p.xMax}}`);
      }
    }
    return lines.join('\n') + '\n';
  }
}

const makeBox = kind => box(kind);

// ¿El cursor está justo después de un nombre (x, A1, f′)? Entonces "." es subíndice y "'" es prima.
function isLetterBefore(ed) {
  const it = ed.items;
  if (it[ed.pos - 1]?.k !== 'ch') return false;
  let j = ed.pos - 1;
  while (j > 0 && it[j - 1].k === 'ch') j--;
  const toks = tokenizeChars(it.slice(j, ed.pos));
  return toks[toks.length - 1].type === 'id';
}

function placeCaret(el, point) {
  const sel = window.getSelection();
  let range = null;
  if (point && document.caretRangeFromPoint) range = document.caretRangeFromPoint(point.x, point.y);
  if (!range || !el.contains(range.startContainer)) {
    range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

function cleanHtml(html) {
  return html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/ on\w+="[^"]*"/gi, '');
}
