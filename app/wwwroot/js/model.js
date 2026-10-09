// Modelo de una expresión: filas (row) de átomos. Un átomo es un carácter ('ch'),
// un operador ('op') o un contenedor con sus propias filas (fracción, raíz, potencia...).
import { parseLinear } from './linear.js';

export const SLOTS = {
  frac: ['n', 'd'], sup: ['e'], sub: ['s'], idx: ['i'], sqrt: ['a'], root: ['n', 'a'],
  paren: ['a'], abs: ['a'], sum: ['v', 'f', 't', 'a'], prod: ['v', 'f', 't', 'a'],
  int: ['f', 't', 'a', 'v'], der: ['v', 'a'],
  for: ['v', 'r', 'b'], while: ['c', 'b'], str: ['s'], vec: ['a']
};

// Átomos que se pegan al operando anterior (no son operandos por sí solos).
export const POSTFIX = new Set(['sup', 'sub', 'idx']);

export function newRow(items = []) {
  const r = { k: 'row', items: [], parent: null, slot: null };
  for (const a of items) { a.parent = r; r.items.push(a); }
  return r;
}
export const ch = v => ({ k: 'ch', v, parent: null });
export const op = v => ({ k: 'op', v, parent: null });

function setSlot(a, n, r) {
  r.parent = a; r.slot = n; a.rows[n] = r;
  if (!a.order.includes(n)) a.order.push(n);
}

export function box(k, slotItems = {}) {
  const a = { k, parent: null, rows: {}, order: [] };
  for (const n of SLOTS[k]) setSlot(a, n, newRow(slotItems[n] || []));
  return a;
}

export function matrix(nr, nc, cells) {
  const a = { k: 'mat', parent: null, rows: {}, order: [], nr, nc };
  for (let i = 0; i < nr * nc; i++) setSlot(a, 'c' + i, cells?.[i] || newRow());
  return a;
}

// Programa (líneas apiladas con una barra vertical, como en Mathcad).
export function program(lines) {
  const a = { k: 'prog', parent: null, rows: {}, order: [], n: lines.length };
  lines.forEach((r, i) => setSlot(a, 'l' + i, r || newRow()));
  return a;
}

export function reshapeProgram(a, lines) {
  a.rows = {}; a.order = []; a.n = lines.length;
  lines.forEach((r, i) => setSlot(a, 'l' + i, r));
}

export function reshapeMatrix(a, nr, nc, cells) {
  a.rows = {}; a.order = []; a.nr = nr; a.nc = nc;
  for (let i = 0; i < nr * nc; i++) setSlot(a, 'c' + i, cells[i] || newRow());
}

export const isBox = a => !!a && !!a.rows;
export const slotRows = a => a.order.map(n => a.rows[n]);
export const indexOf = a => a.parent.items.indexOf(a);

export function insertAt(row, pos, atoms) {
  for (const a of atoms) a.parent = row;
  row.items.splice(pos, 0, ...atoms);
}
export const removeRange = (row, s, e) => row.items.splice(s, e - s);

export function isEmptyBox(a) {
  return slotRows(a).every(r => r.items.length === 0);
}

// ---------- Clasificación de caracteres ----------
export const isLetter = c => /[\p{L}′″‴∞#]/u.test(c);
export const isDigit = c => c >= '0' && c <= '9';
export const isIdChar = a => a && a.k === 'ch' && (isLetter(a.v) || isDigit(a.v));

// Parte una secuencia de caracteres en identificadores y números.
// "5kN" -> [num 5][id kN];  "x1" -> [id x1];  "2.5" -> [num 2.5]
export function tokenizeChars(atoms) {
  const out = [];
  let i = 0;
  while (i < atoms.length) {
    const c = atoms[i].v;
    const s = i;
    if (isLetter(c)) {
      i++;
      while (i < atoms.length && (isLetter(atoms[i].v) || isDigit(atoms[i].v) || atoms[i].v === '_' || (atoms[i].v === '.' && i + 1 < atoms.length && isLetter(atoms[i + 1].v) || atoms[i].v === '.' && i + 1 === atoms.length))) i++;
      out.push({ type: 'id', s, e: i });
    } else if (isDigit(c) || c === '.') {
      i++;
      while (i < atoms.length && (isDigit(atoms[i].v) || atoms[i].v === '.')) i++;
      out.push({ type: 'num', s, e: i });
    } else {
      i++;
      out.push({ type: 'sym', s, e: i });
    }
  }
  return out;
}

// Inicio del operando que termina en pos (lo que subraya la línea azul de Mathcad).
export function operandStart(row, pos) {
  const it = row.items;
  let i = pos;
  while (i > 0 && (POSTFIX.has(it[i - 1].k) || (it[i - 1].k === 'op' && it[i - 1].v === '!'))) i--;
  if (i === 0) return pos === i ? pos : 0;
  const a = it[i - 1];
  if (a.k === 'op') return i === pos ? pos : i;
  if (a.k === 'ch') {
    let j = i - 1;
    while (j > 0 && it[j - 1].k === 'ch') j--;
    const toks = tokenizeChars(it.slice(j, i));
    return j + toks[toks.length - 1].s;
  }
  // contenedor; un paréntesis precedido de un nombre es una llamada a función
  if (a.k === 'paren' && i >= 2 && isIdChar(it[i - 2])) {
    let j = i - 2;
    while (j > 0 && it[j - 1].k === 'ch') j--;
    const toks = tokenizeChars(it.slice(j, i - 1));
    const last = toks[toks.length - 1];
    if (last.type === 'id') return j + last.s;
  }
  return i - 1;
}

const ADD = new Set(['+', '−']);
const LOW = new Set([':=', '=', '≡', '<', '>', '≤', '≥', '≠', ',', '∧', '∨', '←', '..']);

// Inicio del término multiplicativo que termina en pos.
export function termStart(row, pos) {
  let i = pos;
  while (i > 0) {
    const a = row.items[i - 1];
    if (a.k === 'op' && (ADD.has(a.v) || LOW.has(a.v))) break;
    i--;
  }
  return i;
}

export function precedenceInside(row, s, e) {
  let p = 9;
  for (let i = s; i < e; i++) {
    const a = row.items[i];
    if (a.k !== 'op') continue;
    if (LOW.has(a.v)) p = Math.min(p, 1);
    else if (ADD.has(a.v)) p = Math.min(p, 2);
    else if (a.v === '·' || a.v === '×' || a.v === '/') p = Math.min(p, 3);
  }
  return p;
}
export const opPrecedence = v => LOW.has(v) ? 1 : ADD.has(v) ? 2 : (v === '·' || v === '×' || v === '/') ? 3 : 4;

// ---------- Serialización ----------
export function atomToJSON(a) {
  if (a.k === 'ch' && a.u) return ['c', a.v, 1];   // 1 = unidad (etiqueta de Mathcad)
  if (a.k === 'ch' || a.k === 'op') return [a.k === 'ch' ? 'c' : 'o', a.v];
  if (a.k === 'ctl') return { k: 'ctl', x: JSON.parse(JSON.stringify(a.x)) };
  const o = { k: a.k, s: {} };
  if (a.k === 'mat') { o.nr = a.nr; o.nc = a.nc; }
  if (a.k === 'prog') o.n = a.n;
  for (const n of a.order) o.s[n] = rowToJSON(a.rows[n]);
  return o;
}
export const rowToJSON = r => r.items.map(atomToJSON);

export function atomFromJSON(j) {
  if (Array.isArray(j)) { if (j[0] !== 'c') return op(j[1]); const c = ch(j[1]); if (j[2]) c.u = 1; return c; }
  if (j.k === 'ctl') return { k: 'ctl', parent: null, x: JSON.parse(JSON.stringify(j.x)) };
  const rows = {};
  for (const [n, items] of Object.entries(j.s)) rows[n] = rowFromJSON(items);
  if (j.k === 'mat') return matrix(j.nr, j.nc, Array.from({ length: j.nr * j.nc }, (_, i) => rows['c' + i]));
  if (j.k === 'prog') return program(Array.from({ length: j.n }, (_, i) => rows['l' + i]));
  const a = box(j.k);
  for (const n of SLOTS[j.k]) if (rows[n]) setSlot(a, n, rows[n]);
  return a;
}
export const rowFromJSON = items => newRow((items || []).map(atomFromJSON));

export const cloneAtoms = atoms => atoms.map(a => atomFromJSON(atomToJSON(a)));

// Texto plano -> átomos (para pegar): sintaxis lineal o de Calcpad, con fracciones, potencias,
// raíces, subíndices y matrices (ver linear.js). Si no se entiende, se pega carácter por carácter.
const TEXT_OPS = { '+': '+', '-': '−', '*': '·', '<': '<', '>': '>', ',': ',', '≤': '≤', '≥': '≥', '≠': '≠', '≡': '≡', '·': '·', '−': '−', '×': '×', '!': '!' };
export function atomsFromText(text) {
  try {
    return parseLinear(text.trim(), { origin: globalThis.sheet?.settings?.origin ?? 0 });
  } catch { /* texto que no es una expresión: se pega tal cual */ }
  const out = [];
  for (const c of text.replace(/\s+/g, '')) {
    if (TEXT_OPS[c]) out.push(op(TEXT_OPS[c]));
    else if (c === '/') out.push(op('/'));
    else if (c === '(' || c === ')') continue;
    else out.push(ch(c));
  }
  return out;
}
