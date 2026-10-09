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

## Limitaciones conocidas (pendientes)
- Inversa/eigen de matrices con unidades mezcladas y ceros (la factorización de Calcpad exige
  unidades uniformes); `eigenvals` de Calcpad solo acepta matrices simétricas.
- Mathcad: bloques de solución (Given/Find), cadenas de texto, `for/while` en programas,
  componentes de Excel, controles (casillas, botones). Las listas desplegables se importan como su valor.
