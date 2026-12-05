<#
.SYNOPSIS
  boards/*.txt 파일을 스캔하여 boards/index.json을 UTF-8(BOM 없음)로 갱신합니다.
#>

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Web.Extensions
$jsonSerializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer

$repoRoot = Split-Path -Parent $PSScriptRoot
$boardsDir = Join-Path $repoRoot "boards"
$indexPath = Join-Path $boardsDir "index.json"

if (-not (Test-Path -LiteralPath $boardsDir)) {
  New-Item -ItemType Directory -Path $boardsDir | Out-Null
}

$defaultRepo = [ordered]@{
  owner = "meshgamja"
  name = "ArchCanvas"
  branch = "main"
  dir = "boards"
}

$existingByFile = @{}
$repoConfig = $defaultRepo

if (Test-Path -LiteralPath $indexPath) {
  try {
    $rawExisting = [System.IO.File]::ReadAllText($indexPath, (New-Object System.Text.UTF8Encoding $false))
    $parsedExisting = $rawExisting | ConvertFrom-Json
    if ($parsedExisting -and $parsedExisting.repo) {
      $repoConfig = [ordered]@{
        owner = if ($parsedExisting.repo.owner) { [string]$parsedExisting.repo.owner } else { $defaultRepo.owner }
        name = if ($parsedExisting.repo.name) { [string]$parsedExisting.repo.name } else { $defaultRepo.name }
        branch = if ($parsedExisting.repo.branch) { [string]$parsedExisting.repo.branch } else { $defaultRepo.branch }
        dir = if ($parsedExisting.repo.dir) { [string]$parsedExisting.repo.dir } else { $defaultRepo.dir }
      }
    }
    if ($parsedExisting -and $parsedExisting.boards) {
      foreach ($b in @($parsedExisting.boards)) {
        if ($b -and $b.file) {
          $existingByFile[[string]$b.file] = $b
        }
      }
    }
  } catch {
    Write-Warning "기존 index.json 파싱 실패, 기본 설정으로 재생성합니다: $_"
  }
}

function Normalize-PinArray {
  param($RawPin)

  if ($null -eq $RawPin -or ($RawPin -is [string])) {
    return $null
  }
  $arr = @($RawPin)
  if ($arr.Count -ne 4) {
    return $null
  }
  $out = New-Object int[] 4
  for ($i = 0; $i -lt 4; $i++) {
    $v = $arr[$i]
    if ($null -eq $v -or ($v -is [bool])) {
      return $null
    }
    $s = ([string]$v).Trim()
    $parsedInt = 0
    if (-not [int]::TryParse($s, [ref]$parsedInt)) {
      return $null
    }
    $out[$i] = $parsedInt
  }
  return ,$out
}

function Get-BoardStats {
  param([string]$Text)

  $normalized = $Text -replace "`r`n", "`n"
  $lines = $normalized -split "`n"

  $topLines = New-Object System.Collections.Generic.List[string]
  $fenceLen = 0
  $cutIdx = -1
  for ($idx = 0; $idx -lt $lines.Length; $idx++) {
    $ln = $lines[$idx]
    $trimmed = $ln.Trim()
    if ($fenceLen -gt 0) {
      if ($trimmed -match '^(`+)\s*$' -and $Matches[1].Length -ge $fenceLen) {
        $fenceLen = 0
      }
      $topLines.Add($ln)
      continue
    }
    if ($trimmed -match '^(?:format:\s*)?(`{3,})([^`]*)$') {
      $fenceLen = $Matches[1].Length
      $topLines.Add($ln)
      continue
    }
    if ($ln.StartsWith("-----") -and $ln.Contains([char]0x2702)) {
      $cutIdx = $idx
      break
    }
    $topLines.Add($ln)
  }

  $hasCutLine = ($cutIdx -ge 0)
  $boardPin = $null
  if ($hasCutLine -and ($cutIdx + 1) -lt $lines.Length) {
    $rawJson = ($lines[($cutIdx + 1)..($lines.Length - 1)]) -join "`n"
    try {
      $layObj = $jsonSerializer.DeserializeObject($rawJson)
      if ($layObj -is [System.Collections.Generic.Dictionary[string, object]] -and $layObj.ContainsKey("pin")) {
        $boardPin = Normalize-PinArray -RawPin $layObj["pin"]
      } elseif ($layObj -is [System.Collections.IDictionary] -and $layObj.ContainsKey("pin")) {
        $boardPin = Normalize-PinArray -RawPin $layObj["pin"]
      }
    } catch {
      $boardPin = $null
    }
  }

  $mode = "nodes"
  $section = ""
  $nodes = 0
  $chains = 0
  $uis = 0
  $groups = 0
  $edges = 0
  $nodeNames = New-Object System.Collections.Generic.List[string]

  foreach ($raw in $topLines) {
    $line = $raw.Trim()
    $indent = $raw.Length - $raw.TrimStart().Length
    if ($line -eq "" -or ($indent -eq 0 -and $line.StartsWith(">"))) {
      continue
    }

    if ($line -match '^(#+)\s+(.*)$') {
      $hc = $Matches[1].Length
      $title = $Matches[2].Trim()
      if ($hc -eq 1 -and ($section -ne "stages" -or $indent -eq 0)) {
        $section = ""
        $lower = $title.ToLowerInvariant()
        if ($lower.StartsWith("groups")) {
          $mode = "groups"
        } elseif ($lower.StartsWith("connections")) {
          $mode = "conn"
        } else {
          $mode = "nodes"
        }
        continue
      } elseif ($hc -ge 2 -and ($section -ne "stages" -or $indent -eq 0)) {
        $section = ""
        if ($mode -eq "groups") {
          $groups += 1
        } elseif ($title.EndsWith("[group]")) {
          $groups += 1
        } else {
          $nodes += 1
          $cleanTitle = $title
          if ($cleanTitle.EndsWith("[chain]")) {
            $chains += 1
            $cleanTitle = $cleanTitle.Substring(0, $cleanTitle.Length - 7).Trim()
          } elseif ($cleanTitle.EndsWith("[ui]")) {
            $uis += 1
            $cleanTitle = $cleanTitle.Substring(0, $cleanTitle.Length - 4).Trim()
          }
          if ($cleanTitle -ne "" -and $nodeNames.Count -lt 4) {
            $nodeNames.Add($cleanTitle)
          }
        }
        continue
      }
    }

    if ($mode -eq "conn" -and $line.Contains("->")) {
      $edges += 1
      continue
    }

    if ($mode -eq "nodes") {
      if ($indent -eq 0 -and $line -match '^(desc|in|out|format|stages|screen|areas|elements)\s*:') {
        $key = $Matches[1].ToLowerInvariant()
        $section = if ($key -eq "stages") { "stages" } else { "" }
      }
    }
  }

  return @{
    stats = [ordered]@{
      nodes = $nodes
      groups = $groups
      chains = $chains
      uis = $uis
      edges = $edges
    }
    nodeNames = @($nodeNames)
    hasCutLine = $hasCutLine
    pin = $boardPin
  }
}

$txtFiles = Get-ChildItem -LiteralPath $boardsDir -Filter "*.txt" -File | Sort-Object Name
$boardsList = New-Object System.Collections.Generic.List[object]

foreach ($item in $txtFiles) {
  $fileName = $item.Name
  $id = [System.IO.Path]::GetFileNameWithoutExtension($fileName)
  $rawText = [System.IO.File]::ReadAllText($item.FullName, (New-Object System.Text.UTF8Encoding $false))
  $parsed = Get-BoardStats -Text $rawText

  $prev = $null
  if ($existingByFile.ContainsKey($fileName)) {
    $prev = $existingByFile[$fileName]
  }

  $defaultTitle = ($id -replace '[-_]+', ' ').Trim()
  if ($defaultTitle -eq "") { $defaultTitle = $id }

  $title = if ($prev -and $prev.title -and ([string]$prev.title).Trim() -ne "") {
    [string]$prev.title
  } else {
    $defaultTitle
  }

  $autoDesc = if ($parsed.nodeNames.Count -gt 0) {
    "주요 구성: " + ($parsed.nodeNames -join ", ")
  } else {
    "공유 Archboard 파일"
  }

  $desc = if ($prev -and $prev.desc -and ([string]$prev.desc).Trim() -ne "") {
    [string]$prev.desc
  } else {
    $autoDesc
  }

  $updatedDate = ""
  try {
    $gitDate = (& git -C $repoRoot log -1 --format=%cs -- "boards/$fileName" 2>$null)
    if ($LASTEXITCODE -eq 0 -and $gitDate) {
      $updatedDate = ([string]$gitDate).Trim()
    }
  } catch {
    $updatedDate = ""
  }
  if ($updatedDate -eq "") {
    $updatedDate = $item.LastWriteTime.ToString("yyyy-MM-dd")
  }

  $finalPin = if ($parsed.hasCutLine) {
    $parsed.pin
  } elseif ($prev -and $prev.pin) {
    Normalize-PinArray -RawPin $prev.pin
  } else {
    $null
  }

  $entry = [ordered]@{
    id = $id
    file = $fileName
    title = $title
    desc = $desc
    updatedAt = $updatedDate
    stats = $parsed.stats
  }
  if ($null -ne $finalPin) {
    $entry.pin = $finalPin
  }
  $boardsList.Add($entry)
}

$outputObj = [ordered]@{
  version = 1
  repo = $repoConfig
  updatedAt = [DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ")
  boards = $boardsList.ToArray()
}

$jsonOut = $outputObj | ConvertTo-Json -Depth 6
# PowerShell 5.1 빈 배열 직렬화 보정
if ($boardsList.Count -eq 0) {
  $jsonOut = $jsonOut -replace '"boards"\s*:\s*\[\s*\]', '"boards": []'
}
[System.IO.File]::WriteAllText($indexPath, $jsonOut + "`n", (New-Object System.Text.UTF8Encoding $false))
Write-Host ("Updated {0} ({1} board(s))." -f $indexPath, $boardsList.Count)
