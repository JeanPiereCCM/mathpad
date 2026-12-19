# Guía de uso

## La hoja
Una hoja de MathPad son páginas A4 con **regiones** colocadas libremente. Haga clic en un espacio
vacío y escriba: la región se crea sola. Tipos de región: matemática, texto, imagen, gráfico XY y
área plegable. El orden de cálculo es de arriba abajo y de izquierda a derecha (como Mathcad).

## Teclado

| Tecla | Acción |
|---|---|
| `:` | Definir (`x := 5`) |
| `=` | Evaluar (`x =`) |
| `/` | Fracción |
| `^` | Potencia |
| `.` | Subíndice (`a.1` → a₁) |
| `\` | Raíz cuadrada |
| Barra espaciadora | Agrandar la selección |
| `Ctrl+G` | Letra griega |

En teclado latinoamericano, `^` se escribe con AltGr+`{`.

## Unidades
Escriba la unidad pegada al número: `b : 30cm`, `P : 12kN`, `fc : 210kgf/cm^2`.
- Los resultados salen en SI por defecto.
- Para otra unidad, escríbala tras el `=`: `A = cm^2`.
- Un sistema completo (SI, USCS, `kgf-cm`, `tf-m`, `kN-mm`…) se elige en los ajustes de la hoja.
- Ángulos: `45°` o `45deg`. En Mathcad el radián vale 1; MathPad lo respeta al importar.
- `g` es la gravedad; el gramo es `gm`.

## Funciones y programas
```
f(x) := x^2 + 3x
f(2) =
```
Los programas admiten `if`/`otherwise`, `for`, `while`, `break`, `return` y asignación con `←`.

## Matrices y rangos
Vectores y matrices con el botón de la cinta *Matrices*; hay botones para insertar tablas, pegar
desde Excel, sumar y agregar filas. `i := 0..10` define un rango.

## Gráficos
Región de gráfico XY: escriba las expresiones en los marcadores de los ejes.

## Archivos
- **`.mpad`**: formato propio de MathPad.
- **`.mcdx`**: abrir y exportar hojas de Mathcad Prime.
- **`.cpd`**: importar/exportar Calcpad.
- **PDF**: exportar o imprimir desde el menú de archivo.

## Plantillas
Al crear una hoja nueva puede partir de una plantilla: membrete, memoria de cálculo y fórmulas de la norma peruana
E.060 (concreto armado) y E.030 (diseño sismorresistente). Revise siempre los resultados: las
plantillas son ayudas de cálculo, no sustituyen el criterio del ingeniero responsable.

