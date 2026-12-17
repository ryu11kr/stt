param([string] $Root = (Get-Location).Path)

$ErrorActionPreference = "Stop"

Write-Host "[1/3] Checking JS syntax with node --check..."
$jsFiles = @()
$jsFiles += Get-ChildItem -Path (Join-Path $Root "js") -Filter "*.js" -File
$jsFiles += Get-Item (Join-Path $Root "sw.js")
$jsFiles += Get-Item (Join-Path $Root "sw.config.js")

foreach ($file in $jsFiles) {
  & node --check $file.FullName
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Syntax check failed: $($file.FullName)"
    exit 1
  }
}

Write-Host "[2/3] Verifying sw.js APP_SHELL entries exist..."
$swContent = Get-Content (Join-Path $Root "sw.js") -Raw
$shellMatch = [regex]::Match($swContent, 'const\s+APP_SHELL\s*=\s*\[([\s\S]*?)\];')
if (-not $shellMatch.Success) {
  Write-Error "Could not locate APP_SHELL in sw.js"
  exit 1
}

$shellPaths = [regex]::Matches($shellMatch.Groups[1].Value, '"([^"]+)"') | ForEach-Object { $_.Groups[1].Value }
foreach ($rel in $shellPaths) {
  if ($rel -eq "./") { continue }
  $diskPath = Join-Path $Root ($rel.TrimStart("./") -replace "/", "\")
  if (-not (Test-Path $diskPath -PathType Leaf)) {
    Write-Error "Missing APP_SHELL file: $rel ($diskPath)"
    exit 1
  }
}

Write-Host "[3/3] Verifying index.html script tags are in APP_SHELL..."
$htmlContent = Get-Content (Join-Path $Root "index.html") -Raw
$scriptMatches = [regex]::Matches($htmlContent, '<script\s+src="(\./js/[^"]+)"')
foreach ($m in $scriptMatches) {
  $src = $m.Groups[1].Value
  if ($shellPaths -notcontains $src) {
    Write-Error "Script $src in index.html is missing from sw.js APP_SHELL"
    exit 1
  }
}

Write-Host "PWA verification passed."
exit 0
