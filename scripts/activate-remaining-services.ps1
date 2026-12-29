$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Config = Join-Path $Root "wrangler.jsonc"
$Migration = Join-Path $Root "migrations\002_b2_file_objects.sql"
$BackupRoot = Join-Path $HOME ("ECHO-D1-Backups\12.7-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
$Databases = @("echo-public-memory","echo-shard-01","echo-shard-02","echo-shard-03","echo-shard-04","echo-shard-05","echo-shard-06","echo-shard-07","echo-shard-08","echo-shard-09")
$WorkerUrl = "https://echo-api.khaled-alsawey-77.workers.dev"

function Run-Wrangler {
  param([string[]]$ArgsList)
  & npx --yes wrangler @ArgsList
  if ($LASTEXITCODE -ne 0) { throw "Wrangler command failed." }
}

function Put-Secret {
  param([string]$Name, [string]$WorkerName = "")
  $targetName = if ($WorkerName) { $WorkerName } else { "echo-api" }
  if ((Read-Host "Configure or replace $Name on $targetName? Type Y to continue") -cne "Y") { return }
  $secure = Read-Host "Enter $Name (hidden)" -AsSecureString
  if ($secure.Length -lt 1) { throw "Secret cannot be empty." }
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    $value = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    if ($Name -eq "EVOLUTION_DB_ADMIN_SECRET" -and [Text.Encoding]::UTF8.GetByteCount($value) -lt 32) {
      throw "EVOLUTION_DB_ADMIN_SECRET must contain at least 32 UTF-8 bytes."
    }
    if ($WorkerName) {
      $value | & npx --yes wrangler secret put $Name --name $WorkerName
    } else {
      $value | & npx --yes wrangler secret put $Name --config $Config
    }
    if ($LASTEXITCODE -ne 0) { throw "Failed to save $Name." }
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $value = $null
    $secure.Dispose()
  }
}

try {
  if (!(Test-Path $Config) -or !(Test-Path $Migration)) { throw "Run from the ECHO repository root." }
  Push-Location $Root
  Run-Wrangler @("whoami")
  New-Item -ItemType Directory -Path $BackupRoot -Force | Out-Null

  Write-Host "Backing up all 10 D1 databases..." -ForegroundColor Yellow
  foreach ($db in $Databases) {
    $out = Join-Path $BackupRoot ($db + ".sql")
    Run-Wrangler @("d1","export",$db,"--remote","--output",$out,"--config",$Config)
    if (!(Test-Path $out) -or (Get-Item $out).Length -lt 1) { throw "Backup failed for $db." }
  }
  Write-Host "Backups verified: $BackupRoot" -ForegroundColor Green

  if ((Read-Host "Type APPLY to create only file_objects and indexes in all 10 databases") -ceq "APPLY") {
    foreach ($db in $Databases) {
      Run-Wrangler @("d1","execute",$db,"--remote","--file",$Migration,"--config",$Config)
      $check = & npx --yes wrangler d1 execute $db --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND name='file_objects' LIMIT 1;" --config $Config 2>&1
      if ($LASTEXITCODE -ne 0 -or (($check | Out-String) -notmatch "file_objects")) { throw "Migration verification failed on $db." }
      Write-Host "$db verified." -ForegroundColor Green
    }
  } else {
    Write-Host "Skipped B2 metadata migration." -ForegroundColor DarkYellow
  }

  Write-Host "Optional service credentials..." -ForegroundColor Yellow
  Put-Secret "ELEVENLABS_API_KEY"
  Put-Secret "ELEVENLABS_VOICE_ID"
  Put-Secret "BROWSER_RUN_API_TOKEN"
  Put-Secret "GITHUB_TOKEN" "echo-evolution"
  Put-Secret "EVOLUTION_DB_ADMIN_SECRET" "echo-evolution"

  if ((Read-Host "Type ROTATE to generate one new private HMAC key and synchronize it to both Workers") -ceq "ROTATE") {
    $bytes = New-Object byte[] 48
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try {
      $rng.GetBytes($bytes)
      $shared = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
    } finally {
      $rng.Dispose()
      [Array]::Clear($bytes, 0, $bytes.Length)
    }
    try {
      $shared | & npx --yes wrangler secret put EVOLUTION_INGEST_SECRET --name echo-evolution
      if ($LASTEXITCODE -ne 0) { throw "Could not synchronize the Evolution ingestion secret." }
      $shared | & npx --yes wrangler secret put EVOLUTION_INGEST_SECRET --config $Config
      if ($LASTEXITCODE -ne 0) { throw "Could not synchronize the ECHO API ingestion secret." }
    } finally {
      $shared = $null
    }
    Write-Host "A new shared HMAC secret was synchronized to both Workers. The value was not displayed." -ForegroundColor Green
  }

  Write-Host "Before browser uploads, configure private B2 bucket CORS:" -ForegroundColor Yellow
  Write-Host "Origin https://echoaiii.github.io; operations PUT, HEAD, GET; header Content-Type; expose ETag and Content-Length."
  Write-Host "Do not make the bucket public."

  if ((Read-Host "Type DEPLOY to publish Worker 12.7") -cne "DEPLOY") { Write-Host "Deployment skipped."; exit 0 }
  Run-Wrangler @("deploy","--config",$Config)
  Start-Sleep -Seconds 5
  $health = Invoke-RestMethod -Uri "$WorkerUrl/health" -TimeoutSec 30
  $health | ConvertTo-Json -Depth 16
  Write-Host "D1 backups are at $BackupRoot" -ForegroundColor Green
} catch {
  Write-Host "Stopped: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host "Any completed backups remain at $BackupRoot" -ForegroundColor Yellow
} finally {
  Pop-Location -ErrorAction SilentlyContinue
}
