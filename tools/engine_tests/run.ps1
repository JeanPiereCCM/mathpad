# Batería de pruebas del motor contra Mathcad Prime 11 (COM). Una sola orden:
#   powershell -NoProfile -File tools\engine_tests\run.ps1 [-Only 07] [-SkipMathcad] [-Port 8095]
# Pasos: 1) node build.mjs (sheets/*.txt -> wwwroot/_engine_tests.json)  2) navegador sin ventana (Edge)
# abre la página de desarrollo (MathPad.exe --serve PORT debe estar corriendo) y corre browser.js: calcula,
# exporta .mcdx y deja .json en %LOCALAPPDATA%\Temp\mathpad_engine_tests  3) Mathcad abre cada .mcdx,
# calcula y guarda .mc.mcdx (mcdx_roundtrip.ps1)  4) compare.py escribe tools\engine_tests\INFORME.md
param([string]$Only = '', [switch]$SkipMathcad, [int]$Port = 8095, [int]$Wait = 6000)
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Resolve-Path (Join-Path $here '..\..')
$www = Join-Path $root 'app\wwwroot'
$out = Join-Path $env:LOCALAPPDATA 'Temp\mathpad_engine_tests'
New-Item -ItemType Directory -Force $out | Out-Null

# 1. hojas
& node (Join-Path $here 'build.mjs') $Only
if ($LASTEXITCODE) { throw 'build.mjs falló' }
Copy-Item (Join-Path $here 'browser.js') (Join-Path $www '_engine_tests.js') -Force

# 2. navegador sin ventana: una copia de index.html que lanza la batería cuando la hoja está lista
try { Invoke-WebRequest "http://localhost:$Port/index.html" -UseBasicParsing -TimeoutSec 3 | Out-Null }
catch { throw "No responde http://localhost:$Port — arranque MathPad.exe --serve $Port --root app\wwwroot (vista previa 'mathpad')" }
$html = [IO.File]::ReadAllText((Join-Path $www 'index.html'))
$boot = @"
<script type="module">
const wait = () => new Promise(r => { const t = setInterval(() => { if (window.sheet && window.sheet.bridge) { clearInterval(t); r(); } }, 100); });
await wait();
await new Promise(r => setTimeout(r, 500));
const m = await import('/_engine_tests.js?v=' + Date.now());
await m.runAll($(if ($Only) { "'$Only'" } else { 'undefined' }));
</script>
"@
[IO.File]::WriteAllText((Join-Path $www '_engine_tests.html'), $html.Replace('</body>', $boot + '</body>'), (New-Object Text.UTF8Encoding $false))
Remove-Item (Join-Path $out '_done.json') -ErrorAction SilentlyContinue
Get-ChildItem $out -Filter '*.mcdx' | Where-Object { -not $Only -or $_.Name -like "*$Only*" } | Remove-Item -Force
$edge = @("$env:ProgramFiles (x86)\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw 'No se encontró msedge.exe' }
$profile = Join-Path $env:TEMP 'mathpad_engine_tests_edge'
$p = Start-Process -FilePath $edge -ArgumentList @('--headless=new', '--disable-gpu', '--no-first-run', "--user-data-dir=$profile", "http://localhost:$Port/_engine_tests.html?v=$(Get-Date -Format HHmmss)") -PassThru
$sw = [Diagnostics.Stopwatch]::StartNew()
while (-not (Test-Path (Join-Path $out '_done.json')) -and $sw.Elapsed.TotalSeconds -lt 300) { Start-Sleep -Milliseconds 500 }
try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch {}
Get-Process msedge -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*$profile*" } | Stop-Process -Force -ErrorAction SilentlyContinue
if (-not (Test-Path (Join-Path $out '_done.json'))) { throw 'El navegador no terminó la batería (sin _done.json)' }
Write-Host "MathPad: $(Get-Content (Join-Path $out '_done.json') -Raw)"

# 3. Mathcad
if (-not $SkipMathcad) {
  $files = Get-ChildItem (Join-Path $out '*.mcdx') | Where-Object { $_.Name -notlike '*.mc.mcdx' -and (-not $Only -or $_.Name -like "*$Only*") } | ForEach-Object { $_.FullName }
  & (Join-Path $root 'tools\mcdx_roundtrip.ps1') -Files $files -Wait $Wait -Quit
}

# 4. comparación e informe
& python -I -X utf8 (Join-Path $here 'compare.py') $out --md (Join-Path $here 'INFORME.md')
