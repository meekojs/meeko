param(
  [string]$OutputPath,
  # Chrome Web Store exige manifest.json en la raíz del ZIP. Sin este switch los archivos
  # quedan dentro de `meeko-devtools/`, la forma cómoda para descomprimir y cargar a mano.
  [switch]$RootLayout
)

$ErrorActionPreference = 'Stop'
$extensionRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$manifest = Get-Content -LiteralPath (Join-Path $extensionRoot 'manifest.json') -Raw | ConvertFrom-Json

if (-not $OutputPath) {
  $suffix = if ($RootLayout) { '-store' } else { '' }
  $OutputPath = Join-Path $extensionRoot "artifacts/meeko-devtools-$($manifest.version)$suffix.zip"
}
$resolvedOutput = [System.IO.Path]::GetFullPath($OutputPath)
if (Test-Path -LiteralPath $resolvedOutput) {
  throw "El archivo ya existe: $resolvedOutput. Elige otra ruta o elimínalo explícitamente antes de volver a empaquetar."
}

# Lista cerrada: el ZIP distribuible no incluye pruebas ni herramientas de desarrollo.
$files = @(
  'manifest.json',
  'devtools.html',
  'devtools.js',
  'panel.html',
  'panel.js',
  'panel.css',
  'color.html',
  'color.js',
  'color-panel.js',
  'color.css',
  'protocol.js',
  'icons/icon-16.png',
  'icons/icon-32.png',
  'icons/icon-48.png',
  'icons/icon-128.png'
)
# El ZIP para cargar a mano lleva las instrucciones; el de la tienda sólo lo que Chrome ejecuta.
if (-not $RootLayout) { $files += 'README.md' }
foreach ($file in $files) {
  if (-not (Test-Path -LiteralPath (Join-Path $extensionRoot $file) -PathType Leaf)) {
    throw "Falta un archivo de la extensión: $file"
  }
}

$entryPrefix = if ($RootLayout) { '' } else { 'meeko-devtools/' }
$outputDirectory = Split-Path -Parent $resolvedOutput
New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
$archive = [System.IO.Compression.ZipFile]::Open($resolvedOutput, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in $files) {
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
      $archive,
      (Join-Path $extensionRoot $file),
      "$entryPrefix$file",
      [System.IO.Compression.CompressionLevel]::Optimal
    ) | Out-Null
  }
} finally {
  $archive.Dispose()
}

$hash = Get-FileHash -Algorithm SHA256 -LiteralPath $resolvedOutput
Write-Output "Archivo: $resolvedOutput"
Write-Output "SHA256: $($hash.Hash)"
