// Formato del documento: papel, márgenes, estilos matemáticos y de texto, encabezado y pie.

export const MM = 96 / 25.4;
export const PAPERS = { A4: [210, 297], Carta: [215.9, 279.4], Oficio: [215.9, 355.6], A3: [297, 420], A5: [148, 210] };

export const DEFAULT_PAGE = { paper: 'A4', landscape: false, margins: { t: 15, b: 15, l: 15, r: 15 } };

// Estilos como los de Mathcad Prime (Formato matemático): variables, unidades, constantes, funciones, números.
export const DEFAULT_STYLES = {
  math: { font: 'Cambria Math', size: 15 },
  variable: { font: '', color: '#000000', bold: false, italic: true },
  unit: { font: '', color: '#00008b', bold: false, italic: false },
  constant: { font: '', color: '#556b2f', bold: true, italic: true },
  function: { font: '', color: '#000000', bold: false, italic: false },
  number: { font: '', color: '#000000', bold: false, italic: false },
  text: { font: 'Calibri', size: 14.67, color: '#000000' },
  h1: { font: '', size: 21.33, color: '#2e3192', bold: false },
  h2: { font: '', size: 17.33, color: '#2e3192', bold: false },
  h3: { font: '', size: 16, color: '#2e3192', bold: true }
};

export const DEFAULT_HEADER = { l: '', c: '', r: '' };
export const DEFAULT_FOOTER = { l: '', c: '', r: '' };

export const FONT_FALLBACK = ['Cambria Math', 'Cambria', 'Times New Roman', 'Georgia', 'Book Antiqua', 'Garamond',
  'Calibri', 'Arial', 'Segoe UI', 'Tahoma', 'Verdana', 'Trebuchet MS', 'Franklin Gothic Book', 'Century Gothic', 'Consolas', 'Courier New'];

export function mergeStyles(s) {
  const out = {};
  for (const [k, v] of Object.entries(DEFAULT_STYLES)) out[k] = { ...v, ...(s?.[k] || {}) };
  return out;
}

export function pageMetrics(page) {
  const p = { ...DEFAULT_PAGE, ...page, margins: { ...DEFAULT_PAGE.margins, ...(page?.margins || {}) } };
  let [w, h] = PAPERS[p.paper] || PAPERS.A4;
  if (p.landscape) [w, h] = [h, w];
  const W = Math.round(w * MM), H = Math.round(h * MM);
  const m = p.margins;
  const ml = Math.round(m.l * MM), mr = Math.round(m.r * MM), mt = Math.round(m.t * MM), mb = Math.round(m.b * MM);
  return { w: W, h: H, ml, mr, mt, mb, cw: W - ml - mr, ch: H - mt - mb, widthIn: w / 25.4, heightIn: h / 25.4, cssSize: `${w}mm ${h}mm` };
}

const fontStack = f => f ? `"${f}", "Cambria Math", serif` : 'inherit';

// Variables CSS que usan app.css y render.js.
export function applyStyles(el, styles) {
  const s = mergeStyles(styles);
  const set = (k, v) => el.style.setProperty(k, v);
  set('--m-size', s.math.size + 'px');
  set('--m-font', `"${s.math.font || 'Cambria Math'}", "Cambria Math", serif`);
  for (const k of ['variable', 'unit', 'constant', 'function', 'number']) {
    set(`--${k}-color`, s[k].color);
    set(`--${k}-weight`, s[k].bold ? 'bold' : 'normal');
    set(`--${k}-font`, fontStack(s[k].font));
  }
  set('--tx-font', `"${s.text.font}", Calibri, sans-serif`);
  set('--tx-size', s.text.size + 'px');
  set('--tx-color', s.text.color);
  for (const k of ['h1', 'h2', 'h3']) {
    set(`--${k}-font`, s[k].font ? `"${s[k].font}", sans-serif` : 'inherit');
    set(`--${k}-size`, s[k].size + 'px');
    set(`--${k}-color`, s[k].color);
    set(`--${k}-weight`, s[k].bold ? 'bold' : 'normal');
  }
  return s;
}

// Campos del encabezado y pie: {página} {páginas} {archivo} {fecha} {hora} {autor} {proyecto}
export function fillFields(text, ctx) {
  if (!text) return '';
  const now = new Date();
  const map = {
    'página': ctx.page, 'pagina': ctx.page, 'páginas': ctx.pages, 'paginas': ctx.pages,
    'archivo': ctx.file || '', 'fecha': now.toLocaleDateString('es-PE'), 'hora': now.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }),
    'autor': ctx.author || '', 'proyecto': ctx.project || ''
  };
  return text.replace(/\{([\p{L}]+)\}/gu, (m, k) => (k.toLowerCase() in map ? map[k.toLowerCase()] : m));
}

// Para que la impresión use el papel y orientación de la hoja.
export function setPrintPageSize(metrics) {
  let st = document.getElementById('page-size-style');
  if (!st) { st = document.createElement('style'); st.id = 'page-size-style'; document.head.append(st); }
  st.textContent = `@page { size: ${metrics.cssSize}; margin: 0; }`;
}
