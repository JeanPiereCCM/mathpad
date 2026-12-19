# Compilar MathPad

## Requisitos
- Windows 10/11
- [SDK de .NET 10](https://dotnet.microsoft.com/download/dotnet/10.0)
- WebView2 Runtime (incluido en Windows 11)
- Opcional (herramientas): Node.js, Python 3

## Estructura
```
app/           Programa (C# WinForms + WebView2) y la interfaz web en app/wwwroot (HTML/CSS/JS, módulos ES)
calcpad-src/   Motor: Calcpad.Core y Calcpad.OpenXml de CalcpadCE, con cambios propios
tools/         Scripts: plantillas, icono, pruebas de compatibilidad con Mathcad
docs/          Documentación
```
Detalle técnico y «trampas» conocidas: [CLAUDE.md](../CLAUDE.md).

## Compilar
```powershell
dotnet build app/MathPad.csproj -c Debug
```

## Publicar una versión
```powershell
dotnet publish app/MathPad.csproj -c Release -r win-x64 --self-contained false -p:DebugType=none -o dist
```
El resultado queda en `dist/`; comprima esa carpeta para distribuirla.

## Probar
- Ventana real: `MathPad.exe --selftest salida.txt [--pdf prueba.pdf]`
- Servidor de desarrollo para el navegador: `MathPad.exe --serve [puerto]` (por defecto 8095).
- Batería contra Mathcad Prime (requiere Mathcad instalado): `powershell -NoProfile -File tools\engine_tests\run.ps1`
- Plantillas: `node tools/build_templates.mjs`

> `dev.sh` es el script del autor y usa un SDK local en `_deps/` (no incluido en el repositorio);
> con el SDK de .NET 10 instalado basta con los comandos de arriba.

