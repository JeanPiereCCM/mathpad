// Dibuja las expresiones con MathML (fracciones, raíces y paréntesis los acomoda el navegador).
import { tokenizeChars, SLOTS } from './model.js';
import { subText, KEYWORDS, stringOf } from './translate.js';
import { renderControl } from './controls.js';

const NS = 'http://www.w3.org/1998/Math/MathML';

export function m(tag, attrs, ...kids) {
  const e = document.createElementNS(NS, tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v);
  for (const k of kids) if (k !== null && k !== undefined) e.append(k);
  return e;
}

export const UNITS = new Set(('m cm mm km μm um nm dm in ft yd mi s ms min h d hr kg g t mg lb lbm oz ' +
  'N kN MN daN kgf tf tonf lbf kip kips Pa kPa MPa GPa bar atm psi ksi psf ' +
  'J kJ MJ W kW MW Hz kHz rad deg ° L l mL ml A V Ω C K °C °F kNm Nm cal kcal ' +
  'kgf_cm tf_m ha are mph kph knot rpm').split(' '));
export const CONSTS = new Set(['π', 'e', 'g', '∞']);
export const BUILTIN_FN = new Set(('sin cos tan cot sec csc asin acos atan acot atan2 sinh cosh tanh coth asinh acosh atanh ' +
  'ln log exp sqrt cbrt root abs sign max min floor ceil ceiling round trunc mod gcd lcm if switch not ' +
  're im phase random fact len n_rows n_cols rows cols length transp det inverse identity augment stack ' +
  'lsolve submatrix sum average mean norm sort rsort reverse range trace rank eigenvals eigenvecs lookup vlookup ' +
  'hlookup linterp interp floor round sec csc find minerr maximize minimize rkfixed rkadapt odesolve READEXCEL READPRN READCSV WRITEEXCEL WRITEPRN dot cross mean median stdev var').split(' '));

const OP_TEXT = { '→': '→', ':=': '≔', '·': '·', '−': '−', '≡': '=', '..': '..', ',': ',', '←': '←', '/': '/', '×': '×' };

function opNode(v) {
  if (KEYWORDS.has(v)) return m('mo', { class: 'kw', lspace: '0.4em', rspace: '0.4em' }, v === 'elseif' ? 'else if' : v);
  const attrs = {};
  if (v === '≡') attrs.class = 'booleq';
  if (v === ',') { attrs.separator = 'true'; attrs.lspace = '0'; attrs.rspace = '0.25em'; }
  if (v === '!') attrs.form = 'postfix';
  if (v === '/') { attrs.lspace = '0'; attrs.rspace = '0'; }
  if (v === ':=') { attrs.lspace = '0.25em'; attrs.rspace = '0.25em'; }
  if (v === '→') { attrs.lspace = '0.35em'; attrs.rspace = '0.35em'; attrs.class = 'symarrow'; }
  return m('mo', attrs, OP_TEXT[v] ?? v);
}

const STYLE_OF = { var: 'variable', unit: 'unit', const: 'constant', fn: 'function', num: 'number' };
function isItalic(cls, ctx) {
  const st = ctx.styles?.[STYLE_OF[cls]];
  if (st) return !!st.italic;
  return cls === 'var' || cls === 'const';
}

function classify(name, next, ctx) {
  if (ctx.str) return 'txt';
  if (ctx.inSub) return 'var';
  if (ctx.units) return 'unit';
  if (next?.k === 'paren') return BUILTIN_FN.has(name) && !ctx.defined?.has(name) ? 'fn' : 'var';
  if (ctx.defined?.has(name)) return 'var';
  if (UNITS.has(name)) return 'unit';
  if (CONSTS.has(name)) return 'const';
  return 'var';
}

export function renderRow(row, ctx) {
  const mrow = m('mrow', { class: 'r' });
  row.el = mrow;
  row.ph = null;
  if (!row.items.length) {
    const ph = m('mi', { class: 'ph', mathvariant: 'normal' }, '■');
    mrow.append(ph);
    row.ph = ph;
    return mrow;
  }
  const it = row.items;
  const nodes = [];
  let i = 0;
  while (i < it.length) {
    const a = it[i];
    if (a.k === 'ch') {
      let j = i;
      while (j < it.length && it[j].k === 'ch') j++;
      const toks = tokenizeChars(it.slice(i, j));
      let prevType = i > 0 && it[i - 1].k !== 'op' ? 'x' : null;
      for (const t of toks) {
        const atoms = it.slice(i + t.s, i + t.e);
        const name = atoms.map(x => x.v).join('');
        const next = t === toks[toks.length - 1] ? it[j] : null;
        const full = next?.k === 'sub' ? name + '_' + subText(next.rows.s) : name;
        const cls = t.type === 'num' ? 'num' : t.type === 'sym' ? 'sym' : classify(full, next, ctx);
        const g = m('mrow', { class: 'tok ' + cls + (prevType ? ' gap' : '') });
        const italic = isItalic(cls, ctx);
        for (const x of atoms) {
          const e = ctx.str ? m('mtext', null, x.v) : t.type === 'num' ? m('mn', null, x.v)
            : m('mi', italic ? null : { mathvariant: 'normal' }, x.v);
          x.el = e;
          g.append(e);
        }
        nodes.push(g);
        prevType = t.type;
      }
      i = j;
      continue;
    }
    if (a.k === 'op') {
      const e = opNode(a.v);
      a.el = e;
      nodes.push(e);
      i++;
      continue;
    }
    if (a.k === 'sub' || a.k === 'sup' || a.k === 'idx') {
      const base = nodes.pop() || m('mi', { class: 'ph', mathvariant: 'normal' }, '■');
      const script = renderRow(a.rows[SLOTS[a.k][0]], a.k === 'sup' ? ctx : { ...ctx, inSub: a.k === 'sub' });
      if (a.k === 'idx') script.classList.add('index');
      const e = m(a.k === 'sup' ? 'msup' : 'msub', null, base, script);
      a.el = e;
      nodes.push(e);
      i++;
      continue;
    }
    const e = renderBox(a, ctx);
    if (i > 0 && it[i - 1].k !== 'op' && a.k !== 'paren') e.classList.add('gap');
    a.el = e;
    nodes.push(e);
    i++;
  }
  mrow.append(...nodes);
  return mrow;
}

const mo = (t, attrs) => m('mo', attrs, t);
const R = (a, n, ctx) => renderRow(a.rows[n], ctx);

function renderBox(a, ctx) {
  switch (a.k) {
    case 'frac': return m('mfrac', null, R(a, 'n', ctx), R(a, 'd', ctx));
    case 'sqrt': return m('msqrt', null, R(a, 'a', ctx));
    case 'root': return m('mroot', null, R(a, 'a', ctx), R(a, 'n', ctx));
    case 'paren': return m('mrow', { class: 'paren' }, mo('(', { fence: 'true', stretchy: 'true' }), R(a, 'a', ctx), mo(')', { fence: 'true', stretchy: 'true' }));
    case 'abs': return m('mrow', null, mo('|', { fence: 'true', stretchy: 'true' }), R(a, 'a', ctx), mo('|', { fence: 'true', stretchy: 'true' }));
    case 'mat': {
      const t = m('mtable', { class: 'mat' });
      for (let r = 0; r < a.nr; r++) {
        const tr = m('mtr');
        for (let c = 0; c < a.nc; c++) tr.append(m('mtd', null, R(a, 'c' + (r * a.nc + c), ctx)));
        t.append(tr);
      }
      return m('mrow', null, mo('[', { fence: 'true', stretchy: 'true' }), t, mo(']', { fence: 'true', stretchy: 'true' }));
    }
    case 'sum': case 'prod':
      return m('mrow', null,
        m('munderover', null, mo(a.k === 'sum' ? '∑' : '∏', { largeop: 'true', movablelimits: 'false' }),
          m('mrow', null, R(a, 'v', ctx), mo('=', { lspace: '0.1em', rspace: '0.1em' }), R(a, 'f', ctx)), R(a, 't', ctx)),
        R(a, 'a', ctx));
    case 'int':
      return m('mrow', null,
        m('msubsup', null, mo('∫', { largeop: 'true' }), R(a, 'f', ctx), R(a, 't', ctx)),
        R(a, 'a', ctx), m('mi', { mathvariant: 'normal', class: 'dvar' }, 'd'), R(a, 'v', ctx));
    case 'der':
      return m('mrow', null,
        m('mfrac', null, m('mi', { mathvariant: 'normal' }, 'd'), m('mrow', null, m('mi', { mathvariant: 'normal' }, 'd'), R(a, 'v', ctx))),
        R(a, 'a', ctx));
    case 'ctl': return renderControl(a, m);
    case 'vec': return m('mover', { class: 'vec' }, R(a, 'a', ctx), m('mo', { stretchy: 'true' }, '→'));
    case 'str': {
      const r = renderRow(a.rows.s, { ...ctx, str: true });
      return m('mrow', { class: 'str' }, m('mo', { lspace: '0', rspace: '0' }, '"'), r, m('mo', { lspace: '0', rspace: '0' }, '"'));
    }
    case 'for': case 'while': {
      const kw = t => m('mo', { class: 'kw', lspace: '0', rspace: '0.4em' }, t);
      const head = a.k === 'for'
        ? m('mrow', null, kw('for'), R(a, 'v', ctx), m('mo', { lspace: '0.3em', rspace: '0.3em' }, '∈'), R(a, 'r', ctx))
        : m('mrow', null, kw('while'), R(a, 'c', ctx));
      const t = m('mtable', { class: 'loop', columnalign: 'left' },
        m('mtr', null, m('mtd', { columnalign: 'left' }, head)),
        m('mtr', null, m('mtd', { columnalign: 'left', class: 'loopbody' }, R(a, 'b', ctx))));
      return m('mrow', null, t);
    }
    case 'prog': {
      const t = m('mtable', { class: 'prog', columnalign: 'left' });
      for (const n of a.order) t.append(m('mtr', null, m('mtd', { columnalign: 'left' }, R(a, n, ctx), ctx.lineResult?.(a.rows[n]) ?? null)));
      return m('mrow', { class: 'progwrap' }, t);
    }
  }
  return m('mi', null, '?');
}

// ---------- Resultados ----------
export function formatNumber(x, f) {
  if (!isFinite(x)) return { mant: isNaN(x) ? 'NaN' : (x > 0 ? '∞' : '−∞'), exp: null };
  if (Math.abs(x) < Math.pow(10, -f.zeroThreshold)) x = 0;
  const neg = x < 0;
  let ax = Math.abs(x);
  let exp = null;
  const notation = f.notation || 'general';
  const sci = notation === 'scientific' || notation === 'engineering' ||
    (notation === 'general' && ax !== 0 && (ax >= Math.pow(10, f.expThreshold) || ax < Math.pow(10, -f.expThreshold)));
  if (ax !== 0 && sci) {
    exp = Math.floor(Math.log10(ax));
    if (notation === 'engineering') exp = Math.floor(exp / 3) * 3;
    ax = ax / Math.pow(10, exp);
    if (+ax.toFixed(f.decimals) >= (notation === 'engineering' ? 1000 : 10)) { ax /= notation === 'engineering' ? 1000 : 10; exp += notation === 'engineering' ? 3 : 1; }
    if (exp === 0 && notation !== 'scientific') exp = null;
  }
  let s = ax.toFixed(f.decimals);
  if (!f.trailingZeros && s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (s === '0' || /^0\.?0*$/.test(s)) return { mant: '0', exp: null };
  return { mant: (neg ? '−' : '') + s, exp };
}

export function numberNode(x, f) {
  const { mant, exp } = formatNumber(x, f);
  if (exp === null) return m('mn', null, mant);
  return m('mrow', null, m('mn', null, mant), m('mo', null, '·'),
    m('msup', null, m('mn', null, '10'), m('mn', null, String(exp).replace('-', '−'))));
}

const UNIT_ALIAS = { kNm: 'kN·m', Nm: 'N·m', MNm: 'MN·m', tfm: 'tf·m', kgfm: 'kgf·m' };

// "kgf∕cm^2" -> fracción con kgf arriba y cm² abajo (como lo muestra Mathcad).
export function unitNode(text, styles) {
  const uattr = styles?.unit?.italic ? { class: 'unit' } : { mathvariant: 'normal', class: 'unit' };
  if (!text) return null;
  const [num, den] = text.replace(/∕/g, '/').split('/');
  const factors = s => s.split(/[·*]/).filter(Boolean).flatMap(f => {
    const [b, e] = f.split('^');
    const alias = UNIT_ALIAS[b];
    if (alias) return alias.split('·').map((x, k, arr) => [x, k === arr.length - 1 ? e : undefined]);
    return [[b, e]];
  }).map(([b, e], k) => {
    const base = m('mi', uattr, b);
    const node = e ? m('msup', null, base, m('mn', { class: 'unit' }, e.replace(/[()]/g, '').replace('-', '−'))) : base;
    return k ? [m('mo', { lspace: '0', rspace: '0', class: 'unit' }, '·'), node] : [node];
  }).flat();
  const n = m('mrow', null, ...(num && num !== '1' ? factors(num) : [m('mn', { class: 'unit' }, '1')]));
  if (!den) return n;
  return m('mfrac', { class: 'unitfrac' }, n, m('mrow', null, ...factors(den)));
}

export function commonUnit(units) {
  const u = units?.[0];
  return units?.every(x => x === u) ? u : undefined;
}

export function valueNode(out, f, showUnit) {
  if (out.kind === 'scalar') {
    const re = out.re[0], im = out.im?.[0] || 0;
    const str = stringOf(re);
    if (str !== undefined) return m('mrow', { class: 'str' }, m('mtext', null, `"${str}"`));
    if (im) {
      const zero = formatNumber(re, f).mant === '0';
      const n = zero
        ? m('mrow', null, numberNode(im, f), m('mi', { mathvariant: 'normal' }, f.imag || 'i'))
        : m('mrow', null, numberNode(re, f), m('mo', null, im < 0 ? '−' : '+'), numberNode(Math.abs(im), f), m('mi', { mathvariant: 'normal' }, f.imag || 'i'));
      return showUnit ? m('mrow', null, n, unitNode(out.units?.[0], f.styles)) : n;
    }
    return m('mrow', null, numberNode(re, f), showUnit ? spacedUnit(out.units?.[0], f.styles) : null);
  }
  if (out.kind === 'vector' || out.kind === 'matrix') {
    const common = commonUnit(out.units);
    const t = m('mtable', { class: 'mat' });
    const shown = Math.min(out.rows, f.maxRows || 50);
    for (let r = 0; r < shown; r++) {
      const tr = m('mtr');
      for (let c = 0; c < out.cols; c++) {
        const k = r * out.cols + c;
        const cell = m('mrow', null, numberNode(out.re[k], f), showUnit && common === undefined ? spacedUnit(out.units[k], f.styles) : null);
        tr.append(m('mtd', null, cell));
      }
      t.append(tr);
    }
    if (shown < out.rows) t.append(m('mtr', null, m('mtd', null, m('mi', null, '⋮'))));
    return m('mrow', null, mo('[', { fence: 'true', stretchy: 'true' }), t, mo(']', { fence: 'true', stretchy: 'true' }),
      showUnit && common ? spacedUnit(common, f.styles) : null);
  }
  if (out.kind === 'function') return null;
  return m('mi', null, '?');
}

function spacedUnit(text, styles) {
  const u = unitNode(text, styles);
  if (!u) return null;
  u.classList.add('gap');
  return u;
}
