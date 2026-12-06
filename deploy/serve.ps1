# Runs the game server and the built client on 127.0.0.1 for the tunnel to pick up.
# Usage: pwsh -File deploy/serve.ps1            (foreground; Ctrl+C stops both)
#        pwsh -File deploy/serve.ps1 -Build     (rebuild shared + client first)
param([switch]$Build)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if ($Build -or -not (Test-Path (Join-Path $root "packages/server/dist/index.js"))) {
  npx tsc -b packages/shared packages/server
  npm run build -w packages/client
}

# Production: compiled JS under plain node (never tsx), NODE_ENV=production so Colyseus behaves.
$env:NODE_ENV = "production"
# --conditions=production resolves @shearline/shared to its compiled dist instead of the TS source.
$server = Start-Process -FilePath "node" -ArgumentList "--conditions=production", "packages/server/dist/index.js" -NoNewWindow -PassThru -WorkingDirectory $root
$client = Start-Process -FilePath "npx" -ArgumentList "vite", "preview", "--host", "127.0.0.1", "--port", "4173", "--strictPort" -NoNewWindow -PassThru -WorkingDirectory (Join-Path $root "packages/client")

Write-Host "server pid $($server.Id) on 127.0.0.1:2567 · client pid $($client.Id) on 127.0.0.1:4173"
try {
  Wait-Process -Id $server.Id, $client.Id
} finally {
  foreach ($p in @($server, $client)) { if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force } }
}
