// Texto lineal (sintaxis de Calcpad o escrito "a mano") -> átomos 2D de MathPad.
//   q*L^2/8 -> fracción (q·L²)/8     A_s, f'_c -> subíndice literal     sqrt(x), root(x; n), |x|
//   [1; 2 | 3; 4] -> matriz          if(c; a; b) / switch(...) -> programa     30cm -> 30 cm
//   $Sum{k^2 @ k = 1 : n}, $Integral{...}, $Root{f(x) = 0 @ x = a : b}
import { ch, op, box, matrix, program, newRow } from './model.js';

export class LinearError extends Error { }

// ---------- léxico ----------
const ID_START = /[\p{L}′″‴∞°∡%‰‱]/u;
const ID_CHAR = /[\p{L}\p{Nd}_′″‴'‚]/u;
const OPS2 = { ':=': ':=', '==': '≡', '<=': '≤', '>=': '≥', '!=': '≠', '<>': '≠', '..': '..', '&&': '∧' };
const OPS1 = {
  '+': '+', '-': '−', '−': '−', '–': '−', '*': '·', '·': '·', '∙': '·', '⋅': '·', '×': '×', '/': '/', '÷': '/', '∕': '/',
  '^': '^', '=': '=', '≡': '≡', '<': '<', '>': '>', '≤': '≤', '≥': '≥', '≠': '≠', '∧': '∧', '∨': '∨', '!': '!',
  '←': '←', '≔': ':=', '√': 'sqrt', '∛': 'cbrt'
};
const PUNCT = new Set(['(', ')', '[', ']', '{', '}', '|', ';', ',', '@', ':', '&', '?']);

const SUPS = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-' };
const SUBS = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' };

export function tokenize(text) {
  const out = [];
  // x² -> x^2, x₁ -> x_1
  const s = text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, m => '^' + (m.length > 1 ? '(' : '') + [...m].map(c => SUPS[c]).join('') + (m.length > 1 ? ')' : ''))
    .replace(/([\p{L}′])([₀-₉]+)/gu, (_, a, m) => a + '_' + [...m].map(c => SUBS[c]).join(''));
  let i = 0, sp = false;
  const push = t => { t.sp = sp; sp = false; out.push(t); };
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { sp = true; i++; continue; }
    const prev = out[out.length - 1];
    // comentario de Calcpad ('texto o "texto): el resto de la línea no es matemática
    if (c === "'" || c === '"') break;
    if (c === '.' && s[i + 1] !== '.' && !sp && prev && (prev.t === 'id' || (prev.t === 'p' && (prev.v === ')' || prev.v === ']')))) {
      push({ t: 'p', v: '.' }); i++; continue;
    }
    const num = /^(\d+(?:\.\d+)?|\.\d+)/.exec(s.slice(i));
    if (num) {
      i += num[0].length;
      const t = { t: 'num', v: num[0] };
      const e = /^[eE]([+-]?)(\d+)/.exec(s.slice(i));
      if (e && !ID_CHAR.test(s[i + e[0].length] || '')) { t.exp = (e[1] === '-' ? '-' : '') + String(+e[2]); i += e[0].length; }
      push(t);
      continue;
    }
    if (ID_START.test(c)) {
      let j = i + 1;
      while (j < s.length && ID_CHAR.test(s[j])) j++;
      push({ t: 'id', v: s.slice(i, j).replace(/'/g, '′') });
      i = j;
      continue;
    }
    if (c === '$') {
      const m = /^\$([A-Za-z]+)/.exec(s.slice(i));
      if (!m) throw new LinearError('«$» sin nombre');
      push({ t: '$', v: m[1] });
      i += m[0].length;
      continue;
    }
    const two = s.slice(i, i + 2);
    if (OPS2[two]) { push({ t: 'op', v: OPS2[two] }); i += 2; continue; }
    if (OPS1[c]) { push({ t: 'op', v: OPS1[c] }); i++; continue; }
    if (PUNCT.has(c)) { push({ t: 'p', v: c }); i++; continue; }
    push({ t: 'raw', v: c });
    i++;
  }
  return out;
}

// ---------- sintaxis ----------
// Nombres de Calcpad que en MathPad (como en Mathcad) se escriben distinto; translate.js los devuelve.
const FN_REV = { len: 'length', n_rows: 'rows', n_cols: 'cols', trace: 'tr', phase: 'arg', ceiling: 'ceil', re: 'Re', im: 'Im' };
const KNOWN_FN = new Set(('sin cos tan cot sec csc asin acos atan acot atan2 sinh cosh tanh coth asinh acosh atanh ln log log_2 exp ' +
  'sqrt cbrt root abs sign max min floor ceiling ceil round trunc mod gcd lcm if switch not and or xor re im phase random fact ' +
  'len length rows cols n_rows n_cols transp det inverse identity augment stack lsolve submatrix sum average mean norm sort ' +
  'rsort reverse range trace rank eigenvals eigenvecs lookup vlookup hlookup linterp interp take line spline').split(' '));
const CMP = new Set(['<', '>', '≤', '≥', '≠', '≡']);
// Unidades frecuentes: "28*MPa" (sin espacios, como lo escribe translate.js) se lee como 28 MPa.
const UNITS = new Set(('m cm mm km dm μm nm in ft yd mi s ms min h d g kg t mg lb N kN MN daN kgf tf tonf lbf kip kipf ' +
  'Pa kPa MPa GPa bar atm psi ksi psf ksf J kJ W kW Hz rad deg ° ′ ″ L mL % ‰ kNm Nm °C K').split(' '));

class Parser {
  constructor(toks, opts) {
    this.t = toks;
    this.i = 0;
    this.opts = opts;
    this.eq = [false];   // ¿un "=" aquí es comparación? (dentro de paréntesis sí; en $Sum{… @ k = 1} no)
  }
  peek(k = 0) { return this.t[this.i + k]; }
  next() { return this.t[this.i++]; }
  is(type, v) { const t = this.t[this.i]; return !!t && t.t === type && (v === undefined || t.v === v); }
  atEnd() { return this.i >= this.t.length; }
  fail(msg) {
    const t = this.peek();
    throw new LinearError(msg || (t ? `No se esperaba «${t.v}»` : 'La expresión está incompleta'));
  }
  expect(type, v) {
    if (!this.is(type, v)) this.fail(`Falta «${v ?? type}»`);
    return this.next();
  }
  nest(eqIsCmp, fn) {
    this.eq.push(eqIsCmp);
    try { return fn(); } finally { this.eq.pop(); }
  }

  // Línea completa: x = expr, x := expr =, expr =, f(x; y) = expr
  parseTop() {
    const lhs = this.parseSeq();
    if (this.is('op', ':=') || this.is('op', '=') || this.is('op', '←')) {
      const o = this.next().v;
      // "expr = |unidad": la barra no abre un valor absoluto si no hay otra que la cierre
      if (this.atEnd() || (this.is('p', '|') && !this.t.slice(this.i + 1).some(t => t.t === 'p' && t.v === '|'))) return { k: 'eval', e: lhs };
      const rhs = this.parseSeq();
      let show = false;
      if (this.is('op', '=')) { this.next(); show = true; }
      if (o === '←') return { k: 'def', o: '←', lhs, rhs, show };
      if (assignable(lhs)) return { k: 'def', o: ':=', lhs, rhs, show };
      const cmp = { k: 'bin', o: '≡', a: lhs, b: rhs };
      return show ? { k: 'eval', e: cmp } : cmp;
    }
    return lhs;
  }

  parseSeq() {
    const items = [this.parseExpr()];
    while (this.is('p', ',') || this.is('p', ';')) { this.next(); items.push(this.parseExpr()); }
    return items.length === 1 ? items[0] : { k: 'seq', items };
  }

  parseExpr() {
    let l = this.parseOr();
    if (this.is('op', '..')) { this.next(); l = { k: 'bin', o: '..', a: l, b: this.parseOr() }; }
    return l;
  }

  parseOr() {
    let l = this.parseAnd();
    while (this.is('op', '∨')) { this.next(); l = { k: 'bin', o: '∨', a: l, b: this.parseAnd() }; }
    return l;
  }

  parseAnd() {
    let l = this.parseCmp();
    while (this.is('op', '∧')) { this.next(); l = { k: 'bin', o: '∧', a: l, b: this.parseCmp() }; }
    return l;
  }

  parseCmp() {
    let l = this.parseAdd();
    for (;;) {
      const t = this.peek();
      if (t?.t !== 'op') break;
      let o = null;
      if (CMP.has(t.v)) o = t.v;
      else if (t.v === '=' && this.eq[this.eq.length - 1]) o = '≡';
      if (!o) break;
      this.next();
      l = { k: 'bin', o, a: l, b: this.parseAdd() };
    }
    return l;
  }

  parseAdd() {
    let l;
    if (this.is('op', '−')) { this.next(); l = { k: 'neg', e: this.parseTerm() }; }
    else { if (this.is('op', '+')) this.next(); l = this.parseTerm(); }
    while (this.is('op', '+') || this.is('op', '−')) {
      const o = this.next().v;
      l = { k: 'bin', o, a: l, b: this.parseTerm() };
    }
    return l;
  }

  // Término multiplicativo: la división toma todo lo que va a su izquierda (q·L²/8 -> (q·L²)/8).
  parseTerm() {
    let l = this.parseUnary();
    for (;;) {
      const t = this.peek();
      if (t?.t === 'op' && (t.v === '·' || t.v === '×')) {
        const tight = !t.sp && this.peek(1) && !this.peek(1).sp;
        this.next();
        const r = this.parseUnary();
        const plain = n => n.k === 'num' && !n.exp;
        if (tight && t.v === '·' && unitLike(r) && plain(l)) l = { k: 'jux', a: l, b: strip(r) };
        else if (tight && t.v === '·' && unitLike(r) && l.k === 'bin' && (l.o === '·' || l.o === '×') && plain(l.b)) l = { ...l, b: { k: 'jux', a: l.b, b: strip(r) } };
        else l = { k: 'bin', o: t.v, a: l, b: r };
        continue;
      }
      if (t?.t === 'op' && t.v === '/') {
        this.next();
        const d = this.parseUnary();
        // 5 kN/m -> 5·(kN/m): la unidad entera queda junto al número
        const q = l.k === 'jux' ? l : l.k === 'bin' && (l.o === '·' || l.o === '×') && l.b.k === 'jux' ? l.b : null;
        if (q && unitLike(q.b) && unitLike(d)) {
          const nq = { k: 'jux', a: q.a, b: { k: 'frac', n: q.b, d: strip(d) } };
          l = q === l ? nq : { ...l, b: nq };
        } else l = { k: 'frac', n: l, d };
        continue;
      }
      if (startsPrimary(t)) { l = implicitMul(l, this.parsePow()); continue; }
      break;
    }
    return l;
  }

  parseUnary() {
    if (this.is('op', '−')) { this.next(); return { k: 'neg', e: this.parseUnary() }; }
    if (this.is('op', '+')) { this.next(); return this.parseUnary(); }
    return this.parsePow();
  }

  parsePow() {
    const b = this.parsePostfix();
    if (this.is('op', '^')) { this.next(); return { k: 'pow', b, e: this.parseUnary() }; }
    return b;
  }

  parsePostfix() {
    let n = this.parsePrimary();
    for (;;) {
      if (this.is('op', '!')) { this.next(); n = { k: 'fact', e: n }; continue; }
      if (this.is('p', '.')) {
        this.next();
        let idx;
        if (this.is('p', '(')) { this.next(); idx = this.parseArgs(')'); }
        else if (this.is('id') || this.is('num')) idx = [this.parsePrimary(true)];
        else this.fail();
        n = { k: 'idx', b: n, i: idx.map(e => this.originIndex(e)) };
        continue;
      }
      break;
    }
    return n;
  }

  // Calcpad cuenta desde 1; MathPad usa ORIGIN (0 por defecto, como Mathcad).
  originIndex(e) {
    if ((this.opts.origin ?? 0) !== 0) return e;
    if (e.k === 'num' && !e.exp && /^\d+$/.test(e.v)) return { k: 'num', v: String(+e.v - 1) };
    if (e.k === 'bin' && e.o === '+' && e.b.k === 'num' && e.b.v === '1') return e.a;
    return { k: 'bin', o: '−', a: e, b: { k: 'num', v: '1' } };
  }

  parseArgs(close) {
    return this.nest(true, () => {
      const args = [];
      if (this.is('p', close)) { this.next(); return args; }
      for (;;) {
        args.push(this.parseExpr());
        if (this.is('p', ';') || this.is('p', ',')) { this.next(); continue; }
        this.expect('p', close);
        return args;
      }
    });
  }

  parsePrimary(simple = false) {
    const t = this.peek();
    if (!t) this.fail();
    if (t.t === 'num') {
      this.next();
      const n = { k: 'num', v: t.v, exp: t.exp };
      // número con unidades pegadas: 30cm, 210kgf/cm^2, 2.5tf/m
      if (!simple && !t.exp && this.is('id') && !this.peek().sp && !this.isCallAhead(0)) return { k: 'jux', a: n, b: this.parseUnitChain() };
      return n;
    }
    if (t.t === 'id') {
      this.next();
      const name = idNode(t.v);
      if (!simple && this.is('p', '(') && (!this.peek().sp || KNOWN_FN.has(t.v))) {
        this.next();
        return callNode(name, this.parseArgs(')'));
      }
      return name;
    }
    if (t.t === 'op' && (t.v === 'sqrt' || t.v === 'cbrt')) {
      this.next();
      const e = this.parsePow();
      return t.v === 'sqrt' ? { k: 'sqrt', e } : { k: 'root', n: { k: 'num', v: '3' }, e };
    }
    if (t.t === 'p') {
      if (t.v === '(') {
        this.next();
        const args = this.parseArgs(')');
        if (!args.length) this.fail('Paréntesis vacíos');
        return { k: 'paren', e: args.length === 1 ? args[0] : { k: 'seq', items: args } };
      }
      if (t.v === '[') { this.next(); return this.parseMatrix(); }
      if (t.v === '|') {
        this.next();
        const e = this.nest(true, () => this.parseExpr());
        this.expect('p', '|');
        return { k: 'abs', e };
      }
      if (t.v === '?') {
        // casilla de entrada de Calcpad: ? {valor}
        this.next();
        if (!this.is('p', '{')) return { k: 'empty' };
        this.next();
        const e = this.nest(true, () => this.parseExpr());
        this.expect('p', '}');
        return e;
      }
    }
    if (t.t === '$') { this.next(); return this.parseDollar(t.v); }
    if (t.t === 'raw') { this.next(); return { k: 'raw', v: t.v }; }
    this.fail();
  }

  isCallAhead(k) {
    const a = this.peek(k), b = this.peek(k + 1);
    return a?.t === 'id' && b?.t === 'p' && b.v === '(' && (!b.sp || KNOWN_FN.has(a.v));
  }

  // Unidad pegada a un número: kgf/cm^2, kN·m, tf/m (sin espacios).
  parseUnitChain() {
    let u = this.unitFactor();
    for (;;) {
      const o = this.peek(), nx = this.peek(1);
      if (!(o?.t === 'op' && (o.v === '/' || o.v === '·') && !o.sp && nx?.t === 'id' && !nx.sp && !this.isCallAhead(1))) break;
      this.next();
      const f = this.unitFactor();
      u = o.v === '/' ? { k: 'frac', n: u, d: f } : { k: 'bin', o: '·', a: u, b: f };
    }
    return u;
  }

  unitFactor() {
    const n = idNode(this.next().v);
    if (this.is('op', '^') && !this.peek().sp) { this.next(); return { k: 'pow', b: n, e: this.parseUnary() }; }
    return n;
  }

  // Calcpad: [1; 2; 3] = vector (columna); [1; 2 | 3; 4] = matriz por filas.
  parseMatrix() {
    return this.nest(true, () => {
      const rows = [[]];
      if (this.is('p', ']')) { this.next(); return { k: 'mat', nr: 1, nc: 1, cells: [null] }; }
      for (;;) {
        rows[rows.length - 1].push(this.parseExpr());
        if (this.is('p', ';') || this.is('p', ',')) { this.next(); continue; }
        if (this.is('p', '|')) { this.next(); rows.push([]); continue; }
        this.expect('p', ']');
        break;
      }
      const full = rows.filter(r => r.length);
      if (full.length === 1) return { k: 'mat', nr: full[0].length, nc: 1, cells: full[0] };
      const nc = Math.max(...full.map(r => r.length));
      const cells = [];
      for (const r of full) for (let c = 0; c < nc; c++) cells.push(r[c] || null);
      return { k: 'mat', nr: full.length, nc, cells };
    });
  }

  // $Sum{…}, $Product{…}, $Integral{…}, $Root{…}, $Slope{…}, $Block{…}
  parseDollar(name) {
    const n = name.toLowerCase();
    this.expect('p', '{');
    if (n === 'block' || n === 'inline') {
      const stmts = this.nest(false, () => {
        const list = [];
        for (;;) {
          if (this.is('p', '}')) { this.next(); return list; }
          list.push(this.parseStatement());
          if (this.is('p', ';')) { this.next(); continue; }
          this.expect('p', '}');
          return list;
        }
      });
      return blockNode(stmts);
    }
    const SUP = { sum: 1, product: 1, integral: 1, area: 1, root: 1, slope: 1 };
    if (!SUP[n]) throw new LinearError(`$${name} no tiene equivalente en MathPad`);
    return this.nest(false, () => {
      const body = this.parseExpr();
      let rhs = null;
      if (this.is('op', '=')) { this.next(); rhs = this.parseExpr(); }
      this.expect('p', '@');
      const vt = this.expect('id');
      const v = idNode(vt.v);
      this.expect('op', '=');
      const a = this.parseExpr();
      let b = null;
      if (this.is('p', ':')) { this.next(); b = this.parseExpr(); }
      this.expect('p', '}');
      if ((n === 'sum' || n === 'product' || n === 'integral' || n === 'area') && !b) this.fail(`Falta el límite superior en $${name}`);
      if (n === 'sum') return { k: 'sum', v, f: a, t: b, a: body };
      if (n === 'product') return { k: 'prod', v, f: a, t: b, a: body };
      if (n === 'integral' || n === 'area') return { k: 'int', v, f: a, t: b, a: body };
      if (n === 'root') {
        const f = rhs && !(rhs.k === 'num' && +rhs.v === 0) ? { k: 'bin', o: '−', a: body, b: rhs } : body;
        const args = b ? [f, v, a, b] : [f, v];
        return { k: 'call', name: idNode('root'), args };
      }
      // $Slope{f @ x = a}: MathPad deriva en la variable; solo se puede si el punto es la misma variable
      if (a.k === 'id' && a.main === v.main && a.sub === v.sub) return { k: 'der', v, a: body };
      throw new LinearError('$Slope en un punto fijo no tiene equivalente directo');
    });
  }

  parseStatement() {
    const lhs = this.parseExpr();
    if (this.is('op', '=') || this.is('op', ':=') || this.is('op', '←')) {
      this.next();
      return { k: 'bin', o: '←', a: lhs, b: this.parseExpr() };
    }
    return lhs;
  }
}

function idNode(v) {
  const k = v.indexOf('_');
  if (k > 0 && k < v.length - 1) return { k: 'id', main: v.slice(0, k), sub: v.slice(k + 1) };
  return { k: 'id', main: v.replace(/_+$/, '') };
}

const idName = n => n.main + (n.sub ? '_' + n.sub : '');

function assignable(n) {
  if (n.k === 'id' || n.k === 'idx') return true;
  if (n.k === 'call') return n.args.every(a => a.k === 'id');
  // [x; y] := find(x, y)  (bloque de solución de Mathcad)
  if (n.k === 'mat') return n.cells.every(c => c && c.k === 'id');
  return false;
}

function startsPrimary(t) {
  if (!t) return false;
  if (t.t === 'num' || t.t === 'id' || t.t === '$') return true;
  if (t.t === 'p') return t.v === '(' || t.v === '[';
  return t.t === 'op' && (t.v === 'sqrt' || t.v === 'cbrt');
}

// Multiplicación sin operador: un número seguido de su unidad se pega (5 kN); lo demás lleva "·".
function implicitMul(a, b) {
  const isNum = a.k === 'num' && !a.exp;
  const unitish = b.k === 'id' || (b.k === 'pow' && b.b.k === 'id');
  if (isNum && unitish) return { k: 'jux', a, b };
  return { k: 'bin', o: '·', a, b };
}

function unitLike(n) {
  n = strip(n);
  if (n.k === 'id') return !n.sub && UNITS.has(n.main);
  if (n.k === 'pow') { const e = strip(n.e); return unitLike(n.b) && (e.k === 'num' || (e.k === 'neg' && e.e.k === 'num')); }
  if (n.k === 'frac') return unitLike(n.n) && unitLike(n.d);
  if (n.k === 'bin' && n.o === '·') return unitLike(n.a) && unitLike(n.b);
  return false;
}

function callNode(name, args) {
  const base = name.sub ? null : name.main;
  if (base === 'sqrt' && args.length === 1) return { k: 'sqrt', e: args[0] };
  if (base === 'cbrt' && args.length === 1) return { k: 'root', n: { k: 'num', v: '3' }, e: args[0] };
  if (base === 'root' && args.length === 2 && !(args[1].k === 'id' && args[0].k !== 'num' && looksLikeEquation(args[0], args[1]))) {
    return { k: 'root', n: args[1], e: args[0] };
  }
  if (base === 'abs' && args.length === 1) return { k: 'abs', e: args[0] };
  if (base === 'if' && args.length === 3) return progFromCases([[args[0], args[1]]], args[2]);
  if (base === 'switch' && args.length >= 2) {
    const cases = [];
    let i = 0;
    for (; i + 1 < args.length; i += 2) cases.push([args[i], args[i + 1]]);
    return progFromCases(cases, i < args.length ? args[i] : null);
  }
  if (base === 'transp' && args.length === 1) return { k: 'pow', b: args[0], e: { k: 'id', main: 'T' } };
  if (base === 'inverse' && args.length === 1) return { k: 'pow', b: args[0], e: { k: 'neg', e: { k: 'num', v: '1' } } };
  if (base && FN_REV[base]) name = { k: 'id', main: FN_REV[base] };
  return { k: 'call', name, args };
}

// root(f(x); x) de Mathcad (raíz de una ecuación) contra root(x; n) de Calcpad (raíz n-ésima).
function looksLikeEquation(f, x) {
  let found = false;
  const walk = n => {
    if (!n || typeof n !== 'object') return;
    if (n.k === 'id' && n.main === x.main && n.sub === x.sub) found = true;
    for (const v of Object.values(n)) if (v && typeof v === 'object') Array.isArray(v) ? v.forEach(walk) : walk(v);
  };
  walk(f);
  return found;
}

function progFromCases(cases, fallback) {
  const lines = cases.map(([c, v]) => ({ t: 'if', c, v }));
  if (fallback?.k === 'prog' && fallback.lines.every(l => l.t !== 'stmt')) lines.push(...fallback.lines);
  else if (fallback) lines.push({ t: 'else', v: fallback });
  return { k: 'prog', lines };
}

function blockNode(stmts) {
  const lines = [];
  stmts.forEach((s, i) => {
    if (i === stmts.length - 1 && s.k === 'prog') lines.push(...s.lines);
    else lines.push({ t: 'stmt', e: s });
  });
  return { k: 'prog', lines: lines.length ? lines : [{ t: 'stmt', e: { k: 'empty' } }] };
}

// ---------- AST -> átomos ----------
const PREC = { ':=': 0, '←': 0, '≡': 4, '..': 1, '∨': 2, '∧': 3, '<': 4, '>': 4, '≤': 4, '≥': 4, '≠': 4, '+': 5, '−': 5, '·': 6, '×': 6 };
function prec(n) {
  switch (n.k) {
    case 'bin': return PREC[n.o] ?? 6;
    case 'neg': return 5;
    case 'jux': return 6;
    case 'num': return n.exp ? 6 : 10;
    case 'pow': case 'fact': return 8;
    case 'frac': return 7;
    case 'seq': return -1;
    default: return 10;
  }
}

const chars = s => [...s].map(c => ch(c));
const strip = n => { while (n?.k === 'paren' && n.e.k !== 'seq') n = n.e; return n; };

function joinComma(list) {
  const out = [];
  list.forEach((a, i) => { if (i) out.push(op(',')); out.push(...a); });
  return out;
}

function wrap(n, p, right, assoc) {
  const c = prec(n);
  const need = c < p || (right && ((n.k === 'neg' && p >= 5) || (c === p && !assoc)));
  return need ? [box('paren', { a: emit(n) })] : emit(n);
}

const BIG = new Set(['sum', 'prod', 'int', 'der', 'prog', 'paren']);
function wrapBase(n) {
  const s = strip(n);
  return prec(s) >= 10 && !BIG.has(s.k) ? emit(s) : [box('paren', { a: emit(s) })];
}

function numAtoms(n) {
  const a = chars(n.v);
  if (!n.exp) return a;
  const neg = n.exp.startsWith('-');
  const e = chars(neg ? n.exp.slice(1) : n.exp);
  return [...a, op('·'), ...chars('10'), box('sup', { e: neg ? [op('−'), ...e] : e })];
}

function idAtoms(n) {
  const out = chars(n.main);
  if (n.sub) out.push(box('sub', { s: [...n.sub].map(c => c === '‚' ? op(',') : ch(c)) }));
  return out;
}

export function emit(n) {
  switch (n.k) {
    case 'num': return numAtoms(n);
    case 'id': return idAtoms(n);
    case 'raw': return [ch(n.v)];
    case 'empty': return [];
    case 'call': return [...idAtoms(n.name), box('paren', { a: joinComma(n.args.map(a => emit(strip(a)))) })];
    case 'paren': {
      const inner = n.e.k === 'paren' ? strip(n.e) : n.e;
      if (inner.k !== 'seq' && (prec(inner) >= 10 || inner.k === 'frac')) return emit(inner);
      return [box('paren', { a: emit(inner) })];
    }
    case 'seq': return joinComma(n.items.map(emit));
    case 'bin': {
      const p = PREC[n.o] ?? 6;
      const assoc = n.o === '+' || n.o === '·' || n.o === '×' || n.o === '∧' || n.o === '∨';
      return [...wrap(n.a, p, false, assoc), op(n.o), ...wrap(n.b, p, true, assoc)];
    }
    case 'neg': return [op('−'), ...wrap(n.e, 6, false, false)];
    case 'frac': return [box('frac', { n: emit(strip(n.n)), d: emit(strip(n.d)) })];
    case 'pow': return [...wrapBase(n.b), box('sup', { e: emit(strip(n.e)) })];
    case 'jux': return [...emit(n.a), ...emit(n.b)];
    case 'fact': return [...wrapBase(n.e), op('!')];
    case 'sqrt': return [box('sqrt', { a: emit(strip(n.e)) })];
    case 'root': return [box('root', { n: emit(strip(n.n)), a: emit(strip(n.e)) })];
    case 'abs': return [box('abs', { a: emit(strip(n.e)) })];
    case 'idx': return [...wrapBase(n.b), box('idx', { i: joinComma(n.i.map(e => emit(strip(e)))) })];
    case 'mat': return [matrix(n.nr, n.nc, n.cells.map(c => newRow(c ? emit(strip(c)) : [])))];
    case 'prog': return [program(n.lines.map(l => newRow(lineAtoms(l))))];
    case 'sum': case 'prod':
      return [box(n.k, { v: emit(n.v), f: emit(strip(n.f)), t: emit(strip(n.t)), a: emit(strip(n.a)) })];
    case 'int': return [box('int', { f: emit(strip(n.f)), t: emit(strip(n.t)), a: emit(strip(n.a)), v: emit(n.v) })];
    case 'der': return [box('der', { v: emit(n.v), a: emit(strip(n.a)) })];
  }
  throw new LinearError('Elemento desconocido: ' + n.k);
}

function lineAtoms(l) {
  if (l.t === 'if') return [...emit(strip(l.v)), op('if'), ...emit(strip(l.c))];
  if (l.t === 'else') return [...emit(strip(l.v)), op('otherwise')];
  return emit(l.e);
}

function emitTop(n) {
  if (n.k === 'def') return [...emit(n.lhs), op(n.o), ...emit(strip(n.rhs)), ...(n.show ? [op('=')] : [])];
  if (n.k === 'eval') return [...emit(n.e), op('=')];
  return emit(n);
}

// ---------- API ----------
// Texto -> átomos (objetos de model.js). opts.origin: ORIGIN de la hoja (los índices de Calcpad empiezan en 1).
export function parseLinear(text, opts = {}) {
  const p = new Parser(tokenize(text), opts);
  if (p.atEnd()) return [];
  let n = p.parseTop();
  // "expr|unidad": la unidad del resultado no es parte de la expresión; se muestra el resultado
  if (p.is('p', '|')) {
    p.next();
    if (!p.atEnd()) p.parseSeq();
    if (n.k === 'def') n = { ...n, show: n.lhs.k !== 'call' };
    else if (n.k !== 'eval') n = { k: 'eval', e: n };
  }
  if (!p.atEnd()) p.fail();
  return emitTop(n);
}

// Una región: "x = expr" (definición), "expr" (evaluación), "expr|unidad".
// opts.show: las definiciones también muestran su resultado (como Calcpad).
// Devuelve { root, unit, kind: 'def' | 'fn' | 'eval' | 'expr' } con arreglos de átomos.
export function parseRegion(text, opts = {}) {
  const p = new Parser(tokenize(text), opts);
  if (p.atEnd()) throw new LinearError('Región vacía');
  const n = p.parseTop();
  let unit = [];
  if (p.is('p', '|')) { p.next(); unit = p.atEnd() ? [] : emit(p.parseSeq()); }
  if (!p.atEnd()) p.fail();
  if (n.k === 'def') {
    const isFn = n.lhs.k === 'call';
    const show = !isFn && (n.show || unit.length > 0 || !!opts.show);
    return { root: emitTop({ ...n, show }), unit: show ? unit : [], kind: isFn ? 'fn' : 'def', name: isFn ? idName(n.lhs.name) : n.lhs.k === 'id' ? idName(n.lhs) : null };
  }
  if (n.k === 'eval') return { root: emitTop(n), unit, kind: 'eval' };
  if (opts.evaluate === false) return { root: emit(n), unit: [], kind: 'expr' };
  return { root: [...emit(n), op('=')], unit, kind: 'eval' };
}
