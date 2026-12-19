[CmdletBinding()]
param(
  [string]$ApiBase = "",
  [string[]]$Providers = @("b2", "r2"),
  [int]$ExpectedBytes = 1024,
  [int]$WrongBytes = 999
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# Load .env.test (repo root). Existing env vars win.
$envFile = Join-Path $PSScriptRoot "..\.env.test"
if (Test-Path $envFile) {
  Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -eq "" -or $line.StartsWith("#")) { return }
    if ($line -notmatch '^(?<name>[A-Za-z_][A-Za-z0-9_]*)\s*=(?<value>.*)$') { return }
    $name = $Matches.name
    $value = $Matches.value.Trim()
    if ($value.Length -ge 2 -and (
      ($value.StartsWith('"') -and $value.EndsWith('"')) -or
      ($value.StartsWith("'") -and $value.EndsWith("'")))) {
      $value = $value.Substring(1, $value.Length - 2)
    }
    if (-not (Test-Path -LiteralPath "Env:$name")) { Set-Item -LiteralPath "Env:$name" -Value $value }
  }
}

foreach ($v in "SUPABASE_URL","SUPABASE_PUBLISHABLE_KEY","TEST_USER_A_EMAIL","TEST_USER_A_PASSWORD") {
  if (-not (Get-Item "env:$v" -ErrorAction SilentlyContinue)) { throw "Missing env var: $v" }
}
if ($env:STORAGE_MODE -eq "local") {
  throw "STORAGE_MODE=local would store everything in MinIO. Unset it and restart dev:api."
}

if (-not $ApiBase) { $ApiBase = if ($env:OMNISTORE_API_BASE) { $env:OMNISTORE_API_BASE } else { "http://localhost:3000" } }
$ApiBase = $ApiBase.TrimEnd("/")

# Mint a token in memory only
$tokenBody = @{ email = $env:TEST_USER_A_EMAIL; password = $env:TEST_USER_A_PASSWORD } | ConvertTo-Json
$session = Invoke-RestMethod -Method Post `
  -Uri "$($env:SUPABASE_URL.TrimEnd('/'))/auth/v1/token?grant_type=password" `
  -Headers @{ apikey = $env:SUPABASE_PUBLISHABLE_KEY } -ContentType "application/json" -Body $tokenBody
$authHeaders = @{ Authorization = "Bearer $($session.access_token)" }

# Placement picks the provider, so steer it: rarely read -> B2, heavily read -> R2
$reads = @{ b2 = 0; r2 = 1000000 }

function Get-Code($err) {
  $resp = $err.Exception.Response
  if ($null -eq $resp) { return -1 }
  try { return [int]$resp.StatusCode.value__ } catch { return -1 }
}

function Call($method, $url, $json) {
  try {
    $r = Invoke-WebRequest -Uri $url -Method $method -Headers $authHeaders `
      -ContentType "application/json" -Body $json -UseBasicParsing
    return @{ Status = [int]$r.StatusCode; Body = $r.Content }
  } catch { return @{ Status = (Get-Code $_); Body = $null } }
}

function Put-Bytes($url, [byte[]]$bytes) {
  try {
    $r = Invoke-WebRequest -Uri $url -Method Put -Body $bytes `
      -ContentType "application/octet-stream" -UseBasicParsing
    return [int]$r.StatusCode
  } catch { return (Get-Code $_) }
}

function New-Init($expectedReads, $label) {
  $body = @{ encryptedName = "smoke-$label"; sizeBytes = $ExpectedBytes; retentionDays = 7
             expectedReads = $expectedReads; wrappedKey = "k"; iv = "i" } | ConvertTo-Json
  Call Post "$ApiBase/api/vault/files/init" $body
}

function New-RandomBytes([int]$n) {
  $b = New-Object byte[] $n
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($b); $rng.Dispose()
  return $b
}

$results = foreach ($provider in $Providers) {
  $rec = [ordered]@{
    Provider = $provider; Chosen = ""; InitStatus = ""; PutExact = ""; Confirm = ""
    GetMatch = ""; PutWrong = ""; ConfirmAfterWrong = ""; Delete = ""; PostDelGet = ""; Notes = ""
  }
  try {
    $init = New-Init $reads[$provider] "$provider-ok"
    $rec.InitStatus = $init.Status
    if ($init.Status -ne 200) { throw "init failed" }
    $j = $init.Body | ConvertFrom-Json
    $rec.Chosen = $j.provider
    if ($j.provider -ne $provider) { throw "Placement chose '$($j.provider)', not '$provider'. Adjust expectedReads." }

    $payload = New-RandomBytes $ExpectedBytes
    $rec.PutExact = Put-Bytes $j.uploadUrl $payload
    $rec.Confirm = (Call Post "$ApiBase/api/vault/files/confirm" (@{ fileId = $j.fileId } | ConvertTo-Json)).Status

    $dl = Call Get "$ApiBase/api/vault/files/download?id=$($j.fileId)" $null
    if ($dl.Status -ne 200) { throw "download endpoint returned $($dl.Status)" }
    $downloadUrl = ($dl.Body | ConvertFrom-Json).downloadUrl
    $tmp = [System.IO.Path]::GetTempFileName()
    try {
      Invoke-WebRequest -Uri $downloadUrl -OutFile $tmp -UseBasicParsing | Out-Null
      $got = [System.IO.File]::ReadAllBytes($tmp)
      $same = ($got.Length -eq $payload.Length) -and
        (([System.BitConverter]::ToString($got)) -eq ([System.BitConverter]::ToString($payload)))
      $rec.GetMatch = if ($same) { "PASS" } else { "FAIL ($($got.Length)B)" }
    } finally { Remove-Item $tmp -ErrorAction SilentlyContinue }

    # Wrong size: signed for 1024, send 999
    $w = New-Init $reads[$provider] "$provider-wrong"
    if ($w.Status -ne 200) { throw "second init failed ($($w.Status))" }
    $wj = $w.Body | ConvertFrom-Json
    $rec.PutWrong = Put-Bytes $wj.uploadUrl (New-RandomBytes $WrongBytes)
    $rec.ConfirmAfterWrong = (Call Post "$ApiBase/api/vault/files/confirm" (@{ fileId = $wj.fileId } | ConvertTo-Json)).Status
    $rec.Notes += "pending row $($wj.fileId) left for lifecycle cleanup; "

    # Delete the confirmed file, then the old presigned GET should fail
    $rec.Delete = (Call Delete "$ApiBase/api/vault/files?id=$($j.fileId)" $null).Status
    try {
      $r = Invoke-WebRequest -Uri $downloadUrl -UseBasicParsing
      $rec.PostDelGet = [int]$r.StatusCode
    } catch { $rec.PostDelGet = (Get-Code $_) }
  } catch {
    $rec.Notes += $_.Exception.Message
  }
  [PSCustomObject]$rec
}

$results | Format-Table -AutoSize