# MathPad

Hoja de cálculo matemática **visual, libre y gratuita** para ingenieros, al estilo de Mathcad Prime.
Se escribe como en papel —fracciones, raíces, potencias, subíndices, matrices y unidades— y los
resultados se actualizan solos.

> Estado: versión 0.1.0 (en desarrollo activo). Solo Windows.

## Características

- **Regiones sueltas** sobre páginas A4: matemáticas, texto, imágenes, gráficos XY y áreas plegables.
- **Teclado como Mathcad**: `:` define, `=` evalúa, `/` fracción, `^` potencia, `.` subíndice,
  `\` raíz, barra espaciadora para agrandar la selección, `Ctrl+G` letras griegas.
- **Unidades en todo el cálculo** (m, cm, kN, tf, kgf/cm², MPa…). Los resultados salen en SI o en la
  unidad que escriba después del `=`; también se puede fijar un sistema (SI, USCS, kgf-cm, tf-m…).
- Funciones propias, programas con `if`/`otherwise`/`for`/`while`, rangos, sumatorias, productos,
  integrales, derivadas, matrices, `root(f(x), x, a, b)`, interpolación, cálculo simbólico básico.
- **Abre hojas de Mathcad Prime (`.mcdx`)**: ecuaciones, textos, imágenes, gráficos, áreas y listas
  desplegables. También **exporta a `.mcdx`**.
- Exporta a **PDF** y a **Calcpad (`.cpd`)**; importa `.cpd`.
- **Plantillas** de ingeniería estructural peruana (E.060, E.030): flexión y cortante de vigas,
  columna corta, longitud de desarrollo, zapata aislada, cortante basal, vibración de 1 GDL,
  conversión de unidades y memoria de cálculo con membrete.
- Formato propio de archivo: `.mpad`.

## Instalación

Requisitos: Windows 10/11 con [.NET 10 Desktop Runtime](https://dotnet.microsoft.com/download/dotnet/10.0)
y WebView2 (ya viene con Windows 11).

1. Descargue el `.zip` de la última versión en [Releases](../../releases).
2. Descomprima en cualquier carpeta.
3. Ejecute `MathPad.exe`.

## Primeros pasos

Ver la [guía de uso](docs/guia-de-uso.md). Ejemplo rápido:

```
b : 30 cm        ← defina una variable
h : 60 cm
A : b·h
A =              ← muestra 0.18 m²   (o  A = cm²  →  1800 cm²)
```

## Compilar desde el código

Ver [docs/compilar.md](docs/compilar.md).

## Compatibilidad con Mathcad

La importación y exportación de `.mcdx` se verifica contra Mathcad Prime con una batería de hojas
(12 hojas, ~480 regiones). Resultados y diferencias conocidas en
[docs/compatibilidad-mathcad.md](docs/compatibilidad-mathcad.md).

## Contribuir

Ver [CONTRIBUTING.md](CONTRIBUTING.md). Los cambios se registran en [CHANGELOG.md](CHANGELOG.md).

## Créditos y licencia

El motor de cálculo es [CalcpadCE](https://github.com/imartincei/CalcpadCE) (MIT), con mejoras para
la edición visual. MathPad es una implementación propia: **no contiene código de Mathcad**, que es
marca registrada de PTC; MathPad no está afiliado ni respaldado por PTC.

Licencia MIT — ver [LICENSE](LICENSE). Componentes de terceros en
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
