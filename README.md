# MathPad

Hoja de cálculo matemática **visual, libre y gratuita** para ingenieros. Se escribe como en
papel —fracciones, raíces, potencias, subíndices, matrices y unidades— y los resultados se
actualizan solos, al estilo de Mathcad Prime.

- Regiones sueltas sobre páginas A4: matemáticas, texto, imágenes, gráficos XY y áreas plegables.
- Teclado como Mathcad: `:` define, `=` evalúa, `/` fracción, `^` potencia, `.` subíndice,
  `\` raíz, barra espaciadora para agrandar la selección, `Ctrl+G` letras griegas.
- Unidades en todo el cálculo (m, cm, kN, tf, kgf/cm², MPa…); resultados en SI o en la unidad
  que escriba después del `=`.
- Funciones propias, programas con `if`/`otherwise`, rangos, sumatorias, integrales,
  derivadas, matrices, `root(f(x), x, a, b)`.
- **Abre hojas de Mathcad Prime (.mcdx)**: ecuaciones, textos, imágenes, gráficos, áreas y
  listas desplegables.
- Exporta a PDF y a Calcpad (.cpd).

El motor de cálculo es [CalcpadCE](https://github.com/imartincei/CalcpadCE) (MIT), con mejoras
para la edición visual. MathPad es una implementación propia: no contiene código de Mathcad,
que es marca registrada de PTC.

## Requisitos
Windows 10/11 con el entorno de escritorio de .NET 10 y WebView2 (viene con Windows 11).

## Licencia
MIT — ver [LICENSE](LICENSE).
