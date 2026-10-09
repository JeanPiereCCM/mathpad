#!/bin/sh
# Recompila y relanza el servidor de desarrollo (http://localhost:8095).
cd "$(dirname "$0")/app" || exit 1
taskkill //IM MathPad.exe //F >/dev/null 2>&1
"../_deps/dotnet/dotnet.exe" build -c Debug -nologo -v q 2>&1 | grep -E " error |correcta" | head -20
(./bin/Debug/net10.0-windows/MathPad.exe --serve 8095 --root "$(pwd -W)/wwwroot" >/dev/null 2>&1 &)
sleep 1
