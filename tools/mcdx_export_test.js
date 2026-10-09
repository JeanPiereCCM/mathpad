// Prueba de la exportación a Mathcad (.mcdx): pegar en la consola de la página de desarrollo
// (MathPad.exe --serve PUERTO) y llamar  await exportTest('prueba', { evalAll: true }).
// Deja en Temp/mathpad_export: prueba.mcdx (para Mathcad) y prueba.json (valores de MathPad).
// Después: tools/mcdx_roundtrip.ps1 (Mathcad calcula y guarda prueba.mc.mcdx) y tools/mcdx_compare.py.
// evalAll: cada definición se exporta con "=" para que Mathcad guarde su valor (solo para probar).
window.exportTest = async (name, opts = {}, dir = 'C:/Users/JEANPI~1/AppData/Local/Temp/mathpad_export/') => {
  const m = await import('/js/mcdxExport.js?v=' + Date.now());
  const { regionExpr } = await import('/js/translate.js');
  const { tableItems } = await import('/js/tables.js');
  const bytes = await m.exportMcdx(sheet, opts);
  await fetch('/api/save?path=' + encodeURIComponent(dir + name + '.mcdx'), { method: 'POST', body: bytes });
  // Valores de MathPad: en SI (como guarda Mathcad) o en la unidad pedida si la región la tiene.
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
    } catch { /* la región mala ya sale como error en la hoja */ }
  }
  const outs = await sheet.bridge.calc({ settings: { degrees: sheet.settings.degrees, prelude: ['g = 9.80665m/s^2'] }, items });
  const byId = new Map(outs.map(o => [o.id, o]));
  const expected = m.lastExport.map.map(e => {
    const r = sheet.regions.find(x => x.id === e.id);
    const o = byId.get(e.id);
    return { ...e, text: r?.type === 'math' ? sheet.atomsToText(r.root.items) : '', ok: o?.ok, error: o?.error, kind: o?.kind, re: o?.re, units: o?.units };
  });
  await fetch('/api/save?path=' + encodeURIComponent(dir + name + '.json'), { method: 'POST', body: JSON.stringify(expected) });
  return { bytes: bytes.length, regions: expected.length, notes: m.lastExport.notes };
};
