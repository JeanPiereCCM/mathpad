<div align="center">

<img src="docs/img/logo.png" width="96" alt="Logo de MathPad">

# MathPad

### Hoja de cálculo matemática visual, libre y gratuita para ingenieros

Escriba las ecuaciones como en papel y vea los resultados al instante, con unidades.<br>
Una alternativa libre a Mathcad Prime que además **abre y guarda sus archivos `.mcdx`**.

[![Descargar instalador](https://img.shields.io/badge/Descargar-instalador%20para%20Windows-2b5797?style=for-the-badge&logo=windows)](../../releases/latest)

[![Versión](https://img.shields.io/github/v/release/JeanPiereCCM/mathpad?label=versi%C3%B3n)](../../releases/latest)
[![Descargas](https://img.shields.io/github/downloads/JeanPiereCCM/mathpad/total?label=descargas)](../../releases)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-green)](LICENSE)
![Plataforma](https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4)
![.NET 10](https://img.shields.io/badge/.NET-10-512bd4)

<br>

<img src="docs/img/captura-hoja.jpg" width="90%" alt="MathPad: hoja con membrete y datos de una viga">

</div>

---

## ✨ Lo que hace

<table>
<tr>
<td width="50%" valign="top">

### ✍️ Ecuaciones como en papel
Fracciones, raíces, potencias, subíndices, matrices, Σ ∏ ∫ y d/dx se escriben con el teclado
y se ven en 2D mientras escribe. El resultado aparece al lado, al instante.

</td>
<td width="50%" valign="top">

<img src="docs/img/captura-calculo.jpg" alt="Ecuaciones 2D con fracciones, raíces y unidades">

</td>
</tr>
<tr>
<td width="50%" valign="top">

<img src="docs/img/unidades.jpg" alt="Conversión de unidades">

</td>
<td width="50%" valign="top">

### 📐 Unidades en todo el cálculo
`m`, `cm`, `kN`, `tf`, `kgf/cm²`, `MPa`, `ksi`… Los resultados salen en SI, en la unidad que escriba
después del `=` o en un sistema completo (`kgf-cm`, `tf-m`, `kN-mm`, USCS…). Mezclar unidades
no es problema: si no son compatibles, se lo avisa.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🧰 Selector de unidades
Todas las unidades de ingeniería agrupadas por magnitud (longitud, fuerza, presión, momento, carga,
masa…), o escriba el nombre y búsquela.

</td>
<td width="50%" valign="top">

<img src="docs/img/selector-unidades.jpg" alt="Selector de unidades">

</td>
</tr>
<tr>
<td width="50%" valign="top">

<img src="docs/img/grafico.jpg" alt="Gráfico XY de vibración amortiguada">

</td>
<td width="50%" valign="top">

### 📊 Gráficos
Gráficos XY de cualquier función, con sus unidades en los ejes (aquí, la vibración libre amortiguada
de un sistema de 1 grado de libertad).

</td>
</tr>
</table>

## 📝 Memorias de cálculo listas para usar

Arranque desde una **plantilla**: membrete con proyecto, elemento, autor, revisor y fecha, y
secciones de memoria (objetivo, normas, materiales, cargas, análisis, diseño y conclusiones).
Todo se recalcula al cambiar un dato.

<p align="center">
  <img src="docs/img/memoria-calculo.jpg" width="49%" alt="Plantilla de memoria de cálculo">
  <img src="docs/img/zapata.jpg" width="49%" alt="Plantilla de zapata aislada con resultados">
</p>

### Plantillas incluidas

<p align="center">
  <img src="docs/img/plantillas.jpg" width="80%" alt="Galería «Nuevo desde plantilla»">
</p>

| Categoría | Plantillas |
|---|---|
| General | Hoja en blanco con membrete · Memoria de cálculo · Conversión de unidades |
| Concreto armado (E.060) | Flexión en viga · Cortante en viga · Columna corta en compresión · Longitud de desarrollo y gancho |
| Cimentaciones | Zapata aislada |
| Sismo (E.030) y dinámica | Cortante basal y espectro de diseño · Vibración libre de 1 GDL |

Guarde las suyas con *Archivo → Guardar como plantilla…*

## 🔁 Compatible con Mathcad Prime

<table>
<tr>
<td width="50%" valign="top">

- **Abre** hojas `.mcdx`: ecuaciones, textos, imágenes, gráficos, áreas y listas desplegables.
- **Exporta** a `.mcdx` para que su colega que aún usa Mathcad la abra.
- Exporta a **PDF** y a **Calcpad** (`.cpd`); importa `.cpd`.
- Verificado contra Mathcad Prime: 99,7 % de 668 regiones con resultado coinciden en hojas reales.
  [Detalle y limitaciones](docs/compatibilidad-mathcad.md).

</td>
<td width="50%" valign="top">

<img src="docs/img/menu-archivo.jpg" alt="Menú Archivo con abrir, exportar a .mcdx, PDF y Calcpad">

</td>
</tr>
</table>

## 🧮 Todo lo que calcula

| | |
|---|---|
| **Teclado tipo Mathcad** | `:` define · `=` evalúa · `/` fracción · `^` potencia · `.` subíndice · `\` raíz · barra espaciadora agranda la selección · `Ctrl+G` letras griegas |
| **Programación** | Funciones propias, programas con `if` / `otherwise` / `for` / `while` / `break` / `return` |
| **Análisis** | Rangos, sumatorias, productorias, integrales, derivadas, `root`, resolver ecuaciones, interpolación, simbólico básico |
| **Matrices** | Operaciones, autovalores y autovectores, tablas que se pegan desde Excel |
| **Hoja** | Páginas A4, regiones sueltas (matemáticas, texto, imágenes, gráficos, áreas plegables), exporta a PDF |

## 📥 Descargar e instalar

Vaya a [**Releases**](../../releases/latest) y elija:

| Archivo | Para quién |
|---|---|
| **`MathPad-x.y.z-setup.exe`** | **Recomendado.** Instalador con acceso directo, asociación de archivos `.mpad` y desinstalador. No requiere instalar .NET. |
| `MathPad-x.y.z-win-x64.zip` | Versión portátil: descomprima y ejecute `MathPad.exe`. Requiere el [.NET 10 Desktop Runtime](https://dotnet.microsoft.com/download/dotnet/10.0). |

Requisitos: Windows 10/11 de 64 bits y WebView2 (ya incluido en Windows 11; en Windows 10 se
descarga de [Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/)).

> **Aviso de Windows:** SmartScreen puede decir «editor desconocido» porque el instalador aún no está
> firmado. Elija *Más información → Ejecutar de todas formas*.

## 🚀 Primeros pasos

```
b : 30 cm        ← defina una variable
h : 60 cm
A : b·h
A =              ← 0.18 m²     (o  A = cm²  →  1800 cm²)
```

Más en la [guía de uso](docs/guia-de-uso.md).

## 📚 Documentación

- [Guía de uso](docs/guia-de-uso.md)
- [Compilar desde el código](docs/compilar.md) · [Crear el instalador](installer/build.ps1)
- [Compatibilidad con Mathcad](docs/compatibilidad-mathcad.md)
- [Cómo contribuir](CONTRIBUTING.md) · [Registro de cambios](CHANGELOG.md)

## 🤝 Ayuda y comunidad

¿Encontró un error o tiene una idea? Abra un [issue](../../issues/new/choose). Las plantillas de
cálculo nuevas (otras normas, otros elementos) son muy bienvenidas.

## 🙏 Créditos y licencia

El motor de cálculo es [CalcpadCE](https://github.com/imartincei/CalcpadCE) (MIT), con mejoras para
la edición visual. MathPad es una implementación propia: **no contiene código de Mathcad**, que es
marca registrada de PTC; MathPad no está afiliado ni respaldado por PTC.

Licencia MIT — ver [LICENSE](LICENSE). Componentes de terceros en
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

> Las plantillas son ayudas de cálculo: revise siempre los resultados; no sustituyen el criterio del
> ingeniero responsable.
