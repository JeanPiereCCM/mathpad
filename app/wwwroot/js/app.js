// Interfaz: cinta de opciones, menú Archivo, diálogos, barra de estado y puente con el motor.
import { Sheet, PAGE } from './sheet.js';
import { importMcdx } from './mcdx.js';
import { buildTabs, bindPanels, syncPanels, optionsDialog, findDialog, propertiesDialog, loadUserDefaults } from './panels.js';

// ---------- puente con el programa (WebView2) o con el servidor de desarrollo ----------
const host = window.chrome?.webview;
const pending = new Map();
let seq = 0;
if (host) host.addEventListener('message', e => {
  const msg = e.data;
  if (msg.id !== undefined && pending.has(msg.id)) {
    const p = pending.get(msg.id);
    pending.delete(msg.id);
    msg.ok ? p.res(msg.data) : p.rej(new Error(msg.data));
  } else if (msg.cmd) onHostCommand(msg.cmd, msg.data);
});
const call = (cmd, data) => new Promise((res, rej) => {
  const id = ++seq;
  pending.set(id, { res, rej });
  host.postMessage({ id, cmd, data });
});
const bridge = {
  calc: req => host ? call('calc', req) : fetch('/api/calc', { method: 'POST', body: JSON.stringify(req) }).then(r => {
    if (!r.ok) throw new Error('Motor de cálculo no disponible');
    return r.json();
  })
};

// ---------- estado del documento ----------
const doc = { path: null, name: 'Sin título' };
const $ = s => document.querySelector(s);

const ui = {
  onDirty: () => updateTitle(),
  onPages: n => { $('#st-page').textContent = `${n} ${n === 1 ? 'página' : 'páginas'}`; },
  onZoom: z => { $('#zoom').value = Math.round(z * 100); $('#zoom-val').textContent = Math.round(z * 100) + ' %'; },
  onCalc: (s, n) => {
    const el = $('#st-calc');
    el.className = s;
    el.textContent = s === 'busy' ? 'Calculando…' : s === 'ok' ? 'Calculado' : s === 'errors' ? `${n} ${n === 1 ? 'error' : 'errores'}` : 'Error: ' + n;
  },
  onContext: k => {
    const hints = {
      math: 'Espacio: agranda la selección · : define · = evalúa · / fracción · ^ potencia · . subíndice · Ctrl+G griega',
      text: 'Escribiendo texto · Esc para terminar',
      plot: 'Escriba la expresión del eje Y (varias separadas por comas) y la variable del eje X',
      none: 'Haga clic en la hoja y escriba para crear una región matemática · " para texto'
    };
    $('#st-hint').textContent = hints[k] || '';
    syncPanels();
  },
  onSettings: () => syncPanels(),
  matrixDialog: () => matrixDialog(),
  toast: t => toast(t),
  title: () => doc.name.replace(/\.(mpad|mcdx)$/i, '')
};

const sheet = new Sheet($('#scroller'), bridge, ui);
window.sheet = sheet;

function updateTitle() {
  sheet.docDir = doc.path ? doc.path.replace(/[\\/][^\\/]*$/, '') : null;
  const t = doc.name + (sheet.dirty ? ' •' : '');
  $('#doctitle').textContent = t;
  document.title = t + ' — MathPad';
  if (host) call('state', { title: doc.name, dirty: sheet.dirty }).catch(() => { });
}

// ---------- íconos ----------
const I = {
  math: '<svg viewBox="0 0 32 32"><rect x="3" y="5" width="26" height="22" rx="2" fill="#eef4fc" stroke="#1f5fae"/><text x="7" y="21" font-family="Cambria Math,serif" font-style="italic" font-size="13" fill="#1f2328">x</text><text x="15" y="21" font-family="Cambria Math,serif" font-size="12" fill="#1f5fae">≔</text></svg>',
  text: '<svg viewBox="0 0 32 32"><rect x="3" y="5" width="26" height="22" rx="2" fill="#fff" stroke="#6b7280"/><path d="M8 11h16M8 16h16M8 21h10" stroke="#1f2328" stroke-width="1.6"/></svg>',
  plot: '<svg viewBox="0 0 32 32"><path d="M5 4v23h24" fill="none" stroke="#1f2328" stroke-width="1.5"/><path d="M7 23c4-14 8-14 11-6s6 4 10-9" fill="none" stroke="#c0392b" stroke-width="2"/><path d="M7 20l6-5 6 2 8-7" fill="none" stroke="#1f5fae" stroke-width="1.6"/></svg>',
  image: '<svg viewBox="0 0 32 32"><rect x="3" y="6" width="26" height="20" rx="2" fill="#f3f7fc" stroke="#6b7280"/><circle cx="11" cy="12" r="2.5" fill="#d68910"/><path d="M5 24l8-8 5 5 4-3 6 6" fill="#9cc3a5" stroke="#2e8b57"/></svg>',
  matrix: '<svg viewBox="0 0 32 32"><path d="M8 5H5v22h3M24 5h3v22h-3" fill="none" stroke="#1f2328" stroke-width="1.6"/><g fill="#1f5fae"><rect x="9" y="9" width="5" height="5"/><rect x="18" y="9" width="5" height="5"/><rect x="9" y="18" width="5" height="5"/><rect x="18" y="18" width="5" height="5"/></g></svg>',
  fn: '<svg viewBox="0 0 32 32"><text x="3" y="23" font-family="Cambria Math,serif" font-style="italic" font-size="20" fill="#1f5fae">f</text><text x="12" y="23" font-family="Cambria Math,serif" font-size="16" fill="#1f2328">(x)</text></svg>',
  calc: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="11" fill="#e9f5ec" stroke="#2e7d32" stroke-width="1.6"/><path d="M11 16l4 4 7-8" fill="none" stroke="#2e7d32" stroke-width="2.2"/></svg>',
  prog: '<svg viewBox="0 0 32 32"><path d="M7 5v22" stroke="#1f2328" stroke-width="1.8"/><path d="M11 9h14M11 16h10M11 23h14" stroke="#1f5fae" stroke-width="2"/></svg>',
  units: '<svg viewBox="0 0 32 32"><rect x="3" y="11" width="26" height="10" rx="1.5" fill="#fdf3dc" stroke="#b7791f"/><path d="M8 11v4M13 11v6M18 11v4M23 11v6" stroke="#b7791f" stroke-width="1.4"/></svg>',
  greek: '<svg viewBox="0 0 32 32"><text x="4" y="23" font-family="Cambria Math,serif" font-style="italic" font-size="19" fill="#1f5fae">αβ</text></svg>',
  pdf: '<svg viewBox="0 0 32 32"><path d="M8 3h12l6 6v20H8z" fill="#fff" stroke="#c0392b" stroke-width="1.5"/><text x="10" y="23" font-family="Segoe UI" font-weight="700" font-size="8" fill="#c0392b">PDF</text></svg>',
  print: '<svg viewBox="0 0 32 32"><rect x="5" y="12" width="22" height="11" rx="2" fill="#eef1f5" stroke="#4b5563"/><path d="M10 12V5h12v7M10 19h12v8H10z" fill="#fff" stroke="#4b5563"/></svg>',
  export: '<svg viewBox="0 0 32 32"><path d="M8 3h12l6 6v20H8z" fill="#fff" stroke="#1f5fae" stroke-width="1.5"/><path d="M12 19h9M17 15l4 4-4 4" fill="none" stroke="#1f5fae" stroke-width="1.6"/></svg>',
  grid: '<svg viewBox="0 0 32 32"><path d="M4 4h24v24H4zM4 12h24M4 20h24M12 4v24M20 4v24" fill="none" stroke="#7a8aa5" stroke-width="1.2"/></svg>',
  spaceIn: '<svg viewBox="0 0 32 32"><path d="M4 9h24M4 23h24" stroke="#6b7280" stroke-width="1.5"/><path d="M16 11v10M12 15l4-4 4 4M12 17l4 4 4-4" fill="none" stroke="#1f5fae" stroke-width="1.6"/></svg>',
  spaceOut: '<svg viewBox="0 0 32 32"><path d="M4 9h24M4 23h24" stroke="#6b7280" stroke-width="1.5"/><path d="M12 11l4 4 4-4M12 21l4-4 4 4" fill="none" stroke="#c0392b" stroke-width="1.6"/></svg>',
  help: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#eef4fc" stroke="#1f5fae" stroke-width="1.5"/><text x="11.5" y="22" font-family="Segoe UI" font-weight="700" font-size="16" fill="#1f5fae">?</text></svg>',
  area: '<svg viewBox="0 0 32 32"><path d="M3 8h26M3 24h26" stroke="#9fb3d1" stroke-width="2"/><rect x="5" y="4" width="12" height="8" rx="4" fill="#f4f7fc" stroke="#2b4a7a"/><path d="M8 7l3 2-3 2" fill="#2b4a7a"/><path d="M7 15h12M7 19h8" stroke="#6b7280" stroke-width="1.5"/></svg>',
  solve: '<svg viewBox="0 0 32 32"><rect x="4" y="4" width="24" height="24" rx="2" fill="#fff" stroke="#1f5fae" stroke-width="1.4"/><path d="M4 12h24M4 20h24" stroke="#9fb3d1"/><text x="7" y="10.5" font-family="Cambria Math,serif" font-style="italic" font-size="7" fill="#1f2328">x≔1</text><text x="7" y="18.5" font-family="Cambria Math,serif" font-size="7" fill="#1f2328">f(x)=0</text><text x="7" y="26.5" font-family="Cambria Math,serif" font-size="7" fill="#c0392b">find(x)</text></svg>',
  combo: '<svg viewBox="0 0 32 32"><rect x="3" y="9" width="26" height="13" rx="2" fill="#fff" stroke="#4b5563" stroke-width="1.4"/><path d="M21 9v13" stroke="#4b5563"/><path d="M23 14l2.5 3 2.5-3" fill="#1f5fae"/><path d="M7 15.5h10" stroke="#1f2328" stroke-width="1.6"/></svg>',
  check: '<svg viewBox="0 0 32 32"><rect x="6" y="6" width="20" height="20" rx="3" fill="#fff" stroke="#4b5563" stroke-width="1.6"/><path d="M10 16l4 4 8-9" fill="none" stroke="#2e7d32" stroke-width="2.6"/></svg>',
  slider: '<svg viewBox="0 0 32 32"><path d="M4 16h24" stroke="#9aa3ad" stroke-width="3" stroke-linecap="round"/><path d="M4 16h13" stroke="#1f5fae" stroke-width="3" stroke-linecap="round"/><circle cx="18" cy="16" r="5" fill="#fff" stroke="#1f5fae" stroke-width="2"/></svg>',
  polar: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="none" stroke="#9aa3ad"/><circle cx="16" cy="16" r="6" fill="none" stroke="#c7ccd3"/><path d="M4 16h24M16 4v24" stroke="#c7ccd3"/><path d="M16 16c4-8 10-6 9 0s-6 9-9 0c-3-8-9-6-8 0s5 8 8 0" fill="none" stroke="#c0392b" stroke-width="1.6"/></svg>',
  plotfmt: '<svg viewBox="0 0 32 32"><path d="M5 4v23h24" fill="none" stroke="#1f2328" stroke-width="1.5"/><path d="M7 22l6-7 5 4 9-11" fill="none" stroke="#1f5fae" stroke-width="1.8" stroke-dasharray="4 2"/><circle cx="13" cy="15" r="2" fill="#c0392b"/><circle cx="18" cy="19" r="2" fill="#c0392b"/></svg>',
  table: '<svg viewBox="0 0 32 32"><rect x="4" y="5" width="24" height="22" rx="1.5" fill="#fff" stroke="#4b5563" stroke-width="1.3"/><rect x="4" y="5" width="24" height="5" fill="#dce8f8"/><path d="M4 10h24M4 15h24M4 21h24M12 5v22M20 5v22" stroke="#9aa3ad"/></svg>',
  surf: '<svg viewBox="0 0 32 32"><path d="M4 22l9-6 8 3 7-6v9l-7 6-8-3-9 6z" fill="#5ec962" stroke="#21918c"/><path d="M4 22l9-6 8 3 7-6" fill="none" stroke="#3b528b" stroke-width="1.4"/><path d="M13 16v9M21 19v9" stroke="#21918c"/></svg>',
  contour: '<svg viewBox="0 0 32 32"><rect x="3" y="4" width="26" height="24" fill="#3b528b"/><ellipse cx="16" cy="16" rx="11" ry="9" fill="#21918c"/><ellipse cx="16" cy="16" rx="7" ry="5.5" fill="#5ec962"/><ellipse cx="16" cy="16" rx="3" ry="2.4" fill="#fde725"/></svg>',
  page: '<svg viewBox="0 0 32 32"><path d="M8 3h12l6 6v20H8z" fill="#fff" stroke="#4b5563" stroke-width="1.4"/><path d="M11 9h8M11 13h12M11 17h12M11 21h9" stroke="#9fb3d1" stroke-width="1.4"/></svg>',
  hf: '<svg viewBox="0 0 32 32"><path d="M8 3h16v26H8z" fill="#fff" stroke="#4b5563" stroke-width="1.4"/><rect x="10" y="5" width="12" height="3" fill="#1f5fae"/><rect x="10" y="24" width="12" height="3" fill="#1f5fae"/><path d="M11 12h10M11 16h10M11 20h7" stroke="#c7ccd3" stroke-width="1.4"/></svg>',
  find: '<svg viewBox="0 0 32 32"><circle cx="13" cy="13" r="8" fill="#eef4fc" stroke="#1f5fae" stroke-width="2"/><path d="M19 19l8 8" stroke="#1f5fae" stroke-width="3" stroke-linecap="round"/></svg>',
  props: '<svg viewBox="0 0 32 32"><rect x="5" y="4" width="22" height="24" rx="2" fill="#fff" stroke="#4b5563" stroke-width="1.4"/><circle cx="12" cy="12" r="3" fill="#1f5fae"/><path d="M17 11h7M17 14h5M9 20h14M9 24h10" stroke="#9aa3ad" stroke-width="1.4"/></svg>',
  gear: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.5" fill="none" stroke="#4b5563" stroke-width="1.3"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M3 13l1.4-1.4M11.6 4.4L13 3" stroke="#4b5563" stroke-width="1.3"/></svg>',
  kbd: '<svg viewBox="0 0 32 32"><rect x="3" y="9" width="26" height="15" rx="2" fill="#fff" stroke="#4b5563"/><path d="M7 14h2M11 14h2M15 14h2M19 14h2M23 14h2M9 19h14" stroke="#4b5563" stroke-width="1.6"/></svg>',
  save: '<svg viewBox="0 0 16 16"><path d="M2 2h10l2 2v10H2z" fill="#eef4fc" stroke="#1f5fae"/><path d="M4.5 2v4h6V2M4.5 14V9h7v5" fill="none" stroke="#1f5fae"/></svg>',
  undo: '<svg viewBox="0 0 16 16"><path d="M5 4L2 7l3 3" fill="none" stroke="#1f2328" stroke-width="1.4"/><path d="M2.5 7H10a4 4 0 010 8H7" fill="none" stroke="#1f2328" stroke-width="1.4"/></svg>',
  redo: '<svg viewBox="0 0 16 16"><path d="M11 4l3 3-3 3" fill="none" stroke="#1f2328" stroke-width="1.4"/><path d="M13.5 7H6a4 4 0 000 8h3" fill="none" stroke="#1f2328" stroke-width="1.4"/></svg>',
  new: '<svg viewBox="0 0 16 16"><path d="M3 1h7l3 3v11H3z" fill="#fff" stroke="#4b5563"/></svg>',
  open: '<svg viewBox="0 0 16 16"><path d="M1 3h5l1 2h8v9H1z" fill="#fdf3dc" stroke="#b7791f"/></svg>',
  mcdx: '<svg viewBox="0 0 16 16"><path d="M3 1h7l3 3v11H3z" fill="#fff" stroke="#4b5563"/><text x="4" y="12" font-family="Segoe UI" font-weight="700" font-size="6" fill="#1f5fae">MC</text></svg>'
};

// ---------- cinta ----------
const S = (label, title, action) => ({ t: 'sm', label, title, action });
const W = (label, title, action) => ({ t: 'smt', label: `<span class="kwb">${label}</span>`, title, action });
const B = (icon, label, action, title) => ({ t: 'big', icon, label, action, title });
const cmd = (...a) => () => sheet.command(...a);

const GREEK_LIST = 'αβγδεζηθικλμνξπρστυφχψωΓΔΘΛΞΠΣΦΨΩ'.split('');
const UNITS = {
  'Longitud': ['m', 'cm', 'mm', 'km', 'in', 'ft'],
  'Área y volumen': ['m^2', 'cm^2', 'mm^2', 'm^3', 'cm^3', 'L'],
  'Fuerza': ['N', 'kN', 'MN', 'kgf', 'tf', 'lbf', 'kip'],
  'Presión': ['Pa', 'kPa', 'MPa', 'GPa', 'kgf/cm^2', 'tf/m^2', 'psi', 'ksi'],
  'Momento': ['kN·m', 'tf·m', 'kgf·cm', 'N·mm'],
  'Carga distribuida': ['kN/m', 'tf/m', 'kgf/m', 'kN/m^2', 'kgf/m^2'],
  'Masa y peso': ['kg', 'g', 't', 'kN/m^3', 'tf/m^3', 'kgf/m^3'],
  'Tiempo, frecuencia, ángulo': ['s', 'min', 'h', 'Hz', 'rad', 'deg']
};

const TABS = [
  {
    name: 'Matemáticas', groups: [
      { label: 'Regiones', items: [B('math', 'Matemáticas', cmd('math'), 'Región matemática'), B('text', 'Texto', cmd('text'), 'Región de texto (Ctrl+T o ")'), B('image', 'Imagen', () => insertImage(), 'Insertar imagen (o pegar con Ctrl+V)'), B('area', 'Área', () => sheet.newArea(), 'Área plegable: agrupa regiones que se pueden ocultar'), B('solve', 'Bloque de solución', cmd('solve'), 'Resolver ecuaciones: valores de prueba, restricciones y find / minerr / maximize / minimize')] },
      {
        label: 'Operadores', grid: [
          S('≔', 'Definir  ( : )', cmd('define')), S('=', 'Evaluar  ( = )', cmd('eval')), S('=', 'Igualdad lógica  (Ctrl+=)', cmd('op', '≡')),
          S('+', 'Suma', cmd('op', '+')), S('−', 'Resta', cmd('op', '−')), S('·', 'Multiplicación  ( * )', cmd('op', '·')),
          S('▫⁄▫', 'División  ( / )', cmd('wrap', 'frac')), S('▫ⁿ', 'Potencia  ( ^ )', cmd('wrap', 'sup')), S('▫ₙ', 'Subíndice literal  ( . )', () => sheet.ensureMath().literalSubscript()),
          S('√▫', 'Raíz cuadrada  ( \\ )', cmd('wrap', 'sqrt')), S('ⁿ√▫', 'Raíz n-ésima  (Ctrl+\\)', cmd('wrap', 'root')), S('|▫|', 'Valor absoluto  ( | )', cmd('wrap', 'abs')),
          S('(▫)', 'Paréntesis  ( \' )', cmd('wrap', 'paren')), S('▫ᵢ', 'Índice de vector  ( [ )', cmd('wrap', 'idx')), S('n!', 'Factorial  ( ! )', cmd('op', '!')),
          S('×', 'Producto vectorial  (Ctrl+8)', cmd('op', '×')), S('..', 'Rango  ( ; )', cmd('op', '..')), S('←', 'Definición local  ( { )', cmd('op', '←'))
        ]
      },
      {
        label: 'Comparación', grid: [
          S('<', 'Menor que', cmd('op', '<')), S('>', 'Mayor que', cmd('op', '>')), S('≠', 'Distinto  (Ctrl+3)', cmd('op', '≠')),
          S('≤', 'Menor o igual  (Ctrl+9)', cmd('op', '≤')), S('≥', 'Mayor o igual  (Ctrl+0)', cmd('op', '≥')), S('∧', 'Y lógico', cmd('op', '∧'))
        ]
      },
      {
        label: 'Cálculo', grid: [
          S('∫', 'Integral definida  ( & )', cmd('box', 'int')), S('d/dx', 'Derivada  ( ? )', cmd('box', 'der')), S('∑', 'Sumatoria  ( $ )', cmd('box', 'sum')),
          S('∏', 'Productoria  ( # )', cmd('box', 'prod'))
        ]
      },
      { label: 'Símbolos', items: [B('greek', 'Griegas', () => paletteDialog('Letras griegas', GREEK_LIST, c => sheet.command('char', c)), 'Letras griegas (o escriba la letra y pulse Ctrl+G)'), B('units', 'Unidades', () => unitsDialog(), 'Insertar unidades')] },
      {
        label: 'Constantes', grid: [S('π', 'Pi  (p + Ctrl+G)', cmd('char', 'π')), S('e', 'Número e', cmd('char', 'e')), S('∞', 'Infinito', cmd('char', '∞')), S('g', 'Gravedad (9.807 m/s²)', cmd('char', 'g'))]
      },
      {
        label: 'Programación', items: [B('prog', 'Programa', cmd('program'), 'Insertar programa (Ctrl+Shift+P)')], grid: [
          W('Línea', 'Agregar línea (Enter dentro del programa)', cmd('line')), W('if', 'Condición: valor if condición', cmd('keyword', 'if')), W('else if', 'Otra condición (solo si las anteriores no se cumplieron)', cmd('keyword', 'elseif')), W('otherwise', 'En otro caso', cmd('keyword', 'otherwise')),
          W('for', 'Bucle: for i ∈ 1..n', cmd('loop', 'for')), W('while', 'Bucle: while condición', cmd('loop', 'while')), W('← local', 'Definición local  ( { )', cmd('op', '←')),
          W('break', 'Salir del bucle (break if condición)', cmd('keyword', 'break')), W('continue', 'Siguiente vuelta del bucle', cmd('keyword', 'continue')), W('return', 'Devolver un valor y terminar', cmd('keyword', 'return')),
          W('"texto"', 'Texto entre comillas (en una región matemática: ")', cmd('string'))
        ]
      }
    ]
  },
  {
    name: 'Entrada/salida', groups: [
      {
        label: 'Controles', items: [
          B('combo', 'Lista desplegable', cmd('control', 'combo'), 'Escriba el nombre, luego este botón: x ≔ [lista]. Clic en la lista para elegir o editar opciones'),
          B('check', 'Casilla', cmd('control', 'check'), 'Vale 1 marcada y 0 sin marcar'),
          B('slider', 'Deslizador', cmd('control', 'slider'), 'Valor numérico que se elige deslizando')
        ]
      },
      { label: 'Cómo se usa', html: '<div style="max-width:380px;line-height:1.35;color:#4b5563;padding-top:4px">Escriba el nombre de la variable (por ejemplo <i>d</i>) y pulse un control: queda <i>d ≔ [control]</i>. Después, un clic sobre el control cambia su valor y la hoja se recalcula.</div>' }
    ]
  },
  {
    name: 'Matrices', groups: [
      { label: 'Insertar', items: [B('matrix', 'Matriz', () => matrixDialog(), 'Insertar matriz o vector (Ctrl+M)'), B('table', 'Tabla', cmd('table'), 'Tabla de datos: cada columna (nombre, unidad, valores) define un vector')] },
      {
        label: 'Tabla', grid: [
          { t: 'smt', label: 'Agregar columna', title: 'A la tabla que se edita o está seleccionada', action: () => sheet.command('tableCol', true) || toast('Haga clic en una tabla.') },
          { t: 'smt', label: 'Quitar columna', title: 'Quita la última columna', action: () => sheet.command('tableCol', false) || toast('Haga clic en una tabla.') }
        ]
      },
      {
        label: 'Filas y columnas', grid: [
          { t: 'smt', label: 'Insertar fila', title: 'Ctrl+Enter dentro de la matriz', action: cmd('matrixOp', 'addRow') },
          { t: 'smt', label: 'Insertar columna', title: 'Ctrl+Shift+Enter dentro de la matriz', action: cmd('matrixOp', 'addCol') },
          { t: 'smt', label: 'Eliminar fila', action: cmd('matrixOp', 'delRow') },
          { t: 'smt', label: 'Eliminar columna', action: cmd('matrixOp', 'delCol') }
        ]
      },
      {
        label: 'Operadores', grid: [
          S('Mᵀ', 'Transpuesta  (Ctrl+1)', () => { const e = sheet.ensureMath(); e.wrap('sup'); e.insertOp('T'); e.right(); }),
          S('M⁻¹', 'Inversa', () => { const e = sheet.ensureMath(); e.wrap('sup'); e.insertOp('−'); e.insertChar('1'); }),
          S('|M|', 'Determinante', cmd('wrap', 'abs')),
          S('Mᵢ', 'Elemento  ( [ )', cmd('wrap', 'idx')), S('v⃗', 'Vectorizar: operar elemento a elemento (Ctrl+Shift+-)', cmd('wrap', 'vec')), S('M⟨j⟩', 'Columna j de la matriz (Ctrl+6 en Mathcad)', cmd('column')), S('×', 'Producto vectorial', cmd('op', '×')), S('·', 'Producto', cmd('op', '·'))
        ]
      },
      {
        label: 'Funciones de matrices', grid: [
          { t: 'smt', label: 'length', title: 'Número de elementos', action: cmd('func', 'length') },
          { t: 'smt', label: 'rows', title: 'Número de filas', action: cmd('func', 'rows') },
          { t: 'smt', label: 'cols', title: 'Número de columnas', action: cmd('func', 'cols') },
          { t: 'smt', label: 'identity', title: 'Matriz identidad', action: cmd('func', 'identity') },
          { t: 'smt', label: 'lsolve', title: 'Resolver A·x = b', action: cmd('func', 'lsolve', 2) },
          { t: 'smt', label: 'eigenvals', title: 'Valores propios', action: cmd('func', 'eigenvals') }
        ]
      }
    ]
  },
  {
    name: 'Funciones', groups: [
      { label: 'Biblioteca', items: [B('fn', 'Todas las funciones', () => functionsDialog(), 'Buscar e insertar una función')] },
      {
        label: 'Frecuentes', grid: ['sin', 'cos', 'tan', 'ln', 'log', 'exp', 'max', 'min', 'if', 'floor', 'ceil', 'round']
          .map(f => ({ t: 'smt', label: f, action: cmd('func', f, f === 'if' ? 3 : 1) }))
      },
      {
        label: 'Simbólico', grid: [
          W('→ evaluar', 'Evaluación simbólica  (Ctrl+.)', cmd('symbolic')), W('simplify', 'Simplificar', cmd('symbolic', 'simplify')), W('expand', 'Expandir', cmd('symbolic', 'expand')),
          W('factor', 'Factorizar', cmd('symbolic', 'factor')), W('solve', 'Resolver para una variable: solve, x', cmd('symbolic', 'solve')), W('substitute', 'Sustituir: substitute, x=valor', cmd('symbolic', 'substitute')),
          W('float', 'Valor numérico: float, decimales', cmd('symbolic', 'float')), W('parfrac', 'Fracciones parciales', cmd('symbolic', 'parfrac')), W('laplace', 'Transformada de Laplace: laplace, t, s', cmd('symbolic', 'laplace'))
        ]
      },
      {
        label: 'Resolver', grid: [
          { t: 'smt', label: 'root(f(x), x, a, b)', title: 'Raíz de f(x) entre a y b', action: cmd('func', 'root', 4) },
          { t: 'smt', label: 'rkfixed(y, x1, x2, n, D)', title: 'Ecuación diferencial y′ = D(x, y) con Runge-Kutta: devuelve la tabla [x, y]', action: cmd('func', 'rkfixed', 5) },
          { t: 'smt', label: 'Bloque de solución', title: 'find / minerr / maximize / minimize', action: cmd('solve') }
        ]
      }
    ]
  },
  {
    name: 'Gráficos', groups: [
      { label: 'Insertar', items: [B('plot', 'Gráfico XY', cmd('plot'), 'Gráfico XY ( @ )'), B('polar', 'Gráfico polar', cmd('polar'), 'r(θ) en coordenadas polares: eje Y = radio, eje X = ángulo'),
        B('surf', 'Superficie 3D', cmd('plot3d', 'surface'), 'z = f(x, y) o una matriz; arrastre para girar'), B('contour', 'Contorno', cmd('plot3d', 'contour'), 'Curvas de nivel de z = f(x, y)')] },
      { label: 'Formato', items: [B('plotfmt', 'Formato del gráfico', () => plotFormat(), 'Escala logarítmica, leyenda, colores, líneas y marcadores (o doble clic en el gráfico)')] },
      { label: 'Cómo se usa', html: '<div style="max-width:420px;line-height:1.35;color:#4b5563;padding-top:4px">Escriba en el eje Y la función (por ejemplo <i>f(x)</i> o <i>sin(x), cos(x)</i>) y en el eje X la variable. Si la variable no está definida, se grafica entre los límites de los extremos del eje X (por defecto −10 a 10). Si es un vector, se grafican los puntos.</div>' }
    ]
  },
  ...buildTabs({ B, S, sheet, get api() { return window.mathpad; }, exec, exportPdf, printDoc, exportCpd, exportMcdx: () => exportMcdxFile() }),
  {
    name: 'Ayuda', groups: [
      { label: 'Ayuda', items: [B('kbd', 'Atajos de teclado', () => helpDialog(), 'F1'), B('help', 'Acerca de', () => aboutDialog())] }
    ]
  }
];

function buildRibbon() {
  const tabs = $('#tabs'), panels = $('#panels');
  TABS.forEach((tab, i) => {
    const b = document.createElement('button');
    b.textContent = tab.name;
    const p = document.createElement('div');
    p.className = 'panel';
    for (const g of tab.groups) {
      const ge = document.createElement('div');
      ge.className = 'group';
      const body = document.createElement('div');
      body.className = 'gbody';
      for (const it of g.items || []) body.append(button(it));
      if (g.grid) {
        const grid = document.createElement('div');
        grid.className = 'smgrid';
        for (const it of g.grid) grid.append(button(it));
        body.append(grid);
      }
      if (g.html) body.insertAdjacentHTML('beforeend', g.html);
      const lab = document.createElement('div');
      lab.className = 'glabel';
      lab.textContent = g.label;
      ge.append(body, lab);
      p.append(ge);
    }
    b.onclick = () => selectTab(i);
    tabs.append(b);
    panels.append(p);
  });
  selectTab(0);
  for (const q of document.querySelectorAll('#qat [data-cmd]')) q.innerHTML = I[q.dataset.cmd];
}

function button(it) {
  if (it.t === 'field') {
    const d = document.createElement('div');
    d.className = 'field';
    d.innerHTML = it.html;
    return d;
  }
  const b = document.createElement('button');
  b.className = it.t;
  if (it.title) b.title = it.title;
  if (it.t === 'big') b.innerHTML = I[it.icon] + `<span>${it.label}</span>`;
  else b.innerHTML = it.label;
  b.addEventListener('mousedown', e => e.preventDefault());
  b.addEventListener('click', () => { closeFileMenu(); it.action?.(); });
  return b;
}

function selectTab(i) {
  document.querySelectorAll('#tabs button').forEach((b, k) => b.classList.toggle('active', k === i));
  document.querySelectorAll('.panel').forEach((p, k) => p.classList.toggle('active', k === i));
}

function exec(command, value) {
  if (!sheet.editing?.text) return;
  document.execCommand(command, false, value);
  const r = sheet.editing.region;
  r.html = r.el.querySelector('.tx').innerHTML;
  sheet.commit(r.id);
}

// ---------- menú Archivo ----------
function openFileMenu() {
  const m = $('#filemenu');
  const it = (icon, label, kbd, fn) => {
    const b = document.createElement('button');
    b.innerHTML = (I[icon] || '') + `<span>${label}</span>` + (kbd ? `<span class="kbd">${kbd}</span>` : '');
    b.onclick = () => { closeFileMenu(); fn(); };
    return b;
  };
  m.replaceChildren(
    it('new', 'Nuevo', 'Ctrl+N', () => newDoc()),
    it('new', 'Nuevo desde plantilla…', '', () => confirmDiscard().then(ok => ok && import('./templates.js').then(m => m.openTemplateGallery(api)))),
    it('open', 'Abrir…', 'Ctrl+O', () => openDoc()),
    it('save', 'Guardar', 'Ctrl+S', () => saveDoc()),
    it('save', 'Guardar como…', 'Ctrl+Shift+S', () => saveDoc(true)),
    document.createElement('hr'),
    it('save', 'Guardar como plantilla…', '', () => import('./templates.js').then(m => m.saveAsTemplate(api))),
    it('mcdx', 'Abrir hoja de Mathcad Prime (.mcdx) o Calcpad (.cpd)…', '', () => openDoc()),
    it('mcdx', 'Exportar a Mathcad Prime (.mcdx)…', '', () => exportMcdxFile()),
    it('pdf', 'Exportar PDF…', '', () => exportPdf()),
    it('export', 'Exportar a Calcpad (.cpd)…', '', () => exportCpd()),
    it('print', 'Imprimir…', 'Ctrl+P', () => printDoc()),
    document.createElement('hr'),
    it('props', 'Propiedades de la hoja…', '', () => propertiesDialog()),
    it('gear', 'Opciones predeterminadas…', '', () => optionsDialog()),
    it('kbd', 'Atajos de teclado', 'F1', () => helpDialog())
  );
  m.hidden = false;
  if (host) call('recent').then(list => {
    if (!list?.length || m.hidden) return;
    const h = document.createElement('div');
    h.className = 'recent';
    h.innerHTML = '<div class="rtitle">Recientes</div>';
    for (const path of list) {
      const b = document.createElement('button');
      b.title = path;
      b.innerHTML = `<span>${escapeHtml(path.split(/[\\/]/).pop())}</span>`;
      b.onclick = async () => {
        closeFileMenu();
        if (!(await confirmDiscard())) return;
        try { loadFile(await call('openPath', path)); } catch (e) { alertDialog(e.message); }
      };
      h.append(b);
    }
    m.append(h);
  }).catch(() => { });
}
function closeFileMenu() { $('#filemenu').hidden = true; }

async function confirmDiscard() {
  if (!sheet.dirty) return true;
  return confirmDialog('La hoja tiene cambios sin guardar. ¿Descartarlos?');
}

async function newDoc() {
  if (!(await confirmDiscard())) return;
  sheet.newDoc();
  doc.path = null;
  doc.name = 'Sin título';
  updateTitle();
}

function loadFile(f) {
  if (/\.cpd$/i.test(f.name || '')) {
    return import('./cpdImport.js').then(m => {
      sheet.load(m.importCpd(f.content));
      doc.path = null;
      doc.name = f.name.replace(/\.cpd$/i, '') + '.mpad';
      sheet.setDirty(true);
      updateTitle();
    }).catch(e => alertDialog('No se pudo importar: ' + e.message));
  }
  if (f.mcdx) {
    const json = importMcdx(f.mcdx, f.parts || {}, f.calc);
    sheet.load(json);
    doc.path = null;
    doc.name = f.name.replace(/\.mcdx$/i, '') + '.mpad';
    sheet.setDirty(true);
    if (json.warnings?.length) toast(`Importado de Mathcad. ${json.warnings.length} elemento(s) no se pudieron convertir.`);
  } else {
    sheet.load(f.content);
    doc.path = f.path;
    doc.name = f.name;
  }
  updateTitle();
}

async function openDoc() {
  if (!(await confirmDiscard())) return;
  if (host) {
    try {
      const f = await call('open');
      if (f) loadFile(f);
    } catch (e) { alertDialog('No se pudo abrir el archivo: ' + e.message); }
    return;
  }
  const inp = $('#fileinput');
  inp.onchange = async () => {
    const file = inp.files[0];
    inp.value = '';
    if (!file) return;
    try {
      if (/\.mcdx$/i.test(file.name)) loadFile({ name: file.name, ...(await readMcdxInBrowser(file)) });
      else loadFile({ name: file.name, content: await file.text() });
    } catch (e) { alertDialog('No se pudo abrir el archivo: ' + e.message); }
  };
  inp.click();
}

// En modo desarrollo el .mcdx lo descomprime el servidor local.
async function readMcdxInBrowser(file) {
  const r = await fetch('/api/mcdx', { method: 'POST', body: file });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

async function saveDoc(saveAs = false) {
  sheet.finishEditing();
  const content = sheet.serialize();
  if (host) {
    try {
      const r = await call('save', { path: doc.path, content, saveAs, suggested: doc.name.endsWith('.mpad') ? doc.name : doc.name + '.mpad' });
      if (!r) return false;
      doc.path = r.path;
      doc.name = r.name;
    } catch (e) { alertDialog('No se pudo guardar: ' + e.message); return false; }
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    a.download = doc.name.endsWith('.mpad') ? doc.name : doc.name + '.mpad';
    a.click();
    doc.name = a.download;
  }
  sheet.setDirty(false);
  updateTitle();
  return true;
}

function plotFormat() {
  const r = sheet.editing?.plot?.type === 'plot' ? sheet.editing.plot : [...sheet.selected].find(x => x.type === 'plot');
  if (!r) return toast('Seleccione un gráfico (clic en él) o haga doble clic sobre el gráfico.');
  import('./plotfmt.js').then(m => m.plotFormatDialog(sheet, r, api));
}

function exportMcdxFile() {
  return import('./mcdxExport.js')
    .then(async m => saveBinary(await m.exportMcdx(sheet), ui.title() + '.mcdx', 'Mathcad Prime (*.mcdx)|*.mcdx'))
    .catch(e => alertDialog('No se pudo exportar a Mathcad: ' + e.message));
}

// Guarda bytes (Uint8Array) con el diálogo del programa, o como descarga en el navegador.
async function saveBinary(bytes, suggested, filter) {
  if (host) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return call('saveBinary', { base64: btoa(bin), suggested, filter });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes]));
  a.download = suggested;
  a.click();
  return suggested;
}

// API para los módulos que se cargan aparte (plantillas, exportar, importar…).
const api = {
  get sheet() { return sheet; },
  host: !!host,
  call: (cmd, data) => host ? call(cmd, data) : Promise.reject(new Error('Solo en el programa de escritorio')),
  saveBinary, openModal, alertDialog, toast, escapeHtml,
  loadDoc(json, name) {
    sheet.load(json);
    doc.path = null;
    doc.name = name || 'Sin título';
    sheet.setDirty(!!name);
    updateTitle();
  }
};
window.mathpad = api;

async function exportCpd() {
  const content = sheet.toCalcpad();
  const suggested = ui.title() + '.cpd';
  if (host) { try { await call('export', { content, suggested, ext: 'cpd' }); } catch (e) { alertDialog(e.message); } return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }));
  a.download = suggested;
  a.click();
}

function withPrintLayout(fn) {
  sheet.finishEditing();
  sheet.selected.clear();
  sheet.refreshSelection();
  const zoom = sheet.zoom;
  sheet.setZoom(1);
  sheet.setPrintMode(true);
  return Promise.resolve(fn()).finally(() => { sheet.setPrintMode(false); sheet.setZoom(zoom); });
}

function exportPdf() {
  if (!host) return printDoc();
  return withPrintLayout(() => call('pdf', { suggested: ui.title() + '.pdf', widthIn: PAGE.widthIn, heightIn: PAGE.heightIn }).catch(e => alertDialog(e.message)));
}

function printDoc() {
  return withPrintLayout(() => host ? call('print') : new Promise(r => { window.print(); setTimeout(r, 200); }));
}

function onHostCommand(cmdName, data) {
  if (cmdName === 'openFile') loadFile(data);
  if (cmdName === 'saveAndClose') saveDoc().then(ok => ok && call('close'));
}

// ---------- imágenes ----------
function insertImage() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/*';
  inp.onchange = () => inp.files[0] && addImageFile(inp.files[0]);
  inp.click();
}

function addImageFile(file) {
  const fr = new FileReader();
  fr.onload = () => {
    const img = new Image();
    img.onload = () => sheet.newImage(sheet.crosshair.x, sheet.crosshair.y, fr.result, img.naturalWidth, img.naturalHeight);
    img.src = fr.result;
  };
  fr.readAsDataURL(file);
}

document.addEventListener('paste', e => {
  if (sheet.editing?.text) return;
  const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
  if (file) { e.preventDefault(); sheet.finishEditing(); addImageFile(file); return; }
  if (sheet.editing?.editor) { e.preventDefault(); sheet.editing.editor.paste(e.clipboardData.getData('text')); return; }
  if (sheet.pasteRegions()) { e.preventDefault(); return; }
  const text = e.clipboardData?.getData('text');
  if (text) { e.preventDefault(); sheet.newText(sheet.crosshair.x, sheet.crosshair.y, escapeHtml(text)); }
});

function escapeHtml(s) { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

// ---------- diálogos ----------
function openModal(html, onReady) {
  const m = $('#modal');
  const d = m.querySelector('.dlg');
  d.innerHTML = html;
  m.hidden = false;
  window.modalOpen = true;
  const close = () => { m.hidden = true; window.modalOpen = false; };
  m.onmousedown = e => { if (e.target === m) close(); };
  onReady?.(d, close);
  return close;
}

function confirmDialog(text) {
  return new Promise(res => openModal(`<h2>MathPad</h2><p>${text}</p><div class="actions"><button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="yes">Descartar</button></div>`,
    (d, close) => {
      d.querySelector('[data-a=no]').onclick = () => { close(); res(false); };
      d.querySelector('[data-a=yes]').onclick = () => { close(); res(true); };
    }));
}

function alertDialog(text) {
  openModal(`<h2>MathPad</h2><p>${escapeHtml(text)}</p><div class="actions"><button class="btn primary">Aceptar</button></div>`,
    (d, close) => { d.querySelector('button').onclick = close; });
}

let toastTimer;
function toast(text) {
  const el = $('#st-hint');
  el.textContent = text;
  el.style.color = '#1f5fae';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.color = ''; ui.onContext(sheet.contextKind()); }, 6000);
}

function matrixDialog() {
  openModal(`<h2>Insertar matriz</h2>
    <div class="row">Filas <input type="number" id="m-r" value="3" min="1" max="50" style="width:64px"> Columnas <input type="number" id="m-c" value="1" min="1" max="50" style="width:64px"></div>
    <div style="color:#6b7280">Una columna = vector. Dentro de la matriz: Ctrl+Enter agrega fila, Ctrl+Shift+Enter agrega columna.</div>
    <div class="actions"><button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="ok">Insertar</button></div>`,
    (d, close) => {
      const ok = () => { const r = +d.querySelector('#m-r').value || 1, c = +d.querySelector('#m-c').value || 1; close(); sheet.command('matrix', Math.min(50, r), Math.min(50, c)); };
      d.querySelector('[data-a=ok]').onclick = ok;
      d.querySelector('[data-a=no]').onclick = close;
      d.querySelectorAll('input').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') close(); });
      d.querySelector('#m-r').select();
    });
}

function paletteDialog(title, chars, onPick) {
  openModal(`<h2>${title}</h2><div class="palette">${chars.map(c => `<button>${c}</button>`).join('')}</div><div class="actions"><button class="btn" data-a="no">Cerrar</button></div>`,
    (d, close) => {
      d.querySelectorAll('.palette button').forEach(b => b.onclick = () => { close(); onPick(b.textContent); });
      d.querySelector('[data-a=no]').onclick = close;
    });
}

function unitsDialog() {
  const html = Object.entries(UNITS).map(([cat, us]) =>
    `<tr><th style="width:150px">${cat}</th><td>${us.map(u => `<button class="btn" style="margin:2px;height:24px;font-family:Cambria Math,serif;color:#00008b" data-u="${u}">${u.replace('^2', '²').replace('^3', '³')}</button>`).join('')}</td></tr>`).join('');
  openModal(`<h2>Unidades</h2><table>${html}</table><p style="color:#6b7280">Para mostrar un resultado en otra unidad, escríbala en el recuadro que aparece después del resultado.</p><div class="actions"><button class="btn" data-a="no">Cerrar</button></div>`,
    (d, close) => {
      d.querySelectorAll('[data-u]').forEach(b => b.onclick = () => { close(); insertUnitText(b.dataset.u); });
      d.querySelector('[data-a=no]').onclick = close;
    });
}

function insertUnitText(u) {
  const e = sheet.ensureMath();
  const [num, den] = u.split('/');
  const put = s => {
    const parts = s.split('·');
    parts.forEach((p, i) => {
      if (i) e.insertOp('·');
      const [b, x] = p.split('^');
      for (const c of b) e.insertChar(c);
      if (x) { e.wrap('sup'); for (const c of x) e.insertChar(c); e.right(); }
    });
  };
  if (den) { put(num); e.wrap('frac'); put(den); e.right(); }
  else put(num);
}

const FUNCS = {
  'Trigonométricas': [['sin', 'x', 'Seno'], ['cos', 'x', 'Coseno'], ['tan', 'x', 'Tangente'], ['asin', 'x', 'Arco seno'], ['acos', 'x', 'Arco coseno'], ['atan', 'x', 'Arco tangente'], ['atan2', 'x, y', 'Ángulo del punto (x, y)'], ['sinh', 'x', 'Seno hiperbólico'], ['cosh', 'x', 'Coseno hiperbólico'], ['tanh', 'x', 'Tangente hiperbólica']],
  'Logaritmos y exponenciales': [['ln', 'x', 'Logaritmo natural'], ['log', 'x', 'Logaritmo en base 10'], ['log_2', 'x', 'Logaritmo en base 2'], ['exp', 'x', 'e elevado a x'], ['sqrt', 'x', 'Raíz cuadrada'], ['cbrt', 'x', 'Raíz cúbica']],
  'Redondeo y números': [['abs', 'x', 'Valor absoluto'], ['sign', 'x', 'Signo'], ['floor', 'x', 'Redondeo hacia abajo'], ['ceil', 'x', 'Redondeo hacia arriba'], ['round', 'x', 'Redondeo al entero más cercano'], ['trunc', 'x', 'Parte entera'], ['mod', 'x, y', 'Residuo de x/y'], ['gcd', 'a, b', 'Máximo común divisor'], ['lcm', 'a, b', 'Mínimo común múltiplo'], ['random', 'x', 'Número aleatorio entre 0 y x']],
  'Lógica': [['if', 'cond, a, b', 'a si la condición se cumple; b si no'], ['switch', 'c1, v1, c2, v2, …, otro', 'Primer valor cuya condición se cumple'], ['max', 'a, b, …', 'Máximo'], ['min', 'a, b, …', 'Mínimo']],
  'Vectores': [['length', 'v', 'Número de elementos'], ['sum', 'v', 'Suma de elementos'], ['mean', 'v', 'Promedio'], ['sort', 'v', 'Ordenar de menor a mayor'], ['rsort', 'v', 'Ordenar de mayor a menor'], ['reverse', 'v', 'Invertir el orden'], ['norm', 'v', 'Norma euclidiana'], ['dot', 'a, b', 'Producto escalar'], ['cross', 'a, b', 'Producto vectorial'], ['range', 'a, b, paso', 'Vector de a a b'], ['lookup', 'v, w, x', 'Busca x en v y devuelve el de w'], ['linterp', 'vx, vy, x', 'Interpolación lineal']],
  'Matrices': [['rows', 'M', 'Número de filas'], ['cols', 'M', 'Número de columnas'], ['identity', 'n', 'Matriz identidad n×n'], ['transp', 'M', 'Transpuesta'], ['det', 'M', 'Determinante'], ['inverse', 'M', 'Inversa'], ['lsolve', 'A, b', 'Resuelve A·x = b'], ['eigenvals', 'M', 'Valores propios'], ['eigenvecs', 'M', 'Vectores propios'], ['trace', 'M', 'Traza'], ['rank', 'M', 'Rango'], ['augment', 'A, B', 'Une matrices lado a lado'], ['stack', 'A, B', 'Une matrices una sobre otra'], ['submatrix', 'M, i1, i2, j1, j2', 'Submatriz']],
  'Resolver': [['root', 'f(x), x, a, b', 'Raíz de f(x) = 0 entre a y b']]
};

function functionsDialog() {
  const cats = Object.keys(FUNCS);
  openModal(`<h2>Funciones</h2><input type="text" id="fn-q" placeholder="Buscar…" style="width:100%;margin-bottom:8px">
    <div class="fnpick"><div class="cats">${cats.map((c, i) => `<button data-c="${i}">${c}</button>`).join('')}</div><div class="list"></div></div>
    <div class="actions"><button class="btn" data-a="no">Cerrar</button></div>`,
    (d, close) => {
      const list = d.querySelector('.list');
      const show = items => {
        list.innerHTML = items.map(([n, a, desc]) => `<button data-f="${n}" data-n="${a.split(',').length}"><b>${n}(${a})</b><span>${desc}</span></button>`).join('');
        list.querySelectorAll('button').forEach(b => b.onclick = () => { close(); sheet.command('func', b.dataset.f, +b.dataset.n); });
      };
      d.querySelectorAll('.cats button').forEach(b => b.onclick = () => {
        d.querySelectorAll('.cats button').forEach(x => x.classList.toggle('on', x === b));
        show(FUNCS[cats[+b.dataset.c]]);
      });
      d.querySelector('.cats button').click();
      const q = d.querySelector('#fn-q');
      q.oninput = () => {
        const s = q.value.trim().toLowerCase();
        if (!s) return d.querySelector('.cats button.on').click();
        show(Object.values(FUNCS).flat().filter(([n, , desc]) => n.includes(s) || desc.toLowerCase().includes(s)));
      };
      q.focus();
      d.querySelector('[data-a=no]').onclick = close;
    });
}

function helpDialog() {
  const rows = [
    ['Clic en la hoja + escribir', 'Crea una región matemática en la cruz roja'],
    ['<kbd>:</kbd>', 'Definir  (x ≔ …)'], ['<kbd>=</kbd>', 'Evaluar y mostrar el resultado'],
    ['<kbd>Espacio</kbd>', 'Agranda la selección azul (para que / ^ √ tomen toda la expresión)'],
    ['<kbd>/</kbd>', 'Fracción'], ['<kbd>^</kbd> o <kbd>Ctrl+6</kbd>', 'Potencia'], ['<kbd>.</kbd> después de una letra', 'Subíndice literal (A.s → Aₛ)'],
    ['<kbd>[</kbd>', 'Índice de vector o matriz'], ['<kbd>\\</kbd>', 'Raíz cuadrada'], ['<kbd>Ctrl+\\</kbd>', 'Raíz n-ésima'],
    ['<kbd>\'</kbd>', 'Encierra en paréntesis lo seleccionado ( o prima después de una letra: f′)'], ['<kbd>|</kbd>', 'Valor absoluto o determinante'],
    ['<kbd>Ctrl+G</kbd>', 'Convierte la letra anterior en griega (a→α, p→π, D→Δ)'], ['<kbd>Ctrl+M</kbd>', 'Insertar matriz o vector'],
    ['<kbd>Ctrl+=</kbd>', 'Igualdad lógica'], ['<kbd>Ctrl+9</kbd> / <kbd>Ctrl+0</kbd> / <kbd>Ctrl+3</kbd>', '≤ / ≥ / ≠'],
    ['<kbd>&</kbd> · <kbd>?</kbd> · <kbd>$</kbd> · <kbd>#</kbd>', 'Integral · derivada · sumatoria · productoria'],
    ['<kbd>{</kbd>', 'Definición local dentro de un programa (←)'], ['<kbd>Ctrl+Shift+P</kbd>', 'Programa (Enter agrega líneas)'],
    ['<kbd>;</kbd>', 'Rango (i ≔ 0..10)'], ['<kbd>Tab</kbd>', 'Siguiente recuadro vacío'],
    ['<kbd>Enter</kbd> / <kbd>Esc</kbd>', 'Termina la región'], ['<kbd>"</kbd> o <kbd>Ctrl+T</kbd>', 'Región de texto (o escriba una palabra y Espacio)'],
    ['<kbd>@</kbd>', 'Gráfico XY'], ['<kbd>Ctrl+Enter</kbd> / <kbd>Ctrl+Retroceso</kbd>', 'Insertar / quitar espacio debajo de la cruz'],
    ['Arrastrar en vacío', 'Seleccionar varias regiones (luego flechas, Supr, Ctrl+C)'],
    ['<kbd>Ctrl+.</kbd>', 'Evaluación simbólica (→): simplify, expand, factor, solve… en la pestaña Funciones'],
    ['<kbd>Ctrl+1</kbd>', 'Transpuesta (Mᵀ)'], ['<kbd>Ctrl+Shift+−</kbd>', 'Vectorizar (operar elemento a elemento)'],
    ['<kbd>"</kbd> dentro de una ecuación', 'Texto entre comillas ("Cumple")'],
    ['Bloque de solución', 'Valores de prueba, restricciones (Ctrl+=) y find / minerr / maximize / minimize'],
    ['<kbd>Ctrl+F</kbd> / <kbd>Ctrl+H</kbd>', 'Buscar / reemplazar (también renombra variables)'],
    ['<kbd>Ctrl+Z</kbd> / <kbd>Ctrl+Y</kbd>', 'Deshacer / rehacer'], ['<kbd>F9</kbd>', 'Recalcular'], ['<kbd>Ctrl+rueda</kbd>', 'Zoom']
  ];
  openModal(`<h2>Atajos de teclado</h2><table>${rows.map(([k, v]) => `<tr><td style="white-space:nowrap">${k}</td><td>${v}</td></tr>`).join('')}</table><div class="actions"><button class="btn primary">Cerrar</button></div>`,
    (d, close) => { d.querySelector('.actions button').onclick = close; });
}

function aboutDialog() {
  openModal(`<h2>MathPad</h2><p>Hoja de cálculo matemática visual, libre y de código abierto (licencia MIT).</p>
    <p>Motor de cálculo: <b>Calcpad Core</b> (CalcpadCE, licencia MIT), con mejoras para la edición visual.<br>
    Cálculo simbólico: <b>nerdamer</b> (MIT). Lectura y escritura de Excel: <b>Open XML SDK</b> (MIT).</p>
    <p style="color:#6b7280">Las ecuaciones se escriben como en papel: fracciones, raíces, potencias, subíndices, matrices y unidades.</p>
    <div class="actions"><button class="btn primary">Cerrar</button></div>`, (d, close) => { d.querySelector('button').onclick = close; });
}

// ---------- teclado global ----------
document.addEventListener('keydown', e => {
  if (window.modalOpen) { if (e.key === 'Escape') { $('#modal').hidden = true; window.modalOpen = false; } return; }
  if (e.target.closest?.('#ribbon') && e.target.matches('input, select')) return;
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (ctrl && !e.altKey) {
    if (k === 's') { e.preventDefault(); return saveDoc(e.shiftKey); }
    if (k === 'o') { e.preventDefault(); return openDoc(); }
    if (k === 'n') { e.preventDefault(); return newDoc(); }
    if (k === 'p') { e.preventDefault(); return printDoc(); }
    if (k === 'f' && !sheet.editing?.text) { e.preventDefault(); return findDialog(); }
    if (k === 'h' && !sheet.editing?.text) { e.preventDefault(); return findDialog(true); }
    if (k === 'z' && !sheet.editing?.text) { e.preventDefault(); return sheet.undo(); }
    if (k === 'y' && !sheet.editing?.text) { e.preventDefault(); return sheet.redo(); }
    if (!sheet.editing) {
      if (k === 'a') { e.preventDefault(); return sheet.selectAll(); }
      if (k === 'c') { if (sheet.copySelected(false)) e.preventDefault(); return; }
      if (k === 'x') { if (sheet.copySelected(true)) e.preventDefault(); return; }
    }
  }
  if (e.key === 'F9') { e.preventDefault(); return sheet.recalc(); }
  if (e.key === 'F1') { e.preventDefault(); return helpDialog(); }
  sheet.onKeyDown(e);
});

document.addEventListener('mousedown', e => {
  if (!e.target.closest('#filemenu') && !e.target.closest('#filebtn')) closeFileMenu();
});
$('#filebtn').onclick = () => $('#filemenu').hidden ? openFileMenu() : closeFileMenu();
document.querySelector('#qat [data-cmd=save]').onclick = () => saveDoc();
document.querySelector('#qat [data-cmd=undo]').onclick = () => sheet.undo();
document.querySelector('#qat [data-cmd=redo]').onclick = () => sheet.redo();
$('#zoom').oninput = e => sheet.setZoom(e.target.value / 100);
$('#zoom-in').onclick = () => sheet.setZoom(Math.round(sheet.zoom * 10 + 1) / 10);
$('#zoom-out').onclick = () => sheet.setZoom(Math.round(sheet.zoom * 10 - 1) / 10);
$('#st-calc').onclick = () => {
  const r = sheet.regions.find(x => x.el.classList.contains('err'));
  if (r) { sheet.scrollIntoView(r.el); sheet.startEditing(r); }
};
// Recuperación: copia de la hoja cada minuto; si el programa se cierra mal, se ofrece al abrir.
const RECOVERY_KEY = 'mathpad.recovery';
function startRecovery() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(RECOVERY_KEY) || 'null'); } catch { }
  if (saved?.content) {
    const when = new Date(saved.time).toLocaleString('es-PE');
    openModal(`<h2>Recuperar hoja</h2><p>Hay una copia de «${escapeHtml(saved.name)}» del ${when} que no se guardó. ¿Abrirla?</p>
      <div class="actions"><button class="btn" data-a="no">Descartar</button><button class="btn primary" data-a="yes">Recuperar</button></div>`, (d, close) => {
      d.querySelector('[data-a=no]').onclick = () => { try { localStorage.removeItem(RECOVERY_KEY); } catch { } close(); };
      d.querySelector('[data-a=yes]').onclick = () => { close(); try { sheet.load(saved.content); doc.name = saved.name; sheet.setDirty(true); updateTitle(); } catch (e) { alertDialog(e.message); } };
    });
  }
  setInterval(() => {
    try {
      if (sheet.dirty) localStorage.setItem(RECOVERY_KEY, JSON.stringify({ name: doc.name, time: Date.now(), content: sheet.serialize() }));
      else localStorage.removeItem(RECOVERY_KEY);
    } catch { }
  }, 60000);
}

window.addEventListener('beforeunload', e => {
  try { localStorage.removeItem(RECOVERY_KEY); } catch { }
  if (!host && sheet.dirty) e.preventDefault();
});

if (!host && location.hostname === 'localhost') import('./devtest.js');

buildRibbon();
bindPanels();
sheet.userDefaults = loadUserDefaults();
if (sheet.userDefaults) sheet.newDoc();
startRecovery();
updateTitle();
ui.onContext('none');
