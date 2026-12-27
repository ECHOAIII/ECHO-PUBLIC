# Apply the additive B2 file metadata migration to all ten ECHO D1 databases.
# Run from any directory; this script never touches account/memory/conversation tables.
$ErrorActionPreference = "Stop"

$Databases = @(
    "echo-public-memory",
    "echo-shard-01",
    "echo-shard-02",
    "echo-shard-03",
    "echo-shard-04",
    "echo-shard-05",
    "echo-shard-06",
    "echo-shard-07",
    "echo-shard-08",
    "echo-shard-09"
)

$RepoRoot = Split-Path -Parent $PSScriptRoot
$Migration = Join-Path $RepoRoot "migrations\002_b2_file_objects.sql"

if (-not (Test-Path -LiteralPath $Migration)) {
    throw "Migration file not found: $Migration"
}

Write-Host "This will create only file_objects and its indexes in these 10 remote D1 databases:" -ForegroundColor Yellow
$Databases | ForEach-Object { Write-Host " - $_" }

$Confirm = Read-Host "Type APPLY to continue"
if ($Confirm -cne "APPLY") {
    Write-Host "Cancelled. No database was changed."
    exit 0
}

& npx wrangler whoami
if ($LASTEXITCODE -ne 0) {
    throw "Wrangler authentication check failed."
}

foreach ($Database in $Databases) {
    Write-Host "`nChecking $Database ..." -ForegroundColor Cyan
    $Before = & npx wrangler d1 execute $Database --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND name='file_objects';" 2>&1
    if ($LASTEXITCODE -ne 0) {
        $Before | ForEach-Object { Write-Host $_ }
        throw "Could not inspect $Database. Stopped without proceeding to the next database."
    }

    $AlreadyExists = (($Before | Out-String) -match "file_objects")
    if ($AlreadyExists) {
        Write-Host "file_objects already exists; applying idempotent migration to ensure indexes." -ForegroundColor DarkYellow
    }

    & npx wrangler d1 execute $Database --remote --file $Migration
    if ($LASTEXITCODE -ne 0) {
        throw "Migration failed on $Database. Stopped; inspect this database before rerunning."
    }

    $After = & npx wrangler d1 execute $Database --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND name='file_objects';" 2>&1
    if ($LASTEXITCODE -ne 0 -or (($After | Out-String) -notmatch "file_objects")) {
        $After | ForEach-Object { Write-Host $_ }
        throw "Post-migration verification failed on $Database."
    }

    Write-Host "Verified $Database" -ForegroundColor Green
}

Write-Host "`nAll ten databases report file_objects. No other tables were targeted." -ForegroundColor Green
