// Ayudas de prueba (solo en el servidor de desarrollo): T('a:5\n') simula el teclado; dump() lista las regiones.
const KEYS = { '\n': 'Enter', '\t': 'Tab', '\b': 'Backspace', '←': 'ArrowLeft', '→': 'ArrowRight', '↑': 'ArrowUp', '↓': 'ArrowDown', '⎋': 'Escape' };

window.T = async (s, opts = {}) => {
  for (const c of s) {
    const key = KEYS[c] || c;
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts }));
  }
  await new Promise(r => setTimeout(r, 450));
};

window.dump = () => sheet.regions.map(r => {
  const o = sheet.results.get(r.id);
  const res = o ? (o.ok ? `${o.kind}:${(o.re || []).map(v => +v.toFixed(4)).join(',')} ${(o.units || []).filter(Boolean).join(',')}` : 'ERR ' + o.error) : '-';
  const expr = r.type === 'math' ? sheet.atomsToText(r.root.items) : r.type;
  return `${expr} | u=${r.unit ? sheet.atomsToText(r.unit.items) : ''} | ${res} | ${r.el.textContent}`;
}).join('\n');

window.fresh = () => { sheet.newDoc(); sheet.crosshair = { x: 37.8, y: 37.8 }; };
