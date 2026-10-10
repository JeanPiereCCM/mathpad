// Pestañas Formato, Cálculo y Documento, y sus diálogos: estilos, página, encabezado y pie,
// opciones predeterminadas, propiedades y buscar/reemplazar.
import { DEFAULT_STYLES, FONT_FALLBACK, PAPERS, mergeStyles, orderFonts, fontAvailable, isMathFont } from './docstyle.js';
import { DEFAULT_SETTINGS, mergeSettings } from './sheet.js';

const $ = s => document.querySelector(s);
let H;                 // ayudantes que pasa app.js
let fonts = FONT_FALLBACK;

export const DEFAULTS_KEY = 'mathpad.defaults';

export function loadUserDefaults() {
  try { return JSON.parse(localStorage.getItem(DEFAULTS_KEY) || 'null'); } catch { return null; }
}
function saveUserDefaults(s) {
  try { localStorage.setItem(DEFAULTS_KEY, JSON.stringify(s)); return true; } catch { return false; }
}

// ---------- sistemas de unidades de los resultados ----------
// Valor = lo que recibe el motor: 'si', 'uscs', 'none' o 'fuerza-longitud' (kgf-cm, tf-m…).
export const UNIT_SYSTEMS = [
  ['si', 'SI (N, m, Pa)'], ['uscs', 'Inglés (USCS)'],
  ['kgf-m', 'MKS (kgf, m)'], ['kgf-cm', 'kgf–cm'], ['tf-m', 'tf–m'],
  ['kN-m', 'kN–m'], ['kN-mm', 'kN–mm'], ['kN-cm', 'kN–cm'],
  ['kip-ft', 'kip–ft'], ['kip-in', 'kip–in'], ['lbf-in', 'lbf–in'],
  ['none', 'Las de los datos']
];
const FORCES = ['N', 'kN', 'MN', 'kgf', 'tf', 'lbf', 'kip'];
const LENGTHS = ['m', 'cm', 'mm', 'in', 'ft'];
const isCustomSystem = v => !!v && /^[A-Za-z]+-[A-Za-z]+$/.test(v) && !UNIT_SYSTEMS.some(([k]) => k === v);

export function systemLabel(v) {
  const hit = UNIT_SYSTEMS.find(([k]) => k === v);
  if (hit) return v === 'si' ? 'SI' : v === 'uscs' ? 'USCS' : v === 'none' ? 'Unidades de los datos' : hit[1];
  return isCustomSystem(v) ? v.replace('-', '–') : 'SI';
}

function systemOptions(extra = '') {
  return extra + UNIT_SYSTEMS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('') + '<option value="custom">Personalizado…</option>';
}

// Pone el valor en el desplegable; un sistema personalizado se añade como opción propia.
function setSystemValue(sel, v) {
  let own = sel.querySelector('option[data-own]');
  if (isCustomSystem(v)) {
    if (!own) { own = document.createElement('option'); own.dataset.own = '1'; sel.insertBefore(own, sel.querySelector('option[value=custom]')); }
    own.value = v;
    own.textContent = systemLabel(v) + ' (personalizado)';
  } else own?.remove();
  sel.value = v ?? '';
  if (sel.value !== (v ?? '')) sel.value = 'si';
}

// Diálogo fuerza × longitud; resuelve 'F-L' o null si se cancela.
function customSystemDialog(current) {
  const [f0, l0] = isCustomSystem(current) ? current.split('-') : ['kgf', 'cm'];
  const opt = (list, cur) => list.map(v => `<option value="${v}" ${v === cur ? 'selected' : ''}>${v}</option>`).join('');
  const html = `<h2>Sistema de unidades personalizado</h2>
    <p style="color:#6b7280;margin-top:-6px">Los resultados se expresan en potencias de la fuerza, la longitud y el segundo (la masa sale como F·s²/L).</p>
    <div class="row">Fuerza <select id="us-f">${opt(FORCES, f0)}</select> Longitud <select id="us-l">${opt(LENGTHS, l0)}</select></div>
    <div class="actions"><button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="ok">Aceptar</button></div>`;
  return new Promise(res => H.api.openModal(html, (d, close) => {
    d.querySelector('[data-a=no]').onclick = () => { close(); res(null); };
    d.querySelector('[data-a=ok]').onclick = () => { const v = d.querySelector('#us-f').value + '-' + d.querySelector('#us-l').value; close(); res(v); };
  }));
}

// Cambio en un desplegable de sistema: 'custom' abre el diálogo; apply(valor) recibe el elegido.
function onSystemChange(sel, previous, apply) {
  if (sel.value !== 'custom') return apply(sel.value);
  customSystemDialog(previous).then(v => { if (v) apply(v); else setSystemValue(sel, previous); });
}

// Lista de fuentes: la del sistema (programa) o, en el servidor de desarrollo, las conocidas que estén instaladas.
async function loadFonts() {
  let list = null;
  if (H.api.host) { try { list = await H.api.call('fonts'); } catch { } }
  if (!list?.length) list = FONT_FALLBACK.filter(fontAvailable);
  if (!list.length) list = FONT_FALLBACK;
  fonts = list;
  for (const sel of document.querySelectorAll('select.fontsel')) fillFonts(sel, sel.value, sel.dataset.empty === '1');
}

function fillFonts(sel, value, allowEmpty) {
  const { math, rest } = orderFonts(fonts);
  const opt = f => `<option value="${f}" style="font-family:'${f}'">${f}</option>`;
  sel.innerHTML = (allowEmpty ? '<option value="">(igual que la base)</option>' : '') +
    (math.length ? `<optgroup label="Fuentes matemáticas">${math.map(opt).join('')}</optgroup>` : '') +
    `<optgroup label="${math.length ? 'Otras fuentes' : 'Fuentes'}">${rest.map(opt).join('')}</optgroup>`;
  if (allowEmpty) sel.dataset.empty = '1';
  if (value && !fonts.includes(value)) sel.insertAdjacentHTML('beforeend', opt(value));
  sel.value = value ?? '';
}

// Elige la fuente en el selector; si la hoja usa una que no está instalada, se agrega para que se vea.
function setFontValue(sel, f) {
  if (f && ![...sel.options].some(o => o.value === f)) sel.insertAdjacentHTML('beforeend', `<option value="${f}">${f} (no instalada)</option>`);
  sel.value = f ?? '';
}

// Tamaños fuera de la lista (p. ej. 11,5 pt) se agregan para que el selector no quede en blanco.
function setSizeValue(sel, pt) {
  const v = String(pt);
  if (![...sel.options].some(o => o.value === v)) {
    const o = new Option(v, v);
    const after = [...sel.options].find(x => +x.value > pt);
    sel.insertBefore(o, after || null);
  }
  sel.value = v;
}

const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];
const ptToPx = pt => +(pt * 96 / 72).toFixed(2);
const pxToPt = px => Math.round(px * 72 / 96 * 2) / 2;

// ---------- pestañas ----------
export function buildTabs(h) {
  H = h;
  const { B, S } = h;
  const sheet = () => h.sheet;
  const sizeOpts = SIZES.map(s => `<option>${s}</option>`).join('');
  return [
    {
      name: 'Formato', groups: [
        {
          label: 'Formato matemático', grid: [
            { t: 'field', html: '<select id="m-font" class="fontsel" title="Fuente de las regiones matemáticas seleccionadas (o de toda la hoja)" style="width:150px"></select>' },
            { t: 'field', html: `<select id="m-size" title="Tamaño (pt)" style="width:56px">${sizeOpts}</select> <input type="color" id="m-color" title="Color" style="width:28px;height:20px;border:0;padding:0;background:none">` },
            { t: 'smt', label: 'Estilos…', title: 'Fuentes y colores de variables, unidades, constantes, funciones, números y títulos', action: () => stylesDialog() }
          ]
        },
        {
          label: 'Resaltar', grid: [
            { t: 'field', html: '<input type="color" id="h-color" value="#fff200" title="Color de resaltado" style="width:28px;height:20px;border:0;padding:0;background:none">' },
            { t: 'smt', label: 'Resaltar', title: 'Resalta las regiones seleccionadas', action: () => highlight($('#h-color').value) },
            { t: 'smt', label: 'Quitar', title: 'Quita el resaltado', action: () => highlight(null) }
          ]
        },
        {
          label: 'Texto', grid: [
            { t: 'field', html: '<select id="t-font" class="fontsel" title="Fuente del texto" style="width:130px"></select>' },
            { t: 'field', html: `<select id="t-size" title="Tamaño (pt)" style="width:52px">${sizeOpts}</select> <input type="color" id="t-color" title="Color del texto" style="width:28px;height:20px;border:0;padding:0;background:none">` },
            { t: 'field', html: '<select id="t-style" title="Estilo de párrafo"><option value="div">Normal</option><option value="h1">Título 1</option><option value="h2">Título 2</option><option value="h3">Título 3</option></select>' },
            { t: 'sm', label: '<b style="font-family:Segoe UI">N</b>', title: 'Negrita (Ctrl+B)', action: () => h.exec('bold') },
            { t: 'sm', label: '<i style="font-family:Segoe UI">K</i>', title: 'Cursiva (Ctrl+I)', action: () => h.exec('italic') },
            { t: 'sm', label: '<u style="font-family:Segoe UI">S</u>', title: 'Subrayado (Ctrl+U)', action: () => h.exec('underline') },
            { t: 'sm', label: 'x²', title: 'Superíndice', action: () => h.exec('superscript') },
            { t: 'sm', label: 'x₂', title: 'Subíndice', action: () => h.exec('subscript') },
            { t: 'sm', label: '•', title: 'Viñetas', action: () => h.exec('insertUnorderedList') },
            { t: 'sm', label: '<span style="font:11px Segoe UI">1.</span>', title: 'Numeración', action: () => h.exec('insertOrderedList') },
            { t: 'sm', label: '⫷', title: 'Alinear a la izquierda', action: () => h.exec('justifyLeft') },
            { t: 'sm', label: '☰', title: 'Centrar', action: () => h.exec('justifyCenter') },
            { t: 'sm', label: '⫸', title: 'Alinear a la derecha', action: () => h.exec('justifyRight') }
          ]
        },
        {
          label: 'Resultado', grid: [
            { t: 'field', html: 'Formato <select id="f-not"><option value="general">General</option><option value="decimal">Decimal</option><option value="scientific">Científico</option><option value="engineering">Ingeniería</option></select>' },
            { t: 'field', html: 'Decimales <input type="number" id="f-dec" min="0" max="15">' },
            { t: 'field', html: 'Exponencial desde 10^ <input type="number" id="f-exp" min="1" max="15">' },
            { t: 'field', html: '<label><input type="checkbox" id="f-zeros"> Ceros finales</label>' },
            { t: 'field', html: 'Imaginario <select id="f-imag"><option>i</option><option>j</option></select>' },
            { t: 'field', html: `Unidades del resultado <select id="f-units" title="Sistema en que se muestra el resultado de la región seleccionada (o de toda la hoja)">${systemOptions('<option value="">Las de la hoja</option>')}</select>` },
            { t: 'field', html: '<span id="f-scope" style="color:#6b7280">Se aplica a: toda la hoja</span>' }
          ]
        }
      ]
    },
    {
      name: 'Cálculo', groups: [
        { label: 'Calcular', items: [B('calc', 'Calcular hoja', () => sheet().recalc(), 'Recalcular toda la hoja (F9)')] },
        {
          label: 'Controles', grid: [
            { t: 'field', html: '<label><input type="checkbox" id="c-auto"> Cálculo automático</label>' },
            { t: 'field', html: '<label title="√−1 = i; permite resultados complejos como en Mathcad"><input type="checkbox" id="c-complex"> Números complejos</label>' },
            { t: 'smt', label: 'Deshabilitar evaluación', title: 'La región seleccionada no se calcula (se ve atenuada)', action: () => { if (!sheet().toggleDisabled()) h.api.toast('Seleccione una región matemática o un gráfico.'); } }
          ]
        },
        {
          label: 'Opciones de cálculo', grid: [
            { t: 'field', html: `Sistema de unidades <select id="c-units" title="Sistema en que se muestran los resultados de toda la hoja">${systemOptions()}</select>` },
            { t: 'field', html: 'ORIGIN (primer índice) <select id="c-origin"><option value="0">0</option><option value="1">1</option></select>' },
            { t: 'field', html: 'Ángulos de sin, cos… <select id="c-deg"><option value="1">Radianes</option><option value="0">Grados</option></select>' }
          ]
        }
      ]
    },
    {
      name: 'Documento', groups: [
        { label: 'Página', items: [B('page', 'Configurar página', () => pageDialog(), 'Papel, orientación y márgenes'), B('hf', 'Encabezado y pie', () => headerFooterDialog(), 'Texto en todas las páginas: número de página, fecha, proyecto…')] },
        { label: 'Vista', items: [B('grid', 'Cuadrícula', () => { sheet().setSettings({ grid: !sheet().settings.grid }, false); }, 'Mostrar u ocultar la cuadrícula')] },
        {
          label: 'Regiones', grid: [
            { t: 'smt', label: 'Alinear a la izquierda', title: 'Alinea las regiones seleccionadas por la izquierda', action: () => sheet().alignSelected('left') || h.api.toast('Seleccione dos o más regiones (arrastrando en un espacio vacío).') },
            { t: 'smt', label: 'Alinear arriba', title: 'Alinea las regiones seleccionadas por arriba', action: () => sheet().alignSelected('top') || h.api.toast('Seleccione dos o más regiones.') },
            { t: 'smt', label: 'Separar regiones', title: 'Mueve hacia abajo las regiones que se encimen', action: () => sheet().separateRegions() || h.api.toast('No hay regiones encimadas.') },
            { t: 'smt', label: 'Salto de página', title: 'Lo que está debajo de la cruz roja pasa a la página siguiente', action: () => sheet().pageBreak() },
            { t: 'smt', label: 'Insertar espacio', title: 'Ctrl+Enter', action: () => sheet().shiftBelow(18.9) },
            { t: 'smt', label: 'Quitar espacio', title: 'Ctrl+Retroceso', action: () => sheet().shiftBelow(-18.9) }
          ]
        },
        { label: 'Herramientas', items: [B('find', 'Buscar y reemplazar', () => findDialog(), 'Ctrl+F / Ctrl+H'), B('props', 'Propiedades', () => propertiesDialog(), 'Título, autor y proyecto (se pueden mostrar en el encabezado)')] },
        { label: 'Salida', items: [B('pdf', 'Exportar PDF', () => h.exportPdf()), B('print', 'Imprimir', () => h.printDoc()), B('export', 'Exportar a Calcpad', () => h.exportCpd(), 'Archivo .cpd de Calcpad'), B('mcdx', 'Exportar a Mathcad', () => h.exportMcdx(), 'Archivo .mcdx de Mathcad Prime')] }
      ]
    }
  ];
}

// ---------- enlaces de los controles ----------
export function bindPanels() {
  const sheet = () => H.sheet;
  for (const sel of document.querySelectorAll('select.fontsel')) fillFonts(sel, '');
  loadFonts();
  const keepSel = el => el.addEventListener('mousedown', e => { if (H.sheet.editing?.text) e.stopPropagation(); });

  // formato de resultado: región seleccionada o toda la hoja
  const fmt = patch => {
    if (!sheet().setRegionFormat(patch)) sheet().setSettings(patch);
    syncPanels();
  };
  $('#f-not').onchange = e => fmt({ notation: e.target.value });
  $('#f-dec').onchange = e => fmt({ decimals: Math.max(0, Math.min(15, +e.target.value || 0)) });
  $('#f-exp').onchange = e => fmt({ expThreshold: Math.max(1, Math.min(15, +e.target.value || 3)) });
  $('#f-zeros').onchange = e => fmt({ trailingZeros: e.target.checked });
  $('#f-imag').onchange = e => fmt({ imag: e.target.value });
  $('#f-units').onchange = e => {
    const r = sheet().targets?.('math')[0];
    const prev = r ? (r.fmt?.unitSystem || '') : sheet().settings.unitSystem;
    onSystemChange(e.target, prev, v => {
      if (!r) { if (v) sheet().setSettings({ unitSystem: v }); else syncPanels(); return; }
      sheet().setRegionFormat({ unitSystem: v || null });
      syncPanels();
    });
  };

  const calc = patch => sheet().setSettings(patch);
  $('#c-auto').onchange = e => calc({ autoCalc: e.target.checked });
  $('#c-complex').onchange = e => calc({ complex: e.target.checked });
  $('#c-origin').onchange = e => calc({ origin: +e.target.value });
  $('#c-deg').onchange = e => calc({ degrees: +e.target.value });
  $('#c-units').onchange = e => onSystemChange(e.target, sheet().settings.unitSystem, v => calc({ unitSystem: v }));

  // formato matemático: región o estilo base de la hoja
  const mathStyle = (regionPatch, docPatch) => {
    if (!sheet().setRegionStyle(regionPatch)) sheet().setSettings({ styles: docPatch(sheet().settings.styles) }, false);
    syncPanels();
  };
  $('#m-font').onchange = e => mathStyle({ font: e.target.value }, s => ({ math: { ...s.math, font: e.target.value } }));
  $('#m-size').onchange = e => mathStyle({ size: ptToPx(+e.target.value) }, s => ({ math: { ...s.math, size: ptToPx(+e.target.value) } }));
  $('#m-color').onchange = e => mathStyle({ color: e.target.value }, s => ({ variable: { ...s.variable, color: e.target.value } }));

  // texto
  for (const id of ['#t-font', '#t-size', '#t-color', '#t-style', '#m-font', '#m-size', '#m-color', '#h-color']) keepSel($(id));
  $('#t-font').onchange = e => H.exec('fontName', e.target.value);
  $('#t-size').onchange = e => textSize(+e.target.value);
  $('#t-color').onchange = e => H.exec('foreColor', e.target.value);
  $('#t-style').onchange = e => H.exec('formatBlock', e.target.value);
  syncPanels();
}

function highlight(color) {
  if (!H.sheet.setRegionStyle({ bg: color })) H.api.toast('Seleccione una o varias regiones (clic o arrastrando en vacío).');
}

// Tamaño en puntos sobre la selección de texto (execCommand solo sabe tamaños 1–7).
function textSize(pt) {
  if (!H.sheet.editing?.text) return;
  document.execCommand('styleWithCSS', false, false);
  document.execCommand('fontSize', false, '7');
  const box = H.sheet.editing.region.el.querySelector('.tx');
  for (const f of box.querySelectorAll('font[size="7"]')) {
    const sp = document.createElement('span');
    sp.style.fontSize = pt + 'pt';
    sp.append(...f.childNodes);
    f.replaceWith(sp);
  }
  H.exec('removeFormat__noop');
}

// Refleja en los controles el formato de la región seleccionada o el de la hoja.
export function syncPanels() {
  if (!H) return;
  const sheet = H.sheet, s = sheet.settings;
  const r = sheet.targets?.('math')[0];
  const f = { ...s, ...(r?.fmt || {}) };
  $('#f-not').value = f.notation || 'general';
  $('#f-dec').value = f.decimals;
  $('#f-exp').value = f.expThreshold;
  $('#f-zeros').checked = !!f.trailingZeros;
  $('#f-imag').value = f.imag || 'i';
  setSystemValue($('#f-units'), r ? (r.fmt?.unitSystem || '') : (s.unitSystem || 'si'));
  $('#f-scope').textContent = r ? 'Se aplica a: región seleccionada' : 'Se aplica a: toda la hoja';
  $('#c-auto').checked = s.autoCalc;
  $('#c-complex').checked = !!s.complex;
  $('#c-origin').value = String(s.origin);
  $('#c-deg').value = String(s.degrees);
  setSystemValue($('#c-units'), s.unitSystem || 'si');
  $('#st-units').textContent = systemLabel(s.unitSystem || 'si');
  const st = mergeStyles(s.styles);
  const rs = r?.style || {};
  setFontValue($('#m-font'), rs.font || st.math.font);
  setSizeValue($('#m-size'), pxToPt(rs.size || st.math.size));
  $('#m-color').value = rs.color || st.variable.color;
  setFontValue($('#t-font'), st.text.font);
  setSizeValue($('#t-size'), pxToPt(st.text.size));
}

// ---------- diálogos ----------
function stylesDialog() {
  const sheet = H.sheet;
  const st = mergeStyles(sheet.settings.styles);
  const rows = [
    ['math', 'Base matemática (fuente y tamaño)', true, false],
    ['variable', 'Variables', false, true], ['unit', 'Unidades', false, true], ['constant', 'Constantes (π, e, g)', false, true],
    ['function', 'Funciones (sin, max…)', false, true], ['number', 'Números', false, true],
    ['text', 'Texto normal', true, false], ['h1', 'Título 1', true, true], ['h2', 'Título 2', true, true], ['h3', 'Título 3', true, true]
  ];
  const html = `<h2>Estilos</h2>
    <p style="color:#6b7280;margin-top:-6px">Como los estilos de Mathcad: cambian toda la hoja. Para una sola región use la pestaña Formato.</p>
    <table><tr><th>Estilo</th><th>Fuente</th><th>Tamaño (pt)</th><th>Color</th><th>N</th><th>K</th></tr>
    ${rows.map(([k, label, hasSize, hasBI]) => `<tr data-k="${k}"><td>${label}</td>
      <td><select class="fontsel" data-f="font" style="width:170px"></select></td>
      <td>${hasSize ? `<input type="number" data-f="size" min="5" max="72" step="0.5" style="width:60px" value="${pxToPt(st[k].size)}">` : ''}</td>
      <td>${st[k].color !== undefined ? `<input type="color" data-f="color" value="${st[k].color}">` : ''}</td>
      <td>${hasBI ? `<input type="checkbox" data-f="bold" ${st[k].bold ? 'checked' : ''}>` : ''}</td>
      <td>${hasBI && k !== 'h1' && k !== 'h2' && k !== 'h3' ? `<input type="checkbox" data-f="italic" ${st[k].italic ? 'checked' : ''}>` : ''}</td></tr>`).join('')}
    </table>
    <div class="actions"><button class="btn" data-a="reset">Valores de fábrica</button><span style="flex:1"></span>
    <button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="ok">Aplicar</button></div>`;
  H.api.openModal(html, (d, close) => {
    for (const tr of d.querySelectorAll('tr[data-k]')) {
      const k = tr.dataset.k;
      fillFonts(tr.querySelector('select'), st[k].font, k !== 'math' && k !== 'text');
    }
    const read = () => {
      const out = {};
      for (const tr of d.querySelectorAll('tr[data-k]')) {
        const k = tr.dataset.k, o = { ...st[k] };
        for (const inp of tr.querySelectorAll('[data-f]')) {
          const f = inp.dataset.f;
          o[f] = inp.type === 'checkbox' ? inp.checked : f === 'size' ? ptToPx(+inp.value) : inp.value;
        }
        out[k] = o;
      }
      return out;
    };
    d.querySelector('[data-a=ok]').onclick = () => { sheet.setSettings({ styles: read() }, false); close(); syncPanels(); };
    d.querySelector('[data-a=no]').onclick = close;
    d.querySelector('[data-a=reset]').onclick = () => { sheet.setSettings({ styles: JSON.parse(JSON.stringify(DEFAULT_STYLES)) }, false); close(); syncPanels(); };
  });
}

function pageDialog() {
  const sheet = H.sheet;
  const p = sheet.settings.page;
  const html = `<h2>Configurar página</h2>
    <div class="row">Papel <select id="pg-paper">${Object.keys(PAPERS).map(k => `<option ${k === p.paper ? 'selected' : ''}>${k}</option>`).join('')}</select>
      <label><input type="radio" name="pg-or" value="v" ${!p.landscape ? 'checked' : ''}> Vertical</label>
      <label><input type="radio" name="pg-or" value="h" ${p.landscape ? 'checked' : ''}> Horizontal</label></div>
    <div class="row">Márgenes (mm): superior <input type="number" id="pg-t" value="${p.margins.t}" style="width:56px"> inferior <input type="number" id="pg-b" value="${p.margins.b}" style="width:56px">
      izquierdo <input type="number" id="pg-l" value="${p.margins.l}" style="width:56px"> derecho <input type="number" id="pg-r" value="${p.margins.r}" style="width:56px"></div>
    <div class="actions"><button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="ok">Aceptar</button></div>`;
  H.api.openModal(html, (d, close) => {
    d.querySelector('[data-a=no]').onclick = close;
    d.querySelector('[data-a=ok]').onclick = () => {
      const n = id => Math.max(0, Math.min(80, +d.querySelector(id).value || 0));
      sheet.setSettings({ page: { paper: d.querySelector('#pg-paper').value, landscape: d.querySelector('input[name=pg-or]:checked').value === 'h', margins: { t: n('#pg-t'), b: n('#pg-b'), l: n('#pg-l'), r: n('#pg-r') } } }, false);
      close();
    };
  });
}

function headerFooterDialog() {
  const sheet = H.sheet;
  const { header: hd, footer: ft } = sheet.settings;
  const inp = (id, v) => `<input type="text" id="${id}" value="${H.api.escapeHtml(v || '')}" style="width:190px">`;
  const html = `<h2>Encabezado y pie de página</h2>
    <table><tr><th></th><th>Izquierda</th><th>Centro</th><th>Derecha</th></tr>
    <tr><td>Encabezado</td><td>${inp('hd-l', hd.l)}</td><td>${inp('hd-c', hd.c)}</td><td>${inp('hd-r', hd.r)}</td></tr>
    <tr><td>Pie</td><td>${inp('ft-l', ft.l)}</td><td>${inp('ft-c', ft.c)}</td><td>${inp('ft-r', ft.r)}</td></tr></table>
    <p style="color:#6b7280">Campos: <code>{página}</code> <code>{páginas}</code> <code>{archivo}</code> <code>{fecha}</code> <code>{hora}</code> <code>{autor}</code> <code>{proyecto}</code>.
    Ejemplo de pie: <i>Página {página} de {páginas}</i>.</p>
    <div class="actions"><button class="btn" data-a="std">Pie estándar</button><span style="flex:1"></span><button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="ok">Aceptar</button></div>`;
  H.api.openModal(html, (d, close) => {
    const v = id => d.querySelector(id).value;
    d.querySelector('[data-a=std]').onclick = () => { d.querySelector('#ft-l').value = '{proyecto}'; d.querySelector('#ft-c').value = ''; d.querySelector('#ft-r').value = 'Página {página} de {páginas}'; d.querySelector('#hd-l').value = '{archivo}'; d.querySelector('#hd-r').value = '{fecha}'; };
    d.querySelector('[data-a=no]').onclick = close;
    d.querySelector('[data-a=ok]').onclick = () => {
      sheet.setSettings({ header: { l: v('#hd-l'), c: v('#hd-c'), r: v('#hd-r') }, footer: { l: v('#ft-l'), c: v('#ft-c'), r: v('#ft-r') } }, false);
      close();
    };
  });
}

export function propertiesDialog() {
  const sheet = H.sheet;
  const s = sheet.settings;
  const html = `<h2>Propiedades de la hoja</h2>
    <div class="row">Autor <input type="text" id="pr-a" value="${H.api.escapeHtml(s.author || '')}" style="flex:1"></div>
    <div class="row">Proyecto <input type="text" id="pr-p" value="${H.api.escapeHtml(s.project || '')}" style="flex:1"></div>
    <div class="actions"><button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="ok">Aceptar</button></div>`;
  H.api.openModal(html, (d, close) => {
    d.querySelector('[data-a=no]').onclick = close;
    d.querySelector('[data-a=ok]').onclick = () => { sheet.setSettings({ author: d.querySelector('#pr-a').value, project: d.querySelector('#pr-p').value }, false); close(); };
  });
}

// Opciones predeterminadas para las hojas nuevas (como "Establecer como predeterminado" de Mathcad).
export function optionsDialog() {
  const sheet = H.sheet;
  const cur = mergeSettings(loadUserDefaults() || {});
  const opt = (v, t, sel) => `<option value="${v}" ${String(sel) === String(v) ? 'selected' : ''}>${t}</option>`;
  const html = `<h2>Opciones predeterminadas</h2>
    <p style="color:#6b7280;margin-top:-6px">Se usan en cada hoja nueva. La hoja abierta conserva sus propios ajustes.</p>
    <table>
      <tr><th colspan="2">Resultados</th></tr>
      <tr><td>Formato</td><td><select id="o-not">${opt('general', 'General', cur.notation)}${opt('decimal', 'Decimal', cur.notation)}${opt('scientific', 'Científico', cur.notation)}${opt('engineering', 'Ingeniería', cur.notation)}</select></td></tr>
      <tr><td>Decimales</td><td><input type="number" id="o-dec" min="0" max="15" value="${cur.decimals}" style="width:60px"></td></tr>
      <tr><td>Exponencial desde 10^</td><td><input type="number" id="o-exp" min="1" max="15" value="${cur.expThreshold}" style="width:60px"></td></tr>
      <tr><td>Ceros finales</td><td><input type="checkbox" id="o-zeros" ${cur.trailingZeros ? 'checked' : ''}></td></tr>
      <tr><th colspan="2">Cálculo</th></tr>
      <tr><td>Sistema de unidades</td><td><select id="o-units">${systemOptions()}</select></td></tr>
      <tr><td>ORIGIN</td><td><select id="o-origin">${opt(0, '0', cur.origin)}${opt(1, '1', cur.origin)}</select></td></tr>
      <tr><td>Ángulos</td><td><select id="o-deg">${opt(1, 'Radianes', cur.degrees)}${opt(0, 'Grados', cur.degrees)}</select></td></tr>
      <tr><td>Cálculo automático</td><td><input type="checkbox" id="o-auto" ${cur.autoCalc ? 'checked' : ''}></td></tr>
      <tr><th colspan="2">Fuentes</th></tr>
      <tr><td>Matemáticas</td><td><select id="o-mfont" class="fontsel" style="width:190px"></select> <input type="number" id="o-msize" min="5" max="72" step="0.5" value="${pxToPt(cur.styles.math.size)}" style="width:60px" title="Tamaño (pt)"> pt</td></tr>
      <tr><td>Texto</td><td><select id="o-tfont" class="fontsel" style="width:190px"></select> <input type="number" id="o-tsize" min="5" max="72" step="0.5" value="${pxToPt(cur.styles.text.size)}" style="width:60px" title="Tamaño (pt)"> pt</td></tr>
      <tr><th colspan="2">Hoja</th></tr>
      <tr><td>Papel</td><td><select id="o-paper">${Object.keys(PAPERS).map(k => opt(k, k, cur.page.paper)).join('')}</select>
        <label><input type="checkbox" id="o-land" ${cur.page.landscape ? 'checked' : ''}> Horizontal</label></td></tr>
      <tr><td>Cuadrícula</td><td><input type="checkbox" id="o-grid" ${cur.grid ? 'checked' : ''}></td></tr>
      <tr><td>Autor</td><td><input type="text" id="o-author" value="${H.api.escapeHtml(cur.author || '')}" style="width:220px"></td></tr>
    </table>
    <p style="color:#6b7280">Colores de variables y unidades, encabezado y pie: arme una hoja como la quiere y use «Tomar de la hoja actual».</p>
    <div class="actions"><button class="btn" data-a="reset">Valores de fábrica</button><button class="btn" data-a="take">Tomar de la hoja actual</button><span style="flex:1"></span>
      <button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="ok">Guardar</button></div>`;
  H.api.openModal(html, (d, close) => {
    const q = id => d.querySelector(id);
    fillFonts(q('#o-mfont'), cur.styles.math.font);
    fillFonts(q('#o-tfont'), cur.styles.text.font);
    setSystemValue(q('#o-units'), cur.unitSystem || 'si');
    q('#o-units').onchange = e => onSystemChange(e.target, cur.unitSystem, v => setSystemValue(e.target, v));
    const read = () => ({
      notation: q('#o-not').value, decimals: +q('#o-dec').value, expThreshold: +q('#o-exp').value, trailingZeros: q('#o-zeros').checked,
      unitSystem: q('#o-units').value, origin: +q('#o-origin').value, degrees: +q('#o-deg').value, autoCalc: q('#o-auto').checked,
      grid: q('#o-grid').checked, author: q('#o-author').value,
      page: { ...cur.page, paper: q('#o-paper').value, landscape: q('#o-land').checked },
      styles: { ...cur.styles, math: { ...cur.styles.math, font: q('#o-mfont').value, size: ptToPx(+q('#o-msize').value || 11) },
        text: { ...cur.styles.text, font: q('#o-tfont').value, size: ptToPx(+q('#o-tsize').value || 11) } },
      header: cur.header, footer: cur.footer
    });
    const save = s => { saveUserDefaults(s); sheet.userDefaults = s; H.api.toast('Opciones guardadas: se usarán en las hojas nuevas.'); close(); };
    q('[data-a=ok]').onclick = () => save(read());
    q('[data-a=no]').onclick = close;
    q('[data-a=take]').onclick = () => save(JSON.parse(JSON.stringify(sheet.settings)));
    q('[data-a=reset]').onclick = () => { try { localStorage.removeItem(DEFAULTS_KEY); } catch { } sheet.userDefaults = null; H.api.toast('Se restauraron los valores de fábrica.'); close(); };
  });
}

// ---------- buscar y reemplazar ----------
export function findDialog(replace) {
  const sheet = H.sheet;
  sheet.finishEditing();
  let hits = [], k = -1;
  const html = `<h2>Buscar y reemplazar</h2>
    <div class="row">Buscar <input type="text" id="fd-q" style="flex:1"></div>
    <div class="row">Reemplazar con <input type="text" id="fd-r" style="flex:1"></div>
    <div class="row"><label><input type="checkbox" id="fd-case"> Coincidir mayúsculas</label>
      <label><input type="checkbox" id="fd-whole"> Nombre completo (variables)</label></div>
    <div id="fd-msg" style="color:#6b7280;min-height:18px"></div>
    <p style="color:#6b7280;font-size:12px">En las regiones matemáticas se reemplazan nombres de variables: escriba <i>A_s</i> para A con subíndice s.</p>
    <div class="actions"><button class="btn" data-a="next">Buscar siguiente</button><button class="btn" data-a="all">Reemplazar todo</button><button class="btn primary" data-a="no">Cerrar</button></div>`;
  H.api.openModal(html, (d, close) => {
    const q = id => d.querySelector(id);
    const opts = () => ({ matchCase: q('#fd-case').checked, whole: q('#fd-whole').checked });
    const msg = t => { q('#fd-msg').textContent = t; };
    q('[data-a=next]').onclick = () => {
      hits = sheet.find(q('#fd-q').value.replace(/_/g, ''), opts());
      if (!hits.length) return msg('No se encontró.');
      k = (k + 1) % hits.length;
      sheet.selected = new Set([hits[k]]);
      sheet.refreshSelection();
      hits[k].el.scrollIntoView({ block: 'center' });
      msg(`${k + 1} de ${hits.length}`);
    };
    q('[data-a=all]').onclick = () => {
      const n = sheet.replaceAll(q('#fd-q').value, q('#fd-r').value, opts());
      msg(n ? `Se reemplazó en ${n} lugar(es).` : 'No se encontró.');
    };
    q('[data-a=no]').onclick = close;
    q('#fd-q').onkeydown = e => { if (e.key === 'Enter') q('[data-a=next]').click(); };
    q(replace ? '#fd-q' : '#fd-q').focus();
  });
}

export { DEFAULT_SETTINGS };
