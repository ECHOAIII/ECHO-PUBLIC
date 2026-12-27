param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("inspect", "query", "execute", "migrate", "agent")]
    [string]$Action,
    [string]$Target = "primary",
    [string]$Table,
    [string]$Sql,
    [string]$Goal,
    [string[]]$Params = @(),
    [string]$MigrationId,
    [string]$StatementsJson,
    [string]$Confirmation,
    [switch]$AllowWrites,
    [switch]$AllowDataToModel,
    [string]$BaseUrl = "https://echo-evolution.khaled-alsawey-77.workers.dev"
)

$ErrorActionPreference = "Stop"

function Get-PlainTextSecret {
    $secure = Read-Host "Evolution DB admin secret" -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

function Get-HmacHex {
    param([string]$Text, [string]$Key)
    $hmac = New-Object System.Security.Cryptography.HMACSHA256
    try {
        $hmac.Key = [Text.Encoding]::UTF8.GetBytes($Key)
        $digest = $hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text))
        return ([BitConverter]::ToString($digest)).Replace("-", "").ToLowerInvariant()
    }
    finally { $hmac.Dispose() }
}

$payload = @{ target = $Target }
switch ($Action) {
    "inspect" { if ($Table) { $payload.table = $Table } }
    "query" {
        if (-not $Sql) { throw "Pass -Sql with a SELECT statement." }
        $payload.sql = $Sql; $payload.params = @($Params)
    }
    "execute" {
        if (-not $Sql) { throw "Pass -Sql with one approved SQL mutation." }
        $payload.sql = $Sql; $payload.params = @($Params)
        if ($Confirmation) { $payload.confirmation = $Confirmation }
    }
    "migrate" {
        if (-not $MigrationId -or -not $StatementsJson) { throw "Pass -MigrationId and -StatementsJson." }
        $payload.migrationId = $MigrationId
        $payload.statements = @(ConvertFrom-Json -InputObject $StatementsJson)
        if ($Confirmation) { $payload.confirmation = $Confirmation }
    }
    "agent" {
        if (-not $Goal) { throw "Pass -Goal with the database task in plain language." }
        $payload.goal = $Goal
        $payload.allowWrites = [bool]$AllowWrites
        $payload.allowDataToModel = [bool]$AllowDataToModel
        if ($Confirmation) { $payload.confirmation = $Confirmation }
    }
}

$secret = Get-PlainTextSecret
if ([Text.Encoding]::UTF8.GetByteCount($secret) -lt 32) { $secret = $null; throw "The secret must contain at least 32 UTF-8 bytes." }
try {
    $body = ConvertTo-Json -InputObject $payload -Depth 20 -Compress
    $timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds().ToString()
    $signature = Get-HmacHex -Text ($timestamp + "." + $body) -Key $secret
    $uri = $BaseUrl.TrimEnd("/") + "/database/" + $Action
    $headers = @{ "X-Echo-Timestamp" = $timestamp; "X-Echo-Signature" = $signature }
    $response = Invoke-RestMethod -Method Post -Uri $uri -Headers $headers -ContentType "application/json; charset=utf-8" -Body $body
    $response | ConvertTo-Json -Depth 30
}
catch { Write-Error ("Evolution database request failed: " + $_.Exception.Message); throw }
finally { $secret = $null; $signature = $null; $body = $null }
