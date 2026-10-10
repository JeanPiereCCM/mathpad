// Programas de Mathcad (←, if/otherwise, for, while, break, continue, return) -> bloque de Calcpad.
// En Calcpad, dentro de $block{...} "x = e" crea una variable local y "x ← e" cambia una que ya existe;
// $while{condición; sentencias} repite. Lo que Mathcad hace con saltos (break, return) se emula con
// banderas que "apagan" las sentencias siguientes.
import { tr, splitTop } from './translate.js';

const KW = new Set(['if', 'otherwise', 'return', 'break', 'continue']);
let seq = 0;

const kwIndex = (items, w) => items.findIndex(a => a.k === 'op' && a.v === w);
const arrowIndex = items => items.findIndex(a => a.k === 'op' && a.v === '←');

export function isSimpleProgram(lines) {
  return false;
  // solo "valor if condición" / "valor otherwise" / expresiones: se traduce con switch()
  return lines.every(l => arrowIndex(l) < 0 && kwIndex(l, 'break') < 0 && kwIndex(l, 'continue') < 0 &&
    kwIndex(l, 'return') < 0 && kwIndex(l, 'elseif') < 0 && !l.some(a => a.k === 'for' || a.k === 'while'));
}

export function compileProgram(lines, ctx) {
  const c = { ctx, out: [], scope: new Set(ctx.params || []), guards: [], chainOpen: false };
  c.out.push('qRes = 0', 'qChain = 0', 'qOnce = 0');
  c.scope.add('qRes').add('qChain').add('qOnce');
  if (hasReturn(lines)) { c.ret = 'qRet'; c.out.push('qRet = 0'); c.scope.add('qRet'); }
  body(c, lines);
  c.out.push('qRes');
  return `$block{${c.out.join('; ')}}`;
}

// "si cond: x ← valor" sin if(): un $while que corre una sola vez. Sirve para vectores y matrices,
// y solo evalúa el valor cuando la condición se cumple (como Mathcad).
function condSet(c, name, cond, value) {
  c.out.push(`qOnce ← 0`, `$while{qOnce ≡ 0 ∧ (${cond}); ${name} ← ${value}; qOnce ← 1}`);
}

function guardExpr(c) { return c.guards.length ? c.guards.map(g => `(${g})`).join(' ∧ ') : null; }

// Asigna respetando las banderas activas (break/continue/return) y el ámbito.
function assign(c, name, value) {
  const g = guardExpr(c);
  if (!g) {
    if (c.scope.has(name)) c.out.push(`${name} ← ${value}`);
    else { c.out.push(`${name} = ${value}`); c.scope.add(name); }
    return;
  }
  if (!c.scope.has(name)) { c.out.push(`${name} = 0`); c.scope.add(name); }
  condSet(c, name, g, value);
}

function value(c, items) {
  // un programa anidado como valor se compila como su propio bloque
  return tr(items, c.ctx);
}

function body(c, lines) {
  const Q = c.chain || 'qChain';   // bandera «ya entró una rama» de esta cadena if/else if/otherwise
  for (const items of lines) {
    if (!items.length) continue;
    const loop = items.find(a => a.k === 'for' || a.k === 'while');
    if (loop && items.length === 1) { c.chainOpen = false; compileLoop(c, loop); continue; }

    const iElif = kwIndex(items, 'elseif');
    if (iElif < 0) c.elif = null;
    const iIf = iElif >= 0 ? iElif : kwIndex(items, 'if'), iOther = kwIndex(items, 'otherwise');
    const iRet = kwIndex(items, 'return'), iBrk = kwIndex(items, 'break'), iCont = kwIndex(items, 'continue');
    const cond = iIf >= 0 ? tr(items.slice(iIf + 1), c.ctx) : null;
    const head = iIf >= 0 ? items.slice(0, iIf) : iOther >= 0 ? items.slice(0, iOther) : items;

    if (loop && head.length === 1 && head[0] === loop && (iIf >= 0 || iOther >= 0)) {
      // bucle dentro de una rama ("while … otherwise"): se compila en el mismo ámbito (comparte las
      // variables de fuera) y la condición de la rama, fijada una vez, apaga todas sus sentencias
      let when;
      if (iIf >= 0) {
        if (!c.chainOpen || iElif < 0) { if (!c.chainOpen) c.out.push(`${Q} ← 0`); c.chainOpen = true; }
        when = cond;
        if (iElif >= 0) {
          if (c.elif?.cond !== cond) {
            const f = 'qElif' + (++seq);
            c.out.push(`${f} = if(${Q} ≡ 0 ∧ (${cond}); 1; 0)`);
            c.scope.add(f);
            c.elif = { cond, f };
          }
          when = `${c.elif.f} ≡ 1`;
        }
      } else when = `${Q} ≡ 0`;
      const flag = 'qIf' + (++seq);
      c.out.push(`${flag} = if(${when}; 1; 0)`);
      c.scope.add(flag);
      c.guards = [...c.guards, `${flag} ≡ 1`];
      compileLoop(c, loop);
      c.guards = c.guards.filter(g => g !== `${flag} ≡ 1`);
      if (iIf >= 0) c.out.push(`${Q} ← if(${flag} ≡ 1; 1; ${Q})`);
      else c.chainOpen = false;
      continue;
    }

    const nested = head.length === 1 && head[0].k === 'prog' ? head[0] : null;
    if (nested) {
      // bloque anidado ("if cond" con cuerpo, "otherwise" con cuerpo, o un bloque suelto): sus líneas se
      // compilan en el mismo ámbito (comparten variables) bajo la condición de la rama, con su propia cadena
      const sub = nested.order.map(n => nested.rows[n].items).filter(l => l.length);
      let when = null;
      if (iIf >= 0) {
        if (!c.chainOpen || iElif < 0) { if (!c.chainOpen) c.out.push(`${Q} ← 0`); c.chainOpen = true; }
        when = cond;
        if (iElif >= 0) {
          if (c.elif?.cond !== cond) {
            const f = 'qElif' + (++seq);
            c.out.push(`${f} = if(${Q} ≡ 0 ∧ (${cond}); 1; 0)`);
            c.scope.add(f);
            c.elif = { cond, f };
          }
          when = `${c.elif.f} ≡ 1`;
        }
      } else if (iOther >= 0) when = `${Q} ≡ 0`;
      const saved = { guards: c.guards, chain: c.chain, chainOpen: c.chainOpen, elif: c.elif };
      let flag = null;
      if (when) {
        flag = 'qIf' + (++seq);
        c.out.push(`${flag} = if(${when}; 1; 0)`);
        c.scope.add(flag);
        c.guards = [...c.guards, `${flag} ≡ 1`];
      }
      c.chain = declareFlag(c, 'qChain');
      c.chainOpen = false;
      c.elif = null;
      body(c, sub);
      c.guards = saved.guards; c.chain = saved.chain; c.chainOpen = saved.chainOpen; c.elif = saved.elif;
      if (iIf >= 0) c.out.push(`${Q} ← if(${flag} ≡ 1; 1; ${Q})`);
      else c.chainOpen = false;
      continue;
    }
    if (iBrk >= 0 || iCont >= 0) {
      const flag = iBrk >= 0 ? c.brk : c.cont;
      if (!flag) throw new Error(`«${iBrk >= 0 ? 'break' : 'continue'}» solo va dentro de un for o while.`);
      assign(c, flag, cond ? `if(${cond}; 1; ${flag})` : '1');
      if (!c.guards.includes(`${flag} ≡ 0`)) c.guards.push(`${flag} ≡ 0`);
      continue;
    }
    if (iRet >= 0) {
      const v = value(c, items.slice(iRet + 1, iIf >= 0 ? iIf : items.length));
      const g = guardExpr(c);
      const when = [g, cond].filter(Boolean).map(x => `(${x})`).join(' ∧ ') || '1';
      condSet(c, 'qRes', when, v);
      c.out.push(`${c.ret} ← if(${when}; 1; ${c.ret})`);
      if (!c.guards.includes(`${c.ret} ≡ 0`)) c.guards.push(`${c.ret} ≡ 0`);
      continue;
    }

    const ia = arrowIndex(head);
    const name = ia >= 0 ? tr(head.slice(0, ia), c.ctx) : null;
    const v = value(c, ia >= 0 ? head.slice(ia + 1) : head);

    if (iIf >= 0) {
      if (!c.chainOpen || iElif < 0) { if (!c.chainOpen) c.out.push(`${Q} ← 0`); c.chainOpen = true; }
      const g = guardExpr(c);
      let base = cond;
      if (iElif >= 0) {
        // la condición de la rama se fija una vez: todas sus sentencias corren juntas
        if (c.elif?.cond !== cond) {
          const f = 'qElif' + (++seq);
          c.out.push(`${f} = if(${Q} ≡ 0 ∧ (${cond}); 1; 0)`);
          c.scope.add(f);
          c.elif = { cond, f };
        }
        base = `${c.elif.f} ≡ 1`;
      }
      const when = g ? `(${g}) ∧ (${base})` : base;
      if (name) {
        if (!c.scope.has(name)) { c.out.push(`${name} = 0`); c.scope.add(name); }
        condSet(c, name, when, v);
        condSet(c, 'qRes', when, name);
      } else condSet(c, 'qRes', when, v);
      c.out.push(`${Q} ← if(${when}; 1; ${Q})`);
      continue;
    }
    if (iOther >= 0) {
      const g = guardExpr(c);
      const when = g ? `(${g}) ∧ ${Q} ≡ 0` : `${Q} ≡ 0`;
      if (name) {
        if (!c.scope.has(name)) { c.out.push(`${name} = 0`); c.scope.add(name); }
        condSet(c, name, when, v);
        condSet(c, 'qRes', when, name);
      } else condSet(c, 'qRes', when, v);
      c.chainOpen = false;
      continue;
    }
    c.chainOpen = false;
    if (name) { assign(c, name, v); assign(c, 'qRes', name); }
    else assign(c, 'qRes', v);
  }
}

function hasReturn(lines) {
  return lines.some(items => kwIndex(items, 'return') >= 0 || items.some(a => (a.k === 'for' || a.k === 'while') && hasReturn(bodyLines(a))));
}

function declareFlag(c, base) {
  const n = base + (++seq);
  c.out.push(`${n} = 0`);
  c.scope.add(n);
  return n;
}

// Nombres asignados dentro de un cuerpo (para declararlos antes del bucle y que sigan vivos después).
function assignedNames(c, lines, set = new Set()) {
  for (const items of lines) {
    const ia = arrowIndex(items);
    const iIf = kwIndex(items, 'if');
    if (ia >= 0 && (iIf < 0 || ia < iIf)) set.add(tr(items.slice(0, ia), c.ctx));
    for (const a of items) if (a.k === 'for' || a.k === 'while') assignedNames(c, bodyLines(a), set);
  }
  return set;
}

function bodyLines(loop) {
  const prog = loop.rows.b.items.find(a => a.k === 'prog');
  if (prog) return prog.order.map(n => prog.rows[n].items);
  return [loop.rows.b.items];
}

function compileLoop(c, loop) {
  const lines = bodyLines(loop);
  for (const n of assignedNames(c, lines)) if (!c.scope.has(n)) { c.out.push(`${n} = 0`); c.scope.add(n); }
  const outerGuards = c.guards;
  const brk = declareFlag(c, 'qBrk');
  const saved = { brk: c.brk, cont: c.cont };
  c.brk = brk;
  const g0 = [...outerGuards, `${brk} ≡ 0`, ...(c.ret ? [`${c.ret} ≡ 0`] : [])].filter((x, i, a) => a.indexOf(x) === i).map(x => `(${x})`).join(' ∧ ');
  const chain = declareFlag(c, 'qChain');
  const inner = { ...c, out: [], guards: [...outerGuards], scope: new Set(c.scope), chainOpen: false, brk, chain, elif: null };
  inner.cont = declareFlag(c, 'qCont');
  inner.out.push(`${inner.cont} ← 0`);
  let pre = [], post = [], cond;
  if (loop.k === 'while') {
    cond = `${g0} ∧ (${tr(loop.rows.c.items, c.ctx)})`;
  } else {
    const v = tr(loop.rows.v.items, c.ctx);
    const r = loop.rows.r.items;
    const k = r.findIndex(a => a.k === 'op' && a.v === '..');
    if (!c.scope.has(v)) { c.out.push(`${v} = 0`); c.scope.add(v); inner.scope.add(v); }
    if (k >= 0) {
      const left = splitTop(r.slice(0, k));
      const a = tr(left[0], c.ctx), b = tr(r.slice(k + 1), c.ctx);
      const step = left.length > 1 ? `(${tr(left[1], c.ctx)}) - (${a})` : `if((${b}) ≥ (${a}); 1; -1)`;
      const st = 'qStep' + (++seq), end = 'qEnd' + seq;
      pre.push(`${st} = ${step}`, `${end} = ${b}`, `${v} ← ${a}`);
      cond = `${g0} ∧ ((${st} > 0 ∧ ${v} ≤ ${end}) ∨ (${st} < 0 ∧ ${v} ≥ ${end}))`;
      post.push(`${v} ← ${v} + ${st}`);
    } else {
      const vec = 'qVec' + (++seq), idx = 'qIdx' + seq;
      pre.push(`${vec} = ${tr(r, c.ctx)}`, `${idx} = 1`);
      cond = `${g0} ∧ ${idx} ≤ len(${vec})`;
      inner.out.push(`${v} ← ${vec}.(${idx})`);
      post.push(`${idx} ← ${idx} + 1`);
    }
  }
  inner.guards.push(`${inner.cont} ≡ 0`);
  body(inner, lines);
  c.out.push(...pre, `$while{${cond}; ${[...inner.out, ...post].join('; ')}}`);
  c.brk = saved.brk;
  c.cont = saved.cont;
  if (c.ret && hasReturn(lines) && !c.guards.includes(`${c.ret} ≡ 0`)) c.guards = [...c.guards, `${c.ret} ≡ 0`];
}

export { KW };
