$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$name = 'Tune-It-Up-v0.1.0-win64'
$stage = Join-Path $root "release/$name"
$zip = Join-Path $root "release/$name.zip"

if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory -Force -Path (Join-Path $stage 'docs') | Out-Null
Copy-Item 'src-tauri/target/release/tune-it-up.exe' $stage
Copy-Item 'README.md' $stage
Copy-Item 'LICENSES.md' $stage
Copy-Item 'release/RELEASE_NOTES.md' $stage
Copy-Item 'docs/screenshot.png' (Join-Path $stage 'docs')
if (Test-Path $zip) { Remove-Item -Force $zip }
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -CompressionLevel Optimal
Remove-Item -Recurse -Force $stage
Write-Output "zip: $zip"
