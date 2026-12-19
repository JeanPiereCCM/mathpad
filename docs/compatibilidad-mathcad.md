# Compatibilidad con Mathcad Prime

MathPad es independiente de PTC. La compatibilidad se mide recalculando hojas en Mathcad Prime
(por COM) y comparando valor y unidad región por región. El último informe completo está en
[tools/engine_tests/INFORME.md](../tools/engine_tests/INFORME.md).

**Resumen (2026-10-09):** 12 hojas, ~480 regiones: 423 iguales, el resto omitidas o diferencias anotadas.
En la importación de hojas reales, 99,7 % de 668 regiones con `=` coinciden.

## Soportado
Ecuaciones, texto, imágenes, gráficos XY, áreas (incl. contraídas), listas desplegables, programas,
unidades, matrices, solve/root, interpolación.

## Limitaciones conocidas
- Gráficos 3D y de contorno.
- `odesolve` (solo `rkfixed`/`Rkadapt`).
- Componentes de Excel en vivo (se importan los valores guardados).
- `try … on error` en programas.
- `floor/ceil/round/trunc` con unidades: Mathcad da error, MathPad los acepta.
- `(-8)^(1/3)`: complejo en Mathcad, `-2` en MathPad.
- Signo de algunos autovectores de matrices no simétricas.
