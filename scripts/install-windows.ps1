# Installs or updates opencode-tasks for OpenCode Desktop on Windows.
#
# Downloads the four gui/ files from a tag (or main) of the public repository, keeps them under
# %LOCALAPPDATA%\opencode-tasks\<ref>\gui\, and points a directory junction at that folder:
#   %APPDATA%\rune-opencode\plugins\opencode-tasks -> %LOCALAPPDATA%\opencode-tasks\<ref>\gui
# Desktop loads the plugin from the junction. Update by running the script with a new -Ref,
# then restarting Desktop (or Reload in Settings > Extensions > Plugins).
param(
  [string]$Ref = "v0.1.2",
  [string]$Root = "$env:LOCALAPPDATA\opencode-tasks",
  [string]$PluginsDir = "$env:APPDATA\rune-opencode\plugins",
  [switch]$Force
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$files = "plugin.toml", "init.js", "model.js", "panel.js"
$base = "https://raw.githubusercontent.com/wink-/opencode-tasks/$Ref/gui"
$safe = $Ref -replace '[^A-Za-z0-9._-]', '_'
$dest = Join-Path $Root $safe
$gui = Join-Path $dest "gui"

New-Item -ItemType Directory -Force -Path $Root | Out-Null

if ($Force -or !(Test-Path -LiteralPath (Join-Path $gui "plugin.toml"))) {
  # Download and validate in staging first; the installed directory stays untouched until the
  # replacement is complete, so a failed download cannot break a live junction.
  $stage = Join-Path $Root ("stage-$safe-" + [guid]::NewGuid().ToString("N"))
  $stageGui = Join-Path $stage "gui"
  New-Item -ItemType Directory -Force -Path $stageGui | Out-Null
  try {
    foreach ($file in $files) {
      Write-Host "Downloading $base/$file"
      Invoke-WebRequest -Uri "$base/$file" -OutFile (Join-Path $stageGui $file)
    }
    foreach ($file in $files) {
      $path = Join-Path $stageGui $file
      if (!(Test-Path -LiteralPath $path) -or ((Get-Item -LiteralPath $path).Length -eq 0)) {
        throw "Missing or empty $file from $Ref"
      }
    }
    $toml = Get-Content -LiteralPath (Join-Path $stageGui "plugin.toml") -Raw
    if ($toml -notmatch 'id\s*=\s*"opencode-tasks"') {
      throw "The downloaded plugin.toml is not opencode-tasks"
    }
    if (Test-Path -LiteralPath $dest) {
      $old = "$dest.old-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
      Move-Item -LiteralPath $dest -Destination $old
      try {
        Move-Item -LiteralPath $stage -Destination $dest
        Remove-Item -LiteralPath $old -Recurse -Force
      } catch {
        if (Test-Path -LiteralPath $old) {
          if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Recurse -Force }
          Move-Item -LiteralPath $old -Destination $dest
        }
        throw
      }
    } else {
      Move-Item -LiteralPath $stage -Destination $dest
    }
  } finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
  }
}

$gui = (Resolve-Path -LiteralPath $gui).Path
foreach ($file in $files) {
  if (!(Test-Path -LiteralPath (Join-Path $gui $file))) {
    throw "Missing $file in $gui"
  }
}

New-Item -ItemType Directory -Force -Path $PluginsDir | Out-Null
$link = Join-Path $PluginsDir "opencode-tasks"
if (Test-Path -LiteralPath $link) {
  $item = Get-Item -LiteralPath $link -Force
  if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
    # A junction from an earlier run: remove the link only, not the files it points at.
    cmd /c rmdir "$link"
    if ($LASTEXITCODE -ne 0) { throw "Could not remove the old junction $link" }
  } else {
    $backup = "$link.backup-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
    Move-Item -LiteralPath $link -Destination $backup
    Write-Host "Moved the old plugin folder to $backup"
  }
}
New-Item -ItemType Junction -Path $link -Target $gui | Out-Null

$versionLine = Select-String -Path (Join-Path $gui "plugin.toml") -Pattern '^version = "([^"]+)"' | Select-Object -First 1
$version = if ($versionLine) { $versionLine.Matches[0].Groups[1].Value } else { $Ref }
Write-Host "Installed opencode-tasks $version from $Ref"
Write-Host "  $link -> $gui"
Get-ChildItem -LiteralPath $gui |
  Where-Object { $_.Name -in $files } |
  Get-FileHash -Algorithm SHA256 |
  Format-Table -AutoSize
Write-Host "Restart OpenCode Desktop and choose Enable if it asks (server-write)."
