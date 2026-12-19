# scripts/test-vault.ps1
#
# Regression checks for the Vault service (auth, validation, vault keys, confirm, download, delete flow).
#
# SETUP
# 1. Start the API in another window from the repo root:
#      npm run dev:api
# 2. Set the variables in THIS PowerShell session, or in an ignored .env.test
#    at the repo root. Use KEY=value with optional matching outer quotes;
#    put comments on their own lines. Existing environment variables win.
#    Use the two test users from Supabase (Authentication -> Users), not real accounts.
#
#      $env:SUPABASE_URL             = "https://<project-ref>.supabase.co"
#      $env:SUPABASE_PUBLISHABLE_KEY = "sb_publishable_..."   # publishable key, NOT the secret key
#      $env:TEST_USER_A_EMAIL        = "a@test.com"
#      $env:TEST_USER_A_PASSWORD     = "..."
#      $env:TEST_USER_B_EMAIL        = "b@test.com"
#      $env:TEST_USER_B_PASSWORD     = "..."
#
#    Optional: test a deployed app instead of localhost:
#      $env:API_BASE = "https://<your-app>.vercel.app/api/vault"
#
# 3. Run from the repo root:
#      powershell -ExecutionPolicy Bypass -File scripts/test-vault.ps1
#    or:
#      npm run test:vault
#
# NOTES
# - each run leaves two pending rows for user A (the wrong-size one and the pending-delete one) plus their objects, if any
# - Vault creation is create-only: the first run for a user gets 201, later runs get 409.
# - The script exits with code 1 if any check fails.

$ErrorActionPreference = "Stop"

# Load .env.test (repo root) into this session. Existing env vars win.
$envFile = Join-Path $PSScriptRoot "..\.env.test"
if (Test-Path $envFile) {
  $envLineNumber = 0
  Get-Content $envFile | ForEach-Object {
    $envLineNumber++
    $line = $_.Trim()
    if ($line -eq "" -or $line.StartsWith("#")) { return }
    if ($line -notmatch '^(?<name>[A-Za-z_][A-Za-z0-9_]*)\s*=(?<value>.*)$') {
      throw "Invalid .env.test entry at line $envLineNumber (expected KEY=value)"
    }
    $name = $Matches.name
    $value = $Matches.value.Trim()
    if ($value.Length -ge 2 -and (
      ($value.StartsWith('"') -and $value.EndsWith('"')) -or
      ($value.StartsWith("'") -and $value.EndsWith("'"))
    )) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    if (-not (Test-Path -LiteralPath "Env:$name")) {
      Set-Item -LiteralPath "Env:$name" -Value $value
    }
  }
}

$required = "SUPABASE_URL","SUPABASE_PUBLISHABLE_KEY","TEST_USER_A_EMAIL","TEST_USER_A_PASSWORD","TEST_USER_B_EMAIL","TEST_USER_B_PASSWORD"
foreach ($v in $required) {
  if (-not (Get-Item "env:$v" -ErrorAction SilentlyContinue)) { throw "Missing env var: $v" }
}

$base = if ($env:API_BASE) { $env:API_BASE } else { "http://localhost:3000/api/vault" }

function Get-Token($email, $password) {
  $body = @{ email = $email; password = $password } | ConvertTo-Json
  $r = Invoke-RestMethod -Method Post `
    -Uri "$($env:SUPABASE_URL)/auth/v1/token?grant_type=password" `
    -Headers @{ apikey = $env:SUPABASE_PUBLISHABLE_KEY } `
    -ContentType "application/json" -Body $body
  $r.access_token
}

# Returns the status code only (works on PowerShell 5.1 and 7)
function Status($method, $url, $tok, $json) {
  $h = @{}
  if ($tok) { $h["Authorization"] = "Bearer $tok" }
  try {
    $r = Invoke-WebRequest -Method $method -Uri $url -Headers $h `
      -ContentType "application/json" -Body $json -UseBasicParsing
    [int]$r.StatusCode
  } catch {
    [int]$_.Exception.Response.StatusCode.value__
  }
}

$script:failed = 0
function Check($name, $expected, $actual) {
  if ($expected -eq $actual) { Write-Host "PASS  $name ($actual)" -ForegroundColor Green }
  else { Write-Host "FAIL  $name (expected $expected, got $actual)" -ForegroundColor Red; $script:failed++ }
}

$tokenA = Get-Token $env:TEST_USER_A_EMAIL $env:TEST_USER_A_PASSWORD
$tokenB = Get-Token $env:TEST_USER_B_EMAIL $env:TEST_USER_B_PASSWORD

$good          = '{"encryptedName":"n","sizeBytes":1024,"retentionDays":7,"expectedReads":0,"wrappedKey":"k","iv":"i"}'
$big           = '{"encryptedName":"n","sizeBytes":200000000,"retentionDays":7,"expectedReads":0,"wrappedKey":"k","iv":"i"}'
$hugeRetention = '{"encryptedName":"n","sizeBytes":1024,"retentionDays":99999999999,"expectedReads":0,"wrappedKey":"k","iv":"i"}'
$hugeReads     = '{"encryptedName":"n","sizeBytes":1024,"retentionDays":7,"expectedReads":99999999,"wrappedKey":"k","iv":"i"}'

# Auth
Check "init without token"  401 (Status Post "$base/files/init" $null $good)
Check "vault without token" 401 (Status Get  "$base/vault" $null $null)

# Validation
Check "init over 100 MB"             400 (Status Post "$base/files/init" $tokenA $big)
Check "init with huge retentionDays" 400 (Status Post "$base/files/init" $tokenA $hugeRetention)
Check "init with huge expectedReads" 400 (Status Post "$base/files/init" $tokenA $hugeReads)

# Vault keys: create-only, so 201 on first run, 409 afterwards
$putStatus = Status Put "$base/vault" $tokenA '{"kdfSalt":"abc","wrappedVaultKey":"xyz"}'
Check "PUT vault (201 first run, 409 if it exists)" $true ($putStatus -in 201, 409)
Check "PUT vault again is rejected" 409 (Status Put "$base/vault" $tokenA '{"kdfSalt":"other","wrappedVaultKey":"other"}')
Check "GET vault" 200 (Status Get "$base/vault" $tokenA $null)

# Confirm flow
# Upload helper: PUTs raw bytes to a presigned URL, returns the status code
function Put-Bytes($url, [byte[]]$bytes) {
  try {
    $r = Invoke-WebRequest -Method Put -Uri $url -Body $bytes `
      -ContentType "application/octet-stream" -UseBasicParsing
    [int]$r.StatusCode
  } catch {
    [int]$_.Exception.Response.StatusCode.value__
  }
}

# Download helper: GETs raw bytes from a presigned URL
function Get-Bytes($url) {
  $r = Invoke-WebRequest -Method Get -Uri $url -UseBasicParsing
  if ($r.Content -is [byte[]]) { return $r.Content }
  $ms = New-Object System.IO.MemoryStream
  $r.RawContentStream.CopyTo($ms)
  return $ms.ToArray()
}

function New-Init($size) {
  $body = (@{ encryptedName = "n"; sizeBytes = $size; retentionDays = 7;
              expectedReads = 0; wrappedKey = "k"; iv = "i" } | ConvertTo-Json)
  Invoke-RestMethod -Method Post -Uri "$base/files/init" `
    -Headers @{ Authorization = "Bearer $tokenA" } -ContentType "application/json" -Body $body
}

# Confirm flow with a real upload
$payload = New-Object byte[] 1024
(New-Object System.Random 42).NextBytes($payload)

$init = New-Init $payload.Length
$confirm = (@{ fileId = $init.fileId } | ConvertTo-Json)

Check "init returns a provider" $true ($init.provider -in "minio","b2","r2")
$cost = $init.estimatedCostUsd
$numericCost = $cost -is [int] -or $cost -is [long] -or $cost -is [double] -or $cost -is [decimal]
Check "init returns a finite, non-negative numeric cost" $true (
  $numericCost -and -not [double]::IsNaN($cost) -and -not [double]::IsInfinity($cost) -and $cost -ge 0
)
Check "init returns a presigned URL" $true ($init.uploadUrl -match "X-Amz-Signature=")

Check "B cannot confirm A's file"            404 (Status Post "$base/files/confirm" $tokenB $confirm)
Check "confirm before upload is rejected"    409 (Status Post "$base/files/confirm" $tokenA $confirm)
Check "upload exact size to presigned URL"   200 (Put-Bytes $init.uploadUrl $payload)
Check "A confirms own file after upload"     200 (Status Post "$base/files/confirm" $tokenA $confirm)
Check "confirm twice"                        409 (Status Post "$base/files/confirm" $tokenA $confirm)

# Download flow (while file is available)
$dlUrl = "$base/files/download?id=$($init.fileId)"
Check "download without token"               401 (Status Get $dlUrl $null $null)
Check "download with malformed id"           400 (Status Get "$base/files/download?id=not-a-uuid" $tokenA $null)
Check "download without id"                  400 (Status Get "$base/files/download" $tokenA $null)
Check "B cannot download A's file"           404 (Status Get $dlUrl $tokenB $null)

$dl = Invoke-RestMethod -Method Get -Uri $dlUrl -Headers @{ Authorization = "Bearer $tokenA" }
Check "download returns presigned URL" $true ($dl.downloadUrl -match "X-Amz-Signature=")
Check "download returns key metadata" $true ($dl.wrappedKey -eq "k" -and $dl.iv -eq "i" -and $dl.encryptedName -eq "n")

$downloaded = Get-Bytes $dl.downloadUrl
Check "downloaded bytes match uploaded payload" $true (
  [Convert]::ToBase64String($downloaded) -eq [Convert]::ToBase64String($payload)
)

# Wrong-size upload: the signature covers Content-Length, so storage must reject it
$init2 = New-Init 1024
$confirm2 = (@{ fileId = $init2.fileId } | ConvertTo-Json)
$wrong = Put-Bytes $init2.uploadUrl (New-Object byte[] 999)
Check "wrong-size upload is rejected" $true ($wrong -in 400, 403)
Check "confirm after rejected upload"  409 (Status Post "$base/files/confirm" $tokenA $confirm2)

# Delete flow
$delUrl = "$base/files?id=$($init.fileId)"
$pendingInit = New-Init 1024
$pendingUrl = "$base/files?id=$($pendingInit.fileId)"

Check "delete without token"                 401 (Status Delete $delUrl $null $null)
Check "delete with malformed id"             400 (Status Delete "$base/files?id=not-a-uuid" $tokenA $null)
Check "delete without id"                    400 (Status Delete "$base/files" $tokenA $null)
Check "B cannot delete A's file"             404 (Status Delete $delUrl $tokenB $null)
Check "delete of a pending file is rejected" 409 (Status Delete $pendingUrl $tokenA $null)
Check "A deletes own available file"         200 (Status Delete $delUrl $tokenA $null)
Check "delete twice"                         404 (Status Delete $delUrl $tokenA $null)
Check "confirm after delete"                 404 (Status Post "$base/files/confirm" $tokenA $confirm)
Check "deleted object is gone from storage"  404 (Status Get $dl.downloadUrl $null $null)

Write-Host ""
if ($script:failed -eq 0) { Write-Host "All checks passed." -ForegroundColor Green }
else { Write-Host "$script:failed check(s) failed." -ForegroundColor Red; exit 1 }