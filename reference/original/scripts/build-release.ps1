param(
  [string]$ReleaseName = (Get-Date -Format 'yyyyMMdd-HHmmss')
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$releaseRoot = Join-Path $projectRoot "release\$ReleaseName"

if (Test-Path -LiteralPath $releaseRoot) {
  throw "Release directory already exists: $releaseRoot"
}
New-Item -ItemType Directory -Path $releaseRoot -Force | Out-Null

Push-Location (Join-Path $projectRoot 'web')
try {
  npm.cmd run lint
  npm.cmd run type-check
  npm.cmd run build
}
finally {
  Pop-Location
}

Push-Location (Join-Path $projectRoot 'server')
try {
  go test ./...
  $env:GOOS = 'linux'
  $env:GOARCH = 'amd64'
  $env:CGO_ENABLED = '0'
  go build -trimpath -ldflags '-s -w' -o (Join-Path $releaseRoot 'tools-router') .
}
finally {
  Remove-Item Env:GOOS -ErrorAction SilentlyContinue
  Remove-Item Env:GOARCH -ErrorAction SilentlyContinue
  Remove-Item Env:CGO_ENABLED -ErrorAction SilentlyContinue
  Pop-Location
}

$webReleaseRoot = Join-Path $releaseRoot 'web'
New-Item -ItemType Directory -Path $webReleaseRoot -Force | Out-Null
Copy-Item -Recurse -Force (Join-Path $projectRoot 'web\dist\*') $webReleaseRoot
Copy-Item -Force (Join-Path $projectRoot 'deploy\config.production.yaml') (Join-Path $releaseRoot 'config.yaml')
Copy-Item -Force (Join-Path $projectRoot 'deploy\nginx.locations.conf') (Join-Path $releaseRoot 'nginx.locations.conf')
Copy-Item -Force (Join-Path $projectRoot 'server\data\routes.json') (Join-Path $releaseRoot 'routes.initial.json')

$linuxActivation = @'
# Linux activation gate

The Windows-created archive may not preserve the executable bit. Before switching
`/srv/tools-router/current`, run these checks inside the extracted release:

```bash
sha256sum -c SHA256SUMS
chmod 0755 tools-router
test -x tools-router
nginx -t
```

Keep `/srv/tools-router/shared/routes.json` outside the release and do not overwrite it.
'@
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $releaseRoot 'LINUX_ACTIVATION.md'), $linuxActivation, $utf8NoBom)

$checksums = Get-ChildItem -Path $releaseRoot -Recurse -File | ForEach-Object {
  $hash = Get-FileHash -Algorithm SHA256 -LiteralPath $_.FullName
  "$($hash.Hash.ToLowerInvariant())  $($_.FullName.Substring($releaseRoot.Length + 1).Replace('\','/'))"
}
[System.IO.File]::WriteAllText((Join-Path $releaseRoot 'SHA256SUMS'), (($checksums -join "`n") + "`n"), $utf8NoBom)

$archive = "$releaseRoot.tar.gz"
tar.exe -czf $archive -C (Split-Path -Parent $releaseRoot) (Split-Path -Leaf $releaseRoot)
Write-Output $archive
