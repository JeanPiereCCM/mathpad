// Genera las plantillas incluidas (app/wwwroot/templates/*.mpad + index.json) a partir de texto lineal.
// Uso: node tools/build_templates.mjs
// Cada fórmula se escribe como en Calcpad/Mathcad lineal (ver js/linear.js):
//   "b := 30cm"            definición sin resultado        "d := h - 6cm = |cm"   definición con resultado
//   "M_u/(φ*M_n) ="        evaluación                       "x = |kN"              unidad del resultado
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const js = p => pathToFileURL(path.join(here, '../app/wwwroot/js', p)).href;
const { parseRegion } = await import(js('linear.js'));
const { newRow, rowToJSON } = await import(js('model.js'));
const { mathHeight, rowWidth, textHeight, GRID } = await import(js('cpdImport.js'));

const OUT = path.join(here, '../app/wwwroot/templates');
const W = 680;
const up = v => Math.ceil(v / GRID - 1e-6) * GRID;
const r2 = v => Math.round(v * 100) / 100;
const COL2 = 30 * GRID;            // segunda columna de datos (~284 px)
const NOTES = [30 * GRID, 44 * GRID];  // columnas posibles para las notas a la derecha
const FULL = W - 10;               // ancho de un texto a toda la página (sin el relleno de la región)
const plainLen = html => html.replace(/<[^>]+>/g, '').length;
const CH = 1009;                   // alto útil de una página A4 (márgenes de 1.5 cm)
const NOTE_STYLE = 'color:#5b6573';

class Doc {
  constructor(settings = {}) { this.regions = []; this.y = 0; this.settings = settings; }
  gap(n = 1) { this.y = up(this.y + n * GRID); return this; }
  // Si lo que sigue (alto h) no cabe en la página, pasa a la siguiente.
  fit(h) {
    const p = Math.floor(this.y / CH);
    if (h < CH && this.y + h > (p + 1) * CH) this.y = up((p + 1) * CH);
    return this;
  }

  math(src, x = 0, y = this.y) {
    const r = parseRegion(src);
    const reg = { type: 'math', x: r2(x), y: r2(y), root: rowToJSON(newRow(r.root)), unit: rowToJSON(newRow(r.unit)) };
    const shows = r.root.length && r.root[r.root.length - 1].k === 'op' && r.root[r.root.length - 1].v === '=';
    return { reg, h: mathHeight(r.root, r.unit), w: rowWidth(r.root) + (shows ? 105 + rowWidth(r.unit) : 0) };
  }

  text(html, { x = 0, w = null, h = null, after = 1, keep = 0 } = {}) {
    const hh = h ?? textHeight(html, w || W - x);
    this.fit(hh + keep);
    this.regions.push({ type: 'text', x: r2(x), y: r2(this.y), w, html });
    this.y = up(this.y + hh + after * GRID);
    return this;
  }
  h1(t) { return this.text(`<h1>${t}</h1>`, { w: FULL }); }
  h2(t) { this.gap(1); return this.text(`<h2>${t}</h2>`, { after: 0.5, keep: 60 }); }
  p(t) { return this.text(`<div>${t}</div>`, { w: FULL }); }

  // Una fórmula con una nota a la derecha (o encima, si no cabe en una línea al lado).
  f(src, note) {
    const m = this.math(src, 0);
    const nx = note ? NOTES.find(x => x >= m.w + 2 * GRID && plainLen(note) * 6.8 <= W - x - 12) : null;
    this.fit(m.h + (note && nx === undefined ? 24 : 0));
    m.reg.y = r2(this.y);
    if (note && nx === undefined) { this.text(`<div style="${NOTE_STYLE}">${note}</div>`, { after: 0 }); m.reg.y = r2(this.y); }
    this.regions.push(m.reg);
    if (nx !== undefined && nx !== null) this.regions.push({ type: 'text', x: r2(nx), y: r2(this.y + 2), w: null, html: `<div style="${NOTE_STYLE}">${note}</div>` });
    this.y = up(this.y + m.h + GRID);
    return this;
  }

  // Varias fórmulas en la misma línea: [src, x] o src (columnas 0 y COL2).
  row(...cells) {
    const ms = cells.map((c, i) => {
      const [src, x] = Array.isArray(c) ? c : [c, i * COL2];
      return this.math(src, x);
    });
    const h = Math.max(...ms.map(m => m.h));
    this.fit(h);
    for (const m of ms) { m.reg.y = r2(this.y); this.regions.push(m.reg); }
    this.y = up(this.y + h + GRID);
    return this;
  }

  plot({ ys, x, xmin = '', xmax = '', ymin = '', ymax = '', w = 400, h = 230, px = 0 }) {
    const row = s => s ? rowToJSON(newRow(parseRegion(s, { evaluate: false }).root)) : [];
    this.fit(h + 50);
    this.regions.push({ type: 'plot', x: r2(px), y: r2(this.y), w, h, f: { ys: row(ys), x: row(x), xmin: row(xmin), xmax: row(xmax), ymin: row(ymin), ymax: row(ymax) } });
    this.y = up(this.y + h + 50);
    return this;
  }

  toJSON() { return { format: 'mathpad', version: 1, settings: this.settings, regions: this.regions }; }
}

// Membrete común (título + datos del proyecto).
function header(d, title, element = 'Elemento') {
  d.text(`<h1>${title}</h1>`, { w: FULL, after: 0.5 });
  d.text(`<table style="width:100%;border-collapse:collapse"><tr><td style="width:55%"><b>Proyecto:</b> Nombre del proyecto</td><td><b>Fecha:</b> dd/mm/aaaa</td></tr>` +
    `<tr><td><b>${element}:</b> …</td><td><b>Hoja:</b> 1 de 1</td></tr>` +
    `<tr><td><b>Elaboró:</b> Ing. …</td><td><b>Revisó:</b> Ing. …</td></tr></table>` +
    `<div style="border-bottom:2px solid #2e3192;margin-top:4px"></div>`, { w: FULL, h: 72, after: 1 });
}

const ENG = { unitSystem: 'none', decimals: 3, expThreshold: 5 };
const T = [];
const add = (file, title, category, description, doc) => T.push({ file, title, category, description, doc });

// ======================================================================
// 1. Hoja en blanco con membrete
{
  const d = new Doc(ENG);
  header(d, 'Título del cálculo');
  d.gap(2);
  add('membrete.mpad', 'Hoja en blanco con membrete', 'General',
    'Título, proyecto, elemento, autor, revisor y fecha; el resto de la hoja libre.', d);
}

// ======================================================================
// 2. Memoria de cálculo
{
  const d = new Doc(ENG);
  header(d, 'Memoria de cálculo', 'Estructura');
  d.h2('1. Objetivo y alcance');
  d.p('Describir el elemento o la estructura que se calcula, su ubicación y el alcance del cálculo.');
  d.h2('2. Normas y referencias');
  d.p('Reglamento Nacional de Edificaciones: E.020 Cargas · E.030 Diseño sismorresistente · E.050 Suelos y cimentaciones · E.060 Concreto armado.');
  d.h2('3. Materiales');
  d.row("f'_c := 210kgf/cm^2", 'f_y := 4200kgf/cm^2');
  d.f("E_c := 15000*sqrt(f'_c*(kgf/cm^2)) = |kgf/cm^2", 'Módulo de elasticidad del concreto (E.060 8.5.2)');
  d.f('γ_c := 2.4tf/m^3', 'Peso específico del concreto armado');
  d.h2('4. Cargas');
  d.row('w_D := 2.5tf/m', 'w_L := 1.0tf/m');
  d.f('w_u := 1.4*w_D + 1.7*w_L = |tf/m', 'Carga última U = 1.4 CM + 1.7 CV (E.060 9.2.1)');
  d.h2('5. Análisis estructural');
  d.p('Modelo, condiciones de apoyo, combinaciones de carga y resultados del análisis.');
  d.h2('6. Diseño de los elementos');
  d.p('Demanda, diseño del refuerzo y verificación de la sección armada.');
  d.h2('7. Conclusiones');
  d.p('Resumen del refuerzo y de las verificaciones.');
  add('memoria-calculo.mpad', 'Memoria de cálculo', 'General',
    'Membrete y secciones de una memoria: objetivo, normas, materiales, cargas, análisis, diseño y conclusiones.', d);
}

// ======================================================================
// 3. Flexión de viga rectangular E.060
{
  const d = new Doc(ENG);
  header(d, 'Flexión en viga rectangular — E.060', 'Viga');
  d.p('Sección rectangular con refuerzo en tracción, sin acero en compresión. Unidades: kgf/cm², cm, tf.');
  d.h2('1. Datos');
  d.row('b := 30cm', 'h := 60cm');
  d.row("f'_c := 210kgf/cm^2", 'f_y := 4200kgf/cm^2');
  d.f('d := h - 6cm = |cm', 'Peralte efectivo, una capa (h − 6 cm)');
  d.row('E_s := 2000000kgf/cm^2', 'ε_cu := 0.003');
  d.h2('2. Demanda');
  d.f('M_u := 25tf*m', 'Momento último de la combinación que manda');
  d.f('φ := 0.90', 'Flexión (E.060 9.3.2.1)');
  d.h2('3. Diseño del refuerzo');
  d.f("A_sreq := 0.85*f'_c*b*d/f_y*(1 - sqrt(1 - 2*M_u/(φ*0.85*f'_c*b*d^2))) = |cm^2",
    'Acero requerido, de M<sub>u</sub> = φ·A<sub>s</sub>·f<sub>y</sub>·(d − a/2) con a = A<sub>s</sub>·f<sub>y</sub>/(0.85·f′<sub>c</sub>·b)');
  d.f("A_smín := 0.7*sqrt(f'_c*(kgf/cm^2))/f_y*b*d = |cm^2", 'Acero mínimo (E.060 10.5.2)');
  d.f("β_1 := if(f'_c <= 280kgf/cm^2; 0.85; max(0.85 - 0.05*(f'_c - 280kgf/cm^2)/(70kgf/cm^2); 0.65)) =", 'E.060 10.2.7.3');
  d.f("ρ_b := 0.85*β_1*f'_c/f_y*(ε_cu*E_s/(ε_cu*E_s + f_y)) =", 'Cuantía balanceada');
  d.f('A_smáx := 0.75*ρ_b*b*d = |cm^2', 'Acero máximo, ρ ≤ 0.75·ρ<sub>b</sub> (E.060 10.3.4)');
  d.f('A_sdis := max(A_sreq; A_smín) = |cm^2', 'Acero de diseño');
  d.h2('4. Refuerzo colocado');
  d.p('Áreas por barra (cm²): 3/8" 0.71 · 1/2" 1.29 · 5/8" 1.99 · 3/4" 2.84 · 1" 5.10');
  d.row('n_b := 3', ['A_b := 5.10cm^2', COL2]);
  d.f('A_s := n_b*A_b = |cm^2', 'Acero colocado');
  d.h2('5. Verificación');
  d.f("a := A_s*f_y/(0.85*f'_c*b) = |cm", 'Profundidad del bloque de compresiones');
  d.f('φM_n := φ*A_s*f_y*(d - a/2) = |tf*m', 'Resistencia de diseño');
  d.f('c := a/β_1 = |cm', 'Eje neutro');
  d.f('ε_t := 0.003*(d - c)/c =', 'Deformación del acero en tracción (informativa)');
  d.f('M_u/φM_n =', 'Demanda / capacidad');
  d.f('φM_n >= M_u =', '1 = cumple, 0 = no cumple');
  d.f('A_s >= A_smín =', 'Acero mínimo: 1 = cumple');
  d.f('A_s <= A_smáx =', 'Acero máximo: 1 = cumple');
  add('flexion-viga-e060.mpad', 'Flexión en viga rectangular', 'Concreto armado (E.060)',
    'Acero requerido, mínimo y máximo (0.75 ρb), β1, refuerzo colocado y verificación φMn ≥ Mu.', d);
}

// ======================================================================
// 4. Cortante en viga E.060
{
  const d = new Doc(ENG);
  header(d, 'Cortante en viga — E.060', 'Viga');
  d.p('Diseño de estribos por fuerza cortante. V<sub>c</sub> = 0.53·√f′<sub>c</sub>·b<sub>w</sub>·d con f′<sub>c</sub> en kgf/cm².');
  d.h2('1. Datos');
  d.row('b_w := 30cm', 'h := 60cm');
  d.row("f'_c := 210kgf/cm^2", 'f_y := 4200kgf/cm^2');
  d.f('d := h - 6cm = |cm', 'Peralte efectivo, una capa');
  d.f('A_v := 2*0.71cm^2 = |cm^2', 'Estribo de 3/8" de 2 ramas');
  d.h2('2. Demanda');
  d.f('V_u := 18tf', 'Cortante último a una distancia d de la cara');
  d.f('φ := 0.85', 'Cortante (E.060 9.3.2.3)');
  d.h2('3. Resistencia del concreto');
  d.f("V_c := 0.53*sqrt(f'_c*(kgf/cm^2))*b_w*d = |tf", 'E.060 11.3.1.1');
  d.f('φ*V_c = |tf');
  d.h2('4. Espaciamiento');
  d.f('V_s := max(V_u/φ - V_c; 0tf) = |tf', 'Cortante que toman los estribos');
  d.f("V_smáx := 2.1*sqrt(f'_c*(kgf/cm^2))*b_w*d = |tf", 'Límite de V<sub>s</sub> (E.060 11.5.7.9)');
  d.f('s_req := if(V_s > 0tf; A_v*f_y*d/V_s; 100cm) = |cm', 'Espaciamiento por resistencia');
  d.f("s_máx := if(V_s <= 1.06*sqrt(f'_c*(kgf/cm^2))*b_w*d; min(d/2; 60cm); min(d/4; 30cm)) = |cm", 'E.060 11.5.5.1 y 11.5.5.3');
  d.f("s_Avmín := min(A_v*f_y/(0.2*sqrt(f'_c*(kgf/cm^2))*b_w); A_v*f_y/(3.5kgf/cm^2*b_w)) = |cm", 'Por refuerzo mínimo (E.060 11.5.6.2)');
  d.f('s := floor(min(s_req; s_máx; s_Avmín)/(2.5cm))*2.5cm = |cm', 'Espaciamiento elegido, múltiplo de 2.5 cm hacia abajo');
  d.h2('5. Verificación');
  d.f('V_sprov := A_v*f_y*d/s = |tf', 'Cortante que toman los estribos colocados');
  d.f('φV_n := φ*(V_c + min(V_sprov; V_smáx)) = |tf', 'Resistencia de diseño');
  d.f('V_u/φV_n =', 'Demanda / capacidad');
  d.f('φV_n >= V_u =', '1 = cumple, 0 = no cumple');
  d.f('V_s <= V_smáx =', 'La sección alcanza: 1 = cumple');
  add('cortante-viga-e060.mpad', 'Cortante en viga', 'Concreto armado (E.060)',
    'Vc, Vs requerido y máximo, espaciamiento por resistencia, s máx y Av mín; verificación φVn ≥ Vu.', d);
}

// ======================================================================
// 5. Columna corta a compresión E.060
{
  const d = new Doc(ENG);
  header(d, 'Columna corta en compresión — E.060', 'Columna');
  d.p('Resistencia a carga axial de una columna corta con estribos (sin efectos de esbeltez ni flexión).');
  d.h2('1. Datos');
  d.row('b := 40cm', 'h := 40cm');
  d.row("f'_c := 210kgf/cm^2", 'f_y := 4200kgf/cm^2');
  d.f('A_g := b*h = |cm^2', 'Área bruta');
  d.h2('2. Demanda');
  d.f('P_u := 150tf', 'Carga axial última');
  d.f('φ := 0.70', 'Compresión con estribos (E.060 9.3.2.2; ACI 318-25: 0.65)');
  d.h2('3. Refuerzo colocado');
  d.p('Áreas por barra (cm²): 5/8" 1.99 · 3/4" 2.84 · 1" 5.10');
  d.row('n_b := 8', ['A_b := 2.84cm^2', COL2]);
  d.f('A_st := n_b*A_b = |cm^2', 'Acero longitudinal total');
  d.f('ρ := A_st/A_g =', 'Cuantía; entre 0.01 y 0.06 (E.060 10.9.1)');
  d.h2('4. Verificación');
  d.f("P_o := 0.85*f'_c*(A_g - A_st) + f_y*A_st = |tf", 'Resistencia nominal a compresión pura');
  d.f('φP_nmáx := 0.80*φ*P_o = |tf', 'E.060 10.3.6.2 (columnas con estribos)');
  d.f('P_u/φP_nmáx =', 'Demanda / capacidad');
  d.f('φP_nmáx >= P_u =', '1 = cumple, 0 = no cumple');
  d.f('ρ >= 0.01 ∧ ρ <= 0.06 =', 'Cuantía dentro de límites: 1 = cumple');
  d.h2('5. Área bruta necesaria (para predimensionar)');
  d.f("A_greq := P_u/(0.80*φ*(0.85*f'_c*(1 - ρ) + f_y*ρ)) = |cm^2", 'Con la misma cuantía ρ');
  add('columna-compresion-e060.mpad', 'Columna corta en compresión', 'Concreto armado (E.060)',
    'φPn máx = 0.80·φ·[0.85·f′c·(Ag − Ast) + fy·Ast], cuantía y área bruta necesaria.', d);
}

// ======================================================================
// 6. Longitud de desarrollo y gancho E.060
{
  const d = new Doc(ENG);
  header(d, 'Longitud de desarrollo y gancho — E.060', 'Barra');
  d.p('Barras corrugadas en tracción. Tabla 12.1 de la E.060 en kgf/cm²: 8.2 para d<sub>b</sub> ≤ 3/4" y 6.6 para barras mayores.');
  d.h2('1. Datos');
  d.row("f'_c := 210kgf/cm^2", 'f_y := 4200kgf/cm^2');
  d.f('d_b := 1.91cm', 'Diámetro de la barra (3/4")');
  d.row('ψ_t := 1.0', ['ψ_e := 1.0', 10 * GRID], ['λ := 1.0', 20 * GRID]);
  d.p('ψ<sub>t</sub> = 1.3 para barras superiores con más de 30 cm de concreto debajo; ψ<sub>e</sub> = 1.2 a 1.5 para barras con recubrimiento epóxico; λ = 1.3 para concreto liviano.');
  d.h2('2. Barra recta');
  d.f("ℓ_d := max(if(d_b <= 1.91cm; f_y*ψ_t*ψ_e*λ/(8.2*sqrt(f'_c*(kgf/cm^2))); f_y*ψ_t*ψ_e*λ/(6.6*sqrt(f'_c*(kgf/cm^2))))*d_b; 30cm) = |cm",
    'E.060 12.2.2, no menor de 30 cm');
  d.h2('3. Gancho estándar');
  d.f("ℓ_dg := max(0.075*ψ_e*λ*f_y/sqrt(f'_c*(kgf/cm^2))*d_b; 8*d_b; 15cm) = |cm", 'E.060 12.5.2, no menor de 8 d<sub>b</sub> ni de 15 cm');
  add('longitud-desarrollo-e060.mpad', 'Longitud de desarrollo y gancho', 'Concreto armado (E.060)',
    'ℓd de barra recta (Tabla 12.1, 8.2 y 6.6 en kgf/cm²) y ℓdg de gancho estándar.', d);
}

// ======================================================================
// 7. Zapata aislada
{
  const d = new Doc(ENG);
  header(d, 'Zapata aislada — E.050 / E.060', 'Zapata');
  d.p('Zapata aislada con carga centrada: dimensiones por presión admisible, punzonamiento, cortante y flexión.');
  d.h2('1. Datos');
  d.row('P_D := 80tf', 'P_L := 30tf');
  d.row('t_1 := 50cm', 't_2 := 40cm');
  d.p('t<sub>1</sub>: lado de la columna en la dirección L; t<sub>2</sub>: en la dirección B.');
  d.row('q_adm := 2.0kgf/cm^2', 'D_f := 1.20m');
  d.row('γ_m := 2.0tf/m^3', 'w_sc := 0.5tf/m^2');
  d.row("f'_c := 210kgf/cm^2", 'f_y := 4200kgf/cm^2');
  d.f('h_z := 60cm', 'Peralte de la zapata');
  d.h2('2. Dimensiones en planta');
  d.f('q_n := q_adm - γ_m*D_f - w_sc = |tf/m^2', 'Presión neta: se descuenta el peso del suelo, de la zapata y la sobrecarga');
  d.f('A_z := (P_D + P_L)/q_n = |m^2', 'Área necesaria con cargas de servicio');
  d.f('L := ceil((sqrt(A_z) + (t_1 - t_2)/2)/(5cm))*5cm = |m', 'Volados iguales, redondeado a 5 cm');
  d.f('B := ceil((sqrt(A_z) - (t_1 - t_2)/2)/(5cm))*5cm = |m');
  d.row('m_L := (L - t_1)/2 = |m', 'm_B := (B - t_2)/2 = |m');
  d.f('q_s := (P_D + P_L)/(B*L) = |tf/m^2', 'Presión de servicio');
  d.f('q_s <= q_n =', '1 = cumple');
  d.h2('3. Presión última');
  d.f('P_u := 1.4*P_D + 1.7*P_L = |tf', 'E.060 9.2.1');
  d.f('q_u := P_u/(B*L) = |tf/m^2');
  d.f('d := h_z - 10cm = |cm', 'Peralte efectivo');
  d.f('φ := 0.85', 'Cortante y punzonamiento (E.060 9.3.2.3)');
  d.h2('4. Punzonamiento');
  d.f('b_o := 2*(t_1 + d) + 2*(t_2 + d) = |m', 'Perímetro de la sección crítica a d/2 de la columna');
  d.f('V_up := q_u*(B*L - (t_1 + d)*(t_2 + d)) = |tf');
  d.row('β := t_1/t_2 =', ['α_s := 40', COL2]);
  d.f("V_c1 := 0.53*(1 + 2/β)*sqrt(f'_c*(kgf/cm^2))*b_o*d = |tf", 'E.060 11.12.2.1 (a)');
  d.f("V_c2 := 0.27*(α_s*d/b_o + 2)*sqrt(f'_c*(kgf/cm^2))*b_o*d = |tf", '(b), α<sub>s</sub> = 40 columna interior');
  d.f("V_c3 := 1.06*sqrt(f'_c*(kgf/cm^2))*b_o*d = |tf", '(c)');
  d.f('φV_cp := φ*min(V_c1; V_c2; V_c3) = |tf');
  d.f('φV_cp >= V_up =', '1 = cumple');
  d.h2('5. Cortante como viga (dirección L)');
  d.f('V_u := q_u*B*(m_L - d) = |tf', 'Sección crítica a d de la cara de la columna');
  d.f("φV_c := φ*0.53*sqrt(f'_c*(kgf/cm^2))*B*d = |tf");
  d.f('φV_c >= V_u =', '1 = cumple');
  d.h2('6. Flexión (dirección L)');
  d.f('M_u := q_u*B*m_L^2/2 = |tf*m', 'Momento en la cara de la columna');
  d.f("A_sreq := 0.85*f'_c*B*d/f_y*(1 - sqrt(1 - 2*M_u/(0.9*0.85*f'_c*B*d^2))) = |cm^2", 'φ = 0.90');
  d.f('A_smín := 0.0018*B*h_z = |cm^2', 'Acero mínimo (E.060 10.5.4)');
  d.f('A_s := max(A_sreq; A_smín) = |cm^2');
  d.row('A_b := 1.99cm^2', ['d_b := 1.59cm', COL2]);
  d.f('n := ceil(A_s/A_b) =', 'Barras de 5/8"');
  d.f('s := (B - 2*7.5cm - d_b)/(n - 1) = |cm', 'Espaciamiento, recubrimiento de 7.5 cm');
  d.p('En la dirección B se repite con m<sub>B</sub> y el ancho L.');
  add('zapata-aislada.mpad', 'Zapata aislada', 'Cimentaciones',
    'Dimensiones por presión admisible con volados iguales, punzonamiento, cortante, flexión y acero.', d);
}

// ======================================================================
// 8. Fuerza cortante basal E.030
{
  const d = new Doc(ENG);
  header(d, 'Fuerza cortante en la base — E.030', 'Edificación');
  d.p('Análisis estático: V = Z·U·C·S/R·P (E.030 2018, Art. 28).');
  d.h2('1. Parámetros sísmicos');
  d.f('Z := 0.45', 'Zona 4 (zona 3: 0.35 · zona 2: 0.25 · zona 1: 0.10)');
  d.f('U := 1.0', 'Categoría C, edificaciones comunes (B: 1.3 · A: 1.5)');
  d.f('S := 1.05', 'Suelo S2 en zona 4');
  d.row('T_P := 0.6s', 'T_L := 2.0s');
  d.p('S0: T<sub>P</sub> 0.3 s, T<sub>L</sub> 3.0 s · S1: 0.4 y 2.5 · S2: 0.6 y 2.0 · S3: 1.0 y 1.6');
  d.h2('2. Periodo fundamental');
  d.f('h_n := 15m', 'Altura total de la edificación');
  d.f('C_T := 35', 'Pórticos de concreto armado (45 con muros en ascensores y escaleras; 60 muros o duales)');
  d.f('T := h_n/C_T*(s/m) = |s', 'E.030 28.4.1, h<sub>n</sub> en metros');
  d.h2('3. Factor de amplificación sísmica');
  d.f('C(T) := if(T < T_P; 2.5; if(T <= T_L; 2.5*T_P/T; 2.5*T_P*T_L/T^2))', 'E.030 Art. 14');
  d.f('C(T) =');
  d.h2('4. Coeficiente de reducción');
  d.row('R_0 := 8', ['I_a := 1.0', 10 * GRID], ['I_p := 1.0', 20 * GRID]);
  d.f('R := R_0*I_a*I_p =', 'Pórticos de concreto armado, estructura regular');
  d.f('C(T)/R >= 0.11 =', 'C/R ≥ 0.11 (E.030 28.2.2): 1 = cumple');
  d.h2('5. Cortante en la base');
  d.f('P := 1200tf', 'Peso sísmico (CM + 25 % CV en categoría C)');
  d.f('Z*U*C(T)*S/R =', 'Fracción del peso');
  d.f('V := Z*U*C(T)*S/R*P = |tf');
  d.h2('6. Espectro de diseño');
  d.f('S_a(T) := Z*U*C(T)*S/R', 'Aceleración espectral en fracción de g');
  d.plot({ ys: 'S_a(T_x)', x: 'T_x', xmin: '0', xmax: '3s', w: 420, h: 220 });
  add('cortante-basal-e030.mpad', 'Fuerza cortante en la base', 'Sismo (E.030)',
    'V = Z·U·C·S/R·P con periodo T = hn/CT, factor C por tramos, C/R ≥ 0.11 y gráfico del espectro.', d);
}

// ======================================================================
// 9. Vibración libre de 1 GDL
{
  const d = new Doc(ENG);
  header(d, 'Vibración libre de un grado de libertad', 'Sistema');
  d.p('Oscilador amortiguado: masa M, rigidez k y amortiguamiento ζ, con desplazamiento y velocidad iniciales.');
  d.h2('1. Datos');
  d.row('W := 100tf', 'k := 2000tf/m');
  d.row('ζ := 0.05', ['u_0 := 2cm', COL2]);
  d.f('v_0 := 0cm/s', 'Velocidad inicial');
  d.h2('2. Propiedades dinámicas');
  d.f('M := W/g = |tf*s^2/m', 'Masa');
  d.f('ω_n := sqrt(k/M) = |1/s', 'Frecuencia angular natural (rad/s)');
  d.f('T_n := 2*π/ω_n = |s', 'Periodo natural');
  d.f('f_n := 1/T_n = |Hz', 'Frecuencia natural');
  d.f('ω_d := ω_n*sqrt(1 - ζ^2) = |1/s', 'Frecuencia amortiguada');
  d.f('T_d := 2*π/ω_d = |s', 'Periodo amortiguado');
  d.h2('3. Respuesta');
  d.f('u(t) := e^(-ζ*ω_n*t)*(u_0*cos(ω_d*t) + (v_0 + ζ*ω_n*u_0)/ω_d*sin(ω_d*t))', 'Desplazamiento en el tiempo t');
  d.f('u(T_d) = |cm', 'Después de un ciclo');
  d.f('δ := ln(u_0/u(T_d)) =', 'Decremento logarítmico (con v<sub>0</sub> = 0)');
  d.f('2*π*ζ/sqrt(1 - ζ^2) =', 'El mismo valor, de la fórmula');
  d.plot({ ys: 'u(t)', x: 't', xmin: '0', xmax: '5*T_n', w: 440, h: 220 });
  add('vibracion-1gdl.mpad', 'Vibración libre de 1 GDL', 'Dinámica estructural',
    'Masa, frecuencia y periodo naturales, respuesta amortiguada u(t) con gráfico y decremento logarítmico.', d);
}

// ======================================================================
// 10. Conversión de unidades
{
  const d = new Doc(ENG);
  d.h1('Conversión de unidades');
  d.p('Cada resultado se muestra en la unidad escrita a su derecha; cámbiela por la que necesite.');
  d.h2('Esfuerzos y presiones');
  d.row('210kgf/cm^2 = |MPa', ['1MPa = |kgf/cm^2', COL2]);
  d.row('60ksi = |kgf/cm^2', ['1kgf/cm^2 = |tf/m^2', COL2]);
  d.row('1tf/m^2 = |kPa', ['1kgf/cm^2 = |kPa', COL2]);
  d.h2('Fuerzas y momentos');
  d.row('1tf = |kN', ['1kip = |tf', COL2]);
  d.row('1tf*m = |kN*m', ['1tf*m = |kgf*cm', COL2]);
  d.row('1tf/m = |kN/m', ['1kip*ft = |tf*m', COL2]);
  d.h2('Longitudes y áreas');
  d.row('1in = |cm', ['1ft = |m', COL2]);
  d.row('1in^2 = |cm^2', ['1m^2 = |ft^2', COL2]);
  d.h2('Pesos específicos');
  d.row('2.4tf/m^3 = |kN/m^3', ['1tf/m^3 = |kgf/cm^3', COL2]);
  d.h2('Un valor en varias unidades');
  d.f('M := 25tf*m', 'Escriba aquí el valor');
  d.row('M = |kN*m', ['M = |kgf*cm', COL2]);
  d.row('M = |kip*ft', ['M = |N*mm', COL2]);
  add('conversion-unidades.mpad', 'Conversión de unidades', 'Utilidades',
    'Esfuerzos, fuerzas, momentos, longitudes y pesos específicos entre kgf/cm², tf, MPa, kN y unidades inglesas.', d);
}

// ======================================================================
fs.mkdirSync(OUT, { recursive: true });
const index = [];
for (const t of T) {
  fs.writeFileSync(path.join(OUT, t.file), JSON.stringify(t.doc.toJSON()) + '\n');
  index.push({ file: t.file, title: t.title, description: t.description, category: t.category });
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`${T.length} plantillas en ${OUT}`);
