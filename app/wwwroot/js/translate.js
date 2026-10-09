// Traduce las filas visuales a la sintaxis de Calcpad (el motor).
import { tokenizeChars, isIdChar } from './model.js';
import { compileProgram, isSimpleProgram } from './programs.js';
import { controlValue } from './controls.js';

// Nombres de Mathcad que en Calcpad se llaman distinto.
const FN_MAP = {
  length: 'len', rows: 'n_rows', cols: 'n_cols', tr: 'trace',
  identity: 'identity', Re: 're', Im: 'im', arg: 'phase', ceil: 'ceiling',
  augment: 'augment', stack: 'stack', lsolve: 'lsolve', submatrix: 'submatrix'
};

const OPS = {
  '+': '+', '−': '-', '·': '*', '×': '*', '/': '/', ':=': '=', '≡': '≡', '<': '<', '>': '>',
  '≤': '≤', '≥': '≥', '≠': '≠', ',': ';', '∧': '∧', '∨': '∨', '←': '=', '!': '!'
};

// Cadenas de texto ("Ok", "No cumple"): Calcpad no tiene cadenas, así que cada texto distinto
// se representa con un número marcado que nunca sale de un cálculo normal, y se muestra de vuelta.
// Enteros negativos enormes (exactos en doble precisión) para que la comparación sea exacta.
const STR_BASE = -8765432109870000;
const strToNum = new Map(), numToStr = new Map();
export function stringValue(text) {
  if (!strToNum.has(text)) {
    const v = STR_BASE - 7 * strToNum.size;
    strToNum.set(text, v);
    numToStr.set(v, text);
  }
  return strToNum.get(text);
}
export const stringOf = x => numToStr.get(x);
const numLiteral = v => `(${v})`;

// Nombre de variable: letras + subíndice literal (A_s). Calcpad no acepta comas ni puntos.
export function subText(row) {
  // el motor solo acepta letras, dígitos, _ y ′ en los nombres: "s,min" y "s.min" -> s_min
  return row.items.map(a => a.k === 'ch' ? a.v : a.k === 'op' ? (a.v === ',' ? '_' : '') : '').join('')
    .replace(/\./g, '_').replace(/#/g, 'º');
}

export function tr(items, ctx) {
  const out = [];               // {o: true|false, s}
  // nombres que se sustituyen (variables de rango al iterar, el vector que se está armando)
  const resolve = l => (l.kind === 'id' && ctx.rename?.get(l.s)) || l.s;
  const lastOperand = () => out.length && out[out.length - 1].o ? out[out.length - 1] : null;
  let i = 0;
  while (i < items.length) {
    const a = items[i];
    if (a.k === 'ch') {
      let j = i;
      while (j < items.length && items[j].k === 'ch') j++;
      for (const t of tokenizeChars(items.slice(i, j))) {
        let s = items.slice(i + t.s, i + t.e).map(x => x.v).join('');
        if (t.type === 'sym') s = s === '∞' ? 'inf' : s;
        if (t.type === 'id') {
          s = s.replace(/#/g, 'º').replace(/\./g, '_');
          // unidad de Mathcad con el mismo nombre que una variable (m, s…): literal "1m"
          const toks = items.slice(i + t.s, i + t.e);
          // el gramo de Mathcad (gm): en MathPad g es la gravedad
          if (toks.every(x => x.u) && s === 'gm') { pushOperand(out, '1g', 'x'); continue; }
          if (toks.every(x => x.u) && ctx.defined?.has(s)) { pushOperand(out, '1' + s, 'x'); continue; }
        }
        pushOperand(out, s, t.type === 'id' ? 'id' : 'num');
      }
      i = j;
      continue;
    }
    if (a.k === 'op') {
      if (a.v === '!') { const l = lastOperand(); if (l) l.s += '!'; }
      else if (a.v === '..') out.push({ o: false, s: '..' });
      else out.push({ o: false, s: OPS[a.v] ?? a.v });
      i++;
      continue;
    }
    const prevIsName = i > 0 && (isIdChar(items[i - 1]) || items[i - 1].k === 'sub') && lastOperand()?.kind === 'id';
    switch (a.k) {
      case 'sub': {
        const l = lastOperand();
        const t = subText(a.rows.s);
        if (l && l.kind === 'id' && t) l.s += '_' + t;
        break;
      }
      case 'sup': {
        const l = lastOperand();
        const e = tr(a.rows.e.items, ctx);
        if (!l) { pushOperand(out, `(${e})`, 'x'); break; }
        if (l.kind === 'id' && ctx.rename?.has(l.s)) { l.s = `(${resolve(l)})`; l.kind = 'x'; }
        const kind = ctx.kinds?.get(l.s);
        const ei = a.rows.e.items;
        // transpuesta de Mathcad (T recta, operador propio): siempre transp()
        if (ei.length === 1 && ei[0].k === 'op' && ei[0].v === 'T') { l.s = `transp(${l.s})`; l.kind = 'x'; break; }
        if (ei.length >= 2 && ei[0].k === 'op' && ei[0].v === '<' && ei[ei.length - 1].k === 'op' && ei[ei.length - 1].v === '>') {
          const j = tr(ei.slice(1, -1), ctx);
          l.s = `col(${l.s}; ${j}${ctx.origin === 0 ? ' + 1' : ''})`;
          l.kind = 'x';
          break;
        }
        if (e === 'T' && (kind === 'matrix' || kind === 'vector' || !ctx.defined?.has('T'))) { l.s = `transp(${l.s})`; l.kind = 'x'; }
        else if ((e === '-1' || e === '(-1)') && (kind === 'matrix' || l.mat)) { l.s = `inverse(${l.s})`; l.kind = 'x'; }
        else { l.s = `${l.s}^${simple(e) ? e : `(${e})`}`; l.kind = 'x'; }
        break;
      }
      case 'idx': {
        const l = lastOperand();
        const parts = splitTop(a.rows.i.items).map(p => tr(p, ctx));
        const off = ctx.origin === 0 ? ' + 1' : '';
        const idx = parts.map(p => off ? `${p}${off}` : p).join('; ');
        if (l) { l.s = `${resolve(l)}.(${idx})`; l.kind = 'x'; }
        break;
      }
      case 'paren': {
        const inner = a.rows.a.items;
        if (prevIsName) {
          const l = lastOperand();
          l.s = callExpr(l.s, splitTop(inner), ctx);
          l.kind = 'x';
        } else pushOperand(out, `(${tr(inner, ctx)})`, 'x');
        break;
      }
      case 'frac':
        pushOperand(out, `(${tr(a.rows.n.items, ctx)})/(${tr(a.rows.d.items, ctx)})`, 'x');
        break;
      case 'sqrt': pushOperand(out, `sqrt(${tr(a.rows.a.items, ctx)})`, 'x'); break;
      case 'root': pushOperand(out, `root(${tr(a.rows.a.items, ctx)}; ${tr(a.rows.n.items, ctx)})`, 'x'); break;
      case 'abs': {
        const s = tr(a.rows.a.items, ctx);
        const kind = ctx.kinds?.get(s);
        pushOperand(out, kind === 'matrix' ? `det(${s})` : kind === 'vector' ? `norm(${s})` : `abs(${s})`, 'x');
        break;
      }
      case 'sum': case 'prod': {
        const v = tr(a.rows.v.items, ctx), f = tr(a.rows.f.items, ctx), t = tr(a.rows.t.items, ctx);
        pushOperand(out, `$${a.k === 'sum' ? 'Sum' : 'Product'}{${tr(a.rows.a.items, ctx)} @ ${v} = ${f} : ${t}}`, 'x');
        break;
      }
      case 'int': {
        const v = tr(a.rows.v.items, ctx);
        pushOperand(out, `$Integral{${tr(a.rows.a.items, ctx)} @ ${v} = ${tr(a.rows.f.items, ctx)} : ${tr(a.rows.t.items, ctx)}}`, 'x');
        break;
      }
      case 'der': {
        const v = tr(a.rows.v.items, ctx);
        pushOperand(out, `$Slope{${tr(a.rows.a.items, ctx)} @ ${v} = ${v}}`, 'x');
        break;
      }
      case 'mat': {
        // Mathcad trata una matriz 1×1 como un número
        if (a.nr === 1 && a.nc === 1) { pushOperand(out, `(${tr(a.rows.c0.items, ctx)})`, 'x'); break; }
        const rows = [];
        for (let r = 0; r < a.nr; r++) {
          const cells = [];
          for (let c = 0; c < a.nc; c++) cells.push(tr(a.rows['c' + (r * a.nc + c)].items, ctx));
          rows.push(cells.join('; '));
        }
        const s = a.nc === 1 ? `[${rows.join('; ')}]` : `[${rows.join(' | ')}]`;
        pushOperand(out, s, 'x').mat = a.nc > 1;
        break;
      }
      case 'prog':
        pushOperand(out, progExpr(a, ctx), 'x');
        break;
      case 'vec':
        pushOperand(out, `(${tr(a.rows.a.items, { ...ctx, vectorize: true })})`, 'x');
        break;
      case 'ctl':
        pushOperand(out, controlValue(a, tr, ctx), 'x');
        break;
      case 'str':
        pushOperand(out, numLiteral(stringValue(a.rows.s.items.map(x => x.v || '').join(''))), 'x');
        break;
      case 'for': case 'while':
        pushOperand(out, compileProgram([[a]], ctx), 'x');
        break;
    }
    i++;
  }
  // Mathcad: vector·vector es el producto escalar (salvo dentro de "vectorizar").
  if (!ctx.vectorize) for (let k = 1; k + 1 < out.length; k++) {
    const a = out[k - 1], o = out[k], b = out[k + 1];
    if (a.o && b.o && !o.o && o.s === '*' && ctx.kinds?.get(a.s) === 'vector' && ctx.kinds?.get(b.s) === 'vector') {
      out.splice(k - 1, 3, { o: true, s: `dot(${a.s}; ${b.s})`, kind: 'x' });
      k--;
    }
  }
  // Une: operandos seguidos = multiplicación implícita (5 m -> 5*m).
  const join = list => {
    let s = '';
    for (let k = 0; k < list.length; k++) {
      const t = list[k];
      if (k > 0 && t.o && list[k - 1].o) s += '*';
      s += t.o ? resolve(t) : (t.s === '..' ? '..' : ` ${t.s} `.replace(/^ - $/, '-'));
    }
    return s.replace(/\s+/g, ' ').trim().replace(/(^|[(;=*/^,]) ?- /g, '$1-');
  };
  // Mathcad: a < b ≤ c  significa  (a < b) ∧ (b ≤ c)
  const CMP = new Set(['<', '>', '≤', '≥']);
  const cmp = out.map((t, i) => (!t.o && CMP.has(t.s) ? i : -1)).filter(i => i >= 0);
  if (cmp.length >= 2 && !out.some(t => !t.o && [';', '=', '∧', '∨', '≡', '≠'].includes(t.s))) {
    const segs = [];
    let st = 0;
    for (const i of cmp) { segs.push(join(out.slice(st, i))); st = i + 1; }
    segs.push(join(out.slice(st)));
    return cmp.map((i, k) => `(${segs[k]} ${out[i].s} ${segs[k + 1]})`).join(' ∧ ');
  }
  return join(out);
}

function pushOperand(out, s, kind) {
  const t = { o: true, s, kind };
  out.push(t);
  return t;
}

const simple = e => /^-?[\w.′]+$/u.test(e);

// Separa por comas de nivel superior (argumentos de función).
export function splitTop(items) {
  const parts = [[]];
  for (const a of items) {
    if (a.k === 'op' && a.v === ',') parts.push([]);
    else parts[parts.length - 1].push(a);
  }
  return parts;
}

let odeSeq = 0, idxSeq = 0;
const strArg = atoms => atoms.length === 1 && atoms[0].k === 'str' ? atoms[0].rows.s.items.map(x => x.v || '').join('') : null;
function callExpr(name, args, ctx) {
  const low = name.toLowerCase();
  // archivos: READEXCEL("datos.xlsx", "Hoja1!A1:C10"), READCSV("f.csv"), WRITEEXCEL("f.xlsx", M)…
  if (/^(readexcel|readcsv|readprn|readfile|writeexcel|writecsv|writeprn)$/.test(low) && ctx.odes) {
    const path = strArg(args[0] || []);
    if (path === null) throw new Error('El nombre del archivo va entre comillas: ' + name + '("archivo.xlsx")');
    const id = 'qFile' + (++odeSeq);
    const op = low === 'readfile' ? 'readcsv' : low;
    if (op.startsWith('read')) {
      ctx.odes.push({ id, type: 'file', file: { op, path, range: args[1] ? strArg(args[1]) : null } });
      return id;
    }
    ctx.odes.push({ id, type: 'file', file: { op, path, expr: tr(args[1] || [], ctx) } });
    return '1';
  }
  if ((low === 'rkfixed' || low === 'rkadapt') && args.length === 5 && ctx.odes) {
    const [y0, x1, x2, n, fn] = args.map(p => tr(p, ctx));
    const id = 'qOde' + (++odeSeq);
    ctx.odes.push({ id, type: 'ode', ode: { y0, x1, x2, n, fn, method: low } });
    return id;
  }
  if (name === 'root' && args.length === 4) {
    const [f, x, lo, hi] = args.map(p => tr(p, ctx));
    return `$Root{${f} = 0 @ ${x} = ${lo} : ${hi}}`;
  }
  if (name === 'root' && args.length === 2) {
    const [f, x] = args.map(p => tr(p, ctx));
    return `$Root{${f} = 0 @ ${x} = ${x} - 1000 : ${x} + 1000}`;
  }
  // Mathcad devuelve los autovectores por columnas (Calcpad, por filas); genvals/genvecs: K·v = λ·M·v
  const A = () => args.map(p => tr(p, ctx));
  if (low === 'eigenvecs') return `transp(eigenvecs(${A().join('; ')}))`;
  if (low === 'genvals' && args.length === 2) { const [k, m] = A(); return `eigenvals(inverse(${m})*${k})`; }
  if (low === 'genvecs' && args.length === 2) { const [k, m] = A(); return `transp(eigenvecs(inverse(${m})*${k}))`; }
  const n = FN_MAP[name] ?? name;
  return `${n}(${args.map(p => tr(p, ctx)).join('; ')})`;
}

// Programa de Mathcad -> bloque de Calcpad. Líneas: "x ← expr", "valor if cond", "valor otherwise".
function progExpr(a, ctx) {
  const lines = a.order.map(n => a.rows[n].items).filter(l => l.length);
  if (!isSimpleProgram(lines)) return compileProgram(lines, ctx);
  const stmts = [];
  const cases = [];
  let fallback = null;
  for (const items of lines) {
    const kw = findKeyword(items);
    if (kw?.word === 'if') {
      cases.push([tr(items.slice(kw.end), ctx), tr(items.slice(0, kw.start), ctx)]);
    } else if (kw?.word === 'otherwise') {
      fallback = tr(items.slice(0, kw.start), ctx);
    } else if (kw?.word === 'return') {
      stmts.push(tr(items.slice(kw.end), ctx));
    } else stmts.push(tr(items, ctx));
  }
  if (cases.length) {
    const sw = `switch(${cases.map(([c, v]) => `${c}; ${v}`).join('; ')}${fallback !== null ? `; ${fallback}` : ''})`;
    stmts.push(sw);
  } else if (fallback !== null) stmts.push(fallback);
  return stmts.length === 1 ? `(${stmts[0]})` : `$block{${stmts.join('; ')}}`;
}

// Palabras clave de programa (son operadores en negrita).
export const KEYWORDS = new Set(['if', 'elseif', 'otherwise', 'return', 'break', 'continue',
  'simplify', 'expand', 'factor', 'solve', 'substitute', 'float', 'parfrac', 'laplace', 'invlaplace', 'coeffs']);
function findKeyword(items) {
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    if (a.k === 'op' && KEYWORDS.has(a.v)) return { word: a.v, start: i, end: i + 1 };
  }
  return null;
}

// Expresión completa de una región matemática.
export function regionExpr(region, ctx) {
  const items = region.root.items;
  if (items.some(a => a.k === 'op' && a.v === '→')) return null;   // simbólico: lo resuelve cas.js
  const evalIdx = items.length && items[items.length - 1].k === 'op' && items[items.length - 1].v === '=' ? items.length - 1 : -1;
  const body = evalIdx >= 0 ? items.slice(0, evalIdx) : items;
  const defIdx = body.findIndex(a => a.k === 'op' && a.v === ':=');
  const unit = evalIdx >= 0 && region.unit?.items.length ? unitExpr(region.unit.items, ctx) : '';
  if (defIdx >= 0) {
    const lhs = body.slice(0, defIdx);
    const rhs = body.slice(defIdx + 1);
    if (!lhs.length || !rhs.length) return null;
    const last = lhs[lhs.length - 1];
    if (last?.k === 'idx' && lhs.length > 1) {
      const name = tr(lhs.slice(0, -1), ctx);
      const expr = indexedDefinition(name, splitTop(last.rows.i.items), rhs, ctx);
      ctx.seen?.add(name);
      return { expr: `${name} = ${expr}${unit ? '|' + unit : ''}`, name, show: evalIdx >= 0, define: true };
    }
    const lhsS = tr(lhs, ctx);
    // ORIGIN := 1 dentro de la hoja cambia el primer índice para lo que sigue (como en Mathcad)
    if (lhsS === 'ORIGIN') { const v = +tr(rhs, ctx); if (v === 0 || v === 1) ctx.origin = v; }
    const range = rangeExpr(rhs, ctx);
    if (range) ctx.ranges?.add(lhsS);
    let rhsS = range ?? tr(rhs, ctx);
    ctx.seen?.add(lhsS);
    // Mathcad: "f(t) := expr =" con expr sin los parámetros muestra el valor de expr (y marca error si
    // algo no está definido); la función se define aparte
    if (evalIdx >= 0 && ctx.odes && lhsS.includes('(') && !range) {
      const params = lhsS.slice(lhsS.indexOf('(') + 1, lhsS.lastIndexOf(')')).split(';').map(x => x.trim()).filter(Boolean);
      const usesParam = params.some(pn => rhsS.split(/[^\p{L}\d_′]+/u).includes(pn));
      if (!usesParam) {
        ctx.odes.push({ id: 'qFn' + (++idxSeq), type: 'math', expr: `${lhsS} = ${rhsS}` });
        return { expr: `${rhsS}${unit ? '|' + unit : ''}`, name: lhsS, show: true, define: true };
      }
    }
    return { expr: `${lhsS} = ${rhsS}${unit ? '|' + unit : ''}`, name: lhsS, show: evalIdx >= 0, define: true };
  }
  if (evalIdx >= 0 && body.length) return { expr: tr(body, ctx) + (unit ? '|' + unit : ''), show: true };
  return null;
}

// Definición con índice (Mathcad): v[i := expr con una variable de rango i itera; con un índice fijo
// cambia un elemento. El vector (o matriz) crece si hace falta, como en Mathcad.
function indexedDefinition(name, idxParts, rhs, ctx) {
  const o = ctx.origin === 0 ? ' + 1' : '';
  const n = ++idxSeq;
  const V = 'qV' + n;
  const idxNames = idxParts.map(p => { const s = tr(p, { ...ctx, rename: null }); return ctx.ranges?.has(s) ? s : null; });
  const rename = new Map([[name, V]]);
  const loops = [];
  idxParts.forEach((p, d) => {
    const r = idxNames[d] ?? findRange(p, ctx);
    if (r && !loops.some(l => l.r === r)) { const I = `qI${n}_${d}`, K = `qK${n}_${d}`; loops.push({ r, I, K }); rename.set(r, `${I}.(${K})`); }
  });
  const c2 = { ...ctx, rename };
  const idx = idxParts.map(p => `${tr(p, c2)}${o}`);
  const val = tr(rhs, c2);
  const seen = ctx.seen?.has(name);
  let init;
  // tamaño: el índice evaluado en el máximo de cada variable de rango
  const atMax = new Map([[name, name]]);
  for (const l of loops) atMax.set(l.r, `max(${l.I})`);
  const size = idxParts.map(p => `${tr(p, { ...ctx, rename: atMax })}${o}`);
  if (idx.length === 1) init = seen ? `resize(${name}; max(len(${name}); ${size[0]}))` : `vector(${size[0]})`;
  else init = seen ? `mresize(${name}; max(n_rows(${name}); ${size[0]}); max(n_cols(${name}); ${size[1]}))` : `matrix(${size[0]}; ${size[1]})`;
  const stmts = loops.map(l => `${l.I} = ${l.r}`);
  stmts.push(`${V} = ${init}`);
  let inner = `${V}.(${idx.join('; ')}) ← ${val}`;
  for (const l of loops.slice().reverse()) inner = `${l.K} = 1; $while{${l.K} ≤ len(${l.I}); ${inner}; ${l.K} ← ${l.K} + 1}`;
  stmts.push(inner, V);
  return `$block{${stmts.join('; ')}}`;
}

// i+1, 2*i…: la primera variable de rango que aparezca en el índice
function findRange(items, ctx) {
  let i = 0;
  while (i < items.length) {
    if (items[i].k !== 'ch') { i++; continue; }
    let j = i;
    while (j < items.length && items[j].k === 'ch') j++;
    for (const t of tokenizeChars(items.slice(i, j))) {
      const name = items.slice(i + t.s, i + t.e).map(x => x.v).join('');
      if (t.type === 'id' && ctx.ranges?.has(name)) return name;
    }
    i = j;
  }
  return null;
}

// Rango de Mathcad (a..b ó a, b..c) -> vector de Calcpad.
function rangeExpr(items, ctx) {
  const k = items.findIndex(a => a.k === 'op' && a.v === '..');
  if (k < 0) return null;
  const left = splitTop(items.slice(0, k));
  const end = tr(items.slice(k + 1), ctx);
  const a = tr(left[0], ctx);
  const step = left.length > 1 ? `(${tr(left[1], ctx)}) - (${a})` : '1';
  return `range(${a}; ${end}; ${step})`;
}

export function unitExpr(items, ctx) {
  return tr(items, ctx).replace(/\s+/g, '').replace(/\(([^()]*)\)\/\(([^()]*)\)/g, (_, n, d) => `${n}/${/[*/]/.test(d) ? `(${d})` : d}`);
}
