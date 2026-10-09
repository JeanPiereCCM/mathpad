// Tablas de entrada (como las de Mathcad Prime): cada columna tiene nombre, unidad y valores,
// y define un vector: b := [30; 40; 50] cm.
import { atomsFromText } from './model.js';
import { tr, unitExpr } from './translate.js';

export function newTableData() {
  return [{ name: 'x', unit: '', vals: ['', '', ''] }, { name: 'y', unit: '', vals: ['', '', ''] }];
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const nameHtml = n => {
  const [b, ...sub] = String(n || '').split('_');
  return `<i>${esc(b)}</i>${sub.length ? `<sub>${esc(sub.join(','))}</sub>` : ''}`;
};
const unitHtml = u => esc(u || '').replace(/\^(\d+)/g, '<sup>$1</sup>').replace(/\*/g, '·');

export function tableRows(r) { return Math.max(...r.cols.map(c => c.vals.length), 1); }

// Pedidos al motor: una definición por columna con nombre.
export function tableItems(r, ctx) {
  const items = [];
  r.cols.forEach((c, j) => {
    if (!c.name?.trim()) return;
    const vals = c.vals.map(v => v.trim()).filter(Boolean);
    if (!vals.length) return;
    const name = tr(atomsFromText(c.name.trim()), ctx);
    const body = vals.map(v => tr(atomsFromText(v), ctx) || '0').join('; ');
    const unit = c.unit?.trim() ? unitExpr(atomsFromText(c.unit.trim()), ctx) : '';
    items.push({ id: `${r.id}:c${j}`, type: 'math', expr: `${name} = [${body}]${unit ? '*' + unit : ''}` });
  });
  return items;
}

export function tableNames(r) {
  return r.cols.filter(c => c.name?.trim()).map(c => c.name.trim().replace(/_/g, '_'));
}

export function renderTable(r, editing, results) {
  const n = tableRows(r);
  const t = document.createElement('table');
  t.className = 'mptable' + (editing ? ' editing' : '');
  const cell = (tag, html, attrs = {}) => {
    const e = document.createElement(tag);
    e.innerHTML = html;
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const inp = (val, kind, j, i) => `<input data-kind="${kind}" data-j="${j}"${i !== undefined ? ` data-i="${i}"` : ''} value="${esc(val)}" spellcheck="false">`;
  const head = document.createElement('tr');
  const units = document.createElement('tr');
  r.cols.forEach((c, j) => {
    const err = results?.get(`${r.id}:c${j}`);
    head.append(cell('th', editing ? inp(c.name, 'name', j) : nameHtml(c.name), err && !err.ok ? { class: 'err', title: err.error } : {}));
    units.append(cell('td', editing ? inp(c.unit, 'unit', j) : unitHtml(c.unit), { class: 'unit' }));
  });
  t.append(head, units);
  for (let i = 0; i < n + (editing ? 1 : 0); i++) {
    const tr2 = document.createElement('tr');
    r.cols.forEach((c, j) => tr2.append(cell('td', editing ? inp(c.vals[i] ?? '', 'val', j, i) : esc(c.vals[i] ?? ''))));
    t.append(tr2);
  }
  return t;
}

// Lee lo escrito en la tabla en edición.
export function readTable(r, el) {
  for (const i of el.querySelectorAll('input[data-kind]')) {
    const c = r.cols[+i.dataset.j];
    if (!c) continue;
    if (i.dataset.kind === 'name') c.name = i.value;
    else if (i.dataset.kind === 'unit') c.unit = i.value;
    else c.vals[+i.dataset.i] = i.value;
  }
  // quita filas vacías al final
  let n = tableRows(r);
  while (n > 1 && r.cols.every(c => !(c.vals[n - 1] || '').trim())) { n--; for (const c of r.cols) c.vals.length = Math.min(c.vals.length, n); }
}

export function addColumn(r) { r.cols.push({ name: '', unit: '', vals: Array(tableRows(r)).fill('') }); }
export function removeColumn(r, j) { if (r.cols.length > 1) r.cols.splice(j, 1); }
