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

// Fuentes con tabla MATH (OpenType): dibujan bien raíces, fracciones, Σ y paréntesis estirables.
export const MATH_FONTS = ['Cambria Math', 'STIX Two Math', 'STIX Math', 'Latin Modern Math', 'XITS Math', 'Libertinus Math',
  'Asana Math', 'TeX Gyre Termes Math', 'TeX Gyre Pagella Math', 'TeX Gyre Bonum Math', 'TeX Gyre Schola Math', 'TeX Gyre DejaVu Math',
  'Noto Sans Math', 'Fira Math', 'GFS Neohellenic Math', 'Garamond-Math', 'Erewhon Math', 'Concrete Math', 'Euler Math', 'Lete Sans Math', 'NewComputerModernMath'];
// Fuente de texto que acompaña a cada fuente matemática (para identificadores en cursiva verdadera).
const TEXT_OF = { 'Cambria Math': 'Cambria', 'STIX Two Math': 'STIX Two Text', 'STIX Math': 'STIX', 'Latin Modern Math': 'Latin Modern Roman',
  'XITS Math': 'XITS', 'Libertinus Math': 'Libertinus Serif', 'TeX Gyre Termes Math': 'TeX Gyre Termes', 'TeX Gyre Pagella Math': 'TeX Gyre Pagella',
  'TeX Gyre Bonum Math': 'TeX Gyre Bonum', 'TeX Gyre Schola Math': 'TeX Gyre Schola', 'TeX Gyre DejaVu Math': 'DejaVu Serif',
  'Noto Sans Math': 'Noto Sans', 'Fira Math': 'Fira Sans', 'Asana Math': 'Palatino Linotype' };
// Operadores y estructuras (√, fracciones, Σ, paréntesis) siempre con una fuente matemática coherente.
export const MATH_OPS_FALLBACK = '"Cambria Math", "STIX Two Math", "Latin Modern Math", "XITS Math", "Libertinus Math", "Asana Math", "TeX Gyre Termes Math", "Noto Sans Math", serif';
export const isMathFont = f => MATH_FONTS.includes(f);

export const FONT_FALLBACK = [...MATH_FONTS.slice(0, 8), 'Cambria', 'Times New Roman', 'Georgia', 'Book Antiqua', 'Garamond', 'Palatino Linotype',
  'Calibri', 'Arial', 'Segoe UI', 'Tahoma', 'Verdana', 'Trebuchet MS', 'Franklin Gothic Book', 'Century Gothic', 'Candara', 'Corbel', 'Constantia',
  'Bahnschrift', 'Consolas', 'Courier New', 'Lucida Console', 'Sitka Text'];

// ¿Está instalada la fuente? (document.fonts.check siempre dice que sí para fuentes del sistema: se mide el texto).
let fontCanvas;
export function fontAvailable(name) {
  try {
    const ctx = (fontCanvas ||= document.createElement('canvas')).getContext('2d');
    const probe = 'mmmMMMwwwlli10Σ√';
    return ['monospace', 'serif', 'sans-serif'].some(base => {
      ctx.font = `40px ${base}`;
      const w0 = ctx.measureText(probe).width;
      ctx.font = `40px "${name}", ${base}`;
      return ctx.measureText(probe).width !== w0;
    });
  } catch { return true; }
}

// Lista ordenada para los selectores: primero las fuentes matemáticas instaladas, luego las demás.
export function orderFonts(list) {
  const set = new Set(list);
  const math = MATH_FONTS.filter(f => set.has(f));
  const rest = [...set].filter(f => !isMathFont(f)).sort((a, b) => a.localeCompare(b));
  return { math, rest };
}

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

// Identificadores y números: la fuente elegida (o su compañera de texto, con cursiva verdadera).
const identStack = f => {
  const t = TEXT_OF[f];
  return (t ? `"${t}", ` : '') + `"${f}", "Cambria", "Cambria Math", serif`;
};
const fontStack = f => f ? identStack(f) : 'var(--m-font)';

// Variables CSS que usan app.css y render.js.
export function applyStyles(el, styles) {
  const s = mergeStyles(styles);
  const set = (k, v) => el.style.setProperty(k, v);
  const mf = s.math.font || 'Cambria Math';
  set('--m-size', s.math.size + 'px');
  set('--m-font', identStack(mf));
  set('--m-ops', isMathFont(mf) ? `"${mf}", ${MATH_OPS_FALLBACK}` : MATH_OPS_FALLBACK);
  for (const k of ['variable', 'unit', 'constant', 'function', 'number']) {
    set(`--${k}-color`, s[k].color);
    set(`--${k}-weight`, s[k].bold ? 'bold' : 'normal');
    set(`--${k}-font`, fontStack(s[k].font));
  }
  set('--tx-font', `"${s.text.font}", Calibri, Carlito, "Segoe UI", sans-serif`);
  set('--tx-size', s.text.size + 'px');
  set('--tx-color', s.text.color);
  for (const k of ['h1', 'h2', 'h3']) {
    set(`--${k}-font`, s[k].font ? `"${s[k].font}", var(--tx-font)` : 'inherit');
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
