<div align="center">

<img src="docs/img/logo.png" width="96" alt="Logo de MathPad">

# MathPad

**Hoja de cálculo matemática visual, libre y gratuita para ingenieros.**
Escriba las ecuaciones como en papel y vea los resultados al instante, con unidades.

[![Descargar instalador](https://img.shields.io/badge/Descargar-instalador%20para%20Windows-2b5797?style=for-the-badge&logo=windows)](../../releases/latest)

[![Release](https://img.shields.io/github/v/release/JeanPiereCCM/mathpad?label=versi%C3%B3n)](../../releases/latest)
[![Descargas](https://img.shields.io/github/downloads/JeanPiereCCM/mathpad/total?label=descargas)](../../releases)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-green)](LICENSE)
![Plataforma](https://img.shields.io/badge/plataforma-Windows%2010%2F11-0078d4)
![.NET 10](https://img.shields.io/badge/.NET-10-512bd4)

</div>

<p align="center">
  <img src="docs/img/captura-hoja.jpg" width="49%" alt="Hoja de MathPad con membrete y datos">
  <img src="docs/img/captura-calculo.jpg" width="49%" alt="Ecuaciones con fracciones, raíces y unidades calculadas">
</p>

## ¿Qué es?

MathPad es una alternativa libre a Mathcad Prime: regiones sueltas sobre páginas A4, ecuaciones en
2D (fracciones, raíces, potencias, subíndices, matrices) y unidades en todo el cálculo. Abre y
guarda hojas `.mcdx` de Mathcad Prime y trae plantillas de ingeniería estructural peruana.

## Características

| | |
|---|---|
| ✍️ **Escritura natural** | `:` define, `=` evalúa, `/` fracción, `^` potencia, `.` subíndice, `\` raíz, `Ctrl+G` letras griegas |
| 📐 **Unidades** | m, cm, kN, tf, kgf/cm², MPa…; resultados en SI, en la unidad que pida tras el `=` o en un sistema (kgf-cm, tf-m, USCS…) |
| 🧮 **Cálculo** | Funciones propias, programas (`if`, `for`, `while`), rangos, Σ ∏ ∫ d/dx, matrices, `root`, interpolación, simbólico básico |
| 📊 **Gráficos** | Gráficos XY y áreas plegables |
| 🔁 **Mathcad** | Abre y exporta `.mcdx` (Mathcad Prime), verificado contra Mathcad |
| 📄 **Salidas** | PDF, Calcpad (`.cpd`) y formato propio `.mpad` |
| 🏗️ **Plantillas E.060 / E.030** | Flexión y cortante de vigas, columna corta, longitud de desarrollo, zapata, cortante basal, vibración 1 GDL, memoria de cálculo |
| 🆓 **Libre** | Licencia MIT, sin cuentas ni anuncios |

## Descargar

Vaya a [**Releases**](../../releases/latest) y elija:

| Archivo | Para quién |
|---|---|
| `MathPad-x.y.z-setup.exe` | **Recomendado.** Instalador: accesos directos, asociación de archivos `.mpad` y desinstalador. No requiere instalar .NET. |
| `MathPad-x.y.z-win-x64.zip` | Versión portátil: descomprima y ejecute `MathPad.exe`. Requiere el [.NET 10 Desktop Runtime](https://dotnet.microsoft.com/download/dotnet/10.0). |

Requisitos: Windows 10/11 de 64 bits y WebView2 (ya incluido en Windows 11; en Windows 10 se
descarga de [Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/)).

> Windows SmartScreen puede avisar de «editor desconocido» porque el instalador aún no está firmado.
> Elija *Más información → Ejecutar de todas formas*.

## Primeros pasos

```
b : 30 cm        ← defina una variable
h : 60 cm
A : b·h
A =              ← 0.18 m²    (o  A = cm²  →  1800 cm²)
```

Más en la [guía de uso](docs/guia-de-uso.md).

## Documentación

- [Guía de uso](docs/guia-de-uso.md)
- [Compilar desde el código](docs/compilar.md) · [crear el instalador](installer/build.ps1)
- [Compatibilidad con Mathcad](docs/compatibilidad-mathcad.md)
- [Cómo contribuir](CONTRIBUTING.md) · [Cambios](CHANGELOG.md)

## Ayuda y comunidad

¿Encontró un error o tiene una idea? Abra un [issue](../../issues/new/choose). Las plantillas
de cálculo nuevas (otras normas, otros elementos) son muy bienvenidas.

## Créditos y licencia

El motor de cálculo es [CalcpadCE](https://github.com/imartincei/CalcpadCE) (MIT), con mejoras para
la edición visual. MathPad es una implementación propia: **no contiene código de Mathcad**, que es
marca registrada de PTC; MathPad no está afiliado ni respaldado por PTC.

Licencia MIT — ver [LICENSE](LICENSE). Componentes de terceros en
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
