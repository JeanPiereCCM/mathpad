// Controles de entrada como los de Mathcad Prime: lista desplegable, casilla y deslizador.
// Son átomos "hoja" ({k:'ctl', x:{...}}) que se ponen a la derecha de un ":=".
import { rowFromJSON, rowToJSON, atomsFromText } from './model.js';

export function makeControl(type) {
  if (type === 'combo') return { k: 'ctl', parent: null, x: { type, sel: 0, options: [1, 2, 3].map(n => ({ label: String(n), v: [['c', String(n)]] })) } };
  if (type === 'check') return { k: 'ctl', parent: null, x: { type, on: true, label: '' } };
  return { k: 'ctl', parent: null, x: { type: 'slider', min: 0, max: 10, step: 1, val: 5 } };
}

export function controlValue(a, tr, ctx) {
  const x = a.x;
  if (x.type === 'check') return x.on ? '1' : '0';
  if (x.type === 'slider') return String(x.val);
  const o = x.options[Math.min(x.sel, x.options.length - 1)];
  return o ? `(${tr(rowFromJSON(o.v).items, ctx) || '0'})` : '0';
}

export function renderControl(a, m) {
  const x = a.x;
  let text;
  if (x.type === 'check') text = (x.on ? '☑' : '☐') + (x.label ? ' ' + x.label : '');
  else if (x.type === 'slider') text = `${x.val}  ◂━━●━━▸`;
  else text = (x.options[x.sel]?.label ?? '') + '  ▾';
  return m('mrow', { class: 'ctl ctl-' + x.type, title: 'Clic para cambiar' }, m('mtext', null, text));
}

// Menú emergente junto al control.
export function openControl(sheet, r, a, el, api) {
  closePopup();
  const x = a.x;
  const done = () => { closePopup(); sheet.renderRegion(r); sheet.commit(); sheet.recalc(); };
  if (x.type === 'check') { x.on = !x.on; return done(); }
  const pop = document.createElement('div');
  pop.className = 'ctlpop';
  const b = el.getBoundingClientRect();
  pop.style.left = b.left + 'px';
  pop.style.top = b.bottom + 2 + 'px';
  if (x.type === 'combo') {
    x.options.forEach((o, i) => {
      const it = document.createElement('button');
      it.textContent = o.label;
      if (i === x.sel) it.className = 'on';
      it.onclick = () => { x.sel = i; done(); };
      pop.append(it);
    });
    const ed = document.createElement('button');
    ed.className = 'edit';
    ed.textContent = 'Editar opciones…';
    ed.onclick = () => { closePopup(); editComboDialog(api, a, done); };
    pop.append(ed);
  } else {
    pop.innerHTML = `<div class="row"><input type="range" min="${x.min}" max="${x.max}" step="${x.step}" value="${x.val}" style="width:180px"> <b>${x.val}</b></div>
      <div class="row">mín <input type="number" data-k="min" value="${x.min}"> máx <input type="number" data-k="max" value="${x.max}"> paso <input type="number" data-k="step" value="${x.step}"></div>`;
    const range = pop.querySelector('input[type=range]');
    range.oninput = () => { x.val = +range.value; pop.querySelector('b').textContent = x.val; sheet.renderRegion(r); sheet.requestCalc(150); };
    range.onchange = () => sheet.commit();
    for (const inp of pop.querySelectorAll('input[data-k]')) inp.onchange = () => {
      x[inp.dataset.k] = +inp.value;
      range.min = x.min; range.max = x.max; range.step = x.step;
      x.val = Math.min(x.max, Math.max(x.min, x.val));
      sheet.renderRegion(r); sheet.commit(); sheet.recalc();
    };
  }
  document.body.append(pop);
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
}

function outside(e) { if (!e.target.closest('.ctlpop')) closePopup(); }
function closePopup() {
  document.querySelector('.ctlpop')?.remove();
  document.removeEventListener('mousedown', outside, true);
}

// Opciones de la lista: una por línea, "etiqueta = valor" (o solo el valor).
export function editComboDialog(api, a, done) {
  const x = a.x;
  const text = x.options.map(o => `${o.label} = ${o.src ?? o.label}`).join('\n');
  api.openModal(`<h2>Opciones de la lista</h2>
    <p style="color:#6b7280;margin-top:-6px">Una opción por línea: <code>etiqueta = valor</code>. Ejemplo: <code>3/8" = 0.375 in</code></p>
    <textarea id="cb-t" style="width:420px;height:160px;font:13px Consolas,monospace">${api.escapeHtml(text)}</textarea>
    <div class="actions"><button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="ok">Aceptar</button></div>`, (d, close) => {
    d.querySelector('[data-a=no]').onclick = close;
    d.querySelector('[data-a=ok]').onclick = () => {
      const opts = d.querySelector('#cb-t').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
        const k = l.lastIndexOf('=');
        const label = (k > 0 ? l.slice(0, k) : l).trim();
        const src = (k > 0 ? l.slice(k + 1) : l).trim();
        return { label, src, v: rowToJSON({ items: atomsFromText(src) }) };
      });
      if (opts.length) { x.options = opts; x.sel = Math.min(x.sel, opts.length - 1); }
      close();
      done();
    };
  });
}
