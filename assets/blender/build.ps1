# Rebuilds every GLB from its Blender script. Headless, reproducible, no hand-made binaries.
# Usage: pwsh -File assets/blender/build.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
# Newest Blender wins: the portable LTS builds under C:\Tools\blender (5.2.2 installed 2026-10-07),
# then the MSI installs under Program Files.
$candidates = @(Get-ChildItem "C:\Tools\blender\blender-*\blender.exe" -ErrorAction SilentlyContinue) + @(Get-ChildItem "C:\Program Files\Blender Foundation\Blender *\blender.exe" -ErrorAction SilentlyContinue)
$blender = $candidates | Sort-Object { [version](((Split-Path $_.DirectoryName -Leaf) -replace "[^0-9.]", "").Trim(".")) } -Descending | Select-Object -First 1
if (-not $blender) { throw "Blender not found under C:\Tools\blender or C:\Program Files\Blender Foundation" }
Write-Host "blender: $($blender.FullName)"
$out = Join-Path $root "packages\client\public\models"
New-Item -ItemType Directory -Force -Path $out | Out-Null
foreach ($name in @("tenant", "pod", "crate")) {
  & $blender.FullName -b --python-exit-code 1 -P (Join-Path $PSScriptRoot "$name.py") -- (Join-Path $out "$name.glb") 2>&1 | Select-String -Pattern "wrote|Error|Traceback" | ForEach-Object { $_.Line }
  if ($LASTEXITCODE -ne 0) { throw "$name.py failed ($LASTEXITCODE)" }
}
# LOD levels (see .claude/skills/lod/SKILL.md): lod1 keeps half the triangles, lod2 a fifth.
foreach ($name in @("tenant", "pod", "crate")) {
  & $blender.FullName -b --python-exit-code 1 -P (Join-Path $PSScriptRoot "lod.py") -- (Join-Path $out "$name.glb") 0.5 0.2 2>&1 | Select-String -Pattern "wrote|Error|Traceback" | ForEach-Object { $_.Line }
  if ($LASTEXITCODE -ne 0) { throw "lod.py failed for $name ($LASTEXITCODE)" }
}
