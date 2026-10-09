#!/bin/sh
# Cierra el servidor de desarrollo y recompila. Luego se abre con la vista previa "mathpad" (puerto 8095).
cd "$(dirname "$0")/app" || exit 1
taskkill //IM MathPad.exe //F >/dev/null 2>&1
"../_deps/dotnet/dotnet.exe" build -c Debug -nologo -v q 2>&1 | grep -E " error |correcta" | head -20
