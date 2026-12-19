[CmdletBinding()]
param(
    [ValidateRange(1, 65535)]
    [int]$Port = 4450,
    [switch]$SkipBuild,
    [switch]$CheckOnly,
    [ValidateRange(1, 2147483647)]
    [int]$AiTimeoutMs = 240000
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')).TrimEnd('\', '/')
$requiredRepositoryRoot = [System.IO.Path]::GetFullPath('D:\proj\ForLearn\learning_stack').TrimEnd('\', '/')
if (-not [string]::Equals($repositoryRoot, $requiredRepositoryRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw 'This launcher must be installed at D:\proj\ForLearn\learning_stack\scripts\start-learning-studio.ps1. Copied or historical worktree launchers are refused.'
}

$appDirectory = Join-Path $repositoryRoot 'apps\learning-studio'
$dataDirectory = Join-Path $repositoryRoot 'data'
$runtimeDirectory = Join-Path $repositoryRoot '.learning-studio\cfa-adaptive'
$environmentFile = Join-Path $appDirectory '.env'
$packageFile = Join-Path $appDirectory 'package.json'
$startEntry = Join-Path $appDirectory 'scripts\start-cfa-learning.ts'
$tsxEntry = Join-Path $appDirectory 'node_modules\tsx\dist\cli.mjs'
$viteEntry = Join-Path $appDirectory 'node_modules\vite\bin\vite.js'
$webDirectory = Join-Path $appDirectory 'dist\web'
$courseId = 'cfa--level-1'
$nodeExecutable = 'D:\Dev\runtimes\node\current\node.exe'
if (-not (Test-Path -LiteralPath $nodeExecutable -PathType Leaf)) {
    $nodeCommand = Get-Command node -CommandType Application -ErrorAction Stop
    $nodeExecutable = $nodeCommand.Source
}

# CheckOnly resolves paths, but does not read .env, change environment/cwd, build or start a process.
if ($CheckOnly) {
    [ordered]@{
        RepositoryRoot = $repositoryRoot
        AppDirectory = $appDirectory
        DataDirectory = $dataDirectory
        RuntimeDirectory = $runtimeDirectory
        EnvironmentFile = $environmentFile
        PackageFile = $packageFile
        StartEntry = $startEntry
        TsxEntry = $tsxEntry
        ViteEntry = $viteEntry
        WebDirectory = $webDirectory
        NodeExecutable = $nodeExecutable
        CourseId = $courseId
        Port = $Port
        SkipBuild = [bool]$SkipBuild
        AiTimeoutMs = $AiTimeoutMs
    } | ConvertTo-Json
    return
}

# The D source migration must be complete. Never substitute files from an attached C checkout.
foreach ($requiredFile in @($packageFile, $environmentFile, $startEntry, $tsxEntry, $viteEntry)) {
    if (-not (Test-Path -LiteralPath $requiredFile -PathType Leaf)) {
        throw "Required D workspace file is missing: $requiredFile. Complete the reviewed migration/install first."
    }
}
foreach ($requiredDirectory in @($appDirectory, $dataDirectory, $runtimeDirectory)) {
    if (-not (Test-Path -LiteralPath $requiredDirectory -PathType Container)) {
        throw "Existing D workspace directory is missing: $requiredDirectory"
    }
}

$previousAiTimeout = $env:LEARNING_STUDIO_AI_TIMEOUT_MS
Push-Location -LiteralPath $appDirectory
try {
    if (-not $SkipBuild) {
        & $nodeExecutable $viteEntry build
        $buildExit = $LASTEXITCODE
        if ($buildExit -ne 0) {
            throw "Web build failed (exit $buildExit); the service was not started."
        }
    }
    if (-not (Test-Path -LiteralPath (Join-Path $webDirectory 'index.html') -PathType Leaf)) {
        throw 'D web assets are missing; run this launcher without -SkipBuild.'
    }
    $env:LEARNING_STUDIO_AI_TIMEOUT_MS = [string]$AiTimeoutMs
    & $nodeExecutable $tsxEntry $startEntry $dataDirectory $runtimeDirectory $courseId $environmentFile ([string]$Port)
    $serviceExit = $LASTEXITCODE
    if ($serviceExit -ne 0) {
        throw "Learning Studio exited with code $serviceExit. No process was killed or replaced by this launcher."
    }
} finally {
    $env:LEARNING_STUDIO_AI_TIMEOUT_MS = $previousAiTimeout
    Pop-Location
}
