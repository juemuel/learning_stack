$ErrorActionPreference = 'Stop'
$baseline = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'before-runtime-hashes.json') -Raw | ConvertFrom-Json
$rootPath = [System.IO.Path]::GetFullPath($baseline.runtimeRoot)
$changes = @()
foreach ($entry in $baseline.files) {
  $filePath = Join-Path $rootPath $entry.path
  if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) { $changes += "missing: $($entry.path)"; continue }
  if ((Get-FileHash -LiteralPath $filePath -Algorithm SHA256).Hash -ne $entry.sha256) { $changes += "changed: $($entry.path)" }
}
$known = @{}
foreach ($entry in $baseline.files) { $known[$entry.path] = $true }
foreach ($file in Get-ChildItem -LiteralPath $rootPath -Recurse -File) {
  $relativePath = [System.IO.Path]::GetRelativePath($rootPath, $file.FullName)
  if (-not $known.ContainsKey($relativePath)) { $changes += "added: $relativePath" }
}
$result = [pscustomobject]@{ baselineFiles = $baseline.files.Count; differences = $changes; passed = ($changes.Count -eq 0) }
$result | ConvertTo-Json -Depth 5
if ($changes.Count -gt 0) { exit 1 }
