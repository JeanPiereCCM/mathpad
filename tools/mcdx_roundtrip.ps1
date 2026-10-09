# Abre cada .mcdx en Mathcad Prime 11 (COM), recalcula y guarda una copia "<nombre>.mc.mcdx"
# para leer lo que calculó Mathcad (mathcad/result.xml). Nunca guarda sobre el archivo original.
#   powershell -File tools\mcdx_roundtrip.ps1 -Files C:\ruta\prueba.mcdx [-Wait 5000] [-Quit]
# Trampas:
#  - Open() exige la ruta larga (con "C:\Users\JEANPI~1\..." devuelve null): se resuelve con Get-Item.
#  - Synchronize() vuelve antes de terminar de calcular: sin -Wait, result.xml sale "Pending" y vacío.
#    Hojas grandes (600 regiones) necesitan ~25 s.
#  - Si Open() devuelve null, Mathcad no entendió el paquete. Si una región tiene XML que no entiende,
#    la abre igual pero la cambia por una imagen con <annotation>CorruptedRegion</annotation>.
#  - Un gráfico sin width/height en su <region> deja a Mathcad colgado (llamar con timeout y cerrar
#    MathcadPrime.exe si no responde).
param([string[]]$Files, [switch]$Quit, [int]$Wait = 3000)
$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject MathcadPrime.Application
try { $app.Visible = $false } catch {}
foreach ($f0 in $Files) {
  $f = (Get-Item $f0).FullName
  $out = [IO.Path]::ChangeExtension($f, ".mc.mcdx")
  if (Test-Path $out) { Remove-Item $out -Force }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  try {
    $ws = $app.Open($f)
    if ($null -eq $ws) { "ERROR $f : Mathcad no pudo abrir el archivo"; continue }
    $ws.Synchronize()
    if ($Wait) { Start-Sleep -Milliseconds $Wait; $ws.Synchronize() }
    $ws.SaveAs($out)
    $ws.Close(2)   # 2 = descartar cambios
    "OK $f -> $out ($([math]::Round($sw.Elapsed.TotalSeconds,1)) s)"
  } catch {
    "ERROR $f : $($_.Exception.Message)"
  }
}
if ($Quit) { try { $app.Quit(2) } catch { "quit: $($_.Exception.Message)" } }
