// Diálogo "Formato del gráfico": ejes, leyenda, títulos y estilo de cada traza.
import { splitTop } from './translate.js';
import { DEFAULT_PLOT_FMT, traceStyle } from './plot.js';

export function plotFormatDialog(sheet, r, api) {
  const f = { ...DEFAULT_PLOT_FMT, ...(r.pf || {}) };
  const n = Math.max(1, splitTop(r.f.ys.items).filter(p => p.length).length);
  const esc = api.escapeHtml;
  const sel = (opts, v) => opts.map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`).join('');
  const rows = Array.from({ length: n }, (_, k) => {
    const st = traceStyle(f, k);
    return `<tr data-k="${k}"><td>${k + 1}</td>
      <td><input type="color" data-f="color" value="${st.color}"></td>
      <td><select data-f="width">${sel([[1, '1'], [1.6, '1.6'], [2.5, '2.5'], [3.5, '3.5']].map(([a, b]) => [String(a), b]), String(st.width))}</select></td>
      <td><select data-f="dash">${sel([['solid', 'Continua'], ['dash', 'Guiones'], ['dot', 'Puntos'], ['dashdot', 'Guion-punto'], ['none', 'Sin línea']], st.dash)}</select></td>
      <td><select data-f="marker">${sel([['none', 'Ninguno'], ['circle', '●'], ['square', '■'], ['triangle', '▲'], ['cross', '✕']], st.marker)}</select></td>
      <td><input type="text" data-f="label" value="${esc(st.label)}" placeholder="(la expresión)" style="width:140px"></td></tr>`;
  }).join('');
  api.openModal(`<h2>Formato del gráfico</h2>
    <div class="row"><label><input type="checkbox" id="pf-polar" ${f.polar ? 'checked' : ''}> Polar</label>
      <label><input type="checkbox" id="pf-xlog" ${f.xlog ? 'checked' : ''}> Eje X logarítmico</label>
      <label><input type="checkbox" id="pf-ylog" ${f.ylog ? 'checked' : ''}> Eje Y logarítmico</label>
      <label><input type="checkbox" id="pf-grid" ${f.grid ? 'checked' : ''}> Cuadrícula</label>
      <label><input type="checkbox" id="pf-legend" ${f.legend ? 'checked' : ''}> Leyenda</label></div>
    <div class="row">Título <input type="text" id="pf-title" value="${esc(f.title)}" style="flex:1"></div>
    <div class="row">Rótulo X <input type="text" id="pf-xl" value="${esc(f.xlabel)}" style="flex:1"> Rótulo Y <input type="text" id="pf-yl" value="${esc(f.ylabel)}" style="flex:1"></div>
    <div class="row">Tamaño <input type="number" id="pf-w" value="${r.w}" style="width:70px"> × <input type="number" id="pf-h" value="${r.h}" style="width:70px"> px</div>
    <table><tr><th>Traza</th><th>Color</th><th>Grosor</th><th>Línea</th><th>Marcador</th><th>Nombre en la leyenda</th></tr>${rows}</table>
    <div class="actions"><button class="btn" data-a="no">Cancelar</button><button class="btn primary" data-a="ok">Aplicar</button></div>`, (d, close) => {
    const q = s => d.querySelector(s);
    q('[data-a=no]').onclick = close;
    q('[data-a=ok]').onclick = () => {
      const traces = [...d.querySelectorAll('tr[data-k]')].map(tr => {
        const o = {};
        for (const i of tr.querySelectorAll('[data-f]')) o[i.dataset.f] = i.dataset.f === 'width' ? +i.value : i.value;
        return o;
      });
      r.pf = {
        polar: q('#pf-polar').checked, xlog: q('#pf-xlog').checked, ylog: q('#pf-ylog').checked, grid: q('#pf-grid').checked,
        legend: q('#pf-legend').checked, title: q('#pf-title').value, xlabel: q('#pf-xl').value, ylabel: q('#pf-yl').value, traces
      };
      r.w = Math.max(80, +q('#pf-w').value || r.w);
      r.h = Math.max(60, +q('#pf-h').value || r.h);
      sheet.renderRegion(r);
      sheet.commit();
      sheet.layout();
      close();
    };
  });
}
