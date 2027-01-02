$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$SubpathUrl = 'https://zhiqunl.github.io/ting-display/batch/v1.7.0/'
$QrSource = Join-Path $RepoRoot 'batch-install-qr.svg'

function Invoke-Git {
    param([string[]]$Arguments)
    & git -C $RepoRoot @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "git $($Arguments -join ' ') failed with exit code $LASTEXITCODE"
    }
}

$currentBranch = (& git -C $RepoRoot branch --show-current).Trim()
if ($LASTEXITCODE -ne 0 -or $currentBranch -ne 'gh-pages') {
    throw 'Run this script from the gh-pages worktree.'
}

$dirty = & git -C $RepoRoot status --porcelain
if ($LASTEXITCODE -ne 0) {
    throw 'Could not inspect gh-pages worktree status.'
}
if ($dirty) {
    throw 'Commit or discard gh-pages worktree changes before syncing.'
}
if (-not (Test-Path -LiteralPath $QrSource)) {
    throw 'The deployment QR asset is missing.'
}

Invoke-Git @('fetch', 'origin', 'main', 'batch/v1.7.0')

$stageRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('ting-display-pages-' + [guid]::NewGuid().ToString('N'))
$mainZip = Join-Path $stageRoot 'main.zip'
$batchZip = Join-Path $stageRoot 'batch.zip'
$mainStage = Join-Path $stageRoot 'main'
$batchStage = Join-Path $stageRoot 'batch'
New-Item -ItemType Directory -Path $mainStage, $batchStage -Force | Out-Null

try {
    Invoke-Git @('archive', '--format=zip', "--output=$mainZip", 'origin/main')
    Invoke-Git @('archive', '--format=zip', "--output=$batchZip", 'origin/batch/v1.7.0')
    Expand-Archive -LiteralPath $mainZip -DestinationPath $mainStage -Force
    Expand-Archive -LiteralPath $batchZip -DestinationPath $batchStage -Force

    $preserve = @('.git', 'sync-gh-pages.ps1', 'sync-gh-pages.bat', 'batch-install-qr.svg')
    Get-ChildItem -LiteralPath $RepoRoot -Force |
        Where-Object { $_.Name -notin $preserve } |
        Remove-Item -Recurse -Force

    Get-ChildItem -LiteralPath $mainStage -Force |
        Copy-Item -Destination $RepoRoot -Recurse -Force

    $subpathRoot = Join-Path $RepoRoot 'batch\v1.7.0'
    New-Item -ItemType Directory -Path $subpathRoot -Force | Out-Null
    Get-ChildItem -LiteralPath $batchStage -Force |
        Copy-Item -Destination $subpathRoot -Recurse -Force

    $indexPath = Join-Path $subpathRoot 'index.html'
    $index = [System.IO.File]::ReadAllText($indexPath, [System.Text.Encoding]::UTF8)
    $rootUrl = 'https://zhiqunl.github.io/ting-display/'
    if (-not $index.Contains($rootUrl)) {
        throw 'The batch index no longer contains its expected install URL.'
    }
    $index = $index.Replace($rootUrl, $SubpathUrl)
    [System.IO.File]::WriteAllText($indexPath, $index, [System.Text.UTF8Encoding]::new($false))

    Copy-Item -LiteralPath $QrSource -Destination (Join-Path $subpathRoot 'install-qr.svg') -Force
    [System.IO.File]::WriteAllText((Join-Path $RepoRoot '.nojekyll'), '', [System.Text.UTF8Encoding]::new($false))

    $updatedIndex = [System.IO.File]::ReadAllText($indexPath, [System.Text.Encoding]::UTF8)
    if (-not $updatedIndex.Contains($SubpathUrl)) {
        throw 'The batch install URL was not updated.'
    }

    $changes = & git -C $RepoRoot status --porcelain
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not inspect synced content.'
    }
    if ($changes) {
        Invoke-Git @('add', '--all')
        Invoke-Git @('commit', '-m', 'Sync main and v1.7.0 GitHub Pages content')
        Write-Output 'Synced and committed main at the site root and batch/v1.7.0.'
    } else {
        Write-Output 'GitHub Pages content already matches both source branches.'
    }

    Write-Output "Subpath URL: $SubpathUrl"
    Write-Output 'Nothing was pushed; the human controls push and Pages settings.'
}
finally {
    if (Test-Path -LiteralPath $stageRoot) {
        Remove-Item -LiteralPath $stageRoot -Recurse -Force
    }
}
