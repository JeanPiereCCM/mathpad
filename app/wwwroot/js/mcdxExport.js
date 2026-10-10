// Exporta la hoja de MathPad a Mathcad Prime (.mcdx). Es el espejo de mcdx.js (importar):
// cada fila de átomos se analiza con sus precedencias y se escribe como XML de Mathcad (math50);
// los textos van como FlowDocument de WPF (XamlPackage), las imágenes como PNG y las áreas con
// coordenadas relativas. Lo que no se puede traducir se deja como una región de texto que lo dice.
import { tokenizeChars, rowFromJSON, rowToJSON, atomsFromText, matrix, newRow, box, ch } from './model.js';
import { splitTop, subText } from './translate.js';
import { isSimpleProgram } from './programs.js';
import { PAGE } from './sheet.js';
import { makeZip } from './zip.js';

const NS_WPF = 'http://schemas.microsoft.com/winfx/2006/xaml/presentation';
const SPAN_NS = `xmlns="${NS_WPF}" xmlns:pw="clr-namespace:Ptc.Wpf;assembly=Ptc.Core"`;
const PH = '<ml:placeholder />';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const num = v => +(+v).toFixed(4);

// ---------- nombres ----------
// Unidades de Calcpad (el motor de MathPad). 'g' no está: en MathPad es la gravedad, como en Mathcad.
const UNITS = new Set(('% ‰ ‱ pcm ppm ppb ppt ppq dag hg kg t kt Mt Gt dg cg mg μg ng pg Da u gr dr oz lb lbm lb_m kipm kip_m klb st qr cwt_US cwt_UK ton_US ton_UK slug ' +
  'm km dm cm mm μm nm pm AU ly th in ft yd ch fur mi ftm ftm_UK ftm_US cable cable_UK cable_US nmi li rod pole perch lea a daa ha ' +
  'L dL cL mL μL nL pL daL hL rood ac fl_dr_UK fl_oz_UK gi_UK pt_UK qt_UK gal_UK bbl_UK pk_UK bu_UK fl_dr_US fl_oz_US gi_US pt_US qt_US gal_US bbl_US pt_dry qt_dry gal_dry bbl_dry pk_US bu_US ' +
  's ms μs ns ps min h d w y kmh mph knot Hz kHz MHz GHz THz mHz μHz nHz pHz rpm A kA MA GA TA mA μA nA pA Ah mAh °C Δ°C K °F Δ°F °R mol cd ' +
  'N daN hN kN MN GN TN Nm kNm gf kgf tf dyn ozf lbf kip kipf tonf_US tonf_UK pdl oz_f lb_f kip_f ' +
  'Pa daPa hPa kPa MPa GPa TPa dPa cPa mPa μPa nPa pPa bar mbar μbar atm mmHg at Torr osi osf psi ksi tsi psf ksf tsf inHg P cP St cSt ' +
  'J kJ MJ GJ TJ mJ μJ nJ pJ Wh kWh MWh GWh TWh mWh μWh nWh pWh erg eV keV MeV GeV TeV BTU therm_US therm_UK quad cal kcal ' +
  'W kW MW GW TW mW μW nW pW VA kVA MVA GVA VAR kVAR MVAR hp hp_M hp_E hp_S C kC MC mC μC nC pC V kV MV mV μV nV F kF mF μF nF pF ' +
  'Ω kΩ MΩ GΩ mΩ μΩ S kS mS μS Wb mWb T mT μT H mH μH Bq kBq MBq Ci Gy mGy Sv mSv lm lx kat ° rad grad rev').split(' '));

// Unidades que en Mathcad Prime se llaman distinto (inverso de UNIT_MAP de mcdx.js). Un arreglo = producto.
const UNIT_OUT = {
  g: 'gm', t: 'tonne', tf: 'tonnef', kt: ['tonne', 1000], h: 'hr', d: 'day', w: 'wk', y: 'yr', kmh: 'kph',
  '°': 'deg', dyn: 'dyne', lbm: 'lb', lb_m: 'lb', lb_f: 'lbf', oz_f: 'ozf', kipf: 'kip', kip_f: 'kip',
  tonf_US: 'tonf', ac: 'acre', ha: 'hectare', Torr: 'torr', gal_US: 'gal', fl_oz_US: 'fl_oz', knot: 'kn',
  Nm: ['N', 'm'], kNm: ['kN', 'm'], Wh: ['W', 'hr'], kWh: ['kW', 'hr'], MWh: ['MW', 'hr'], Ah: ['A', 'hr'], mAh: ['mA', 'hr']
};

// Funciones propias de Calcpad que Mathcad llama de otra forma (inverso de FN_MAP de translate.js).
const FN_OUT = { len: 'length', n_rows: 'rows', n_cols: 'cols', trace: 'tr', re: 'Re', im: 'Im', phase: 'arg', ceiling: 'ceil', random: 'rnd' };

const BUILTIN = new Set(('sin cos tan cot sec csc asin acos atan acot asec acsc atan2 sinh cosh tanh coth sech csch asinh acosh atanh acoth ' +
  'ln log exp min max floor ceil round trunc mod gcd lcm sign signum Re Im arg length rows cols last tr rank identity augment stack ' +
  'submatrix lsolve eigenvals eigenvecs eigenvec mean median stdev Stdev var Var sort reverse csort rsort lookup vlookup hlookup match ' +
  'linterp interp cspline lspline pspline UnitsOf root polyroots rnd norm1 norm2 norme normi cond1 cond2 conde condi diag geninv cholesky lu qr svd svds matrix range ' +
  'Heaviside kronecker erf erfc gamma Gamma beta fft ifft cfft icfft hist concat strlen num2str str2num').split(' '));
const TRIG = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc']);
const ATRIG = new Set(['asin', 'acos', 'atan', 'acot', 'asec', 'acsc', 'atan2']);
const CONSTANTS = new Set(['π', 'e', '∞']);
const SOLVERS = new Map([['find', 'find'], ['minerr', 'minerr'], ['minimize', 'minimize'], ['maximize', 'maximize'], ['root', 'root']]);

const BIN = {
  '∨': [1, 'or'], '∧': [2, 'and'],
  '<': [3, 'lessThan'], '>': [3, 'greaterThan'], '≤': [3, 'lessOrEqual'], '≥': [3, 'greaterOrEqual'],
  '≠': [3, 'notEqual'], '≡': [3, 'equal'], '=': [3, 'equal'],
  '+': [4, 'plus'], '−': [4, 'minus'],
  '·': [5, 'mult'], '×': [5, 'mult'], '/': [5, 'div']
};
const KEYWORDS = new Set(['if', 'elseif', 'otherwise', 'return']);
const POSTFIX_SYM = new Set(['%', '°']);

const apply = (op, ...args) => ({ x: `<ml:apply><ml:${op} />${args.map(a => a.x).join('')}</ml:apply>` });
const nameText = s => s.replace(/′/g, "'").replace(/″/g, "''").replace(/‴/g, "'''");

class ExportError extends Error {}

const progLines = a => a.order.map(n => a.rows[n].items);

// ---------- fila -> fichas ----------
function tokens(items) {
  const out = [];
  let i = 0;
  while (i < items.length) {
    const a = items[i];
    if (a.k === 'ch') {
      let j = i;
      while (j < items.length && items[j].k === 'ch') j++;
      let run = items.slice(i, j);
      // cadenas "..." (Mathcad las importa así)
      while (run.length) {
        const q = run.findIndex(c => c.v === '"');
        const head = q < 0 ? run : run.slice(0, q);
        // u: letras que Mathcad etiquetó como unidad (mcdx.js las marca al importar)
        for (const t of tokenizeChars(head)) {
          const cs = head.slice(t.s, t.e);
          const v = cs.map(c => c.v).join('');
          // °C, °F, °R escritos a mano: una sola unidad
          const prev = out[out.length - 1];
          if (t.type === 'id' && prev?.t === 'sym' && prev.v === '°' && prev.e === t.s && 'CFR'.includes(v)) { out[out.length - 1] = { t: 'id', v: '°' + v, u: true }; continue; }
          out.push({ t: t.type, v, u: cs.every(c => c.u), e: t.e });
        }
        if (q < 0) break;
        const close = run.findIndex((c, k) => k > q && c.v === '"');
        const end = close < 0 ? run.length : close;
        out.push({ t: 'str', v: run.slice(q + 1, end).map(c => c.v).join('') });
        run = run.slice(end + 1);
      }
      i = j;
      continue;
    }
    out.push(a.k === 'op' ? { t: 'op', v: a.v } : { t: 'box', a });
    i++;
  }
  return out;
}

const startsOperand = t => t && (t.t === 'num' || t.t === 'id' || t.t === 'str' ||
  (t.t === 'sym' && !POSTFIX_SYM.has(t.v)) || (t.t === 'box' && !['sup', 'sub', 'idx'].includes(t.a.k)));

// ---------- contexto de traducción ----------
class Cx {
  constructor(sheet, opts) {
    this.sheet = sheet;
    this.opts = opts;
    // defined: variables, funciones y sus parámetros (como sheet.definedNames); vars: solo variables
    this.defined = sheet.definedNames ? sheet.definedNames() : (sheet.defined || new Set());
    // Mathcad es posicional: "4 m" antes de definir m := … es la unidad. Las variables se van
    // agregando a medida que se exportan las regiones (math()); de entrada solo tablas y bloques de solución.
    this.vars = new Set();
    for (const r of sheet.regions || []) if (r.type === 'table') for (const c of r.cols || []) if (c?.name) this.vars.add(c.name);
    // nombres que definen los bloques de solución (valores de prueba y resultados de find/minerr)
    for (const r of sheet.regions || []) {
      if (r.type !== 'solve') continue;
      for (const k of ['g', 's']) {
        const p = r.f?.[k]?.items.find(a => a.k === 'prog');
        for (const items of p ? progLines(p) : []) {
          const d = items.findIndex(a => a.k === 'op' && a.v === ':=');
          if (d <= 0) continue;
          const lhs = items.slice(0, d);
          const cells = lhs.length === 1 && lhs[0].k === 'mat' ? lhs[0].order.map(n => lhs[0].rows[n].items) : [lhs];
          for (const c of cells) {
            const t = tokens(c);
            if (t[0]?.t === 'id') { const key = this.key(t[0].v, t[1]?.t === 'box' && t[1].a.k === 'sub' ? t[1].a.rows.s : null); this.vars.add(key); this.defined.add(key); }
          }
        }
      }
    }
    this.kinds = sheet.kinds || new Map();
    this.locals = [];
    this.deg = sheet.settings?.degrees === 0;
  }

  isLocal(key) { return this.locals.some(s => s.has(key)); }
  withLocals(keys, fn) {
    this.locals.push(new Set(keys));
    try { return fn(); } finally { this.locals.pop(); }
  }

  // clave del nombre igual que translate.js (A con subíndice s -> A_s)
  key(main, sub) { return main.replace(/#/g, 'º') + (sub && sub.items.length ? '_' + subText(sub) : ''); }
  isVar(main, sub, call = false) { const k = this.key(main, sub); return this.isLocal(k) || (call ? this.defined : this.vars).has(k); }

  idXml(main, sub, label) {
    const lab = label ? ` labels="${label}"` : '';
    const s = sub && sub.items.length ? sub.items.map(a => a.k === 'ch' ? a.v : a.k === 'op' ? (a.v === '−' ? '-' : a.v) : '').join('') : '';
    if (!s) return `<ml:id${lab} xml:space="preserve">${esc(nameText(main))}</ml:id>`;
    return `<ml:id${lab} xml:space="preserve"><Span ${SPAN_NS}>${esc(nameText(main))}<pw:Subscript>${esc(nameText(s))}</pw:Subscript></Span></ml:id>`;
  }

  unit(name) {
    const m = UNIT_OUT[name];
    if (Array.isArray(m)) {
      if (typeof m[1] === 'number') return apply('scale', { x: `<ml:real>${m[1]}</ml:real>` }, this.unit(m[0]));
      return apply('mult', ...m.map(u => ({ x: `<ml:id labels="UNIT" xml:space="preserve">${esc(u)}</ml:id>` })));
    }
    return { x: `<ml:id labels="UNIT" xml:space="preserve">${esc(m || name)}</ml:id>` };
  }

  ident(main, sub, isUnit = false) {
    const hasSub = sub && sub.items.length;
    const key = this.key(main, sub);
    // unidad etiquetada por Mathcad al importar: es unidad aunque exista una variable con ese nombre
    if (isUnit && !hasSub && !this.isLocal(key)) return { ...this.unit(main), key, unit: true };
    if (this.isVar(main, sub)) return { x: this.idXml(main, sub, 'VARIABLE'), key };
    if (!hasSub && UNITS.has(main)) return { ...this.unit(main), key, unit: true };
    if (!hasSub && CONSTANTS.has(main)) return { x: this.idXml(main, null, 'CONSTANT'), key };
    return { x: this.idXml(main, sub), key };
  }

  // ---------- expresiones ----------
  expr(items) {
    return new Parser(tokens(items), this).parse();
  }

  // a..b  ó  a, b..c  (rango de Mathcad);  a, b, c  -> secuencia
  top(items) {
    const k = items.findIndex(a => a.k === 'op' && a.v === '..');
    if (k >= 0) {
      const left = splitTop(items.slice(0, k));
      const end = this.expr(items.slice(k + 1));
      const start = left.length > 1 ? `<ml:sequence>${this.expr(left[0]).x}${this.expr(left[1]).x}</ml:sequence>` : this.expr(left[0]).x;
      return { x: `<ml:range>${start}${end.x}</ml:range>`, range: true };
    }
    const parts = splitTop(items);
    if (parts.length > 1) return { x: `<ml:sequence>${parts.map(p => this.expr(p).x).join('')}</ml:sequence>` };
    return this.expr(items);
  }

  call(main, sub, argItems) {
    const parts = splitTop(argItems);
    const args = parts.length === 1 && !parts[0].length ? [] : parts;
    const user = this.isVar(main, sub, true);
    const hasSub = sub && sub.items.length;
    const A = i => this.expr(args[i]);
    if (!user && !hasSub) {
      const n = main;
      if (n === 'sqrt' && args.length === 1) return { x: `<ml:apply><ml:nthRoot />${PH}${A(0).x}</ml:apply>` };
      if (n === 'cbrt' && args.length === 1) return { x: `<ml:apply><ml:nthRoot /><ml:real>3</ml:real>${A(0).x}</ml:apply>` };
      if (['abs', 'det', 'norm', 'mag'].includes(n) && args.length === 1) return apply('absval', A(0));
      if (n === 'transp' && args.length === 1) return apply('transpose', A(0));
      if (n === 'inverse' && args.length === 1) return apply('pow', A(0), { x: '<ml:apply><ml:neg /><ml:real>1</ml:real></ml:apply>' });
      if (n === 'if' && args.length === 3) return this.fnApply(this.idXml('if', null, 'KEYWORD'), args.map(p => this.expr(p)));
      if (SOLVERS.has(n.toLowerCase())) return this.fnApply(this.idXml(SOLVERS.get(n.toLowerCase()), null, 'KEYWORD'), args.map(p => this.expr(p)));
      if (n === 'switch' && args.length >= 2) {
        // switch(c1; v1; c2; v2; …; otro) -> if(c1, v1, if(c2, v2, otro))
        const xs = args.map(p => this.expr(p));
        let acc = xs.length % 2 ? xs[xs.length - 1] : { x: PH };
        for (let i = (xs.length % 2 ? xs.length - 1 : xs.length) - 2; i >= 0; i -= 2)
          acc = this.fnApply(this.idXml('if', null, 'KEYWORD'), [xs[i], xs[i + 1], acc]);
        return acc;
      }
      const out = FN_OUT[n] || n;
      const label = BUILTIN.has(out) ? 'FUNCTION' : null;
      if (this.deg && TRIG.has(n) && args.length === 1) {
        // en MathPad con "Grados" sin(30) usa grados; en Mathcad los ángulos son radianes
        const a = A(0);
        const hasAngle = /labels="UNIT"[^>]*>(deg|rad)</.test(a.x);
        const inDeg = apply('scale', { x: `<ml:parens>${a.x}</ml:parens>` }, this.unit('°'));
        if (hasAngle) return this.fnApply(this.idXml(out, null, label), [a]);
        if (a.num) return this.fnApply(this.idXml(out, null, label), [inDeg]);
        // una variable puede traer ya su ángulo (θ := 30°): se decide en Mathcad con UnitsOf
        const unitless = apply('equal', this.fnApply(this.idXml('UnitsOf', null, 'FUNCTION'), [a]), { x: '<ml:real>1</ml:real>' });
        return this.fnApply(this.idXml(out, null, label), [this.fnApply(this.idXml('if', null, 'KEYWORD'), [unitless, inDeg, a])]);
      }
      if (this.deg && ATRIG.has(n)) {
        const f = this.fnApply(this.idXml(out, null, label), args.map(p => this.expr(p)));
        return { x: `<ml:parens>${apply('div', f, this.unit('°')).x}</ml:parens>` };
      }
      return this.fnApply(this.idXml(out, null, label), args.map(p => this.expr(p)));
    }
    return this.fnApply(this.idXml(main, sub, user ? 'VARIABLE' : null), args.map(p => this.expr(p)));
  }

  fnApply(idx, args) {
    if (!args.length) throw new ExportError('función sin argumentos');
    const a = args.length === 1 ? args[0].x : `<ml:sequence>${args.map(v => v.x).join('')}</ml:sequence>`;
    return { x: `<ml:apply>${idx}${a}</ml:apply>` };
  }

  power(base, expItems) {
    const e0 = expItems[0], eN = expItems[expItems.length - 1];
    // transpuesta de Mathcad (T como operador) y columna M<j>
    if (expItems.length === 1 && e0.k === 'op' && e0.v === 'T') return apply('transpose', base);
    if (expItems.length >= 3 && e0.k === 'op' && e0.v === '<' && eN.k === 'op' && eN.v === '>')
      return apply('matcol', base, this.expr(expItems.slice(1, -1)));
    const t = expItems.length === 1 && e0.k === 'ch' ? e0.v : null;
    if (t === 'T') {
      const kind = base.key ? this.kinds.get(base.key) : null;
      if (kind === 'matrix' || kind === 'vector' || !this.defined.has('T')) return apply('transpose', base);
    }
    return apply('pow', base, this.expr(expItems));
  }

  box(a) {
    const R = n => a.rows[n].items;
    switch (a.k) {
      case 'frac': return apply('div', this.expr(R('n')), this.expr(R('d')));
      case 'sqrt': return { x: `<ml:apply><ml:nthRoot />${PH}${this.expr(R('a')).x}</ml:apply>` };
      case 'root': return { x: `<ml:apply><ml:nthRoot />${R('n').length ? this.expr(R('n')).x : PH}${this.expr(R('a')).x}</ml:apply>` };
      case 'paren': return { x: `<ml:parens>${this.top(R('a')).x}</ml:parens>` };
      case 'abs': return apply('absval', this.expr(R('a')));
      case 'mat': {
        const cells = [];
        for (let c = 0; c < a.nc; c++)
          for (let r = 0; r < a.nr; r++) {
            const it = a.rows['c' + (r * a.nc + c)].items;
            cells.push(it.length ? this.expr(it).x : PH);
          }
        return { x: `<ml:matrix rows="${a.nr}" cols="${a.nc}">${cells.join('')}</ml:matrix>` };
      }
      case 'sum': case 'prod': case 'int': {
        const v = this.boundVar(R('v'));
        const body = this.withLocals([v.key], () => this.expr(R('a')));
        const op = a.k === 'sum' ? 'summation' : a.k === 'prod' ? 'product' : 'integral';
        return { x: `<ml:apply><ml:${op} /><ml:lambda><ml:boundVars>${v.x}</ml:boundVars>${body.x}</ml:lambda>` +
          `<ml:lowerBound>${this.expr(R('f')).x}</ml:lowerBound><ml:upperBound>${this.expr(R('t')).x}</ml:upperBound></ml:apply>` };
      }
      case 'der': {
        const v = this.boundVar(R('v'));
        const body = this.withLocals([v.key], () => this.expr(R('a')));
        return { x: `<ml:apply><ml:derivative /><ml:lambda><ml:boundVars>${v.x}</ml:boundVars>${body.x}</ml:lambda><ml:degree>${PH}</ml:degree></ml:apply>` };
      }
      case 'prog': return this.program(a);
      case 'for': case 'while': return this.withLocals([], () => ({ x: `<ml:program>${this.loop(a)}</ml:program>` }));
      case 'vec': return apply('vectorize', this.expr(R('a')));
      case 'str': return { x: `<ml:str xml:space="preserve">${esc(R('s').map(c => c.v || '').join(''))}</ml:str>` };
      case 'ctl': return this.control(a);
    }
    throw new ExportError(`«${a.k}» suelto`);
  }

  // variable ligada (de Σ, ∫, d/dx, parámetros): nombre con su subíndice
  boundVar(items) {
    const t = tokens(items);
    if (!t.length || t[0].t !== 'id') throw new ExportError('falta la variable');
    const sub = t[1]?.t === 'box' && t[1].a.k === 'sub' ? t[1].a.rows.s : null;
    if (t.length > (sub ? 2 : 1)) throw new ExportError('variable no válida');
    return { x: this.idXml(t[0].v, sub, 'VARIABLE'), key: this.key(t[0].v, sub) };
  }

  // Programa (líneas "x ← e", "v if c", "v otherwise", "return v", "break", for/while), con la misma
  // lógica que translate.js/programs.js:
  //  - programa "simple" según programs.js (switch de Calcpad): gana la PRIMERA condición cierta
  //    -> un solo bloque if / else if / else de Mathcad;
  //  - si no: las líneas corren en orden y cada "v if c" que se cumple deja su valor (gana la ÚLTIMA)
  //    -> un "if" de Mathcad por línea (Mathcad hace lo mismo con if sin else); "v otherwise" tras
  //    varias condiciones -> if (c1 ∨ c2 …) = 0. Una sola condición + otherwise -> if / else.
  program(a) {
    return this.withLocals([], () => ({ x: `<ml:program>${this.statements(progLines(a)) || PH}</ml:program>` }));
  }

  statements(lines) {
    lines = lines.filter(l => l.length);
    const scope = this.locals[this.locals.length - 1];
    const at = (items, w) => items.findIndex(x => x.k === 'op' && x.v === w);
    // misma decisión que translate.js (programs.js): hoy todos los programas corren línea a línea
    const simple = isSimpleProgram(lines);
    // cuerpo de una rama: "x ← v" (asignación) o un valor
    const branch = items => {
      if (!items.length) return PH;
      const k = at(items, '←');
      if (k < 0) return this.expr(items).x;
      const v = this.boundVar(items.slice(0, k));
      const rhs = this.expr(items.slice(k + 1));
      scope.add(v.key);
      return `<ml:localDefine>${v.x}${rhs.x}</ml:localDefine>`;
    };
    const ifXml = (c, body, more = '') => `<ml:if><ml:test>${c}</ml:test><ml:then><ml:program>${body}</ml:program></ml:then>${more}</ml:if>`;
    const out = [];
    let chain = [];                       // [cond, cuerpo] de los "v if c" seguidos
    let firstWins = false;                // la cadena tiene "else if": gana la primera condición
    const close = other => {
      if (!chain.length) { if (other !== undefined) out.push(other); return; }
      if (simple || firstWins || (chain.length === 1)) {
        const [[c0, b0], ...rest] = chain;
        const more = rest.map(([c, b]) => `<ml:elseif><ml:test>${c}</ml:test><ml:then><ml:program>${b}</ml:program></ml:then></ml:elseif>`).join('') +
          (other !== undefined ? `<ml:else><ml:program>${other}</ml:program></ml:else>` : '');
        out.push(ifXml(c0, b0, more));
      } else {
        for (const [c, b] of chain) out.push(ifXml(c, b));
        // "otherwise" tras varias condiciones: corre si ninguna se cumplió
        if (other !== undefined) {
          const any = chain.map(([c]) => c).reduce((p, c) => `<ml:apply><ml:or />${p}${c}</ml:apply>`);
          out.push(ifXml(`<ml:apply><ml:equal /><ml:parens>${any}</ml:parens><ml:real>0</ml:real></ml:apply>`, other));
        }
      }
      chain = [];
      firstWins = false;
    };
    for (const items of lines) {
      const loop = items.length === 1 && (items[0].k === 'for' || items[0].k === 'while') ? items[0] : null;
      if (loop) { close(); out.push(this.loop(loop)); continue; }
      const kElif = at(items, 'elseif');
      if (kElif >= 0) firstWins = true;
      const kIf = kElif >= 0 ? kElif : at(items, 'if'), kOther = at(items, 'otherwise');
      const kRet = at(items, 'return'), kBrk = at(items, 'break'), kCont = at(items, 'continue');
      const end = kIf >= 0 ? kIf : items.length;
      let stmt;
      if (kRet >= 0) stmt = `<ml:return>${this.expr(items.slice(kRet + 1, end)).x}</ml:return>`;
      else if (kBrk >= 0) stmt = '<ml:break />';
      else if (kCont >= 0) stmt = '<ml:continue />';
      if (kIf >= 0) {
        const cond = this.expr(items.slice(kIf + 1)).x;
        if (stmt) { close(); out.push(ifXml(cond, stmt)); }
        else chain.push([cond, branch(items.slice(0, kIf))]);
        continue;
      }
      if (kOther >= 0) { close(branch(items.slice(0, kOther))); continue; }
      close();
      out.push(stmt || branch(items));
    }
    close();
    return out.join('');
  }

  // for v ∈ rango / vector ; while condición  (el cuerpo es un programa)
  loop(a) {
    const body = a.rows.b.items;
    const prog = body.length === 1 && body[0].k === 'prog' ? body[0] : null;
    const lines = prog ? progLines(prog) : [body];
    if (a.k === 'while') {
      const c = this.expr(a.rows.c.items).x;
      return `<ml:while>${c}<ml:program>${this.statements(lines) || PH}</ml:program></ml:while>`;
    }
    const v = this.boundVar(a.rows.v.items);
    this.locals[this.locals.length - 1]?.add(v.key);
    const r = this.top(a.rows.r.items).x;
    return `<ml:for>${v.x}${r}<ml:program>${this.statements(lines) || PH}</ml:program></ml:for>`;
  }

  // Controles de entrada. La lista desplegable va como ComboBox de Mathcad (valores sin unidad + factor
  // de escala común); la casilla y el deslizador no tienen equivalente conocido: se exporta su valor.
  control(a) {
    const x = a.x || {};
    if (x.type === 'combo' && x.options?.length) {
      const rows = x.options.map(o => rowFromJSON(o.v).items);
      // forma que deja mcdx.js: (valor) unidad
      const unitOf = it => it.length > 1 && it[0].k === 'paren' ? JSON.stringify(rowToJSON({ items: it.slice(1) })) : null;
      const u0 = unitOf(rows[0]);
      const same = u0 && rows.every(it => unitOf(it) === u0);
      const bare = it => it.length === 1 && it[0].k === 'paren' ? it[0].rows.a.items : it;    // (valor) sin unidad
      const vals = same ? rows.map(it => it[0].rows.a.items) : rows.map(bare);
      const plain = vals.every(it => !tokens(it).some(t => t.t === 'id'));
      if (plain) {
        const names = x.options.map(o => `<ml:rowName>${esc(o.label ?? '')}</ml:rowName>`).join('');
        // sin unidad común va un hueco, como lo guarda Mathcad (un 1 multiplicaría también a las cadenas)
        const scale = same ? this.expr(rows[0].slice(1)).x : PH;
        return { x: `<ml:ComboBoxControl rows="${rows.length}" cols="1" SelectedRow="${Math.min(x.sel || 0, rows.length - 1)}" ComboBoxPrefix="">` +
          `<ml:ComboBoxRowNames>${names}</ml:ComboBoxRowNames><ml:ComboBoxScaleFactors>${scale}</ml:ComboBoxScaleFactors>` +
          // en una lista, Mathcad lee <ml:str>1</ml:str> como el número 1: las cadenas van entre comillas
          `<ml:ComboBoxValues>${vals.map(it => this.expr(it).x.replace(/<ml:str xml:space="preserve">(?!&quot;)([^<]*)<\/ml:str>/g, '<ml:str xml:space="preserve">&quot;$1&quot;</ml:str>')).join('')}</ml:ComboBoxValues></ml:ComboBoxControl>`, control: true };
      }
      this.note?.('lista desplegable con unidades distintas: se exportó la opción elegida');
      return this.expr(rows[Math.min(x.sel || 0, rows.length - 1)]);
    }
    if (x.type === 'check') { this.note?.('casilla: se exportó su valor'); return { x: `<ml:real>${x.on ? 1 : 0}</ml:real>` }; }
    if (x.type === 'slider') { this.note?.('deslizador: se exportó su valor'); return this.expr(atomsFromText(String(x.val ?? 0))); }
    throw new ExportError('control desconocido');
  }

  // ---------- región matemática ----------
  math(r) {
    const items = r.root.items;
    {
      // el nombre que define esta región pasa a ser VARIABLE de aquí en adelante
      const d = items.findIndex(a => a.k === 'op' && a.v === ':=');
      const t = d > 0 ? tokens(items.slice(0, d)) : [];
      if (t[0]?.t === 'id') this.vars.add(this.key(t[0].v, t[1]?.t === 'box' && t[1].a.k === 'sub' ? t[1].a.rows.s : null));
      if (t.length === 1 && t[0].t === 'box' && t[0].a.k === 'mat') for (const n of t[0].a.order) { const c = tokens(t[0].a.rows[n].items); if (c[0]?.t === 'id') this.vars.add(this.key(c[0].v, c[1]?.t === 'box' && c[1].a.k === 'sub' ? c[1].a.rows.s : null)); }
    }
    if (items.some(a => a.k === 'op' && a.v === '→')) throw new ExportError('evaluación simbólica (→): Mathcad la escribe distinto');
    const last = items[items.length - 1];
    const isEval = !!last && last.k === 'op' && last.v === '=';
    const body = isEval ? items.slice(0, -1) : items;
    const d = body.findIndex(a => a.k === 'op' && a.v === ':=');
    const unitX = r.unit?.items.length ? this.expr(r.unit.items).x : PH;
    const evalOf = x => `<ml:eval>${x}<ml:unitOverride>${unitX}</ml:unitOverride></ml:eval>`;
    if (d >= 0) {
      const lhs = body.slice(0, d), rhs = body.slice(d + 1);
      if (!lhs.length || !rhs.length) throw new ExportError('definición incompleta');
      const t = tokens(lhs);
      const sub = t[1]?.t === 'box' && t[1].a.k === 'sub' ? t[1].a.rows.s : null;
      const n = sub ? 2 : 1;
      if (t[0]?.t === 'id' && t.length === n + 1 && t[n].t === 'box' && t[n].a.k === 'paren') {
        // función: f(x, y) := …
        const params = splitTop(t[n].a.rows.a.items).map(p => this.boundVar(p));
        const rhsX = this.withLocals(params.map(p => p.key), () => this.top(rhs));
        const fn = `<ml:function>${this.idXml(t[0].v, sub, 'VARIABLE')}<ml:boundVars>${params.map(p => p.x).join('')}</ml:boundVars></ml:function>`;
        return `<ml:define>${fn}${isEval ? evalOf(rhsX.x) : rhsX.x}</ml:define>`;
      }
      let lhsX;
      if (t[0]?.t === 'id' && t.length === n) lhsX = this.idXml(t[0].v, sub, 'VARIABLE');
      else if (t[0]?.t === 'id' && t.length === n + 1 && t[n].t === 'box' && t[n].a.k === 'idx') lhsX = this.expr(lhs).x;   // v[i := …
      else if (t.length === 1 && t[0].t === 'box' && t[0].a.k === 'mat') lhsX = this.expr(lhs).x;                        // [a;b] := …
      else throw new ExportError('lo de la izquierda de := no es un nombre válido');
      const rhsX = this.top(rhs);
      const show = isEval || (this.opts.evalAll && !rhsX.range && !rhsX.control);
      return `<ml:define>${lhsX}${show ? evalOf(rhsX.x) : rhsX.x}</ml:define>`;
    }
    if (!body.length) throw new ExportError('región vacía');
    if (isEval) return evalOf(this.top(body).x);
    return this.top(body).x;
  }

  // denominador hecho solo de unidades (para los ejes de un gráfico: y/cm -> y en cm)
  isUnitRow(items) {
    if (!items.length) return false;
    const ok = its => tokens(its).every(t =>
      (t.t === 'id' && UNITS.has(t.v) && !this.vars.has(t.v) && !this.isLocal(t.v)) ||
      (t.t === 'num') || (t.t === 'op' && ['·', '×', '/'].includes(t.v)) ||
      (t.t === 'box' && ['sup', 'frac', 'paren'].includes(t.a.k) && t.a.order.every(n => t.a.k === 'sup' || ok(t.a.rows[n].items))));
    return ok(items);
  }

  plotEq(items) {
    if (items.length === 1 && items[0].k === 'frac' && this.isUnitRow(items[0].rows.d.items))
      return { x: this.top(items[0].rows.n.items).x, u: this.expr(items[0].rows.d.items).x };
    return { x: items.length ? this.top(items).x : PH, u: PH };
  }
}

// ---------- analizador (precedencias de Calcpad) ----------
class Parser {
  constructor(toks, cx) { this.t = toks; this.i = 0; this.cx = cx; }
  peek() { return this.t[this.i]; }
  next() { return this.t[this.i++]; }

  parse() {
    if (!this.t.length) return { x: PH };
    const e = this.expr(0);
    if (this.i < this.t.length) {
      const t = this.peek();
      throw new ExportError(`no se esperaba «${t.t === 'box' ? t.a.k : t.v}»`);
    }
    return e;
  }

  expr(minP) {
    let left = this.unary();
    for (;;) {
      const t = this.peek();
      if (!t) break;
      if (t.t === 'op' && BIN[t.v]) {
        const [p, name] = BIN[t.v];
        if (p < minP) break;
        this.next();
        left = apply(name, left, this.expr(p + 1));
        continue;
      }
      if (startsOperand(t)) {
        // multiplicación implícita (5 kN, 2 π, 0.8(b·h)): "scale" en Mathcad
        if (5 < minP) break;
        left = apply('scale', left, this.unary());
        continue;
      }
      break;
    }
    return left;
  }

  unary() {
    const t = this.peek();
    if (t?.t === 'op' && (t.v === '−' || t.v === '+')) {
      this.next();
      const e = this.unary();
      return t.v === '−' ? apply('neg', e) : e;
    }
    return this.postfix(this.primary());
  }

  primary() {
    const t = this.next();
    const cx = this.cx;
    if (!t) throw new ExportError('falta un operando');
    switch (t.t) {
      case 'num': {
        let v = t.v;
        if (v.startsWith('.')) v = '0' + v;
        if (v.endsWith('.')) v = v.slice(0, -1);
        if (!/^\d+(\.\d+)?$/.test(v)) throw new ExportError(`número «${t.v}»`);
        return { x: `<ml:real>${v}</ml:real>`, num: true };
      }
      case 'str': return { x: `<ml:str xml:space="preserve">${esc(t.v)}</ml:str>` };
      case 'id': {
        let sub = null;
        if (this.peek()?.t === 'box' && this.peek().a.k === 'sub') sub = this.next().a.rows.s;
        if (this.peek()?.t === 'box' && this.peek().a.k === 'paren') return cx.call(t.v, sub, this.next().a.rows.a.items);
        return cx.ident(t.v, sub, t.u);
      }
      case 'sym':
        if (t.v === '?') throw new ExportError('hay un hueco sin llenar');
        return cx.ident(t.v, null);
      case 'box': return cx.box(t.a);
      case 'op': throw new ExportError(`«${t.v}» sin operando`);
    }
    throw new ExportError('ficha desconocida');
  }

  postfix(e) {
    for (;;) {
      const t = this.peek();
      if (!t) break;
      if (t.t === 'box' && t.a.k === 'sup') { this.next(); e = this.cx.power(e, t.a.rows.e.items); continue; }
      if (t.t === 'box' && t.a.k === 'idx') {
        this.next();
        // A[i  -> (indexer A i);  A[i,j  -> (indexer A (sequence i j))
        const idx = splitTop(t.a.rows.i.items).map(p => this.cx.expr(p));
        e = apply('indexer', e, idx.length > 1 ? { x: `<ml:sequence>${idx.map(v => v.x).join('')}</ml:sequence>` } : idx[0]);
        continue;
      }
      if (t.t === 'box' && t.a.k === 'sub') { this.next(); continue; }   // subíndice suelto: Calcpad lo ignora
      if (t.t === 'op' && t.v === '!') { this.next(); e = apply('factorial', e); continue; }
      if (t.t === 'sym' && t.v === '%') { this.next(); e = apply('percent', e); continue; }
      if (t.t === 'sym' && t.v === '°') { this.next(); e = apply('scale', e, this.cx.unit('°')); continue; }
      break;
    }
    return e;
  }
}

// ---------- textos (HTML -> FlowDocument de WPF) ----------
const BLOCKS = new Set(['div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'blockquote', 'pre', 'table', 'tr']);

function cssColor(c) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(c || '');
  if (!m) return null;
  if (m[4] !== undefined && +m[4] === 0) return null;
  return '#FF' + [m[1], m[2], m[3]].map(v => (+v).toString(16).padStart(2, '0')).join('').toUpperCase();
}
const firstFamily = f => (f || '').split(',')[0].trim().replace(/^["']|["']$/g, '') || 'Tahoma';
const px = v => +(+v).toFixed(4);

// Recorre el HTML ya maquetado (estilos calculados) y arma párrafos con sus "Run".
function textToXaml(r, sheet, note) {
  const host = sheet.layer || document.body;
  const wrap = document.createElement('div');
  // ancho como en la hoja: fijo si el texto lo tiene, si no se ajusta al contenido (hasta el margen)
  wrap.style.cssText = 'position:absolute;left:-10000px;top:0;visibility:hidden;' +
    (r.w ? `width:${r.w}px` : `width:max-content;max-width:${Math.max(40, PAGE.cw - r.x)}px`);
  wrap.className = 'region text';
  const d = document.createElement('div');
  d.className = 'tx';
  d.innerHTML = r.html || '';
  wrap.append(d);
  host.append(wrap);
  try {
    const base = getComputedStyle(d);
    const def = {
      family: firstFamily(base.fontFamily), size: px(parseFloat(base.fontSize) || 14.67),
      color: cssColor(base.color) || '#FF000000'
    };
    const paras = [];
    let cur = null;
    const para = attrs => { cur = { attrs, runs: [] }; paras.push(cur); return cur; };
    const runAttrs = el => {
      const cs = getComputedStyle(el);
      const a = [];
      if ((+cs.fontWeight || 400) >= 600) a.push('FontWeight="Bold"');
      if (cs.fontStyle === 'italic' || cs.fontStyle === 'oblique') a.push('FontStyle="Italic"');
      let under = false, va = null;
      for (let e = el; e && e !== d; e = e.parentElement) {
        const s = getComputedStyle(e);
        if ((s.textDecorationLine || s.textDecoration || '').includes('underline')) under = true;
        if (!va && (s.verticalAlign === 'sub' || s.verticalAlign === 'super')) va = s.verticalAlign;
      }
      if (under) a.push('TextDecorations="Underline"');
      if (va) a.push(`BaselineAlignment="${va === 'sub' ? 'Subscript' : 'Superscript'}"`);
      const fam = firstFamily(cs.fontFamily);
      if (fam !== def.family) a.push(`FontFamily="${esc(fam)}"`);
      const size = px(parseFloat(cs.fontSize));
      if (size && Math.abs(size - def.size) > 0.05) a.push(`FontSize="${size}"`);
      const col = cssColor(cs.color);
      if (col && col !== def.color) a.push(`Foreground="${col}"`);
      const bg = cssColor(cs.backgroundColor);
      if (bg) a.push(`Background="${bg}"`);
      return a.join(' ');
    };
    const blockAttrs = el => {
      const cs = getComputedStyle(el);
      const a = [];
      const al = { center: 'Center', right: 'Right', justify: 'Justify', end: 'Right' }[cs.textAlign];
      if (al) a.push(`TextAlignment="${al}"`);
      return a;
    };
    const walk = (node, battrs) => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) {
          const text = c.nodeValue.replace(/\s+/g, ' ');
          if (!text) continue;
          if (!cur) para(battrs);
          const ra = runAttrs(c.parentElement);
          cur.runs.push(`<Run${ra ? ' ' + ra : ''}>${esc(text)}</Run>`);
          continue;
        }
        if (c.nodeType !== 1) continue;
        const tag = c.tagName.toLowerCase();
        if (tag === 'br') { if (!cur) para(battrs); cur.runs.push('<LineBreak />'); continue; }
        if (tag === 'img') { note('imagen dentro de un texto'); continue; }
        if (tag === 'script' || tag === 'style') continue;
        if (BLOCKS.has(tag)) {
          cur = null;
          const ba = [...battrs.filter(x => !x.startsWith('TextAlignment')), ...blockAttrs(c)];
          if (tag === 'li') { para(ba).runs.push('<Run>• </Run>'); }
          walk(c, ba);
          cur = null;
          continue;
        }
        walk(c, battrs);
      }
    };
    walk(d, blockAttrs(d));
    const body = paras.map(p => {
      while (p.runs.length && p.runs[p.runs.length - 1] === '<LineBreak />') p.runs.pop();
      const a = p.attrs.length ? ' ' + p.attrs.join(' ') : '';
      return `<Paragraph${a}>${p.runs.join('')}</Paragraph>`;
    }).join('') || '<Paragraph />';
    const section = `<Section xmlns="${NS_WPF}" xml:space="preserve" TextAlignment="Left" LineHeight="Auto" IsHyphenationEnabled="False" xml:lang="es-es" ` +
      `FlowDirection="LeftToRight" FontFamily="${esc(def.family)}" FontStyle="Normal" FontWeight="Normal" FontStretch="Normal" FontSize="${def.size}" Foreground="${def.color}">${body}</Section>`;
    return { section, def, width: Math.ceil(wrap.offsetWidth || 0) + 4 };
  } finally {
    wrap.remove();
  }
}

async function xamlPackage(section) {
  return makeZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xaml" ContentType="application/vnd.ms-wpf.xaml+xml" /><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" /></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Type="http://schemas.microsoft.com/wpf/2005/10/xaml/entry" Target="/Xaml/Document.xaml" Id="R0a1b2c3d4e5f6071" /></Relationships>' },
    { name: 'Xaml/Document.xaml', data: section }
  ]);
}

// ---------- imágenes ----------
async function pngBytes(src) {
  const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(src || '');
  if (m && m[1] === 'image/png' && m[2]) {
    const bin = atob(m[3]);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // otro formato: se pasa a PNG con un canvas
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext('2d').drawImage(img, 0, 0);
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

// Formato de una región: decimales/notación (resultFormat) y letra/colores (formattingOverride).
function resultFormat(f) {
  if (!f || f.decimals == null && !f.notation && f.trailingZeros == null && f.expThreshold == null) return '';
  const tag = { decimal: 'decimal', scientific: 'scientific', engineering: 'engineering' }[f.notation] || 'general';
  const exp = tag === 'general' && f.expThreshold != null ? ` exponential-threshold="${f.expThreshold}"` : '';
  return `<resultFormat><${tag} precision="${Math.max(0, Math.min(15, f.decimals ?? 3))}" show-trailing-zeros="${!!f.trailingZeros}"${exp} radix="dec" imaginary-value="${f.imag === 'j' ? 'j' : 'i'}" /></resultFormat>`;
}
function formatting(st) {
  if (!st) return '';
  const a = [];
  const col = c => /^#[0-9a-f]{6}$/i.test(c || '') ? '#FF' + c.slice(1).toUpperCase() : null;
  if (st.font) a.push(`FontFamily="${esc(st.font)}"`);
  if (st.size) a.push(`FontSize="${num(st.size * 0.75)}"`);      // MathPad en px, Mathcad en puntos
  if (col(st.color)) a.push(`ForegroundColor="${col(st.color)}"`);
  if (col(st.bg)) a.push(`BackgroundColor="${col(st.bg)}"`);
  return a.length ? `<formattingOverride ${a.join(' ')} />` : '';
}

// ---------- hoja completa ----------
// Última exportación (para pruebas): qué región de Mathcad corresponde a cada región de MathPad.
export let lastExport = null;

export async function exportMcdx(sheet, opts = {}) {
  const cx = new Cx(sheet, opts);
  const regions = sheet.regions;
  const byId = new Map(regions.map(r => [r.id, r]));
  const children = new Map();
  for (const r of regions) {
    const parent = r.area && byId.get(r.area)?.type === 'area' ? r.area : '';
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(r);
  }
  const rels = [];          // relaciones de worksheet.xml
  const parts = [];         // partes extra del paquete
  const map = [];           // región de Mathcad -> región de MathPad
  const notes = [];
  let regionId = 0, resultRef = 0, flowSeq = 0, imgSeq = 0;
  const relId = () => 'R' + (rels.length + 1).toString(16).padStart(16, '0');

  const textPart = async (r, ox, oy, html, width, extraNote) => {
    const tr = textToXaml({ ...r, html }, sheet, n => notes.push(n));
    const pkg = await xamlPackage(tr.section);
    const id = relId();
    const name = `/mathcad/xaml/FlowDocument${flowSeq++}.XamlPackage`;
    rels.push(`<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/flowDocument" Target="${name}" Id="${id}" />`);
    parts.push({ name: name.slice(1), data: pkg, store: true });
    const w = Math.max(20, Math.min(width || tr.width || 200, PAGE.cw - r.x + 40));
    const rid = regionId++;
    map.push({ region: rid, id: r.id, type: extraNote ? 'note' : 'text' });
    return `<region region-id="${rid}" width="${num(w)}" top="${num(r.y - oy)}" left="${num(r.x - ox)}"><text item-idref="${id}">` +
      `<FlowDocument xmlns="${NS_WPF}" FontFamily="${esc(tr.def.family)}" FontStyle="Normal" FontWeight="Normal" FontSize="${tr.def.size}" Foreground="${tr.def.color}" Background="#00FFFFFF" TextAlignment="Left" xml:lang="es-es" Typography.Variants="Normal" />` +
      `</text></region>`;
  };

  // Lo que no se puede exportar queda escrito en la hoja.
  const warnRegion = (r, ox, oy, what) => {
    notes.push(what);
    return textPart({ ...r, w: null }, ox, oy, `<div><span style="color:#c00000">⚠ MathPad no pudo exportar: ${escHtml(what)}</span></div>`, null, true);
  };
  const escHtml = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const asText = r => { try { return sheet.atomsToText ? sheet.atomsToText(r.root.items) : ''; } catch { return ''; } };

  const emit = async (r, ox, oy) => {
    const top = num(r.y - oy), left = num(r.x - ox);
    if (r.type === 'math') {
      let xml;
      const pending = [];
      cx.note = msg => pending.push(msg);
      try {
        xml = cx.math(r);
      } catch (e) {
        if (!(e instanceof ExportError)) console.error(e);
        return warnRegion(r, ox, oy, `${asText(r)} (${e.message})`);
      } finally {
        cx.note = null;
      }
      const rid = regionId++;
      map.push({ region: rid, id: r.id, type: 'math', resultRef, evaluated: xml.includes('<ml:eval>') });
      const dis = r.disabled ? ' disable-calc="true"' : '';
      let out = `<region region-id="${rid}" top="${top}" left="${left}"><math resultRef="${resultRef++}"${dis}>${xml}${resultFormat(r.fmt)}${formatting(r.style)}</math></region>`;
      // lo que se exportó a medias (p. ej. una casilla convertida en su valor) se avisa al lado
      if (pending.length) {
        notes.push(...pending);
        const w = r.el?.offsetWidth || 120;
        out += await textPart({ ...r, x: Math.min(r.x + w + 12, PAGE.cw - 120), w: null }, ox, oy,
          `<div><span style="color:#c00000">⚠ ${escHtml(pending.join('; '))}</span></div>`, null, true);
      }
      return out;
    }
    if (r.type === 'text') return textPart(r, ox, oy, r.html, r.w);
    if (r.type === 'image') {
      try {
        const bytes = await pngBytes(r.src);
        const id = relId();
        const name = `/mathcad/media/Image${++imgSeq}.png`;
        rels.push(`<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${name}" Id="${id}" />`);
        parts.push({ name: name.slice(1), data: bytes });   // se comprime solo si achica (hay PNG sin comprimir)
        const rid = regionId++;
        map.push({ region: rid, id: r.id, type: 'image' });
        return `<region region-id="${rid}" height="${num(r.h)}" width="${num(r.w)}" top="${top}" left="${left}"><picture><png item-idref="${id}" display-width="${num(r.w)}" display-height="${num(r.h)}" /></picture></region>`;
      } catch (e) {
        return warnRegion(r, ox, oy, 'una imagen (' + e.message + ')');
      }
    }
    if (r.type === 'plot') {
      try {
        const f = r.f;
        const x = f.x.items;
        const free = tokens(x).length === 1 && tokens(x)[0].t === 'id' && !cx.vars.has(tokens(x)[0].v) ? [tokens(x)[0].v] : [];
        const { xs, ys } = cx.withLocals(free, () => ({
          xs: cx.plotEq(x),
          ys: splitTop(f.ys.items).filter(p => p.length).map(p => cx.plotEq(p))
        }));
        if (!ys.length) throw new ExportError('gráfico sin funciones');
        const lim = k => f[k].items.length ? cx.expr(f[k].items).x : null;
        const eq = e => `<plotEquation><math>${e.x}</math><math>${e.u}</math></plotEquation>`;
        const pf = r.pf || {};
        const dom = (a, b, log) => `<xyDomain scale-type="${log ? 'logarithmic' : 'linear'}" auto-scale="${a && b ? 'false' : 'true'}"><startValue>${a || PH}</startValue><endValue>${b || PH}</endValue></xyDomain>`;
        const axisBits = `<axisGrid><gridFrequency>10</gridFrequency><gridLabels display="true" /><gridLines /><tickMarks display="true" /></axisGrid><axisLabel />`;
        const colors = ['#FF00008B', '#FFC00000', '#FF008000', '#FFFF8C00', '#FF800080', '#FF008B8B'];
        // estilo de cada traza (Formato del gráfico de MathPad): color, grosor, línea y marcador
        const traces = ys.map((_, i) => {
          const t = pf.traces?.[i] || {};
          const color = /^#[0-9a-f]{6}$/i.test(t.color || '') ? '#FF' + t.color.slice(1).toUpperCase() : colors[i % colors.length];
          const weight = Math.max(1, Math.min(4, Math.round(t.width ?? 1)));
          const style = { dash: 'Dash', dot: 'Dot', dashdot: 'DashDot' }[t.dash] || 'Solid';
          // Mathcad acepta symbol none/circle/triangle/plus/star (box, square, x no: no abre el archivo)
          // y como tipo de traza solo "lines" de los probados (points tampoco): sin línea no se puede.
          const symbol = { circle: 'circle', square: 'circle', triangle: 'triangle', cross: 'plus' }[t.marker] || 'none';
          return `<trace resultRef="${resultRef++}"><traceStyle color="${color}" symbol="${symbol}" line-weight="${weight}" line-style="${style}">lines</traceStyle></trace>`;
        }).join('');
        const rid = regionId++;
        map.push({ region: rid, id: r.id, type: 'plot' });
        // Mathcad calcula el tamaño del gráfico restando al de la región los rótulos de los ejes
        // (medido: ~246 x ~113 px con una curva corta); sin width/height en la región, Mathcad se cuelga.
        const ychars = Math.max(...splitTop(f.ys.items).map(p => (sheet.atomsToText?.(p) || '').length), 7);
        const pad = [246 + (ychars - 7) * 10, 113 + 38 * (ys.length - 1)];
        return `<region region-id="${rid}" height="${num(r.h + pad[1])}" width="${num(r.w + pad[0])}" top="${top}" left="${left}"><plot><xyPlot><title /><legend />` +
          `<traces>${traces}</traces><graph-size width="${num(r.w)}" height="${num(r.h)}" /><axes>` +
          `<xAxis rank="1" legend-position="AxisAttachedBottomRight"><axisLine position="origin" />${axisBits}<plotEquations>${eq(xs)}</plotEquations>${dom(lim('xmin'), lim('xmax'), pf.xlog)}</xAxis>` +
          `<yAxis rank="1" legend-position="AxisAttachedTopLeft"><axisLine position="ticknumberlock" />${axisBits}<plotEquations>${ys.map(eq).join('')}</plotEquations>${dom(lim('ymin'), lim('ymax'), pf.ylog)}</yAxis>` +
          `</axes></xyPlot></plot></region>`;
      } catch (e) {
        if (!(e instanceof ExportError)) console.error(e);
        return warnRegion(r, ox, oy, `un gráfico (${e.message})`);
      }
    }
    if (r.type === 'table') {
      // Tabla de entrada: cada columna define un vector (nombre := [valores]·unidad), como en MathPad.
      let out = '';
      const cols = (r.cols || []).filter(c => c.name?.trim() && c.vals?.some(v => String(v).trim()));
      for (const [j, c] of cols.entries()) {
        const [base, ...subp] = c.name.trim().split('_');
        const name = [...[...base].map(ch), ...(subp.length ? [box('sub', { s: [...subp.join(',')].map(ch) })] : [])];
        // celdas con fórmula (=…): va el valor calculado; vacías intermedias: 0 (para no desalinear filas)
        const n = Math.max(...cols.map(x => { let k = x.vals.length; while (k && !String(x.vals[k - 1]).trim()) k--; return k; }));
        const vals = Array.from({ length: n }, (_, i) => {
          const v = String(c.vals[i] ?? '').trim();
          if (!v) return '0';
          if (!v.startsWith('=')) return v;
          const re = sheet.results?.get(`${r.id}:f${i}_${r.cols.indexOf(c)}`)?.re?.[0];
          return Number.isFinite(re) ? String(+re.toPrecision(12)) : '0';
        });
        const mat = matrix(vals.length, 1, vals.map(v => newRow(atomsFromText(v))));
        const items = [...name, { k: 'op', v: ':=' }, mat, ...(c.unit?.trim() ? atomsFromText(c.unit.trim()) : [])];
        try {
          const xml = cx.math({ root: { items }, unit: { items: [] } });
          const rid = regionId++;
          map.push({ region: rid, id: `${r.id}:c${j}`, type: 'table' });
          out += `<region region-id="${rid}" top="${top}" left="${num(Math.min(r.x - ox + j * 170, PAGE.cw - 120))}"><math resultRef="${resultRef++}">${xml}</math></region>`;
        } catch (e) {
          out += await warnRegion({ ...r, x: r.x + j * 170 }, ox, oy, `la columna «${c.name}» de una tabla (${e.message})`);
        }
      }
      return out;
    }
    if (r.type === 'solve') {
      // Bloque de solución: valores de prueba, restricciones y solucionador (find, minerr…), apilados.
      try {
        const lines = row => { const p = row?.items.find(a => a.k === 'prog'); return (p ? progLines(p) : [row?.items || []]).filter(l => l.length); };
        const tall = items => Math.max(1, ...items.filter(a => a.k === 'mat').map(a => a.nr), ...items.filter(a => a.k === 'prog').map(a => a.n || 1));
        let inner = '', yy = 19, w = 200;
        for (const [k, cat] of [['g', 'guess-value'], ['c', 'constraint'], ['s', 'solver']]) {
          for (const items of lines(r.f[k])) {
            const xml = cx.math({ root: { items }, unit: { items: [] } });
            const rid2 = regionId++;
            map.push({ region: rid2, id: `${r.id}:${k}`, type: 'solve-line' });
            inner += `<region region-id="${rid2}" top="${yy}" left="30" solve-block-category="${cat}"><math resultRef="${resultRef++}">${xml}</math></region>`;
            yy += 22 * tall(items) + 18;
            w = Math.max(w, 60 + 9 * (sheet.atomsToText?.(items) || '').length);
          }
          yy += 10;
        }
        const rid = regionId++;
        map.push({ region: rid, id: r.id, type: 'solve' });
        return `<region region-id="${rid}" height="${num(yy + 10)}" width="${num(Math.min(w, PAGE.cw - r.x))}" top="${top}" left="${left}"><solveblock><regions>${inner}</regions></solveblock></region>`;
      } catch (e) {
        if (!(e instanceof ExportError)) console.error(e);
        return warnRegion(r, ox, oy, `un bloque de solución (${e.message})`);
      }
    }
    if (r.type === 'area') {
      const inner = await emitList(children.get(r.id) || [], 0, r.y);
      const rid = regionId++;
      map.push({ region: rid, id: r.id, type: 'area' });
      const h = Math.max(1, r.h || 1);
      return r.collapsed
        ? `<region region-id="${rid}" height="1" width="${num(PAGE.cw)}" top="${top}" left="0"><Area IsCollapsed="true" AreaHeight="${num(h)}"><regions>${inner}</regions></Area></region>`
        : `<region region-id="${rid}" height="${num(h)}" width="${num(PAGE.cw)}" top="${top}" left="0"><Area AreaHeight="1"><regions>${inner}</regions></Area></region>`;
    }
    return warnRegion(r, ox, oy, `una región de tipo «${r.type}»`);
  };

  const emitList = async (list, ox, oy) => {
    const sorted = [...list].sort((a, b) => (a.y - b.y) || (a.x - b.x));
    let out = '';
    for (const r of sorted) out += await emit(r, ox, oy);
    return out;
  };

  const body = await emitList(children.get('') || [], 0, 0);
  lastExport = { map, notes };

  const s = sheet.settings || {};
  const worksheet = `<?xml version="1.0" encoding="utf-8"?><worksheet xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ve="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:ws="http://schemas.mathsoft.com/worksheet50" xmlns:ml="http://schemas.mathsoft.com/math50" xmlns:u="http://schemas.mathsoft.com/units10" xmlns:p="http://schemas.mathsoft.com/provenance10" xmlns="http://schemas.mathsoft.com/worksheet50"><regions>${body}</regions></worksheet>`;
  const contentTypes = '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="xml" ContentType="application/vnd.openxmlformats-officedocument.mathprocessingml.mathcad.main+xml" />' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />' +
    '<Default Extension="XamlPackage" ContentType="application/zip" /><Default Extension="png" ContentType="image/png" />' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml" />' +
    '<Override PartName="/docProps/app.xml" ContentType="application/mathcad.extended-properties+xml" />' +
    '<Override PartName="/mathcad/settings/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.mathprocessingml.mathcad.settings.presentation+xml" />' +
    '<Override PartName="/mathcad/settings/calculation.xml" ContentType="application/vnd.openxmlformats-officedocument.mathprocessingml.mathcad.settings.calculation+xml" /></Types>';
  const pkgRels = '<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="/mathcad/worksheet.xml" Id="R0000000000000001" />' +
    '<Relationship Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="/docProps/core.xml" Id="R0000000000000002" /></Relationships>';
  const app = '<?xml version="1.0" encoding="utf-8"?><properties xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns="http://schemas.mathsoft.com/extended-properties">' +
    '<appVersion>11.0.0.0</appVersion><serializationVersion architecture="x64" Culture="es-419" UiCulture="es-ES">11.0.0.1</serializationVersion><engineVersion>11.0.0.21</engineVersion><build>2025.03.10.001</build>' +
    '<schemaPropertiesList><schemaProperties name="App" version="1.3.4" /><schemaProperties name="Calculation" version="1.11.0" /><schemaProperties name="Integration" version="1.3.1" />' +
    '<schemaProperties name="Math" version="5.10.9" /><schemaProperties name="Presentation" version="1.11.0" /><schemaProperties name="Provenance" version="1.3.1" />' +
    '<schemaProperties name="Result" version="1.8.1" /><schemaProperties name="SimpleTypes" version="1.3.1" /><schemaProperties name="Units" version="12.3.1" />' +
    '<schemaProperties name="Worksheet" version="5.10.7" /></schemaPropertiesList></properties>';
  const core = '<?xml version="1.0" encoding="utf-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties">' +
    '<dc:creator xmlns:dc="http://purl.org/dc/elements/1.1/">MathPad</dc:creator><cp:revision>1</cp:revision></cp:coreProperties>';
  const calc = '<?xml version="1.0" encoding="utf-8"?><calculation cache-worksheet="true" xmlns="http://schemas.ptc.com/mathcad/settings/calculation10">' +
    `<builtInVariables array-origin="${s.origin === 1 ? 1 : 0}" convergence-tolerance="0.001" constraint-tolerance="0.001" prn-col-width="8" prn-precision="4" random-seed="1" />` +
    '<calculationBehavior automatic-recalculation="true" strings-use-origin="false" matrix-strict-singularity-check="false" exact-boolean="true" units-in-symbolics="false" constants-in-symbolics="false" symbolic-engine="axiom" />' +
    '<units><currentUnitSystem name="si" /></units></calculation>';
  // Estilos del documento de MathPad (Formato) -> estilos de Mathcad. El tipo de letra matemático se deja el
  // de Mathcad (sus operadores no salen bien con otros); se pasan tamaño, color, negrita y cursiva.
  const st = sheet.styles || {};
  const argb = c => /^#[0-9a-f]{6}$/i.test(c || '') ? '#FF' + c.slice(1).toUpperCase() : null;
  const msize = num(st.math?.size || 14.666666666666668);
  const font = 'Ptc.Controls.Core;component/Fonts/#Mathcad UniMath Prime';
  const mstyle = (n, k, w, it, c) => {
    const o = st[k] || {};
    return `<mathStyle name="${n}" font-family="${font}" font-size="${msize}" font-weight="${o.bold ?? w ? 'Bold' : 'Normal'}" ` +
      `font-style="${o.italic ?? it ? 'Italic' : 'Normal'}" color="${argb(o.color) || c}" font-stretch="Normal" />`;
  };
  const tstyle = (n, k, size, fg, bold) => {
    const o = st[k] || {};
    const fam = o.font || st.text?.font || 'Tahoma';
    return `<textStyle name="${n}" style-key="${n}" based-on-key="" font-family="${esc(fam)}" font-weight="${o.bold ?? bold ? 'Bold' : 'Normal'}" ` +
      `font-size="${num(o.size || size)}" font-style="Normal" background="#00FFFFFF" foreground="${argb(o.color) || fg}" marker-style="None" text-indent="0" text-align="Left" />`;
  };
  const pg = s.page || {};
  const paper = { A4: 'A4', A3: 'A3', A5: 'A5', Carta: 'Letter', Oficio: 'Legal' }[pg.paper] || 'A4';
  // Rejilla fina (0,25 cm, como MathPad): con la estándar Mathcad mueve cada región a múltiplos de 0,5 cm al abrir.
  // Márgenes estrechos (1,25 cm): caben los de MathPad (1,5 cm por omisión).
  const pres = '<?xml version="1.0" encoding="utf-8"?><presentation xmlns:ws="http://schemas.mathsoft.com/worksheet50" xmlns="http://schemas.ptc.com/mathcad/settings/presentation10">' +
    `<pageModel paper-code="${paper}" grid-size="Fine" orientation="${pg.landscape ? 'Landscape' : 'Portrait'}" margin-type="Narrow" /><mathRendering><mathStyles>` +
    mstyle('Variable', 'variable', false, true, '#FF000000') + mstyle('Unit', 'unit', false, false, '#FF00008B') + mstyle('Constant', 'constant', true, true, '#FF556B2F') +
    mstyle('Function', 'function', false, false, '#FF000000') + mstyle('System', 'number', false, false, '#FF000000') + mstyle('Keyword', 'keyword', true, false, '#FF000000') +
    '</mathStyles><formatting FontFamily="Mathcad UniMath Prime" FontSize="11" Bold="false" Italic="false" Underline="false" ForegroundColor="#FF000000" BackgroundColor="#00FFFFFF" />' +
    `<ws:results><general precision="${Math.max(0, Math.min(15, s.decimals ?? 3))}" show-trailing-zeros="${!!s.trailingZeros}" radix="dec" zero-threshold="${s.zeroThreshold ?? 15}" imaginary-value="i" exponential-threshold="${s.expThreshold ?? 3}" complex-threshold="10" xmlns="http://schemas.mathsoft.com/worksheet50" />` +
    '<matrix size="12,12" offset="0,0" show-indices="false" expand-nested-arrays="false" xmlns="http://schemas.mathsoft.com/worksheet50" /><ws:unit simplify-units="true" /></ws:results></mathRendering>' +
    '<textRendering ProofingLanguage="es-es"><textStyles>' +
    tstyle('Heading 1', 'h1', 21.3333333333333, '#FF2E3192', false) + tstyle('Heading 2', 'h2', 17.3333333333333, '#FF2E3192', false) +
    tstyle('Heading 3', 'h3', 16, '#FF2E3192', true) + tstyle('Normal', 'text', 14.666666666666668, '#FF000000', false) +
    '</textStyles></textRendering></presentation>';
  const wsRels = `<?xml version="1.0" encoding="utf-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`;

  return makeZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: pkgRels },
    { name: 'docProps/app.xml', data: app },
    { name: 'docProps/core.xml', data: core },
    { name: 'mathcad/worksheet.xml', data: worksheet },
    { name: 'mathcad/_rels/worksheet.xml.rels', data: wsRels },
    { name: 'mathcad/settings/calculation.xml', data: calc },
    { name: 'mathcad/settings/presentation.xml', data: pres },
    ...parts
  ]);
}
