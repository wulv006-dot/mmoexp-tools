[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('codex', 'claude', 'antigravity')][string]$Client,
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9-]{0,63}$')][string]$Task,
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9-]{0,31}$')][string]$Owner,
    [switch]$NoLaunch
)
$ErrorActionPreference = 'Stop'

function Invoke-TaskGit {
    param([string]$RepoPath, [string[]]$GitArgs)
    $result = & git -C $RepoPath @GitArgs
    if ($LASTEXITCODE -ne 0) { throw "git failed ($LASTEXITCODE): $($GitArgs -join ' ')" }
    return $result
}

$sourceRoot = Split-Path $PSScriptRoot -Parent
$origin = Invoke-TaskGit $sourceRoot @('remote', 'get-url', 'origin')
if ($origin -notin @('https://github.com/wulv006-dot/mmoexp-tools.git', 'https://github.com/wulv006-dot/mmoexp-tools', 'git@github.com:wulv006-dot/mmoexp-tools.git')) {
    throw 'This launcher belongs to wulv006-dot/mmoexp-tools. Check the current folder and origin.'
}
$commonDir = Invoke-TaskGit $sourceRoot @('rev-parse', '--path-format=absolute', '--git-common-dir')
$cloneRoot = Split-Path $commonDir -Parent
$branch = "task/$Owner/$Task"
$worktreeRoot = Join-Path (Split-Path $cloneRoot -Parent) ((Split-Path $cloneRoot -Leaf) + '-worktrees')
$taskRoot = [IO.Path]::GetFullPath((Join-Path (Join-Path $worktreeRoot $Owner) $Task))
$treeList = Invoke-TaskGit $sourceRoot @('worktree', 'list', '--porcelain')

if (Test-Path -LiteralPath $taskRoot) {
    $existingTop = Invoke-TaskGit $taskRoot @('rev-parse', '--show-toplevel')
    $existingBranch = Invoke-TaskGit $taskRoot @('branch', '--show-current')
    $existingCommon = Invoke-TaskGit $taskRoot @('rev-parse', '--path-format=absolute', '--git-common-dir')
    if ([IO.Path]::GetFullPath($existingTop) -ne $taskRoot -or $existingBranch -ne $branch -or $existingCommon -ne $commonDir) {
        throw 'The task path already contains a different checkout. Nothing was changed.'
    }
    Write-Host 'Resuming the existing task; preserving all edits.'
} else {
    if ($treeList -contains "branch refs/heads/$branch") {
        throw "Branch $branch is already checked out elsewhere. Resume that worktree."
    }
    Invoke-TaskGit $sourceRoot @('fetch', 'origin') | Out-Host
    & git -C $sourceRoot show-ref --verify --quiet "refs/heads/$branch"
    $branchExists = $LASTEXITCODE -eq 0
    if ($LASTEXITCODE -notin @(0, 1)) { throw 'Could not check the existing branch.' }
    New-Item -ItemType Directory -Path (Split-Path $taskRoot -Parent) -Force | Out-Null
    if ($branchExists) {
        Invoke-TaskGit $sourceRoot @('worktree', 'add', $taskRoot, $branch) | Out-Host
    } else {
        Invoke-TaskGit $sourceRoot @('worktree', 'add', '-b', $branch, $taskRoot, 'origin/main') | Out-Host
    }
}

Push-Location $taskRoot
try {
    & python tools/collaboration.py bootstrap
    if ($LASTEXITCODE -ne 0) { throw 'Bootstrap failed; resolve the reported setup issue before launching.' }
    & python tools/collaboration.py doctor
    if ($LASTEXITCODE -ne 0) { throw 'Doctor failed; inspect its output before starting.' }
    Write-Host "Task path: $taskRoot"
    Write-Host "Branch: $branch"
    if ($NoLaunch) { return }

    $commandName = switch ($Client) { 'codex' { 'codex' }; 'claude' { 'claude' }; 'antigravity' { 'agy' } }
    $command = Get-Command $commandName -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $command) {
        $candidates = switch ($Client) {
            'codex' { Join-Path $env:APPDATA 'npm/codex.cmd' }
            'claude' { Join-Path $env:USERPROFILE '.local/bin/claude.exe' }
            'antigravity' { Join-Path $env:LOCALAPPDATA 'agy/bin/agy.exe' }
        }
        $executable = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    } else { $executable = $command.Source }
    if (-not $executable) {
        throw "$commandName is not installed or on PATH. Open $taskRoot in your installed client instead."
    }
    # Inherit each client's login, model and normal permission settings.
    & $executable
    if ($LASTEXITCODE -ne 0) { throw "$commandName exited with code $LASTEXITCODE. Task files have been preserved." }
} finally {
    Pop-Location
}
