// Importa hojas de Mathcad Prime (.mcdx): convierte el XML de cada región al modelo visual.
import { newRow, ch, op, box, matrix, program, rowToJSON } from './model.js';

const kids = e => [...e.children];
const chars = s => [...s].map(c => c === "'" || c === '´' || c === '`' ? ch('′') : c === '-' ? op('−') : ch(c));

// Unidades de Mathcad que en Calcpad se escriben distinto.
const UNIT_MAP = { tonnef: 'tf', tonf: 'tf', tonne: 't', gm: 'gm', hr: 'h', sec: 's', kph: 'km/h', lbm: 'lb', liter: 'L', mL: 'mL' };

const BOOL = { equal: '≡', lessThan: '<', greaterThan: '>', lessOrEqual: '≤', greaterOrEqual: '≥', notEqual: '≠', and: '∧', or: '∨' };

export function importMcdx(xml, parts = {}, calcXml = null) {
  const d = new DOMParser().parseFromString(xml, 'application/xml');
  if (d.querySelector('parsererror')) throw new Error('El XML de la hoja de Mathcad está dañado.');
  const warnings = [];
  const regions = [];
  // Las regiones dentro de un área plegable tienen coordenadas relativas al área.
  // Un área plegable de Mathcad se importa como línea de área + sus regiones (ocultas si está contraída).
  const list = [];
  let areaSeq = 0, ridSeq = 0;   // rid: número de resultado de Mathcad (result.xml), en orden del XML
  const collect = (container, ox, oy, area) => {
    for (const reg of kids(container).filter(k => k.localName === 'region')) {
      const x = ox + (+reg.getAttribute('left') || 0), y = oy + (+reg.getAttribute('top') || 0);
      const body = reg.firstElementChild;
      if (body && (body.localName === 'math' || body.localName === 'plot' || body.localName === 'excelComponent')) {
        // Mathcad numera sus resultados: <math resultRef="N">; si falta, por orden de aparición
        const rr = body.getAttribute('resultRef');
        reg.rid = rr !== null ? +rr : ridSeq;
        ridSeq++;
      }
      if (body?.localName === 'excelComponent') {
        // componente de Excel: sus regiones leen celdas del libro incrustado (valores ya calculados)
        const inner = kids(body).find(k => k.localName === 'regions');
        const tbl = inner && [...inner.getElementsByTagName('excelTable')][0];
        const cells = parts[tbl?.getAttribute('item-idref')]?.excel || {};
        regions.push({ type: 'text', x, y, html: '<div style="color:#1f5fae">▦ Componente de Excel (se usan los valores guardados en el libro)</div>', area });
        if (inner) for (const r2 of kids(inner).filter(k => k.localName === 'region')) {
          const b2 = r2.firstElementChild;
          if (b2?.localName === 'math') { r2.rid = b2.getAttribute('resultRef') !== null ? +b2.getAttribute('resultRef') : ridSeq; ridSeq++; list.push({ x: x + (+r2.getAttribute('left') || 0), y: y + 20 + (+r2.getAttribute('top') || 0) * 0.3, body: b2, reg: r2, area, excel: cells }); }
        }
      } else if (body?.localName === 'solveblock') {
        // las regiones de dentro del bloque también llevan número de resultado en Mathcad
        const inner = kids(body).find(k => k.localName === 'regions');
        if (inner) ridSeq += kids(inner).filter(k => k.localName === 'region' && k.firstElementChild?.localName === 'math').length;
        list.push({ x, y, body, reg, area });
      } else if (body?.localName === 'Area' || body?.localName === 'area') {
        const id = 'area' + (++areaSeq);
        const collapsed = body.getAttribute('IsCollapsed') === 'true';
        // abierta: la altura real es la de la región (AreaHeight vale 1); cerrada: AreaHeight
        const ah = collapsed ? +body.getAttribute('AreaHeight') : +reg.getAttribute('height') || +reg.getAttribute('actualHeight');
        regions.push({ id, type: 'area', x: 0, y, h: ah > 2 ? ah : 40, collapsed, area });
        const inner = kids(body).find(k => k.localName === 'regions');
        if (inner) collect(inner, x, y, id);
      } else if (body) list.push({ x, y, body, reg, area });
    }
  };
  const top = kids(d.documentElement).find(k => k.localName === 'regions');
  if (top) collect(top, 0, 0);
  for (const { x, y, body, reg, area, excel } of list) {
    const before = regions.length;
    try {
      if (body.localName === 'solveblock') {
        regions.push(solveRegion(body, x, y, warnings));
      } else if (body.localName === 'math') {
        const ctx = { unit: [], warnings, excel };
        const expr = kids(body).find(k => k.namespaceURI?.includes('math50'));
        if (!expr) continue;
        const atoms = conv(expr, ctx);
        const fo = kids(body).find(k => k.localName === 'formattingOverride');
        const bg = fo?.getAttribute('BackgroundColor');
        const style = bg && /^#[0-9A-F]{8}$/i.test(bg) && !bg.startsWith('#00') ? { bg: '#' + bg.slice(3) } : undefined;
        regions.push({ type: 'math', x, y, root: rowToJSON(newRow(atoms)), unit: rowToJSON(newRow(ctx.unit)), style });
      } else if (body.localName === 'text') {
        const idref = body.getAttribute('item-idref');
        let html = parts[idref]?.xaml ? xamlToHtml(parts[idref].xaml) : '';
        if (!html && body.firstElementChild) html = xamlToHtml(new XMLSerializer().serializeToString(body.firstElementChild));
        if (html.replace(/<[^>]+>/g, '').trim()) regions.push({ type: 'text', x, y, w: +reg.getAttribute('width') || null, html });
      } else if (body.localName === 'picture') {
        const img = body.firstElementChild;
        const src = parts[img?.getAttribute('item-idref')]?.image;
        if (src) regions.push({ type: 'image', x, y, w: +img.getAttribute('display-width') || 200, h: +img.getAttribute('display-height') || 150, src });
        else warnings.push('imagen');
      } else if (body.localName === 'plot') {
        const p = plotRegion(body, x, y, warnings);
        if (p) regions.push(p);
      } else warnings.push(body.localName);
    } catch (e) {
      warnings.push(body.localName + ': ' + e.message);
    }
    for (let i = before; i < regions.length; i++) { if (area) regions[i].area = area; if (reg.rid !== undefined) regions[i].rid = reg.rid; }
  }
  // ajustes de cálculo de la hoja: ORIGIN (array-origin)
  const settings = {};
  const og = calcXml && /array-origin="(-?\d+)"/.exec(calcXml);
  settings.origin = og ? +og[1] : 0;
  return { format: 'mathpad', version: 1, settings, regions, warnings };
}

function idAtoms(e, inUnit) {
  let main = '', sub = '';
  const walk = n => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) main += c.nodeValue;
      else if (c.localName === 'Subscript') sub += c.textContent;
      else walk(c);
    }
  };
  walk(e);
  main = main.trim();
  if (e.getAttribute('labels') === 'UNIT' && UNIT_MAP[main]) main = UNIT_MAP[main];
  // En Mathcad el radián es adimensional (vale 1).
  if (main === 'rad' && !sub && !inUnit && e.getAttribute('labels') !== 'VARIABLE') return chars('1');
  const out = chars(main).map(a => a.k === 'op' ? ch('_') : a);
  if (e.getAttribute('labels') === 'UNIT') for (const a of out) a.u = 1;
  if (sub.trim()) out.push(box('sub', { s: [...sub.trim()].map(c => ch(c === "'" || c === '´' ? '′' : c)) }));
  return out;
}

function conv(e, ctx) {
  const k = kids(e);
  switch (e.localName) {
    case 'define': return [...conv(k[0], ctx), op(':='), ...conv(k[1], ctx)];
    case 'localDefine': return [...conv(k[0], ctx), op('←'), ...conv(k[1], ctx)];
    case 'eval': {
      const uo = k.find(x => x.localName === 'unitOverride');
      if (uo?.firstElementChild) ctx.unit = conv(uo.firstElementChild, { ...ctx, inUnit: true });
      return [...conv(k[0], ctx), op('=')];
    }
    case 'id': return idAtoms(e, ctx.inUnit);
    case 'real': return chars(e.textContent.trim());
    case 'str': return [box('str', { s: [...e.textContent.replace(/^"(.*)"$/s, '$1')].map(c => ch(c)) })];
    case 'while': {
      const [cond, ...rest] = k;
      const lines = rest.flatMap(x => x.localName === 'program' ? programLines(x, ctx) : [newRow(conv(x, ctx))]);
      return [box('while', { c: conv(cond, ctx), b: [program(lines.length ? lines : [newRow()])] })];
    }
    case 'for': {
      const [v, r, ...rest] = k;
      const lines = rest.flatMap(x => x.localName === 'program' ? programLines(x, ctx) : [newRow(conv(x, ctx))]);
      return [box('for', { v: conv(v, ctx), r: conv(r, ctx), b: [program(lines.length ? lines : [newRow()])] })];
    }
    case 'break': return [op('break')];
    case 'continue': return [op('continue')];
    case 'placeholder': return [];
    case 'parens': return [box('paren', { a: conv(k[0], ctx) })];
    case 'sequence': case 'boundVars': return k.flatMap((x, i) => i ? [op(','), ...conv(x, ctx)] : conv(x, ctx));
    case 'function': return [...conv(k[0], ctx), box('paren', { a: k[1] ? conv(k[1], ctx) : [] })];
    case 'apply': return applyAtoms(e, ctx);
    case 'matrix': {
      const nr = +e.getAttribute('rows'), nc = +e.getAttribute('cols');
      const cells = [];
      for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) cells.push(newRow(conv(k[c * nr + r], ctx)));
      return [matrix(nr, nc, cells)];
    }
    case 'range': {
      const [a, b] = k;
      const left = a.localName === 'sequence' ? conv(a, ctx) : conv(a, ctx);
      return [...left, op('..'), ...conv(b, ctx)];
    }
    case 'program': return [program(programLines(e, ctx))];
    case 'neg': return [op('−'), ...conv(k[0], ctx)];
    case 'imag': return [...chars(e.textContent.trim()), ch('i')];
    case 'ComboBoxControl': {
      // Lista desplegable de Mathcad: cada opción es valor × factor de escala (unidad).
      const vals = kids(k.find(x => x.localName === 'ComboBoxValues') || e);
      const names = kids(k.find(x => x.localName === 'ComboBoxRowNames') || e).map(x => x.textContent);
      const scale = k.find(x => x.localName === 'ComboBoxScaleFactors')?.firstElementChild;
      const options = vals.map((v, i) => {
        const atoms = [...(scale ? [box('paren', { a: conv(v, ctx) })] : conv(v, ctx)), ...(scale ? conv(scale, ctx) : [])];
        return { label: names[i] ?? String(i + 1), v: rowToJSON(newRow(atoms)) };
      });
      return [{ k: 'ctl', parent: null, x: { type: 'combo', sel: +e.getAttribute('SelectedRow') || 0, options } }];
    }
  }
  ctx.warnings.push(e.localName);
  return [ch('?')];
}

function applyAtoms(e, ctx) {
  const [f, ...args] = kids(e);
  const A = i => conv(args[i], ctx);
  const name = f.localName;
  if (name === 'id') {
    const inner = args.length ? (args[0].localName === 'sequence' ? conv(args[0], ctx) : args.flatMap((x, i) => i ? [op(','), ...conv(x, ctx)] : conv(x, ctx))) : [];
    return [...idAtoms(f), box('paren', { a: inner })];
  }
  switch (name) {
    case 'plus': return [...A(0), op('+'), ...A(1)];
    case 'minus': return args.length === 1 ? [op('−'), ...A(0)] : [...A(0), op('−'), ...A(1)];
    case 'neg': return [op('−'), ...A(0)];
    case 'mult': return [...A(0), op('·'), ...A(1)];
    case 'scale': return [...A(0), ...A(1)];
    case 'div': return [box('frac', { n: A(0), d: A(1) })];
    case 'pow': {
      let base = A(0);
      if (args[0].localName === 'apply') base = [box('paren', { a: base })];
      return [...base, box('sup', { e: A(1) })];
    }
    case 'sqrt': return [box('sqrt', { a: A(0) })];
    case 'nthRoot': {
      const n = A(0);
      return n.length ? [box('root', { n, a: A(1) })] : [box('sqrt', { a: A(1) })];
    }
    case 'absval': return [box('abs', { a: A(0) })];
    case 'factorial': return [...A(0), op('!')];
    case 'percent': return [...A(0), ch('%')];
    case 'indexer':
      if (args[0]?.localName === 'id' && args[0].textContent.trim() === 'excel' && args[1]?.localName === 'str') {
        const v = ctx.excel?.[args[1].textContent.trim().toUpperCase()];
        if (typeof v === 'number') return chars(String(+v.toPrecision(15)));
        ctx.warnings.push('celda de Excel ' + args[1].textContent);
        return [ch('0')];
      }
      return [...A(0), box('idx', { i: args.slice(1).flatMap((x, i) => i ? [op(','), ...conv(x, ctx)] : conv(x, ctx)) })];
    case 'transpose': return [...A(0), box('sup', { e: [op('T')] })];
    case 'degree_op': {
      // 45° = 45·deg (Mathcad trata el grado como unidad de ángulo)
      const u = chars('deg');
      for (const a of u) a.u = 1;
      const base = args[0].localName === 'apply' ? [box('paren', { a: A(0) })] : A(0);
      return [...base, op('·'), ...u];
    }
  }
  // operadores con variable ligada: sumatoria, productoria, integral, derivada
  const lam = args.find(x => x.localName === 'lambda');
  if (lam) {
    const bv = kids(lam).find(x => x.localName === 'boundVars');
    const v = bv ? conv(bv, ctx) : [];
    const bodyEl = kids(lam).find(x => x.localName !== 'boundVars');
    const bodyA = bodyEl ? conv(bodyEl, ctx) : [];
    // Prime pone <lowerBound>/<upperBound> directo en el apply (el esquema dice <bounds>)
    const bounds = args.find(x => x.localName === 'bounds');
    const lb = args.find(x => x.localName === 'lowerBound')?.firstElementChild ?? bounds?.children[0];
    const ub = args.find(x => x.localName === 'upperBound')?.firstElementChild ?? bounds?.children[1];
    const lo = lb ? conv(lb, ctx) : [];
    const hi = ub ? conv(ub, ctx) : [];
    if (name === 'summation' || name === 'product') return [box(name === 'summation' ? 'sum' : 'prod', { v, f: lo, t: hi, a: bodyA })];
    if (name === 'integral') return [box('int', { f: lo, t: hi, a: bodyA, v })];
    if (name === 'derivative') return [box('der', { v, a: bodyA })];
  }
  if (BOOL[name]) return [...A(0), op(BOOL[name]), ...A(1)];
  ctx.warnings.push(name);
  return [ch('?')];
}

// Bloque de solución de Mathcad: valores de prueba, restricciones y solucionador.
function solveRegion(body, x, y, warnings) {
  const inner = kids(body).find(k => k.localName === 'regions');
  const secs = { g: [], c: [], s: [] };
  const cat = { 'guess-value': 'g', constraint: 'c', solver: 's' };
  const regs = inner ? kids(inner).filter(k => k.localName === 'region')
    .sort((a, b) => (+a.getAttribute('top') - +b.getAttribute('top')) || (+a.getAttribute('left') - +b.getAttribute('left'))) : [];
  for (const r of regs) {
    const k = cat[r.getAttribute('solve-block-category')] || 'c';
    const m = r.firstElementChild;
    const expr = m && kids(m).find(e => e.namespaceURI?.includes('math50'));
    if (!expr) continue;
    const ctx = { unit: [], warnings };
    secs[k].push(newRow(conv(expr, ctx)));
  }
  const f = {};
  for (const k of ['g', 'c', 's']) f[k] = rowToJSON(newRow([program(secs[k].length ? secs[k] : [newRow()])]));
  return { type: 'solve', x, y, f };
}

// Gráfico XY de Mathcad: expresiones de los ejes (divididas por su unidad) y límites.
function plotRegion(body, x, y, warnings) {
  const xy = body.getElementsByTagName('xyPlot')[0] || body.firstElementChild;
  const axis = name => [...xy.getElementsByTagName(name)][0];
  const ctx = { unit: [], warnings };
  const eqs = ax => ax ? [...ax.getElementsByTagName('plotEquation')].map(pe => {
    const [ex, un] = kids(pe).filter(k => k.localName === 'math').map(mm => mm.firstElementChild);
    const atoms = ex ? conv(ex, ctx) : [];
    const unit = un && un.localName !== 'placeholder' ? conv(un, ctx) : [];
    return { atoms, unit };
  }) : [];
  const xs = eqs(axis('xAxis')), ys = eqs(axis('yAxis'));
  if (!ys.length) { warnings.push('plot'); return null; }
  const withUnit = (q, plainOk) => q.unit.length && !plainOk ? [box('frac', { n: q.atoms, d: q.unit })] : q.atoms;
  const yRow = ys.flatMap((q, i) => i ? [op(','), ...withUnit(q)] : withUnit(q));
  const xq = xs[0];
  const xRow = xq ? withUnit(xq, xq.atoms.every(a => a.k === 'ch' || a.k === 'sub')) : [];
  const lim = (ax, which) => {
    const dom = ax?.getElementsByTagName('xyDomain')[0];
    const v = dom ? kids(dom).find(k => k.localName === which)?.firstElementChild : null;
    return v && v.localName !== 'placeholder' ? conv(v, ctx) : [];
  };
  const size = xy.getElementsByTagName('graph-size')[0];
  const f = {
    ys: rowToJSON(newRow(yRow)), x: rowToJSON(newRow(xRow)),
    xmin: rowToJSON(newRow(lim(axis('xAxis'), 'startValue'))), xmax: rowToJSON(newRow(lim(axis('xAxis'), 'endValue'))),
    ymin: rowToJSON(newRow(lim(axis('yAxis'), 'startValue'))), ymax: rowToJSON(newRow(lim(axis('yAxis'), 'endValue')))
  };
  return { type: 'plot', x, y, w: Math.round(+size?.getAttribute('width') || 320), h: Math.round(+size?.getAttribute('height') || 210), f };
}

// Programa de Mathcad: cada sentencia es una línea. if/elseif/else -> "valor if condición".
function programLines(e, ctx) {
  const lines = [];
  // cada sentencia de una rama lleva la misma condición: "a ← 5 if c", "x if c", "a ← 2 otherwise"
  const branch = (b, tail) => {
    for (const st of branchStatements(b)) {
      const body = st.localName === 'localDefine' ? [...conv(st.children[0], ctx), op('←'), ...conv(st.children[1], ctx)] : conv(st, ctx);
      lines.push(newRow([...body, ...tail()]));
    }
  };
  for (const s of kids(e)) {
    if (s.localName === 'if') {
      const test = kids(s).find(x => x.localName === 'test');
      for (const part of kids(s)) {
        if (part.localName === 'then') branch(part, () => [op('if'), ...conv(test.firstElementChild, ctx)]);
        if (part.localName === 'elseif') {
          const t2 = kids(part).find(x => x.localName === 'test'), then = kids(part).find(x => x.localName === 'then');
          branch(then, () => [op('elseif'), ...conv(t2.firstElementChild, ctx)]);
        }
        if (part.localName === 'else') branch(part, () => [op('otherwise')]);
      }
    } else if (s.localName === 'otherwise' || s.localName === 'else') {
      branch(s, () => [op('otherwise')]);
    } else if (s.localName === 'return') {
      lines.push(newRow([op('return'), ...conv(s.firstElementChild, ctx)]));
    } else if (s.localName === 'localDefine') {
      lines.push(newRow([...conv(s.children[0], ctx), op('←'), ...conv(s.children[1], ctx)]));
    } else lines.push(newRow(conv(s, ctx)));
  }
  return lines.length ? lines : [newRow()];
}

// Sentencias de una rama (then/else): las de su programa, o la expresión sola.
function branchStatements(b) {
  const out = [];
  const walk = n => { for (const c of kids(n)) { if (c.localName === 'program') walk(c); else out.push(c); } };
  if (b) walk(b);
  return out;
}

// Valor de una rama: si es un programa que termina en "x ← valor", se toma el valor.
function valueOf(branch, ctx) {
  let e = branch.firstElementChild;
  while (e?.localName === 'program') e = e.lastElementChild;
  if (!e) return [];
  if (e.localName === 'localDefine') return conv(e.children[1], ctx);
  return conv(e, ctx);
}

// Texto enriquecido de WPF (FlowDocument) -> HTML sencillo.
function xamlToHtml(xaml) {
  const d = new DOMParser().parseFromString(xaml, 'application/xml');
  if (d.querySelector('parsererror')) return '';
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const inline = n => {
    let out = '';
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { out += esc(c.nodeValue); continue; }
      if (c.nodeType !== 1) continue;
      if (c.localName === 'LineBreak') { out += '<br>'; continue; }
      let s = inline(c);
      if (c.getAttribute('FontWeight') === 'Bold') s = `<b>${s}</b>`;
      if (c.getAttribute('FontStyle') === 'Italic') s = `<i>${s}</i>`;
      if (c.localName === 'Underline' || c.getAttribute('TextDecorations') === 'Underline') s = `<u>${s}</u>`;
      if (c.localName === 'Bold') s = `<b>${s}</b>`;
      if (c.localName === 'Italic') s = `<i>${s}</i>`;
      if (c.localName === 'Subscript' || c.getAttribute('Typography.Variants') === 'Subscript' || c.getAttribute('BaselineAlignment') === 'Subscript') s = `<sub>${s}</sub>`;
      if (c.getAttribute('Typography.Variants') === 'Superscript' || c.getAttribute('BaselineAlignment') === 'Superscript') s = `<sup>${s}</sup>`;
      const color = c.getAttribute('Foreground');
      if (color && /^#FF[0-9A-F]{6}$/i.test(color) && color.toUpperCase() !== '#FF000000') s = `<span style="color:#${color.slice(3)}">${s}</span>`;
      out += s;
    }
    return out;
  };
  const blocks = [];
  const walk = n => {
    for (const c of n.children) {
      if (c.localName === 'Paragraph') {
        const size = +c.getAttribute('FontSize') || 0;
        const tag = size >= 20 ? 'h1' : size >= 17 ? 'h2' : 'div';
        let s = inline(c) || '<br>';
        if (c.getAttribute('FontWeight') === 'Bold') s = `<b>${s}</b>`;
        blocks.push(`<${tag}>${s}</${tag}>`);
      } else if (c.localName === 'List') {
        for (const li of c.children) blocks.push(`<div>• ${inline(li)}</div>`);
      } else walk(c);
    }
  };
  walk(d.documentElement);
  return blocks.join('');
}
