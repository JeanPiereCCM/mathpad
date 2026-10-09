// Cálculo simbólico (operador → de Mathcad) con nerdamer (MIT): simplify, expand, factor, solve,
// substitute, float, parfrac, laplace, invlaplace; derivadas, integrales y sumatorias simbólicas.
import { tokenizeChars, newRow, matrix } from './model.js';
import { subText, splitTop } from './translate.js';
import { parseLinear } from './linear.js';

export const SYMBOLIC_KEYWORDS = ['simplify', 'expand', 'factor', 'solve', 'substitute', 'float', 'parfrac', 'laplace', 'invlaplace', 'coeffs'];

let loading = null;
export function loadCas() {
  if (window.nerdamer) return Promise.resolve(window.nerdamer);
  return loading ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'lib/nerdamer/all.min.js';
    s.onload = () => res(window.nerdamer);
    s.onerror = () => rej(new Error('No se pudo cargar el motor simbólico.'));
    document.head.append(s);
  });
}

// Griegas y caracteres que nerdamer no acepta en nombres: se codifican y luego se recuperan.
const GREEK = 'αβγδεζηθικλμνξπρστυφχψωΓΔΘΛΞΠΣΦΨΩϕϖ';
const encName = s => [...s].map(c => {
  const k = GREEK.indexOf(c);
  if (k >= 0) return 'gr' + k + 'q';
  if (c === '′') return 'pq';
  if (c === 'º') return 'nq';
  return c;
}).join('');
const decName = s => s.replace(/gr(\d+)q/g, (_, k) => GREEK[+k]).replace(/pq/g, '′').replace(/nq/g, 'º');

const FN_TO = { ln: 'log', log: 'log10' };
const FN_FROM = { log: 'ln', log10: 'log' };

// Fila de átomos -> texto de nerdamer.
export function toCas(items) {
  const out = [];
  const lastOp = () => out.length && out[out.length - 1].o ? out[out.length - 1] : null;
  const push = (s, kind) => out.push({ o: true, s, kind });
  let i = 0;
  while (i < items.length) {
    const a = items[i];
    if (a.k === 'ch') {
      let j = i;
      while (j < items.length && items[j].k === 'ch') j++;
      for (const t of tokenizeChars(items.slice(i, j))) {
        const s = items.slice(i + t.s, i + t.e).map(x => x.v).join('');
        push(t.type === 'id' ? encName(s) : s === '∞' ? 'Infinity' : s, t.type);
      }
      i = j;
      continue;
    }
    if (a.k === 'op') {
      const map = { '·': '*', '×': '*', '−': '-', '/': '/', '+': '+', '≡': '=', ',': ',' };
      if (a.v === '!') { const l = lastOp(); if (l) l.s = `factorial(${l.s})`; }
      else out.push({ o: false, s: map[a.v] ?? a.v });
      i++;
      continue;
    }
    const R = n => toCas(a.rows[n].items);
    const l = lastOp();
    switch (a.k) {
      case 'sub': if (l && l.kind === 'id') l.s += '_' + encName(subText(a.rows.s)); break;
      case 'sup': if (l) { l.s = `(${l.s})^(${R('e')})`; l.kind = 'x'; } break;
      case 'paren':
        if (l && l.kind === 'id' && i > 0 && (items[i - 1].k === 'ch' || items[i - 1].k === 'sub')) {
          const name = FN_TO[l.s] ?? l.s;
          l.s = `${name}(${splitTop(a.rows.a.items).map(toCas).join(',')})`;
          l.kind = 'x';
        } else push(`(${R('a')})`, 'x');
        break;
      case 'frac': push(`(${R('n')})/(${R('d')})`, 'x'); break;
      case 'sqrt': push(`sqrt(${R('a')})`, 'x'); break;
      case 'root': push(`(${R('a')})^(1/(${R('n')}))`, 'x'); break;
      case 'abs': push(`abs(${R('a')})`, 'x'); break;
      case 'sum': push(`sum(${R('a')},${R('v')},${R('f')},${R('t')})`, 'x'); break;
      case 'prod': push(`product(${R('a')},${R('v')},${R('f')},${R('t')})`, 'x'); break;
      case 'int': {
        const f = R('f'), t = R('t');
        push(f && t ? `defint(${R('a')},${f},${t},${R('v')})` : `integrate(${R('a')},${R('v')})`, 'x');
        break;
      }
      case 'der': push(`diff(${R('a')},${R('v')})`, 'x'); break;
      case 'mat': {
        const rows = [];
        for (let r = 0; r < a.nr; r++) rows.push('[' + Array.from({ length: a.nc }, (_, c) => toCas(a.rows['c' + (r * a.nc + c)].items)).join(',') + ']');
        push(a.nc === 1 ? `vector(${rows.map(x => x.slice(1, -1)).join(',')})` : `matrix(${rows.join(',')})`, 'x');
        break;
      }
      default: throw new Error('No se puede evaluar simbólicamente: ' + a.k);
    }
    i++;
  }
  let s = '';
  for (let k = 0; k < out.length; k++) {
    if (k > 0 && out[k].o && out[k - 1].o) s += '*';
    s += out[k].s;
  }
  return s;
}

// Texto de nerdamer -> átomos para mostrar.
function fromCas(text) {
  let s = decName(String(text)).replace(/\b(log10|log)\(/g, (m, f) => FN_FROM[f] + '(');
  s = s.replace(/\bInfinity\b/g, '∞');
  try {
    return parseLinear(s.replace(/,/g, '; ').replace(/==/g, '='));
  } catch {
    return [...s].map(c => ({ k: 'ch', v: c, parent: null }));
  }
}

// Evalúa una región "expresión palabra, args … →". Devuelve átomos del resultado.
export async function evaluateSymbolic(rootItems, funcs) {
  const nerdamer = await loadCas();
  const arrow = rootItems.findIndex(a => a.k === 'op' && a.v === '→');
  const body = rootItems.slice(0, arrow);
  // separa expresión y palabras clave (cada una con sus argumentos)
  const kwAt = body.map((a, i) => (a.k === 'op' && SYMBOLIC_KEYWORDS.includes(a.v) ? i : -1)).filter(i => i >= 0);
  const exprItems = body.slice(0, kwAt.length ? kwAt[0] : body.length);
  const steps = kwAt.map((k, n) => {
    const args = body.slice(k + 1, n + 1 < kwAt.length ? kwAt[n + 1] : body.length);
    const parts = splitTop(args).filter(p => p.length);
    return { kw: body[k].v, args: parts.map(toCas) };
  });
  for (const f of funcs) {
    try { nerdamer.setFunction(f.name, f.params, f.body); } catch { }
  }
  let expr = toCas(exprItems);
  let result;
  if (!steps.length) result = nerdamer(expr);
  for (const st of steps) {
    const cur = result ? result.toString() : expr;
    switch (st.kw) {
      case 'simplify': result = nerdamer(`simplify(${cur})`); break;
      case 'expand': result = nerdamer(`expand(${cur})`); break;
      case 'factor': result = nerdamer(`factor(${cur})`); break;
      case 'float': result = nerdamer(cur).evaluate(); break;
      case 'parfrac': result = nerdamer(`partfrac(${cur},${st.args[0] || 'x'})`); break;
      case 'laplace': result = nerdamer(`laplace(${cur},${st.args[0] || 't'},${st.args[1] || 's'})`); break;
      case 'invlaplace': result = nerdamer(`ilt(${cur},${st.args[0] || 's'},${st.args[1] || 't'})`); break;
      case 'coeffs': result = nerdamer(`coeffs(${cur},${st.args[0] || 'x'})`); break;
      case 'substitute': {
        let r = nerdamer(cur);
        for (const a of st.args) {
          const [v, val] = a.split('=');
          if (val !== undefined) r = r.sub(v.trim(), val.trim());
        }
        result = r;
        break;
      }
      case 'solve': {
        const v = st.args[0] || 'x';
        const eq = cur.includes('=') ? cur : `${cur}=0`;
        const sols = nerdamer.solve(eq, v);
        const list = sols.symbol?.elements ?? sols.elements ?? [];
        const texts = list.map(e => e.toString());
        if (texts.length === 1) return fromCas(texts[0]);
        return [matrix(Math.max(texts.length, 1), 1, (texts.length ? texts : ['']).map(t => newRow(fromCas(t))))];
      }
    }
  }
  let txt = result.toString();
  if (steps.some(s => s.kw === 'float')) {
    const n = +(steps.find(s => s.kw === 'float').args[0]) || 6;
    txt = result.text('decimals', n);
  }
  return fromCas(txt);
}
