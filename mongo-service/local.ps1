param([switch]$ConnectGmail)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$node = Join-Path $repo '.sites-runtime/tooling/node_modules/node/bin/node.exe'
if (!(Test-Path -LiteralPath $node)) { $node = (Get-Command node).Source }
if ($ConnectGmail) {
    Write-Host 'Open the link printed below in a browser on this PC. Keep this terminal open until Google confirms authorization.'
    & $node (Join-Path $repo 'scripts/connect-gmail.mjs')
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
$hadUri = [bool]$env:MONGODB_URI
if (!$hadUri -and !(Test-Path -LiteralPath (Join-Path $PSScriptRoot '.env') -PathType Leaf)) {
    $secureUri = Read-Host 'Paste your Atlas connection string (hidden)' -AsSecureString
    $env:MONGODB_URI = [System.Net.NetworkCredential]::new('', $secureUri).Password
}
try {
    & $node (Join-Path $PSScriptRoot 'local.mjs')
    exit $LASTEXITCODE
} finally {
    if (!$hadUri) { Remove-Item Env:MONGODB_URI -ErrorAction SilentlyContinue }
}
