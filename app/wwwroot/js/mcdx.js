// Importa hojas de Mathcad Prime (.mcdx): convierte el XML de cada región al modelo visual.
import { newRow, ch, op, box, matrix, program, rowToJSON } from './model.js';

const kids = e => [...e.children];
const chars = s => [...s].map(c => c === "'" ? ch('′') : c === '-' ? op('−') : ch(c));

// Unidades de Mathcad que en Calcpad se escriben distinto.
const UNIT_MAP = { tonnef: 'tf', tonf: 'tf', tonne: 't', gm: 'g', hr: 'h', sec: 's', kph: 'km/h', lbm: 'lb', liter: 'L', mL: 'mL' };

const BOOL = { equal: '≡', lessThan: '<', greaterThan: '>', lessOrEqual: '≤', greaterOrEqual: '≥', notEqual: '≠', and: '∧', or: '∨' };

export function importMcdx(xml, parts = {}) {
  const d = new DOMParser().parseFromString(xml, 'application/xml');
  if (d.querySelector('parsererror')) throw new Error('El XML de la hoja de Mathcad está dañado.');
  const warnings = [];
  const regions = [];
  // Las regiones dentro de un área plegable tienen coordenadas relativas al área.
  const list = [];
  const collect = (container, ox, oy) => {
    for (const reg of kids(container).filter(k => k.localName === 'region')) {
      const x = ox + (+reg.getAttribute('left') || 0), y = oy + (+reg.getAttribute('top') || 0);
      const body = reg.firstElementChild;
      if (body?.localName === 'Area' || body?.localName === 'area') {
        const inner = kids(body).find(k => k.localName === 'regions');
        if (inner) collect(inner, x, y);
      } else if (body) list.push({ x, y, body, reg });
    }
  };
  const top = kids(d.documentElement).find(k => k.localName === 'regions');
  if (top) collect(top, 0, 0);
  for (const { x, y, body, reg } of list) {
    try {
      if (body.localName === 'math') {
        const ctx = { unit: [], warnings };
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
      } else warnings.push(body.localName);
    } catch (e) {
      warnings.push(body.localName + ': ' + e.message);
    }
  }
  return { format: 'mathpad', version: 1, settings: {}, regions, warnings };
}

function idAtoms(e) {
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
  const out = chars(main).map(a => a.k === 'op' ? ch('_') : a);
  if (sub.trim()) out.push(box('sub', { s: [...sub.trim()].map(c => ch(c === "'" ? '′' : c)) }));
  return out;
}

function conv(e, ctx) {
  const k = kids(e);
  switch (e.localName) {
    case 'define': return [...conv(k[0], ctx), op(':='), ...conv(k[1], ctx)];
    case 'localDefine': return [...conv(k[0], ctx), op('←'), ...conv(k[1], ctx)];
    case 'eval': {
      const uo = k.find(x => x.localName === 'unitOverride');
      if (uo?.firstElementChild) ctx.unit = conv(uo.firstElementChild, ctx);
      return [...conv(k[0], ctx), op('=')];
    }
    case 'id': return idAtoms(e);
    case 'real': return chars(e.textContent.trim());
    case 'str': return chars('"' + e.textContent + '"');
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
    case 'ComboBoxControl': {
      // Lista desplegable de Mathcad: se toma el valor elegido por su factor de escala.
      const vals = kids(k.find(x => x.localName === 'ComboBoxValues') || e);
      const sel = vals[+e.getAttribute('SelectedRow') || 0];
      const scale = k.find(x => x.localName === 'ComboBoxScaleFactors')?.firstElementChild;
      const v = sel ? conv(sel, ctx) : [];
      return scale ? [...v, ...conv(scale, ctx)] : v;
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
    case 'indexer': return [...A(0), box('idx', { i: args.slice(1).flatMap((x, i) => i ? [op(','), ...conv(x, ctx)] : conv(x, ctx)) })];
    case 'transpose': return [...A(0), box('sup', { e: [ch('T')] })];
  }
  if (BOOL[name]) return [...A(0), op(BOOL[name]), ...A(1)];
  ctx.warnings.push(name);
  return [ch('?')];
}

// Programa de Mathcad: cada sentencia es una línea. if/elseif/else -> "valor if condición".
function programLines(e, ctx) {
  const lines = [];
  for (const s of kids(e)) {
    if (s.localName === 'if') {
      for (const part of kids(s)) {
        if (part.localName === 'test') continue;
        if (part.localName === 'then') lines.push(newRow([...valueOf(part, ctx), op('if'), ...conv(kids(s).find(x => x.localName === 'test').firstElementChild, ctx)]));
        if (part.localName === 'elseif') {
          const test = kids(part).find(x => x.localName === 'test'), then = kids(part).find(x => x.localName === 'then');
          lines.push(newRow([...valueOf(then, ctx), op('if'), ...conv(test.firstElementChild, ctx)]));
        }
        if (part.localName === 'else') lines.push(newRow([...valueOf(part, ctx), op('otherwise')]));
      }
    } else if (s.localName === 'otherwise' || s.localName === 'else') {
      lines.push(newRow([...valueOf(s, ctx), op('otherwise')]));
    } else if (s.localName === 'return') {
      lines.push(newRow([op('return'), ...conv(s.firstElementChild, ctx)]));
    } else lines.push(newRow(conv(s, ctx)));
  }
  return lines.length ? lines : [newRow()];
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
