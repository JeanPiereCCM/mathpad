# Genera el instalador: installer\out\MathPad-<version>-setup.exe
# Requisitos: SDK de .NET 10 e Inno Setup 6 (winget install JRSoftware.InnoSetup)
param([string]$Dotnet = "dotnet", [string]$Version = "0.1.0")
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$pub  = Join-Path $root "dist-installer"
if (Test-Path $pub) { Remove-Item $pub -Recurse -Force }

# Autocontenido: el instalador no necesita .NET instalado en el equipo.
& $Dotnet publish (Join-Path $root "app\MathPad.csproj") -c Release -r win-x64 --self-contained true -p:DebugType=none -o $pub -nologo -v q
if ($LASTEXITCODE) { throw "falló dotnet publish" }

# Archivos de prueba internos que no deben viajar.
Get-ChildItem (Join-Path $pub "wwwroot") -Filter "_*" -File | Remove-Item -Force

$iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw "Inno Setup 6 no está instalado" }
& $iscc "/DAppVersion=$Version" (Join-Path $PSScriptRoot "MathPad.iss")
