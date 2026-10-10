// Galería desplegable anclada a un botón de la cinta (como la galería de símbolos de Excel o las
// letras griegas de Mathcad Prime). Un solo desplegable a la vez. No roba el foco de la región que
// se está editando: todo el teclado se atiende en fase de captura mientras está abierta.
//
//   toggleGallery(botón, {
//     id: 'greek',                       // recuerda la última categoría usada (localStorage)
//     layout: 'grid' | 'list',           // cuadrícula de símbolos o lista con descripción
//     cols: 12,                          // columnas de la cuadrícula
//     categories: [{ name, items: [{ value, label?, title?, desc?, keys? }] }],
//     onPick(item), placeholder
//   })

let cur = null;                       // { el, anchor, opts, cat, filter, items, focus }
const KEY = id => 'mathpad.gallery.' + id;

export function closeGallery() {
  if (!cur) return;
  cur.el.remove();
  cur.anchor.classList.remove('on');
  cur = null;
  window.galleryOpen = false;
}

export function toggleGallery(anchor, opts) {
  if (cur && cur.anchor === anchor) return closeGallery();
  openGallery(anchor, opts);
}

export function openGallery(anchor, opts) {
  closeGallery();
  const el = document.createElement('div');
  el.className = 'gallery' + (opts.layout === 'list' ? ' list' : '');
  // Clics dentro: no mueven el foco ni cierran la edición de la región.
  el.addEventListener('mousedown', e => { e.preventDefault(); e.stopPropagation(); });
  let cat = 0;
  try { const s = +localStorage.getItem(KEY(opts.id)); if (s >= 0 && s < opts.categories.length) cat = s; } catch { }
  cur = { el, anchor, opts, cat, filter: '', items: [], focus: 0 };
  window.galleryOpen = true;
  anchor.classList.add('on');
  document.body.append(el);
  render();
  place();
}

function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

function visibleItems() {
  const { opts, cat, filter } = cur;
  if (!filter) return opts.categories[cat].items;
  const q = filter.toLowerCase();
  const hit = it => [it.value, it.label, it.title, it.desc, it.keys].some(s => s && String(s).toLowerCase().includes(q));
  return opts.categories.flatMap(c => c.items).filter(hit);
}

function render() {
  const { el, opts, cat, filter } = cur;
  const items = cur.items = visibleItems();
  if (cur.focus >= items.length) cur.focus = 0;
  const multi = opts.categories.length > 1;
  const tabs = multi && !filter ? `<div class="gal-cats">${opts.categories.map((c, i) => `<button data-c="${i}" class="${i === cat ? 'on' : ''}" tabindex="-1">${esc(c.name)}</button>`).join('')}</div>` : '';
  const filt = `<div class="gal-filter${filter ? ' has' : ''}"><span class="gal-q">${filter ? esc(filter) : esc(opts.placeholder || 'Escriba para filtrar…')}</span>${filter ? '<button class="gal-x" data-x title="Borrar filtro" tabindex="-1">×</button>' : ''}</div>`;
  const body = items.length
    ? items.map((it, i) => `<button class="gal-it${i === cur.focus ? ' focus' : ''}" data-i="${i}" title="${esc(it.title || '')}" tabindex="-1">` +
      (opts.layout === 'list' ? `<b>${esc(it.label ?? it.value)}</b>${it.desc ? `<span>${esc(it.desc)}</span>` : ''}` : esc(it.label ?? it.value)) + '</button>').join('')
    : '<div class="gal-empty">Sin coincidencias</div>';
  el.innerHTML = filt + tabs + `<div class="gal-grid" style="${opts.layout !== 'list' && opts.cols ? `grid-template-columns:repeat(${opts.cols},minmax(30px,max-content))` : ''}">${body}</div>`;
  el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => setCat(+b.dataset.c));
  el.querySelectorAll('[data-i]').forEach(b => {
    b.onclick = () => pick(+b.dataset.i);
    b.onmouseenter = () => { if (cur) { cur.focus = +b.dataset.i; el.querySelectorAll('.gal-it').forEach(x => x.classList.toggle('focus', x === b)); } };
  });
  el.querySelector('[data-x]')?.addEventListener('click', () => { cur.filter = ''; render(); place(); });
}

function setCat(i) {
  cur.cat = i; cur.focus = 0;
  try { localStorage.setItem(KEY(cur.opts.id), String(i)); } catch { }
  render(); place();
}

function pick(i) {
  const it = cur.items[i];
  if (!it) return;
  const onPick = cur.opts.onPick;
  closeGallery();
  onPick(it);
}

// Debajo del botón; si no cabe, se corre hacia la izquierda o se abre por encima.
function place() {
  const { el, anchor } = cur;
  const r = anchor.getBoundingClientRect();
  el.style.left = '0px'; el.style.top = '0px';
  const w = el.offsetWidth, h = el.offsetHeight;
  let x = r.left, y = r.bottom + 2;
  if (x + w > innerWidth - 6) x = Math.max(6, innerWidth - 6 - w);
  if (y + h > innerHeight - 6) y = Math.max(6, r.top - 2 - h);
  el.style.left = x + 'px';
  el.style.top = y + 'px';
}

function cols() {
  const btns = [...cur.el.querySelectorAll('.gal-it')];
  if (btns.length < 2) return 1;
  const top = btns[0].offsetTop;
  let n = 0;
  while (n < btns.length && btns[n].offsetTop === top) n++;
  return n || 1;
}

function moveFocus(d) {
  const n = cur.items.length;
  if (!n) return;
  cur.focus = Math.max(0, Math.min(n - 1, cur.focus + d));
  cur.el.querySelectorAll('.gal-it').forEach(b => {
    const on = +b.dataset.i === cur.focus;
    b.classList.toggle('focus', on);
    if (on) b.scrollIntoView({ block: 'nearest' });
  });
}

// Teclado mientras está abierta: letras filtran, flechas mueven, Enter inserta, Esc cierra,
// Tab / Ctrl+flechas cambian de categoría. Nada llega a la hoja.
document.addEventListener('keydown', e => {
  if (!cur) return;
  const k = e.key;
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (k === 'Escape') { stop(); return closeGallery(); }
  if (k === 'Enter') { stop(); return pick(cur.focus); }
  const nc = cur.opts.categories.length;
  if (k === 'Tab' || (e.ctrlKey && (k === 'ArrowRight' || k === 'ArrowLeft')) || k === 'PageDown' || k === 'PageUp') {
    stop();
    if (nc > 1 && !cur.filter) setCat((cur.cat + ((k === 'Tab' && e.shiftKey) || k === 'ArrowLeft' || k === 'PageUp' ? nc - 1 : 1)) % nc);
    return;
  }
  const step = cur.opts.layout === 'list' ? 1 : cols();
  if (k === 'ArrowRight') { stop(); return moveFocus(1); }
  if (k === 'ArrowLeft') { stop(); return moveFocus(-1); }
  if (k === 'ArrowDown') { stop(); return moveFocus(step); }
  if (k === 'ArrowUp') { stop(); return moveFocus(-step); }
  if (k === 'Home') { stop(); return moveFocus(-1e9); }
  if (k === 'End') { stop(); return moveFocus(1e9); }
  if (k === 'Backspace') { stop(); if (cur.filter) { cur.filter = cur.filter.slice(0, -1); cur.focus = 0; render(); place(); } return; }
  if (k.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) { stop(); cur.filter += k; cur.focus = 0; render(); place(); }
}, true);

// Clic fuera: cierra (el clic sobre el propio botón lo cierra vía toggle).
document.addEventListener('mousedown', e => {
  if (cur && !cur.el.contains(e.target) && !cur.anchor.contains(e.target)) closeGallery();
}, true);
window.addEventListener('resize', () => { if (cur) place(); });
window.addEventListener('blur', closeGallery);
