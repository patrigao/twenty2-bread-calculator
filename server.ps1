<#
.SYNOPSIS
  Local Wi-Fi (LAN) HTTP server for twenty2 Salt Bread Bake Planner with direct disk persistence.
  Serves static files from the project folder and persists app state to .\data\state.json.
  Uses System.Net.Sockets.TcpListener so it binds to 0.0.0.0 without requiring Administrator privileges.
#>
param(
  [int]$Port = 8765,
  [string]$Root = $PSScriptRoot
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($Root)) {
  $Root = (Get-Location).Path
}
$RootFull = [System.IO.Path]::GetFullPath($Root)
$DataDir  = Join-Path $RootFull 'data'
$DaysDir  = Join-Path $DataDir 'days'
$StateFile = Join-Path $DataDir 'state.json'

if (-not (Test-Path $DataDir)) {
  New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
}
if (-not (Test-Path $DaysDir)) {
  New-Item -ItemType Directory -Force -Path $DaysDir | Out-Null
}

$MimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.mjs'  = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.ico'  = 'image/x-icon'
  '.txt'  = 'text/plain; charset=utf-8'
}

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Get-LanUrls([int]$p) {
  $urls = @()
  try {
    $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object {
        $_.IPAddress -notlike '127.*' -and
        $_.IPAddress -notlike '169.254.*' -and
        $_.PrefixOrigin -ne 'WellKnown'
      } | Select-Object -ExpandProperty IPAddress -Unique
    foreach ($ip in $ips) {
      $urls += "http://${ip}:${p}"
    }
  } catch {}
  return $urls
}

function Send-HttpResponse {
  param(
    [System.IO.Stream]$Stream,
    [int]$StatusCode,
    [string]$StatusText,
    [string]$ContentType,
    [byte[]]$BodyBytes,
    [string]$CacheControl = 'no-cache'
  )
  if ($null -eq $BodyBytes) { $BodyBytes = [byte[]]::new(0) }
  $headerText = "HTTP/1.1 $StatusCode $StatusText`r`n" +
                "Content-Type: $ContentType`r`n" +
                "Content-Length: $($BodyBytes.Length)`r`n" +
                "Cache-Control: $CacheControl`r`n" +
                "Connection: close`r`n`r`n"
  $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($headerText)
  $Stream.Write($headerBytes, 0, $headerBytes.Length)
  if ($BodyBytes.Length -gt 0) {
    $Stream.Write($BodyBytes, 0, $BodyBytes.Length)
  }
  $Stream.Flush()
}

function Send-Json {
  param(
    [System.IO.Stream]$Stream,
    [int]$StatusCode,
    [string]$StatusText,
    [string]$JsonText
  )
  $bytes = $Utf8NoBom.GetBytes($JsonText)
  Send-HttpResponse -Stream $Stream -StatusCode $StatusCode -StatusText $StatusText `
    -ContentType 'application/json; charset=utf-8' -BodyBytes $bytes -CacheControl 'no-store'
}

function Read-HttpRequest([System.IO.Stream]$Stream) {
  $ms = New-Object System.IO.MemoryStream
  $buf = New-Object byte[] 4096
  $headerEndIndex = -1
  $maxHeaderBytes = 65536

  while ($headerEndIndex -lt 0) {
    $read = $Stream.Read($buf, 0, $buf.Length)
    if ($read -le 0) { return $null }
    $ms.Write($buf, 0, $read)
    if ($ms.Length -gt $maxHeaderBytes) { return $null }
    $arr = $ms.ToArray()
    for ($i = 0; $i -le ($arr.Length - 4); $i++) {
      if ($arr[$i] -eq 13 -and $arr[$i+1] -eq 10 -and $arr[$i+2] -eq 13 -and $arr[$i+3] -eq 10) {
        $headerEndIndex = $i
        break
      }
    }
  }

  $allBytes = $ms.ToArray()
  $headerStr = [System.Text.Encoding]::ASCII.GetString($allBytes, 0, $headerEndIndex)
  $lines = $headerStr -split "`r`n"
  if ($lines.Length -eq 0) { return $null }

  $reqParts = $lines[0] -split ' '
  if ($reqParts.Length -lt 2) { return $null }
  $method = $reqParts[0].ToUpperInvariant()
  $rawTarget = $reqParts[1]
  $pathOnly = ($rawTarget -split '\?')[0]

  $headers = @{}
  for ($i = 1; $i -lt $lines.Length; $i++) {
    $colon = $lines[$i].IndexOf(':')
    if ($colon -gt 0) {
      $k = $lines[$i].Substring(0, $colon).Trim().ToLowerInvariant()
      $v = $lines[$i].Substring($colon + 1).Trim()
      $headers[$k] = $v
    }
  }

  $contentLength = 0
  if ($headers.ContainsKey('content-length')) {
    [void][int]::TryParse($headers['content-length'], [ref]$contentLength)
  }
  $maxBodyBytes = 2097152 # 2 MB safety cap
  if ($contentLength -lt 0 -or $contentLength -gt $maxBodyBytes) {
    return @{ Error = 413 }
  }

  $bodyStart = $headerEndIndex + 4
  $alreadyRead = $allBytes.Length - $bodyStart
  $bodyBytes = New-Object byte[] $contentLength
  if ($contentLength -gt 0) {
    $copied = [Math]::Min($alreadyRead, $contentLength)
    if ($copied -gt 0) {
      [Array]::Copy($allBytes, $bodyStart, $bodyBytes, 0, $copied)
    }
    $offset = $copied
    while ($offset -lt $contentLength) {
      $r = $Stream.Read($bodyBytes, $offset, $contentLength - $offset)
      if ($r -le 0) { break }
      $offset += $r
    }
  }

  return @{
    Method  = $method
    Path    = $pathOnly
    Headers = $headers
    Body    = $bodyBytes
  }
}

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $Port)
$listener.Start()

$lanUrls = Get-LanUrls $Port
Write-Output "======================================================"
Write-Output " twenty2 Salt Bread Bake Planner - Local Wi-Fi Server"
Write-Output "======================================================"
Write-Output " Serving folder : $RootFull"
Write-Output " Disk state file: $StateFile"
Write-Output " This computer  : http://localhost:$Port"
foreach ($u in $lanUrls) {
  Write-Output " Wi-Fi devices  : $u"
}
Write-Output " Press Ctrl+C to stop."
Write-Output "======================================================"

try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
    try {
      $client.ReceiveTimeout = 5000
      $client.SendTimeout = 5000
      $stream = $client.GetStream()
      $req = Read-HttpRequest $stream
      if ($null -eq $req) { continue }
      if ($req.ContainsKey('Error')) {
        Send-Json -Stream $stream -StatusCode 413 -StatusText 'Payload Too Large' -JsonText '{"error":"Payload too large"}'
        continue
      }

      $method = $req.Method
      $path = [System.Uri]::UnescapeDataString($req.Path)

      if ($method -eq 'OPTIONS') {
        Send-HttpResponse -Stream $stream -StatusCode 204 -StatusText 'No Content' -ContentType 'text/plain' -BodyBytes $null
        continue
      }

      # --- API: Health & LAN info ---
      if ($path -eq '/api/health' -and $method -eq 'GET') {
        $lanJson = ($lanUrls | ForEach-Object { '"' + ($_ -replace '\\','\\' -replace '"','\"') + '"' }) -join ','
        $json = "{`"ok`":true,`"storage`":`"disk`",`"file`":`"data/state.json`",`"lanUrls`":[$lanJson]}"
        Send-Json -Stream $stream -StatusCode 200 -StatusText 'OK' -JsonText $json
        continue
      }

      # --- API: Read persisted state from disk ---
      if ($path -eq '/api/state' -and $method -eq 'GET') {
        if (Test-Path $StateFile -PathType Leaf) {
          $raw = [System.IO.File]::ReadAllText($StateFile, $Utf8NoBom)
          $mtime = (Get-Item $StateFile).LastWriteTimeUtc.ToString('o')
          $json = "{`"exists`":true,`"updatedAt`":`"$mtime`",`"state`":$raw}"
          Send-Json -Stream $stream -StatusCode 200 -StatusText 'OK' -JsonText $json
        } else {
          Send-Json -Stream $stream -StatusCode 200 -StatusText 'OK' -JsonText '{"exists":false,"state":null}'
        }
        continue
      }

      # --- API: Save state atomically to disk ---
      if ($path -eq '/api/state' -and ($method -eq 'PUT' -or $method -eq 'POST')) {
        $bodyText = $Utf8NoBom.GetString($req.Body)
        try {
          # Validate JSON before writing to disk
          $null = $bodyText | ConvertFrom-Json
        } catch {
          Send-Json -Stream $stream -StatusCode 400 -StatusText 'Bad Request' -JsonText '{"error":"Invalid JSON payload"}'
          continue
        }

        if (-not (Test-Path $DataDir)) {
          New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
        }
        $tmpFile = "$StateFile.tmp"
        [System.IO.File]::WriteAllText($tmpFile, $bodyText, $Utf8NoBom)
        [System.IO.File]::Copy($tmpFile, $StateFile, $true)
        Remove-Item -Force $tmpFile -ErrorAction SilentlyContinue
        $mtime = (Get-Item $StateFile).LastWriteTimeUtc.ToString('o')
        Send-Json -Stream $stream -StatusCode 200 -StatusText 'OK' -JsonText "{`"ok`":true,`"updatedAt`":`"$mtime`",`"file`":`"data/state.json`"}"
        continue
      }

      # --- API: List saved bake days ---
      if ($path -eq '/api/days' -and $method -eq 'GET') {
        if (-not (Test-Path $DaysDir)) {
          New-Item -ItemType Directory -Force -Path $DaysDir | Out-Null
        }
        $dayEntries = @()
        $files = Get-ChildItem -Path $DaysDir -Filter '*.json' -File -ErrorAction SilentlyContinue | Sort-Object Name -Descending
        foreach ($f in $files) {
          try {
            $rawDay = [System.IO.File]::ReadAllText($f.FullName, $Utf8NoBom)
            $obj = $rawDay | ConvertFrom-Json
            $dateKey = if ($obj.date) { [string]$obj.date } else { [System.IO.Path]::GetFileNameWithoutExtension($f.Name) }
            $labelStr = if ($obj.label) { [string]$obj.label } else { '' }
            $savedStr = if ($obj.savedAt) { [string]$obj.savedAt } else { $f.LastWriteTimeUtc.ToString('o') }
            $boxCount = if ($obj.boxes) { @($obj.boxes).Count } else { 0 }
            $totalBreads = if ($null -ne $obj.summaryTotalBreads) { [int]$obj.summaryTotalBreads } else { 0 }
            $lockedBool = if ($obj.locked) { 'true' } else { 'false' }
            $escDate = $dateKey -replace '\\','\\' -replace '"','\"'
            $escLabel = $labelStr -replace '\\','\\' -replace '"','\"'
            $escSaved = $savedStr -replace '\\','\\' -replace '"','\"'
            $dayEntries += "{`"date`":`"$escDate`",`"label`":`"$escLabel`",`"savedAt`":`"$escSaved`",`"boxCount`":$boxCount,`"totalBreads`":$totalBreads,`"locked`":$lockedBool}"
          } catch {}
        }
        $listJson = "{`"days`":[" + ($dayEntries -join ',') + "]}"
        Send-Json -Stream $stream -StatusCode 200 -StatusText 'OK' -JsonText $listJson
        continue
      }

      # --- API: Read / Save / Delete a specific bake day (YYYY-MM-DD) ---
      if ($path -match '^/api/days/(\d{4}-\d{2}-\d{2})$') {
        $dayKey = $Matches[1]
        $dayFile = Join-Path $DaysDir "$dayKey.json"

        if ($method -eq 'GET') {
          if (Test-Path $dayFile -PathType Leaf) {
            $rawDay = [System.IO.File]::ReadAllText($dayFile, $Utf8NoBom)
            Send-Json -Stream $stream -StatusCode 200 -StatusText 'OK' -JsonText "{`"exists`":true,`"day`":$rawDay}"
          } else {
            Send-Json -Stream $stream -StatusCode 404 -StatusText 'Not Found' -JsonText '{"exists":false,"day":null}'
          }
          continue
        }

        if ($method -eq 'PUT' -or $method -eq 'POST') {
          $bodyText = $Utf8NoBom.GetString($req.Body)
          try {
            $null = $bodyText | ConvertFrom-Json
          } catch {
            Send-Json -Stream $stream -StatusCode 400 -StatusText 'Bad Request' -JsonText '{"error":"Invalid JSON payload"}'
            continue
          }
          if (-not (Test-Path $DaysDir)) {
            New-Item -ItemType Directory -Force -Path $DaysDir | Out-Null
          }
          $tmpDay = "$dayFile.tmp"
          [System.IO.File]::WriteAllText($tmpDay, $bodyText, $Utf8NoBom)
          [System.IO.File]::Copy($tmpDay, $dayFile, $true)
          Remove-Item -Force $tmpDay -ErrorAction SilentlyContinue
          $mtime = (Get-Item $dayFile).LastWriteTimeUtc.ToString('o')
          Send-Json -Stream $stream -StatusCode 200 -StatusText 'OK' -JsonText "{`"ok`":true,`"date`":`"$dayKey`",`"savedAt`":`"$mtime`",`"file`":`"data/days/$dayKey.json`"}"
          continue
        }

        if ($method -eq 'DELETE') {
          if (Test-Path $dayFile -PathType Leaf) {
            Remove-Item -Force $dayFile -ErrorAction SilentlyContinue
          }
          Send-Json -Stream $stream -StatusCode 200 -StatusText 'OK' -JsonText "{`"ok`":true,`"deleted`":`"$dayKey`"}"
          continue
        }
      }

      # --- Static file serving ---
      if ($method -ne 'GET' -and $method -ne 'HEAD') {
        Send-HttpResponse -Stream $stream -StatusCode 405 -StatusText 'Method Not Allowed' -ContentType 'text/plain' -BodyBytes ($Utf8NoBom.GetBytes('Method Not Allowed'))
        continue
      }

      $rel = $path.TrimStart('/')
      if ([string]::IsNullOrEmpty($rel)) { $rel = 'index.html' }

      # Block hidden/internal files (.git, data/state.json direct access, server scripts)
      if ($rel -match '(^|[\\/])\.git($|[\\/])' -or $rel -match '^data([\\/]|$)' -or $rel -match '\.(ps1|bat)$') {
        Send-HttpResponse -Stream $stream -StatusCode 403 -StatusText 'Forbidden' -ContentType 'text/plain' -BodyBytes ($Utf8NoBom.GetBytes('Forbidden'))
        continue
      }

      $candidate = [System.IO.Path]::GetFullPath((Join-Path $RootFull ($rel -replace '/', '\')))
      if (-not $candidate.StartsWith($RootFull, [System.StringComparison]::OrdinalIgnoreCase)) {
        Send-HttpResponse -Stream $stream -StatusCode 403 -StatusText 'Forbidden' -ContentType 'text/plain' -BodyBytes ($Utf8NoBom.GetBytes('Forbidden'))
        continue
      }

      if (Test-Path $candidate -PathType Leaf) {
        $ext = [System.IO.Path]::GetExtension($candidate).ToLowerInvariant()
        $ct = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { 'application/octet-stream' }
        $bytes = if ($method -eq 'HEAD') { [byte[]]::new(0) } else { [System.IO.File]::ReadAllBytes($candidate) }
        Send-HttpResponse -Stream $stream -StatusCode 200 -StatusText 'OK' -ContentType $ct -BodyBytes $bytes -CacheControl 'no-cache'
      } else {
        Send-HttpResponse -Stream $stream -StatusCode 404 -StatusText 'Not Found' -ContentType 'text/plain' -BodyBytes ($Utf8NoBom.GetBytes('Not Found'))
      }
    } catch {
      Write-Warning "Request error: $($_.Exception.Message)"
      try {
        if ($stream -and $stream.CanWrite) {
          Send-Json -Stream $stream -StatusCode 500 -StatusText 'Internal Server Error' -JsonText '{"error":"Internal server error"}'
        }
      } catch {}
    } finally {
      $client.Close()
    }
  }
} finally {
  $listener.Stop()
}
