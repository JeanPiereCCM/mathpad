// Batería de pruebas del motor contra Mathcad Prime: convierte las hojas de prueba escritas en texto
// (sheets/*.txt) en hojas de MathPad y las deja en app/wwwroot/_engine_tests.json (no se versiona).
//   node tools/engine_tests/build.mjs
// Sintaxis de una hoja (una región por línea; ver js/linear.js para las expresiones):
//   # comentario                       se ignora
//   b := 30cm                          definición (Mathcad la evalúa igual: se exporta con "=")
//   b := 30cm = |mm                    definición con resultado en la unidad pedida
//   b*h =                              evaluación
//   f(x) := x^2 + 1                    función
//   !degrees                           la hoja calcula en grados (por defecto, radianes como Mathcad)
//   "Hola"                             cadena (dentro de cualquier expresión)
//   vec(v^2)                           vectorizar
//   prog y := [= [|unidad]]            programa: las líneas siguientes sangradas con 2 espacios son sus líneas:
//     x ← expr        x <- expr        asignación local
//     expr if cond                     (la igualdad en una condición se escribe ==)
//     expr else if cond
//     expr otherwise
//     return expr | break | continue
//     for v in a..b   /  for v in vector   /  while cond      -> el cuerpo va sangrado 2 espacios más
//   solve                              bloque de solución; líneas sangradas:
//     guess x := 1
//     x^2 + y == 3                     restricción (==)
//     find(x, y) =                     solucionador (con "=" muestra el resultado)
//     [x; y] := find(x, y) =           solucionador que define
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const js = p => pathToFileURL(path.join(here, '../../app/wwwroot/js', p)).href;
const { parseRegion, parseLinear } = await import(js('linear.js'));
const { newRow, rowToJSON, box, op, ch, program, matrix } = await import(js('model.js'));
const { mathHeight, GRID } = await import(js('cpdImport.js'));

const up = v => Math.ceil(v / GRID - 1e-6) * GRID;
const r2 = v => Math.round(v * 100) / 100;

// ---------- cadenas y vectorizar: se parsean con nombres provisionales y se cambian después ----------
function withStrings(text) {
  const strs = [];
  const t = text.replace(/"([^"]*)"/g, (_, s) => { strs.push(s); return `qSTR${strs.length - 1}`; });
  return { t, strs };
}

function fixAtoms(items, strs) {
  // recorre y reemplaza: qSTRn -> caja str;  vec(...) -> caja vec
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    if (a.k === 'ch') {
      let j = i;
      while (j < items.length && items[j].k === 'ch') j++;
      const run = items.slice(i, j).map(x => x.v).join('');
      const m = /^qSTR(\d+)$/.exec(run);
      if (m) {
        const sb = box('str', { s: [...strs[+m[1]]].map(c => ch(c)) });
        sb.parent = items[i].parent;
        items.splice(i, j - i, sb);
        continue;
      }
      if (run === 'vec' && items[j]?.k === 'paren') {
        const inner = items[j].rows.a.items;
        const vb = box('vec', { a: inner });
        for (const x of inner) x.parent = vb.rows.a;
        vb.parent = items[i].parent;
        items.splice(i, j - i + 1, vb);
        continue;
      }
      i = j - 1;
      continue;
    }
    if (a.rows) for (const n of a.order) fixAtoms(a.rows[n].items, strs);
  }
  return items;
}

const LIN = { origin: 1 };   // índices como en Mathcad (ORIGIN 0): sin convertir desde Calcpad
const expr = (text, strs) => fixAtoms(parseLinear(text.trim().replace(/<-/g, '←'), LIN), strs);

// ---------- programas ----------
// líneas: [{ind, text}] -> átomo prog
function progLineAtoms(text, strs) {
  let m;
  const kw = /^(return|break|continue)\b\s*(.*)$/.exec(text);
  if (kw) {
    const rest = kw[2];
    const cond = /^(.*?)\s*\bif\s+(.*)$/.exec(rest);
    const val = cond ? cond[1] : rest;
    return [op(kw[1]), ...(val ? expr(val, strs) : []), ...(cond ? [op('if'), ...expr(cond[2], strs)] : [])];
  }
  if ((m = /^(.*?)\s+else\s+if\s+(.*)$/.exec(text))) return [...expr(m[1], strs), op('elseif'), ...expr(m[2], strs)];
  if ((m = /^(.*?)\s+if\s+(.*)$/.exec(text))) return [...expr(m[1], strs), op('if'), ...expr(m[2], strs)];
  if ((m = /^(.*?)\s+otherwise$/.exec(text))) return [...expr(m[1], strs), op('otherwise')];
  return expr(text, strs);
}

function buildProgram(lines, strs) {
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const sub = [];
    while (i + 1 < lines.length && lines[i + 1].ind > l.ind) sub.push(lines[++i]);
    let m;
    if ((m = /^for\s+(\S+)\s+(?:in|∈)\s+(.*)$/.exec(l.text)) || (m = /^while\s+(.*)$/.exec(l.text))) {
      const body = buildProgram(sub, strs);
      let b;
      if (l.text.startsWith('for')) b = box('for', { v: expr(m[1], strs), r: expr(m[2], strs), b: [body] });
      else b = box('while', { c: expr(m[1], strs), b: [body] });
      rows.push(newRow([b]));
      continue;
    }
    if (sub.length) {
      // "if cond" / "else if cond" / "otherwise" con cuerpo sangrado: el cuerpo es un programa anidado
      const body = buildProgram(sub, strs);
      if ((m = /^else\s+if\s+(.*)$/.exec(l.text))) rows.push(newRow([body, op('elseif'), ...expr(m[1], strs)]));
      else if ((m = /^if\s+(.*)$/.exec(l.text))) rows.push(newRow([body, op('if'), ...expr(m[1], strs)]));
      else if (/^(otherwise|else)$/.test(l.text)) rows.push(newRow([body, op('otherwise')]));
      else throw new Error('Cuerpo sangrado después de: ' + l.text);
      continue;
    }
    rows.push(newRow(progLineAtoms(l.text, strs)));
  }
  return program(rows);
}

// ---------- hoja ----------
export function buildSheet(text) {
  const src = text.split(/\r?\n/);
  const regions = [];
  const settings = { unitSystem: 'none', decimals: 4, expThreshold: 5, degrees: 1 };   // Calcpad: 0 = grados, 1 = radianes
  let y = 0;
  const add = (root, unit = []) => {
    const h = mathHeight(root, unit);
    regions.push({ type: 'math', x: 0, y: r2(y), root: rowToJSON(newRow(root)), unit: rowToJSON(newRow(unit)) });
    y = up(y + h + GRID);
  };
  const lines = src.map(s => ({ ind: s.length - s.trimStart().length, text: s.trim() }));
  for (let i = 0; i < lines.length; i++) {
    const { ind, text } = lines[i];
    if (!text || text.startsWith('#')) continue;
    if (ind > 0) throw new Error('Línea sangrada fuera de un programa: ' + text);
    if (text === '!degrees') { settings.degrees = 0; continue; }
    const sub = [];
    for (;;) {
      const n1 = lines[i + 1], n2 = lines[i + 2];
      if (n1 && n1.text && n1.ind > 0) { sub.push(n1); i++; continue; }
      if (n1 && !n1.text && n2 && n2.text && n2.ind > 0) { i++; continue; }
      break;
    }
    let m;
    if ((m = /^prog\s+(.*?)\s*:=\s*(=)?\s*(?:\|(.*))?$/.exec(text))) {
      const { t, strs } = withStrings(m[1]);
      const lhs = expr(t, strs);
      const strs2 = [];
      const subs = sub.map(l => { const w = withStrings(l.text); const off = strs2.length; strs2.push(...w.strs); return { ind: l.ind, text: w.t.replace(/qSTR(\d+)/g, (_, n) => 'qSTR' + (+n + off)) }; });
      const prog = buildProgram(subs, strs2);
      const root = [...lhs, op(':='), prog, ...(m[2] ? [op('=')] : [])];
      add(root, m[3] ? parseLinear(m[3].trim(), LIN) : []);
      continue;
    }
    if (text === 'solve') {
      const f = { g: [], c: [], s: [] };
      for (const l of sub) {
        const { t, strs } = withStrings(l.text);
        let mm;
        if ((mm = /^guess\s+(.*)$/.exec(t))) f.g.push(newRow(expr(mm[1], strs)));
        else if (/^(find|minerr|minimize|maximize)\(|:=\s*(find|minerr|minimize|maximize)\(/.test(t)) f.s.push(newRow(expr(t, strs)));
        else f.c.push(newRow(expr(t, strs)));
      }
      const reg = { type: 'solve', x: 0, y: r2(y), f: {} };
      for (const k of ['g', 'c', 's']) reg.f[k] = rowToJSON(newRow([program(f[k].length ? f[k] : [newRow()])]));
      regions.push(reg);
      y = up(y + 40 + 22 * (f.g.length + f.c.length + f.s.length) + 3 * GRID);
      continue;
    }
    if (sub.length) throw new Error('Líneas sangradas después de: ' + text);
    const { t, strs } = withStrings(text);
    const r = parseRegion(t.replace(/<-/g, '←'), LIN);
    add(fixAtoms(r.root, strs), fixAtoms(r.unit, strs));
  }
  return { format: 'mathpad', version: 1, settings, regions };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.join(here, 'sheets');
  const only = process.argv[2];
  const out = {};
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.txt')).sort()) {
    if (only && !f.includes(only)) continue;
    const name = f.replace(/\.txt$/, '');
    try {
      out[name] = buildSheet(fs.readFileSync(path.join(dir, f), 'utf8'));
      console.log(`${name}: ${out[name].regions.length} regiones`);
    } catch (e) {
      console.error(`${name}: ${e.message}`);
      process.exitCode = 1;
    }
  }
  const target = path.join(here, '../../app/wwwroot/_engine_tests.json');
  fs.writeFileSync(target, JSON.stringify(out));
  console.log('->', target);
}
