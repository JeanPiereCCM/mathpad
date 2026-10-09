// Edición de una región matemática con el teclado y el mouse, al estilo Mathcad:
// línea azul vertical = punto de inserción; línea azul horizontal = operando actual.
import {
  newRow, ch, op, box, matrix, program, reshapeMatrix, reshapeProgram, isBox, slotRows, indexOf,
  insertAt, removeRange, isEmptyBox, operandStart, termStart, precedenceInside, opPrecedence,
  POSTFIX, isLetter, isIdChar, cloneAtoms, atomToJSON, atomFromJSON, atomsFromText, tokenizeChars
} from './model.js';

const GREEK = {
  a: 'α', b: 'β', g: 'γ', d: 'δ', e: 'ε', z: 'ζ', h: 'η', q: 'θ', i: 'ι', k: 'κ', l: 'λ', m: 'μ', n: 'ν',
  x: 'ξ', o: 'ο', p: 'π', r: 'ρ', s: 'σ', t: 'τ', u: 'υ', f: 'φ', j: 'ϕ', c: 'χ', y: 'ψ', w: 'ω', v: 'ϖ',
  A: 'Α', B: 'Β', G: 'Γ', D: 'Δ', E: 'Ε', Z: 'Ζ', H: 'Η', Q: 'Θ', I: 'Ι', K: 'Κ', L: 'Λ', M: 'Μ', N: 'Ν',
  X: 'Ξ', O: 'Ο', P: 'Π', R: 'Ρ', S: 'Σ', T: 'Τ', U: 'Υ', F: 'Φ', C: 'Χ', Y: 'Ψ', W: 'Ω'
};
const UNGREEK = Object.fromEntries(Object.entries(GREEK).map(([k, v]) => [v, k]));

let clipboard = null;

export class MathEditor {
  constructor(sheet, region) {
    this.sheet = sheet;
    this.region = region;
    this.row = region.root;
    this.pos = region.root.items.length;
    this.sel = null;          // {s, e, kind: 'expand' | 'select'}
  }

  // ---------- utilidades ----------
  get root() { return this.region.root; }
  get items() { return this.row.items; }
  isEval() { const it = this.root.items; return it.length && it[it.length - 1].k === 'op' && it[it.length - 1].v === '='; }
  hasDefine() { return this.root.items.some(a => a.k === 'op' && a.v === ':='); }

  set(row, pos, sel = null) { this.row = row; this.pos = pos; this.sel = sel; }
  changed() { this.sheet.mathChanged(this.region); }
  range() { return this.sel ? [this.sel.s, this.sel.e] : [operandStart(this.row, this.pos), this.pos]; }

  ancestor(k) {
    let r = this.row;
    while (r && r.parent) { if (r.parent.k === k) return { box: r.parent, row: r }; r = r.parent.parent; }
    return null;
  }

  // Sube hasta la fila raíz (para := y =).
  climbToRoot() {
    while (this.row.parent) {
      const c = this.row.parent;
      const p = c.parent;
      this.set(p, indexOf(c) + 1);
    }
  }

  // Un operador escrito dentro de un subíndice literal sale de él (Mathcad).
  leaveSub(v) {
    if (v === ',' || this.row.parent?.k !== 'sub') return;
    const c = this.row.parent;
    this.set(c.parent, indexOf(c) + 1);
  }

  deleteSelection() {
    if (this.sel?.kind === 'select') {
      removeRange(this.row, this.sel.s, this.sel.e);
      this.pos = this.sel.s;
    }
    if (this.sel) this.pos = Math.min(this.pos, this.items.length);
    this.sel = null;
  }

  // ---------- inserción ----------
  insertChar(c) {
    if (this.sel?.kind === 'expand') { this.pos = this.sel.e; this.sel = null; }
    this.deleteSelection();
    insertAt(this.row, this.pos, [ch(c)]);
    this.pos++;
    this.changed();
  }

  insertOp(v) {
    this.leaveSub(v);
    if (v === ':=' && !this.region.owner) {
      if (this.hasDefine() || this.row === this.region.unit) return;
      this.sel = null;
      this.climbToRoot();
      if (this.isEval()) this.pos = Math.min(this.pos, this.root.items.length - 1);
    }
    if (this.sel) {
      const { s, e } = this.sel;
      if (e - s > 1 && opPrecedence(v) > precedenceInside(this.row, s, e)) {
        const atoms = removeRange(this.row, s, e);
        insertAt(this.row, s, [box('paren', { a: atoms })]);
        this.pos = s + 1;
      } else this.pos = e;
      this.sel = null;
    }
    insertAt(this.row, this.pos, [op(v)]);
    this.pos++;
    this.changed();
  }

  insertAtoms(atoms, cursorInto) {
    this.deleteSelection();
    insertAt(this.row, this.pos, atoms);
    this.pos += atoms.length;
    if (cursorInto) this.set(cursorInto, 0);
    this.changed();
  }

  evaluate() {
    this.leaveSub();
    if (this.row === this.region.unit) return;
    this.sel = null;
    if (this.isEval()) { this.set(this.region.unit, this.region.unit.items.length); this.changed(); return; }
    const it = this.root.items;
    if (!it.length) return;
    const last = it[it.length - 1];
    if (last.k === 'op' && last.v === ':=') return;
    insertAt(this.root, it.length, [op('=')]);
    this.set(this.region.unit, this.region.unit.items.length);
    this.changed();
  }

  // Evaluación simbólica (Ctrl+.): "expresión →"
  symbolic(keyword) {
    this.leaveSub();
    this.sel = null;
    const it = this.root.items;
    if (it.length && it[it.length - 1].k === 'op' && it[it.length - 1].v === '=') { it.pop(); this.region.unit.items.length = 0; }
    let arrow = it.findIndex(a => a.k === 'op' && a.v === '→');
    if (arrow < 0) { insertAt(this.root, it.length, [op('→')]); arrow = it.length - 1; }
    if (keyword) {
      const add = keyword === 'solve' || keyword === 'substitute' || keyword === 'float' ? [op(keyword), op(',')] : [op(keyword)];
      insertAt(this.root, arrow, add);
      this.set(this.root, arrow + add.length);
    } else this.set(this.root, arrow);
    this.changed();
  }

  // Operadores que envuelven el operando subrayado: / √ ^ ( ) | [ ]
  wrap(kind) {
    this.leaveSub();
    if (this.row === this.region.unit && !['frac', 'sup', 'paren'].includes(kind)) return;
    const [s, e] = this.range();
    const explicit = !!this.sel;
    this.sel = null;
    const atoms = removeRange(this.row, s, e);
    let a, into = null, after = false;
    switch (kind) {
      case 'frac':
        a = box('frac', { n: atoms });
        into = atoms.length ? a.rows.d : a.rows.n;
        break;
      case 'sqrt': a = box('sqrt', { a: atoms }); into = a.rows.a; break;
      case 'root': a = box('root', { a: atoms }); into = a.rows.n; break;
      case 'paren': a = box('paren', { a: atoms }); if (atoms.length) after = true; else into = a.rows.a; break;
      case 'abs': a = box('abs', { a: atoms }); if (atoms.length) after = true; else into = a.rows.a; break;
      case 'vec': a = box('vec', { a: atoms }); if (atoms.length) after = true; else into = a.rows.a; break;
      case 'sup': case 'idx': {
        if (!atoms.length) { this.pos = s; return; }
        let base = atoms;
        if (kind === 'sup' && explicit && (precedenceInside({ items: atoms }, 0, atoms.length) < 9 || atoms.length > 1 && !isSingleOperand(atoms)))
          base = [box('paren', { a: atoms })];
        insertAt(this.row, s, base);
        const sc = box(kind);
        insertAt(this.row, s + base.length, [sc]);
        this.set(sc.rows[kind === 'sup' ? 'e' : 'i'], 0);
        this.changed();
        return;
      }
    }
    insertAt(this.row, s, [a]);
    if (after) this.set(this.row, s + 1);
    else if (into === a.rows.a && kind === 'sqrt' && atoms.length) this.set(into, atoms.length);
    else this.set(into, 0);
    this.changed();
  }

  literalSubscript() {
    const prev = this.items[this.pos - 1];
    if (!isIdChar(prev)) return false;
    const next = this.items[this.pos];
    if (next?.k === 'sub') { this.set(next.rows.s, next.rows.s.items.length); this.changed(); return true; }
    const sb = box('sub');
    insertAt(this.row, this.pos, [sb]);
    this.set(sb.rows.s, 0);
    this.changed();
    return true;
  }

  insertBox(kind) {
    this.leaveSub();
    const atoms = this.sel?.kind ? removeRange(this.row, this.sel.s, this.sel.e) : [];
    if (this.sel) this.pos = this.sel.s;
    this.sel = null;
    const a = box(kind);
    if (atoms.length) insertAt(a.rows.a, 0, atoms);
    insertAt(this.row, this.pos, [a]);
    const first = a.rows[a.order[0]];
    this.set(first, 0);
    this.changed();
  }

  insertMatrix(nr, nc) {
    this.deleteSelection();
    const a = matrix(nr, nc);
    insertAt(this.row, this.pos, [a]);
    this.set(a.rows.c0, 0);
    this.changed();
  }

  insertProgram() {
    this.sel = null;
    const a = program([newRow(), newRow()]);
    insertAt(this.row, this.pos, [a]);
    this.set(a.rows.l0, 0);
    this.changed();
  }

  insertKeyword(w) {
    const p = this.ancestor('prog');
    if (!p) { this.insertProgram(); }
    this.sel = null;
    if (w === 'return') {
      insertAt(this.row, 0, [op('return')]);
      this.pos++;
    } else {
      insertAt(this.row, this.pos, [op(w)]);
      this.pos++;
    }
    this.changed();
  }

  // for / while: encabezado + cuerpo (un programa propio)
  insertLoop(kind) {
    if (!this.ancestor('prog')) this.insertProgram();
    this.sel = null;
    const a = box(kind);
    insertAt(a.rows.b, 0, [program([newRow()])]);
    insertAt(this.row, this.pos, [a]);
    this.set(a.rows[a.order[0]], 0);
    this.changed();
  }

  insertString() {
    this.leaveSub();
    this.deleteSelection();
    const a = box('str');
    insertAt(this.row, this.pos, [a]);
    this.set(a.rows.s, 0);
    this.changed();
  }

  addProgramLine() {
    const p = this.ancestor('prog');
    if (!p) return false;
    const lines = slotRows(p.box);
    const k = lines.indexOf(p.row);
    if (lines[k + 1] && !lines[k + 1].items.length) { this.set(lines[k + 1], 0); this.sheet.redrawCaret(); return true; }
    const nr = newRow();
    lines.splice(k + 1, 0, nr);
    reshapeProgram(p.box, lines);
    this.set(nr, 0);
    this.changed();
    return true;
  }

  // ---------- matrices ----------
  matrixOp(what) {
    const anc = this.ancestor('mat');
    if (!anc) return false;
    const a = anc.box;
    const k = a.order.indexOf(anc.row.slot);
    const r0 = Math.floor(k / a.nc), c0 = k % a.nc;
    const grid = [];
    for (let r = 0; r < a.nr; r++) grid.push(Array.from({ length: a.nc }, (_, c) => a.rows['c' + (r * a.nc + c)]));
    if (what === 'addRow') grid.splice(r0 + 1, 0, Array.from({ length: a.nc }, () => newRow()));
    if (what === 'addCol') grid.forEach(row => row.splice(c0 + 1, 0, newRow()));
    if (what === 'delRow' && a.nr > 1) grid.splice(r0, 1);
    if (what === 'delCol' && a.nc > 1) grid.forEach(row => row.splice(c0, 1));
    const nr = grid.length, nc = grid[0].length;
    reshapeMatrix(a, nr, nc, grid.flat());
    const r = Math.min(what === 'addRow' ? r0 + 1 : r0, nr - 1), c = Math.min(what === 'addCol' ? c0 + 1 : c0, nc - 1);
    this.set(a.rows['c' + (r * nc + c)], 0);
    this.changed();
    return true;
  }

  // ---------- selección (barra espaciadora) ----------
  expand() {
    const cur = this.range();
    const row = this.row;
    // en la fila principal, la selección no toma el ":=" ni el "=" del resultado
    let lo = 0, hi = row.items.length;
    if (row === this.root) {
      const d = row.items.findIndex(a => a.k === 'op' && a.v === ':=');
      if (d >= 0 && this.pos > d) lo = d + 1;
      if (this.isEval()) hi = Math.min(hi, row.items.length - 1);
    }
    const cands = [[operandStart(row, this.pos), this.pos], [Math.max(lo, termStart(row, this.pos)), this.pos], [lo, hi]];
    for (const [s, e] of cands) {
      if (s <= cur[0] && e >= cur[1] && (s < cur[0] || e > cur[1])) {
        this.sel = { s, e, kind: 'expand' };
        this.pos = e;
        this.sheet.redrawCaret();
        return;
      }
    }
    if (row.parent) {
      const c = row.parent, p = c.parent, ci = indexOf(c);
      let e = ci + 1;
      while (e < p.items.length && POSTFIX.has(p.items[e].k) && c.k !== 'sup') e++;
      this.set(p, e, { s: operandStart(p, e), e, kind: 'expand' });
      if (this.sel.s === this.sel.e) this.sel = null;
    } else {
      this.sel = null;
      this.pos = row.items.length;
    }
    this.sheet.redrawCaret();
  }

  // ---------- borrar ----------
  backspace() {
    if (this.sel && (this.sel.kind === 'select' || this.sel.kind === 'expand')) {
      removeRange(this.row, this.sel.s, this.sel.e);
      this.pos = this.sel.s;
      this.sel = null;
      this.cleanupEval();
      this.changed();
      return;
    }
    if (this.pos > 0) {
      const a = this.items[this.pos - 1];
      if (!isBox(a) || isEmptyBox(a)) {
        removeRange(this.row, this.pos - 1, this.pos);
        this.pos--;
        if (a.k === 'op' && a.v === '=' && this.row === this.root) this.region.unit.items.length = 0;
      } else {
        this.sel = { s: this.pos - 1, e: this.pos, kind: 'select' };
        this.sheet.redrawCaret();
        return;
      }
      this.changed();
      return;
    }
    if (this.row === this.region.unit) {
      // volver al final de la expresión y quitar el "="
      const it = this.root.items;
      removeRange(this.root, it.length - 1, it.length);
      this.set(this.root, this.root.items.length);
      this.changed();
      return;
    }
    const c = this.row.parent;
    if (!c) return;
    const p = c.parent, ci = indexOf(c);
    if (c.k === 'prog') {
      const lines = slotRows(c);
      const k = lines.indexOf(this.row);
      if (lines.length > 1 && !this.row.items.length) {
        lines.splice(k, 1);
        reshapeProgram(c, lines);
        const prev = lines[Math.max(0, k - 1)];
        this.set(prev, prev.items.length);
        this.changed();
        return;
      }
      if (k > 0) { const prev = lines[k - 1]; this.set(prev, prev.items.length); this.sheet.redrawCaret(); return; }
    }
    if (c.k === 'mat') {
      const k = c.order.indexOf(this.row.slot);
      if (k > 0 && !isEmptyBox(c)) { const prev = c.rows[c.order[k - 1]]; this.set(prev, prev.items.length); this.sheet.redrawCaret(); return; }
    }
    if (isEmptyBox(c)) {
      removeRange(p, ci, ci + 1);
      this.set(p, ci);
    } else {
      // quitar el operador y conservar lo que tenía dentro
      const before = [];
      for (const r of slotRows(c)) { if (r === this.row) break; before.push(...r.items); }
      const all = slotRows(c).flatMap(r => r.items);
      removeRange(p, ci, ci + 1);
      insertAt(p, ci, all);
      this.set(p, ci + before.length);
    }
    this.changed();
  }

  del() {
    if (this.sel) { this.backspace(); return; }
    if (this.pos < this.items.length) {
      const a = this.items[this.pos];
      if (!isBox(a) || isEmptyBox(a)) {
        removeRange(this.row, this.pos, this.pos + 1);
        this.cleanupEval();
        this.changed();
      } else {
        this.sel = { s: this.pos, e: this.pos + 1, kind: 'select' };
        this.sheet.redrawCaret();
      }
    }
  }

  cleanupEval() {
    if (!this.isEval()) this.region.unit.items.length = 0;
  }

  // ---------- movimiento ----------
  right(shift) {
    if (shift) return this.shiftMove(1);
    if (this.sel) { const e = this.sel.e; this.sel = null; this.pos = e; return this.sheet.redrawCaret(); }
    if (this.pos < this.items.length) {
      const a = this.items[this.pos];
      if (isBox(a)) { const r = a.rows[a.order[0]]; this.set(r, 0); }
      else this.pos++;
    } else if (this.row.parent) {
      const c = this.row.parent;
      const k = c.order.indexOf(this.row.slot);
      if (k < c.order.length - 1) this.set(c.rows[c.order[k + 1]], 0);
      else this.set(c.parent, indexOf(c) + 1);
    } else if (this.row === this.root && this.isEval()) {
      this.set(this.region.unit, 0);
    }
    this.sheet.redrawCaret();
  }

  left(shift) {
    if (shift) return this.shiftMove(-1);
    if (this.sel) { const s = this.sel.s; this.sel = null; this.pos = s; return this.sheet.redrawCaret(); }
    if (this.pos > 0) {
      const a = this.items[this.pos - 1];
      if (isBox(a)) { const r = a.rows[a.order[a.order.length - 1]]; this.set(r, r.items.length); }
      else this.pos--;
    } else if (this.row.parent) {
      const c = this.row.parent;
      const k = c.order.indexOf(this.row.slot);
      if (k > 0) { const r = c.rows[c.order[k - 1]]; this.set(r, r.items.length); }
      else this.set(c.parent, indexOf(c));
    } else if (this.row === this.region.unit) {
      this.set(this.root, this.root.items.length - 1);
    }
    this.sheet.redrawCaret();
  }

  shiftMove(d) {
    let { s, e } = this.sel?.kind === 'select' ? this.sel : { s: this.pos, e: this.pos };
    const anchor = this.sel?.kind === 'select' ? (this.pos === e ? s : e) : this.pos;
    const np = Math.max(0, Math.min(this.items.length, this.pos + d));
    this.pos = np;
    s = Math.min(anchor, np); e = Math.max(anchor, np);
    this.sel = s === e ? null : { s, e, kind: 'select' };
    this.sheet.redrawCaret();
  }

  home() { this.set(this.root, 0); this.sheet.redrawCaret(); }
  end() { this.set(this.root, this.root.items.length); this.sheet.redrawCaret(); }

  // Arriba/abajo: la posición más cercana en la fila de arriba o de abajo.
  vertical(dir) {
    const cur = this.caretBox();
    if (!cur) return;
    let best = null;
    for (const p of this.positions()) {
      const mid = (p.top + p.bottom) / 2;
      const ok = dir < 0 ? mid < cur.top - 1 : mid > cur.bottom + 1;
      if (!ok) continue;
      const dy = dir < 0 ? cur.top - p.bottom : p.top - cur.bottom;
      const score = Math.max(0, dy) * 2 + Math.abs(p.x - cur.x);
      if (!best || score < best.score) best = { ...p, score };
    }
    if (best) { this.set(best.row, best.pos); this.sheet.redrawCaret(); return true; }
    return false;
  }

  nextPlaceholder(dir = 1) {
    const rows = this.allRows().filter(r => !r.items.length);
    if (!rows.length) { this.end(); return; }
    const all = this.allRows();
    const curIdx = all.indexOf(this.row);
    const ordered = dir > 0 ? rows : rows.slice().reverse();
    const next = ordered.find(r => dir > 0 ? all.indexOf(r) > curIdx : all.indexOf(r) < curIdx) || ordered[0];
    this.set(next, 0);
    this.sheet.redrawCaret();
  }

  greek() {
    const a = this.items[this.pos - 1];
    if (a?.k !== 'ch') return;
    if (GREEK[a.v]) a.v = GREEK[a.v];
    else if (UNGREEK[a.v]) a.v = UNGREEK[a.v];
    this.changed();
  }

  // ---------- portapapeles ----------
  copy(cut) {
    if (!this.sel) return false;
    const atoms = this.items.slice(this.sel.s, this.sel.e);
    clipboard = atoms.map(atomToJSON);
    try { navigator.clipboard?.writeText(this.sheet.atomsToText(atoms)); } catch { }
    if (cut) { removeRange(this.row, this.sel.s, this.sel.e); this.pos = this.sel.s; this.sel = null; this.changed(); }
    return true;
  }

  paste(text) {
    const atoms = clipboard && (!text || text === this.sheet.lastCopiedText) ? clipboard.map(atomFromJSON) : atomsFromText(text || '');
    if (atoms.length) this.insertAtoms(atoms);
  }

  // ---------- geometría ----------
  allRows() {
    const out = [];
    const walk = r => {
      out.push(r);
      for (const a of r.items) if (isBox(a)) for (const s of slotRows(a)) walk(s);
    };
    walk(this.root);
    if (this.isEval()) walk(this.region.unit);
    return out;
  }

  rowRect(r) {
    const el = r.el;
    if (!el) return null;
    return el.getBoundingClientRect();
  }

  xAt(row, pos) {
    const it = row.items;
    if (!it.length) { const b = row.ph?.getBoundingClientRect(); return b ? b.left : 0; }
    if (pos > 0) return it[pos - 1].el?.getBoundingClientRect().right ?? 0;
    return it[0].el?.getBoundingClientRect().left ?? 0;
  }

  positions() {
    const out = [];
    for (const r of this.allRows()) {
      const rr = this.rowRect(r);
      if (!rr || !rr.width && !rr.height) continue;
      for (let p = 0; p <= r.items.length; p++) {
        if (p > 0 && p < r.items.length && POSTFIX.has(r.items[p].k) && false) continue;
        out.push({ row: r, pos: p, x: this.xAt(r, p), top: rr.top, bottom: rr.bottom, h: rr.height });
      }
    }
    return out;
  }

  caretBox() {
    const rr = this.rowRect(this.row);
    if (!rr) return null;
    return { x: this.xAt(this.row, this.pos), top: rr.top, bottom: rr.bottom };
  }

  // Posición de inserción más cercana a un punto de pantalla.
  positionAt(x, y) {
    let best = null;
    for (const p of this.positions()) {
      const dy = y < p.top ? p.top - y : y > p.bottom ? y - p.bottom : 0;
      const score = dy * 3 + Math.abs(p.x - x) + p.h * 0.02;
      if (!best || score < best.score) best = { ...p, score };
    }
    return best;
  }

  clickAt(x, y) {
    const best = this.positionAt(x, y);
    if (best) this.set(best.row, best.pos);
  }

  // ---------- selección con el ratón ----------
  // Átomo más profundo cuyo dibujo contiene el punto.
  atomAt(x, y) {
    let best = null;
    for (const r of this.allRows()) for (let i = 0; i < r.items.length; i++) {
      const b = r.items[i].el?.getBoundingClientRect();
      if (b && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) best = { row: r, i };
    }
    return best;
  }

  // Fila común a dos posiciones (pueden estar a distinta profundidad) y el rango que las abarca.
  spanBetween(a, b) {
    const chain = p => {
      const out = [{ row: p.row, pos: p.pos, box: null }];
      for (let r = p.row; r.parent; r = r.parent.parent) out.push({ row: r.parent.parent, pos: indexOf(r.parent), box: r.parent });
      return out;
    };
    const cb = chain(b);
    for (const ea of chain(a)) {
      const eb = cb.find(x => x.row === ea.row);
      if (!eb) continue;
      const it = ea.row.items;
      let s = Math.min(ea.pos, eb.pos), e = Math.max(ea.pos + (ea.box ? 1 : 0), eb.pos + (eb.box ? 1 : 0));
      while (s > 0 && s < it.length && POSTFIX.has(it[s].k)) s--;
      while (e < it.length && e > s && POSTFIX.has(it[e].k)) e++;
      const key = x => x.pos + (x.box ? 0.5 : 0);
      return { row: ea.row, s, e, forward: key(eb) >= key(ea) };
    }
    return null;
  }

  // Punto fijo de la selección actual (el extremo contrario al cursor).
  anchorPoint() {
    if (this.sel?.kind === 'select') return { row: this.row, pos: this.pos === this.sel.e ? this.sel.s : this.sel.e };
    return { row: this.row, pos: this.pos };
  }

  // Extiende la selección desde el ancla hasta el punto (arrastre o Shift+clic).
  extendTo(x, y, anchor = this.anchorPoint()) {
    const t = this.positionAt(x, y);
    if (!t) return;
    const sp = this.spanBetween(anchor, { row: t.row, pos: t.pos });
    if (!sp) return;
    if (sp.s === sp.e) this.set(sp.row, sp.s);
    else this.set(sp.row, sp.forward ? sp.e : sp.s, { s: sp.s, e: sp.e, kind: 'select' });
    this.sheet.redrawCaret();
  }

  // Doble clic: el nombre, número o contenedor bajo el puntero (con sus sub/superíndices).
  selectOperandAt(x, y) {
    let hit = this.atomAt(x, y);
    if (!hit) {
      const p = this.positionAt(x, y);
      if (!p || !p.row.items.length) return;
      hit = { row: p.row, i: Math.min(p.pos, p.row.items.length - 1) };
    }
    const { row, i } = hit;
    const it = row.items;
    let s = i, e = i + 1;
    if (it[i].k === 'ch') {
      let j = i, k = i + 1;
      while (j > 0 && it[j - 1].k === 'ch') j--;
      while (k < it.length && it[k].k === 'ch') k++;
      const t = tokenizeChars(it.slice(j, k)).find(t => j + t.s <= i && i < j + t.e);
      if (t) { s = j + t.s; e = j + t.e; }
    } else if (POSTFIX.has(it[i].k)) s = operandStart(row, e);
    while (e < it.length && POSTFIX.has(it[e].k)) e++;
    this.set(row, e, { s, e, kind: 'select' });
    this.sheet.redrawCaret();
  }

  // Triple clic / Ctrl+A: toda la expresión.
  selectAll() {
    const n = this.root.items.length;
    this.set(this.root, n, n ? { s: 0, e: n, kind: 'select' } : null);
    this.sheet.redrawCaret();
  }

  // Rectángulos de la línea vertical y de la línea de subrayado.
  caretGeometry() {
    const [s, e] = this.range();
    const row = this.row;
    let top, bottom, left, right;
    if (row.items.length && e > s) {
      left = Infinity; right = -Infinity; top = Infinity; bottom = -Infinity;
      for (let i = s; i < e; i++) {
        const el = row.items[i].el;
        if (!el) continue;
        const b = el.getBoundingClientRect();
        left = Math.min(left, b.left); right = Math.max(right, b.right);
        top = Math.min(top, b.top); bottom = Math.max(bottom, b.bottom);
      }
      if (s > 0 && POSTFIX.has(row.items[s].k)) left = row.items[s - 1].el.getBoundingClientRect().left;
    } else {
      const b = row.items.length ? null : row.ph?.getBoundingClientRect();
      const rr = this.rowRect(row);
      if (b) { left = b.left; right = b.right; top = b.top - 2; bottom = b.bottom + 2; }
      else { left = right = this.xAt(row, this.pos); top = rr.top; bottom = rr.bottom; }
    }
    const x = row.items.length ? this.xAt(row, this.pos) : right;
    return { x, top, bottom, left, right, selected: this.sel?.kind === 'select' };
  }
}

function isSingleOperand(atoms) {
  const r = { items: atoms };
  return operandStart(r, atoms.length) === 0;
}

export { GREEK };
