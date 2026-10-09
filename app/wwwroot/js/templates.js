// Plantillas: galería («Nuevo desde plantilla…») y «Guardar como plantilla…».
// Incluidas: templates/index.json. Del usuario: Documentos\MathPad\Plantillas (programa) o localStorage (navegador).
const LS_KEY = 'mathpad.templates';
const MINE = 'Mis plantillas';
const ORDER = ['General', 'Concreto armado (E.060)', 'Cimentaciones', 'Sismo (E.030)', 'Dinámica estructural', 'Utilidades'];

const CSS = `
.tpl-gallery { width: min(720px, calc(100vw - 110px)); }
.tpl-search { width: 100%; box-sizing: border-box; height: 28px; border: 1px solid #c7ccd3; border-radius: 3px; padding: 0 8px; font: inherit; margin-bottom: 4px; }
.tpl-list { max-height: 58vh; overflow: auto; padding: 0 4px 4px 0; }
.tpl-cat { margin: 14px 0 6px; font-size: 11.5px; font-weight: 600; color: var(--muted, #6b7280); text-transform: uppercase; letter-spacing: .5px; }
.tpl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 8px; }
.tpl-card { position: relative; display: flex; flex-direction: column; gap: 3px; min-height: 70px; padding: 9px 26px 9px 11px;
  text-align: left; font: inherit; background: #fff; border: 1px solid #d5dbe3; border-left: 3px solid var(--tpl-c, #1f5fae); border-radius: 5px; cursor: pointer; }
.tpl-card[hidden], section[data-cat][hidden] { display: none; }
.tpl-card:hover, .tpl-card:focus-visible { border-color: var(--accent, #1f5fae); background: var(--accent-soft, #e8f0fb); outline: none; }
.tpl-card b { font-size: 13px; font-weight: 600; color: #1d2733; }
.tpl-card .d { font-size: 11.5px; line-height: 1.35; color: var(--muted, #6b7280); }
.tpl-del { position: absolute; top: 5px; right: 5px; border: 0; background: none; color: #8a93a0; font: 15px/1 "Segoe UI", sans-serif; padding: 2px 4px; border-radius: 3px; cursor: pointer; }
.tpl-del:hover { background: #fde8e8; color: #b42318; }
.tpl-del.ask { font-size: 11.5px; background: #b42318; color: #fff; }
.tpl-empty { color: var(--muted, #6b7280); margin: 10px 0; }
.tpl-hint { color: var(--muted, #6b7280); margin: 6px 0 0; }
.tpl-warn { color: #b42318; margin: 6px 0 0; }
`;
const COLORS = { [MINE]: '#7a4fb5', General: '#1f5fae', 'Concreto armado (E.060)': '#2f7d4f', Cimentaciones: '#8a5a2b', 'Sismo (E.030)': '#b42318', 'Dinámica estructural': '#0f7a8a', Utilidades: '#5b6573' };

function injectStyle() {
  if (document.getElementById('tpl-style')) return;
  const s = document.createElement('style');
  s.id = 'tpl-style';
  s.textContent = CSS;
  document.head.append(s);
}

// ---------- almacenamiento ----------
async function builtins() {
  try {
    const r = await fetch('templates/index.json', { cache: 'no-cache' });
    return r.ok ? await r.json() : [];
  } catch { return []; }
}

function readLocal() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch { return []; }
}
function writeLocal(list) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(list)); return true; } catch { return false; }
}

async function userTemplates(api) {
  if (api.host) {
    try { return (await api.call('listTemplates')) || []; } catch { return []; }
  }
  return readLocal();
}

async function saveUser(api, name, content) {
  if (api.host) return api.call('saveTemplate', { name, content });
  const list = readLocal().filter(t => t.name.toLowerCase() !== name.toLowerCase());
  list.push({ name, content });
  list.sort((a, b) => a.name.localeCompare(b.name));
  if (!writeLocal(list)) throw new Error('El navegador no permite guardar datos locales.');
}

async function deleteUser(api, name) {
  if (api.host) return api.call('deleteTemplate', { name });
  writeLocal(readLocal().filter(t => t.name !== name));
}

// Descripción de una plantilla del usuario: el primer texto que no sea el título.
function describe(content) {
  try {
    const doc = JSON.parse(content);
    const texts = (doc.regions || []).filter(r => r.type === 'text').sort((a, b) => a.y - b.y || a.x - b.x);
    const div = document.createElement('div');
    for (const t of texts) {
      if (/<table/i.test(t.html || '')) continue;      // membrete
      div.innerHTML = (t.html || '').replace(/<h1[\s\S]*?<\/h1>/gi, '').replace(/<\/(div|p|h\d|li|td)>|<br\s*\/?>/gi, ' ');
      const s = div.textContent.replace(/\s+/g, ' ').trim();
      if (s) return s.length > 90 ? s.slice(0, 88) + '…' : s;
    }
    const n = (doc.regions || []).length;
    return n ? `${n} regiones` : 'Hoja vacía';
  } catch { return ''; }
}

const cleanName = s => s.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);

// ---------- galería ----------
export async function openTemplateGallery(api) {
  injectStyle();
  const esc = api.escapeHtml;
  const [list, mine] = await Promise.all([builtins(), userTemplates(api)]);
  const cards = [
    ...mine.map(t => ({ kind: 'user', title: t.name, description: describe(t.content), category: MINE, content: t.content })),
    ...list.map(t => ({ kind: 'builtin', ...t }))
  ];
  const cats = [...new Set(cards.map(c => c.category || 'General'))]
    .sort((a, b) => (a === MINE ? -1 : b === MINE ? 1 : ((ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99)) || a.localeCompare(b)));

  const cardHtml = (c, i) => `<div class="tpl-card" tabindex="0" role="button" data-i="${i}" style="--tpl-c:${COLORS[c.category] || '#1f5fae'}" data-q="${esc((c.title + ' ' + (c.description || '') + ' ' + c.category).toLowerCase())}">
      <b>${esc(c.title)}</b><span class="d">${esc(c.description || '')}</span>
      ${c.kind === 'user' ? `<button class="tpl-del" title="Borrar esta plantilla" data-del="${i}">×</button>` : ''}</div>`;
  const body = cards.length
    ? cats.map(cat => `<section data-cat><div class="tpl-cat">${esc(cat)}</div><div class="tpl-grid">${cards.map((c, i) => (c.category || 'General') === cat ? cardHtml(c, i) : '').join('')}</div></section>`).join('')
    : '<p class="tpl-empty">No se encontraron plantillas.</p>';

  api.openModal(`<div class="tpl-gallery"><h2>Nuevo desde plantilla</h2>
    <input type="text" class="tpl-search" placeholder="Buscar plantilla…">
    <div class="tpl-list">${body}</div>
    <div class="actions"><button class="btn" data-a="close">Cerrar</button></div></div>`, (dlg, close) => {
    const search = dlg.querySelector('.tpl-search');
    search.focus();
    search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      for (const el of dlg.querySelectorAll('.tpl-card')) el.hidden = !!q && !el.dataset.q.includes(q);
      for (const s of dlg.querySelectorAll('section[data-cat]')) s.hidden = ![...s.querySelectorAll('.tpl-card')].some(el => !el.hidden);
    };
    dlg.querySelector('[data-a=close]').onclick = close;

    const open = async c => {
      try {
        let content = c.content;
        if (c.kind === 'builtin') {
          const r = await fetch('templates/' + c.file, { cache: 'no-cache' });
          if (!r.ok) throw new Error(`no se encontró ${c.file}`);
          content = await r.text();
        }
        close();
        api.loadDoc(content, 'Sin título');
      } catch (e) {
        close();
        api.alertDialog('No se pudo abrir la plantilla: ' + e.message);
      }
    };

    dlg.querySelector('.tpl-list').addEventListener('click', async e => {
      const del = e.target.closest('.tpl-del');
      if (del) {
        e.stopPropagation();
        const c = cards[+del.dataset.del];
        if (!del.classList.contains('ask')) { del.classList.add('ask'); del.textContent = '¿Borrar?'; return; }
        try {
          await deleteUser(api, c.title);
          const card = del.closest('.tpl-card');
          const sec = card.closest('section');
          card.remove();
          if (sec && !sec.querySelector('.tpl-card')) sec.remove();
          api.toast(`Plantilla «${c.title}» borrada.`);
        } catch (err) { api.alertDialog('No se pudo borrar: ' + err.message); }
        return;
      }
      const card = e.target.closest('.tpl-card');
      if (card) open(cards[+card.dataset.i]);
    });
    dlg.querySelector('.tpl-list').addEventListener('keydown', e => {
      const card = e.target.closest('.tpl-card');
      if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(cards[+card.dataset.i]); }
    });
    // la tecla Escape cierra; el resto no llega a la hoja
    dlg.querySelector('.tpl-gallery').addEventListener('keydown', e => { if (e.key === 'Escape') close(); e.stopPropagation(); });
  });
}

// ---------- guardar ----------
export async function saveAsTemplate(api) {
  injectStyle();
  const esc = api.escapeHtml;
  const sheet = api.sheet;
  sheet.finishEditing?.();
  const content = sheet.serialize();
  const existing = await userTemplates(api);
  // nombre sugerido: el primer título de la hoja
  let suggested = 'Mi plantilla';
  const first = sheet.regions.filter(r => r.type === 'text').sort((a, b) => a.y - b.y)[0];
  if (first) {
    const div = document.createElement('div');
    div.innerHTML = first.html || '';
    const h = div.querySelector('h1, h2, h3') || div;
    const t = cleanName(h.textContent || '');
    if (t) suggested = t;
  }
  const where = api.host ? 'Documentos\\MathPad\\Plantillas' : 'este navegador';

  api.openModal(`<div style="width:min(420px, calc(100vw - 110px))"><h2>Guardar como plantilla</h2>
    <div class="row"><label for="tpl-name">Nombre</label><input type="text" id="tpl-name" style="flex:1" value="${esc(suggested)}"></div>
    <p class="tpl-hint">Se guarda en ${esc(where)} y aparece en «Nuevo desde plantilla…».</p>
    <p class="tpl-warn" hidden></p>
    <div class="actions"><button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="yes">Guardar</button></div></div>`, (dlg, close) => {
    const inp = dlg.querySelector('#tpl-name');
    const warn = dlg.querySelector('.tpl-warn');
    const yes = dlg.querySelector('[data-a=yes]');
    let confirmed = '';
    inp.focus();
    inp.select();
    inp.oninput = () => { confirmed = ''; warn.hidden = true; yes.textContent = 'Guardar'; };
    const save = async () => {
      const name = cleanName(inp.value);
      if (!name) { warn.textContent = 'Escriba un nombre.'; warn.hidden = false; return; }
      if (existing.some(t => t.name.toLowerCase() === name.toLowerCase()) && confirmed !== name) {
        confirmed = name;
        warn.textContent = `Ya existe una plantilla «${name}». Pulse Reemplazar para sobrescribirla.`;
        warn.hidden = false;
        yes.textContent = 'Reemplazar';
        return;
      }
      try {
        await saveUser(api, name, content);
        close();
        api.toast(`Plantilla «${name}» guardada.`);
      } catch (e) {
        close();
        api.alertDialog('No se pudo guardar la plantilla: ' + e.message);
      }
    };
    yes.onclick = save;
    dlg.querySelector('[data-a=no]').onclick = close;
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); save(); }
      if (e.key === 'Escape') close();
    });
  });
}
