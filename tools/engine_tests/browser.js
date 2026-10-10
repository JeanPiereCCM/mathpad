// Batería de pruebas del motor (parte del navegador). run.ps1 lo copia a app/wwwroot/_engine_tests.js.
// Para cada hoja de _engine_tests.json: la carga, la calcula con MathPad, la exporta a .mcdx (con evalAll:
// cada definición lleva "=" para que Mathcad guarde su valor) y deja <nombre>.mcdx + <nombre>.json en DIR.
// En la consola:  (await import('/_engine_tests.js?v=' + Date.now())).runAll()   (o runAll('07'))
export const DIR = 'C:/Users/Jean Piere/AppData/Local/Temp/mathpad_engine_tests/';

const save = (path, body) => fetch('/api/save?path=' + encodeURIComponent(path), { method: 'POST', body });

export async function runOne(name, json) {
  const sheet = window.sheet;
  const m = await import('/js/mcdxExport.js?v=' + Date.now());
  const { regionExpr, stringOf } = await import('/js/translate.js');
  const { tableItems } = await import('/js/tables.js');
  sheet.load(JSON.parse(JSON.stringify(json)));
  await sheet.recalc();
  const shown = new Map([...sheet.results].map(([id, o]) => [id, o]));
  const bytes = await m.exportMcdx(sheet, { evalAll: true });
  await save(DIR + name + '.mcdx', bytes);
  // Valores de MathPad en SI (como los guarda Mathcad) o en la unidad pedida si la región la tiene.
  sheet.defined = sheet.definedNames();
  const ctx = sheet.calcCtx();
  const ordered = sheet.regions.filter(r => ['math', 'table', 'solve'].includes(r.type) && !r.disabled)
    .sort((a, b) => (sheet.sortKey(a) - sheet.sortKey(b)) || (a.x - b.x));
  const items = [];
  for (const r of ordered) {
    try {
      if (r.type === 'table') { items.push(...tableItems(r, ctx)); continue; }
      if (r.type === 'solve') { items.push(sheet.solveItem(r, ctx)); continue; }
      ctx.odes = [];
      const t = regionExpr(r, ctx);
      for (const o of ctx.odes || []) items.push(o);
      if (t) items.push({ id: r.id, type: 'math', expr: t.expr, system: t.show && r.unit.items.length ? null : 'si' });
    } catch (e) { items.push({ id: r.id, type: 'math', expr: '?' }); }
  }
  const outs = await sheet.bridge.calc({ settings: { degrees: sheet.settings.degrees, prelude: ['g = 9.80665m/s^2'] }, items });
  const byId = new Map(outs.map(o => [o.id, o]));
  const pick = o => o ? { ok: o.ok, error: o.error, kind: o.kind, re: o.re, units: o.units, rows: o.rows, cols: o.cols } : null;
  const seen = new Map();
  const expected = m.lastExport.map.map(e0 => {
    // las líneas de un bloque de solución salen como <región>:g / :c / :s; el motor las numera :s:0, :s:1…
    const e = { ...e0 };
    if (e.type === 'solve-line') { const k = seen.get(e.id) || 0; seen.set(e.id, k + 1); e.id = `${e.id}:${k}`; }
    const r = sheet.regions.find(x => x.id === e.id) || sheet.regions.find(x => e.id.startsWith(x.id + ':'));
    const o = byId.get(e.id);
    return {
      ...e,
      text: r?.type === 'math' ? sheet.atomsToText(r.root.items) : (r?.type || ''),
      unitText: r?.type === 'math' && r.unit?.items.length ? sheet.atomsToText(r.unit.items) : '',
      ...pick(o),
      str: o?.ok && o.re?.length === 1 && o.re[0] <= -8765432109870000 ? stringOf(o.re[0]) : undefined,
      shown: pick(shown.get(e.id))
    };
  });
  await save(DIR + name + '.json', JSON.stringify({ name, degrees: sheet.settings.degrees, notes: m.lastExport.notes, regions: expected }));
  return { name, bytes: bytes.length, regions: expected.length, errors: expected.filter(e => e.ok === false).length, notes: m.lastExport.notes };
}

export async function runAll(only) {
  const all = await (await fetch('/_engine_tests.json?v=' + Date.now())).json();
  const report = [];
  for (const [name, json] of Object.entries(all)) {
    if (only && !name.includes(only)) continue;
    try { report.push(await runOne(name, json)); }
    catch (e) { report.push({ name, error: String(e.stack || e) }); }
  }
  await save(DIR + '_done.json', JSON.stringify(report));
  window.batchDone = report;
  return report;
}
window.engineTests = { runAll, runOne };
