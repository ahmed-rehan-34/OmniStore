# scripts/test-vault.ps1
# Usage: set the env vars below, run `npx vercel dev` in another window, then:
#   powershell -ExecutionPolicy Bypass -File scripts/test-vault.ps1

$ErrorActionPreference = "Stop"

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

$good = '{"encryptedName":"n","sizeBytes":1024,"retentionDays":7,"expectedReads":0,"wrappedKey":"k","iv":"i"}'
$big  = '{"encryptedName":"n","sizeBytes":200000000,"retentionDays":7,"expectedReads":0,"wrappedKey":"k","iv":"i"}'

# Auth
Check "init without token"  401 (Status Post "$base/files/init" $null $good)
Check "vault without token" 401 (Status Get  "$base/vault" $null $null)

# Validation
Check "init over 100 MB" 400 (Status Post "$base/files/init" $tokenA $big)

# Vault keys round trip
Check "PUT vault" 200 (Status Put "$base/vault" $tokenA '{"kdfSalt":"abc","wrappedVaultKey":"xyz"}')
Check "GET vault" 200 (Status Get "$base/vault" $tokenA $null)

# Confirm flow
$init = Invoke-RestMethod -Method Post -Uri "$base/files/init" `
  -Headers @{ Authorization = "Bearer $tokenA" } -ContentType "application/json" -Body $good
$confirm = (@{ fileId = $init.fileId } | ConvertTo-Json)

Check "B cannot confirm A's file" 404 (Status Post "$base/files/confirm" $tokenB $confirm)
Check "A confirms own file"       200 (Status Post "$base/files/confirm" $tokenA $confirm)
Check "confirm twice"             409 (Status Post "$base/files/confirm" $tokenA $confirm)

Write-Host ""
if ($script:failed -eq 0) { Write-Host "All checks passed." -ForegroundColor Green }
else { Write-Host "$script:failed check(s) failed." -ForegroundColor Red; exit 1 }