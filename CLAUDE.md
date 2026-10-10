# MATHPAD — hoja de cálculo matemática visual (tipo Mathcad), libre

Programa de escritorio de código abierto (MIT) que se usa como Mathcad Prime: regiones
sueltas en páginas A4, ecuaciones escritas en 2D (fracciones, raíces, potencias,
subíndices, matrices), unidades, gráficos XY, programas `if/otherwise`, y abre `.mcdx`.
El motor es **CalcpadCE** (MIT) con mejoras propias. Nombre provisional: **MathPad**.

## Cómo está armado

```
MATHPAD/
├── app/                     # programa (C# .NET 10 WinForms + WebView2)
│   ├── Program.cs           # --serve (servidor de desarrollo) / --selftest / ventana normal
│   ├── MainForm.cs          # ventana, puente JS<->C# (calc, abrir, guardar, PDF, imprimir)
│   ├── Engine.cs            # JSON <-> Calcpad.Core.VisualEvaluator
│   ├── McdxReader.cs        # lee el ZIP .mcdx: worksheet.xml + textos (XamlPackage) + imágenes
│   ├── DevServer.cs         # HTTP local para probar en el navegador (/api/calc, /api/mcdx)
│   └── wwwroot/             # la interfaz (HTML/CSS/JS, módulos ES)
│       └── js/  model.js (filas de átomos) · editor.js (teclado tipo Mathcad) · render.js (MathML)
│                translate.js (fila -> sintaxis Calcpad) · sheet.js (hoja, regiones, cálculo, áreas)
│                plot.js · mcdx.js (importar Mathcad) · app.js (cinta, archivos, diálogos) · i18n.js
├── calcpad-src/             # Calcpad.Core + Calcpad.OpenXml de CalcpadCE (commit 0b20dba) + cambios
│   └── Calcpad.Core/Visual/VisualEvaluator.cs   # API nueva: evalúa región por región, SI, gráficos
├── tools/make_icon.py       # genera wwwroot/icon.ico
├── dev.sh                   # cierra MathPad.exe y recompila (Debug)
├── dist/                    # versión para usar (dotnet publish), NO se versiona
└── _deps/                   # SDK .NET 10 local (no se versiona)
```

## Cambios hechos al motor de Calcpad (para devolverlos a CalcpadCE algún día)
- `MathParser.Input.AddSolver`: try/finally (un error en `$block` dejaba el parser trabado).
- `RealValue` `+`, `-`, `CompareTo`: un 0 sin unidades es compatible con cualquier unidad.
- `Unit.SiText()`: forma SI de una unidad (N, Pa, N*m…) para mostrar resultados como Mathcad.
- `Unit.SystemText(system)`: `"si"`, `"uscs"` o un sistema fuerza–longitud `"kgf-cm"`, `"tf-m"`, `"kN-mm"`…
  (también `"F=kgf;L=cm"`): el resultado sale en potencias de F, L y s, con la masa como F·s²/L
  (√(kgf/cm²) → kgf^0.5/cm; kg/m³ → kgf·s²/m⁴). Ángulos, temperaturas y adimensionales se dejan.
  La lista de presets y el diálogo «Personalizado…» están en `panels.js` (`UNIT_SYSTEMS`); el valor viaja
  tal cual en `settings.unitSystem` / `r.fmt.unitSystem` (`'none'` = unidades de los datos).
- `Visual/VisualEvaluator.cs`: todo lo nuevo de la hoja visual.

## Compilar y probar (sin ventanas)
- Compilar: `sh dev.sh` (usa `_deps/dotnet/dotnet.exe`; el SDK del sistema es 8 y no sirve).
- Probar la interfaz: vista previa **`mathpad`** de `.claude/launch.json` (puerto 8095).
  En la consola de la página: `fresh(); await T('b:30cm\nb=\n'); dump()` (ver `js/devtest.js`).
  Importar un .mcdx: `fetch('/api/mcdx?path=' + encodeURIComponent(ruta))` + `importMcdx` + `sheet.load`.
- Probar la ventana real (WebView2): `MathPad.exe --selftest salida.txt [--pdf prueba.pdf]`.
- Publicar: `_deps/dotnet/dotnet.exe publish app/MathPad.csproj -c Release -r win-x64 --self-contained false -p:DebugType=none -o dist`.

## Trampas ya pagadas
- **Nunca clonar a una carpeta con el mismo nombre que un clon colgado**: al fallar, git borra la carpeta
  (se perdieron los cambios del motor una vez). Todo el proyecto está en git local desde entonces.
- `dev.sh` mata `MathPad.exe`: eso también apaga la vista previa; hay que volver a `preview_start`.
- El navegador de pruebas cachea los módulos: navegar con `?v=N` nuevo tras cambiar JS.
- La acción "type" del navegador de pruebas no genera `keydown`: usar `T()` de devtest.js.
- `ConvertTo` de Calcpad: valor en `t` = valor en `u` × `u.ConvertTo(t)`.
- WebView2 `ExecuteScriptAsync` no espera promesas: guardar el resultado en `window` y sondear.
- Mathcad guarda las regiones de un área con coordenadas relativas al área; si está contraída
  se calculan en la línea del área (`sortKey`).
- En Mathcad el radián vale 1: al importar, `rad` -> 1 salvo en la unidad del resultado.

- Calcpad NO acepta notación científica (`1e3`): escribir `1000` o `10^3` (el parser lineal la convierte).
- Nombres para el motor: solo letras, dígitos, `_` y `′`. `#` → `º`; `,` y `.` de subíndices → `_`.
- `1m` siempre es la unidad aunque exista la variable `m` (se usa para unidades etiquetadas por Mathcad).
- Mathcad: vector·vector = producto escalar (`dot`); 1×1 = escalar; autovectores por columnas
  (Calcpad los da por filas: se traduce `transp(eigenvecs())`); transpuesta = sup con op `T`.
- Programas: `if()`/`switch()` de Calcpad solo aceptan escalares y evalúan todo; los programas se
  compilan (programs.js) con `$while` de una vuelta (`qOnce`) y `←` para asignar variables de fuera.
- Cadenas: Calcpad no tiene; cada texto es un entero negativo exacto (translate.js `stringValue`).
- `api.call` (WebView2) ya devuelve objetos; `ExecuteScriptAsync` no espera promesas.
- Plantillas incluidas: `node tools/build_templates.mjs` (fórmulas en texto lineal dentro del script).
- Pruebas largas en el navegador (>45 s): lanzarlas sin esperar y leer `window.batchDone` después.
- Prueba de compatibilidad: `python -X utf8 -I tools/mcdx_results.py .` saca los resultados de Mathcad
  (`result.xml` de las hojas de `wwwroot/_list.json`, no versionado) a `wwwroot/_results.json`; en la consola
  `(await import('/_compat.js')).runAll()` importa cada hoja y compara región por región (valor y unidad; deja
  `window.batchDone`). 2026-10-09: 99,7 % de 668 regiones con `=`, 13 de 14 hojas sin diferencias (quedan los
  signos de dos autovectores, ver abajo).
- `result.xml` se enlaza por `<math resultRef="N">` (no por `region-id` ni por orden); guarda el valor en la
  unidad mostrada y, con unidad escrita, solo la unidad "sobrante". Los resultados guardados de definiciones sin
  `=` pueden estar viejos: solo comparar regiones con `=`. Un `engineError` ahí = Mathcad también falla.
- `45°` en Mathcad es `<ml:degree_op>`: se importa como `45·deg` (antes salía `?` y θ quedaba sin definir).
- Un `while`/`for` dentro de una rama (`… otherwise`) se compila en el mismo ámbito (programs.js): como valor
  aparte creaba un bloque con sus propias variables a 0 ("Inconsistent units: unitless - cm").
- `f(t) := expr =` sin usar `t`: Mathcad muestra el valor de `expr` (y marca error si algo no existe); la
  función se define en un ítem aparte (`qFn`).
- `|g` como unidad del resultado es la gravedad (9.80665 m/s²), no el gramo: VisualEvaluator lo convierte aparte.
- `eigenvals`/`eigenvecs` de matriz NO simétrica: Mathcad (LAPACK dgeev + orden) los da de mayor a menor;
  los signos de los autovectores son los de dgeev y nuestro hqr2 (JAMA) puede dar una columna con signo
  contrario (numpy reproduce a Mathcad; lo derivado al normalizar coincide).

### Batería del motor contra Mathcad (tools/engine_tests/, 2026-10-09)
- `powershell -NoProfile -File tools\engine_tests\run.ps1 [-Only 07]` con la vista previa corriendo: hojas en texto
  (`sheets/*.txt`, sintaxis en build.mjs) → Edge sin ventana calcula/exporta → Mathcad recalcula (COM) → `compare.py`
  compara valor+unidad en SI y escribe `INFORME.md`. 12 hojas, ~480 regiones: todo igual salvo lo anotado abajo.
- Calcpad: `mean` es la media GEOMÉTRICA (`average` la aritmética); `degrees` 0 = grados, 1 = radianes;
  `clrunits(v)` quitaba las unidades del vector original (ahora copia); `fact`, `line`, `count`, `take`… son funciones
  suyas: un nombre de usuario igual se renombra `qU_x` en translate.js.
- Emulado en translate.js porque Calcpad no lo tiene o lo hace distinto: `last(v)` (índice), `log(x,b)`, `round(x,n)`,
  `mod` con unidades, `linterp`, `cspline/lspline/pspline` + `interp` (lsolve), `polyroots` (matriz compañera),
  `root(f,x)` (secante desde el valor de prueba: `$Root` con horquilla daba otra raíz), `submatrix` (ORIGIN),
  `M^n` (producto matricial; Calcpad eleva elemento a elemento), `gm` escrito a mano (`1g`; como unidad del resultado
  `(g)`, porque `|g` solo es la gravedad), `°C` escrito a mano (tokenizeChars separa `°` de `C`).
- Motor: minerr = mínimos cuadrados SIN pesos (VisualSolver); ∫ de 0 a L acepta el 0 sin unidades (SolveBlock);
  `|rad/s` sobre 1/s convierte quitando el radián (VisualEvaluator.RadianFree).
- Programas: un bloque anidado como cuerpo de `if`/`otherwise` se compila en el mismo ámbito con su propia cadena
  (`qChainN`); antes salía como bloque aparte y `break`/`return` fallaban.
- Exportar: Mathcad es POSICIONAL (`4 m` antes de `m := …` es la unidad): las variables se agregan región a región;
  `root` va con rótulo KEYWORD (con FUNCTION Mathcad dice "no definida"); `ha` → `hectare`; en modo grados
  `sin(x)` → `sin(if(UnitsOf(x)=1, x·°, x))` (x puede traer ya su ángulo).
- Diferencias que quedan (Mathcad es la referencia): `floor/ceil/round/trunc` con unidades dan error en Mathcad y
  MathPad los acepta; `(-8)^(1/3)` es complejo en Mathcad y -2 aquí; definir `L` y luego pedir `|L` usa la variable en
  Mathcad y el litro aquí.
- La herramienta Bash de Claude convierte `\b` en un retroceso real: regex con `\b` se escriben con Write/PowerShell.

### Formato .mcdx al exportar (mcdxExport.js; verificado con Mathcad Prime 11 por COM)
- Sin `docProps/core.xml` (y su relación) `Open()` devuelve null; `Open()` exige ruta larga (no `JEANPI~1`).
- `Synchronize()` vuelve antes de terminar: esperar o `result.xml` sale "Pending".
- XML que Mathcad no entiende no da error: la región se abre como imagen `CorruptedRegion`.
- Gráfico sin `width`/`height` en `<region>` cuelga Mathcad. `grid-size="Fine"` (0,25 cm) o Mathcad mueve todo.
- Σ ∏ ∫ en Prime: `<ml:lowerBound>`/`<ml:upperBound>` dentro del apply (no `<ml:bounds>`); d/dx con `<ml:degree>`.
- ComboBox: `ComboBoxScaleFactors` obligatorio; valores sin unidad; una cadena "1" va con comillas.
- Trazas: symbol solo none/circle/triangle/plus/star; tipo solo `lines`.
- Probar: `tools/mcdx_export_test.js` (consola) + `tools/mcdx_roundtrip.ps1` (Mathcad) + `tools/mcdx_compare.py`.
- `else if` es palabra propia (gana la primera condición); varios `if` sueltos: gana el último (igual en Mathcad).
- Teclado latinoamericano: `^` = AltGr+{ y WebView2 lo entrega como key '{' con Ctrl+Alt (no 'Dead'); se trata en `mathKey` antes que nada.
- Gramo de Mathcad = `gm` (MathPad lo traduce `1g`); `g` es la gravedad.

## Limitaciones conocidas (pendientes)
- Mathcad: gráficos 3D/contorno, odesolve (solo rkfixed/Rkadapt), etiquetas de unidades al escribir,
  componentes de Excel en vivo (se importan los valores guardados), try/on error en programas.
