#requires -Version 7.0
<#
Publishes the two public packages of this repository, in order, from verified tarballs.

- publish-first.ps1 (interactive): only packages that do not exist on npm yet. An existing package
  never goes through here: publishing it locally would drop the provenance of its previous version.
- -PackOnly (gates job): packs and verifies the tarballs; it needs neither npm nor the registry.
- -Trusted (publish job): publishes those tarballs with OIDC and skips versions that already exist.

Dry run unless -Execute. Nothing is published until every package has passed the preflight.
#>
[CmdletBinding()]
param(
  [switch]$Execute,
  [switch]$Trusted,
  [switch]$Resume,
  [switch]$PackOnly,
  [string]$ExpectedVersion,
  [string]$ArtifactDirectory,
  [string]$Registry = 'https://registry.npmjs.org/',
  # How long a published package may take to be served before the next one goes out.
  [ValidateRange(0, 3600)][int]$AvailabilityTimeoutSeconds = 900,
  [ValidateRange(0, 60)][int]$AvailabilityPollSeconds = 10
)
$ErrorActionPreference = 'Stop'
$env:NODE_OPTIONS = '--max-old-space-size=8192'
$root = Split-Path -Parent $PSScriptRoot
# Folders under packages/. create-meeko goes last: the projects it creates pin the core of its version.
$packages = @('meeko', 'create-meeko')
$Registry = $Registry.TrimEnd('/') + '/'

if ($PackOnly -and ($Execute -or $Trusted -or $Resume)) { throw '-PackOnly cannot be combined with -Execute, -Trusted or -Resume.' }
if ($Trusted -and $Resume) { throw '-Trusted already skips published versions; -Resume is for the interactive first publication.' }

# Returns the JSON document, or $null only for HTTP 404: a network or authentication failure must
# never look like a missing version.
function Get-RegistryDocument([string]$Path) {
  try {
    return Invoke-RestMethod -Uri ($Registry + $Path) -TimeoutSec 30
  } catch {
    if ($_.Exception.Response.StatusCode.value__ -eq 404) { return $null }
    throw
  }
}

# 'published', 'missing-version' (the package exists, this version does not) or 'new-package'.
function Get-RegistryState([string]$Name, [string]$Version) {
  $escapedName = [uri]::EscapeDataString($Name)
  $metadata = Get-RegistryDocument "$escapedName/$([uri]::EscapeDataString($Version))"
  if ($null -ne $metadata) {
    if ($metadata.version -ne $Version) { throw "Unexpected registry response for $Name@$Version" }
    return 'published'
  }
  # The root document, not a dist-tag: a package published only under `next` has no `latest` and still exists.
  $package = Get-RegistryDocument $escapedName
  if ($null -eq $package) { return 'new-package' }
  if ($package.name -ne $Name) { throw "Unexpected registry response for $Name" }
  return 'missing-version'
}

# npm publishes ready tarballs and must not read the configuration of the checkout:
# every npm command runs from the temporary folder, and the tarballs travel as absolute paths.
# On Windows, npm.ps1 rebuilds its arguments from the text of the calling statement, and inside this
# function it finds none: npm.cmd (an application, like npm on Linux and macOS) takes them as given.
function Invoke-Npm {
  $name = if ($IsWindows) { 'npm.cmd' } else { 'npm' }
  $npm = (Get-Command $name -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
  Push-Location -LiteralPath ([IO.Path]::GetTempPath())
  try { & $npm @args } finally { Pop-Location }
}

# Tells "not logged in" from "could not ask". Only the npm error code is echoed, never its details.
function Assert-NpmSession {
  $ErrorActionPreference = 'Continue'
  $output = @(Invoke-Npm whoami --registry $Registry 2>&1 | ForEach-Object { "$_" })
  if ($LASTEXITCODE -eq 0) {
    Write-Host "npm user: $($output[-1])"
    return
  }
  if ($output -match 'E401|ENEEDAUTH') { throw 'There is no npm session: the maintainer must run npm login first. This script stores no tokens.' }
  $code = @($output -match 'npm (error|ERR!) code') | Select-Object -First 1
  throw "Could not verify the npm session, and logging in may not solve it ($code)."
}

# What npm will receive: a tarball with another identity or an unresolved workspace range cannot be fixed later.
function Assert-Tarball([string]$Path, $Manifest) {
  if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Missing tarball: $Path" }
  # Relative path: GNU tar reads a colon in the file name as a remote host.
  Push-Location -LiteralPath (Split-Path -Parent $Path)
  try {
    $raw = (& tar -xzOf (Split-Path -Leaf $Path) package/package.json) -join "`n"
    if ($LASTEXITCODE -ne 0) { throw "Could not read the manifest of $Path" }
  } finally { Pop-Location }
  $packed = $raw | ConvertFrom-Json
  if ($packed.name -ne $Manifest.name -or $packed.version -ne $Manifest.version) { throw "$Path contains $($packed.name)@$($packed.version), expected $($Manifest.name)@$($Manifest.version)." }
  if ($packed.private) { throw "$Path is private." }
  if ($raw -match '"(workspace|catalog):') { throw "$Path contains an unresolved workspace or catalog range." }
}

# `npm publish` ends before npm serves the version: until then, installing it is a 404. The registry may also fail
# for a moment here, and the package is already published, so only the time limit ends the wait.
function Wait-RegistryVersion([string]$Name, [string]$Version) {
  $clock = [Diagnostics.Stopwatch]::StartNew()
  while ($true) {
    $state = try { Get-RegistryState $Name $Version } catch { 'unknown: the registry did not answer' }
    if ($state -eq 'published') {
      Write-Host "$Name@$Version can be installed after $([int]$clock.Elapsed.TotalSeconds) s."
      return $true
    }
    if ($clock.Elapsed.TotalSeconds -ge $AvailabilityTimeoutSeconds) { return $false }
    Start-Sleep -Seconds $AvailabilityPollSeconds
  }
}

function Write-RegistryInventory($Items) {
  foreach ($item in $Items) {
    $state = try { Get-RegistryState $item.name $item.version } catch { 'unknown: the registry did not answer' }
    Write-Host "  $($item.name)@$($item.version): $state"
  }
}

Push-Location -LiteralPath $root
try {
  if ($Trusted) {
    # A dry run (no -Execute) also runs from a branch or a pull request: it rehearses the publish job without a tag.
    $tagged = $env:GITHUB_REF_TYPE -eq 'tag' -and $env:GITHUB_REF_NAME -eq "v$ExpectedVersion"
    if (!$ExpectedVersion -or $env:GITHUB_ACTIONS -ne 'true' -or ($Execute -and !$tagged)) {
      throw 'Trusted publishing requires GitHub Actions and the matching approved version tag.'
    }
    if (!$ArtifactDirectory) { throw 'Trusted publishing requires -ArtifactDirectory with the tarballs that passed the gates.' }
  } elseif (!$PackOnly) {
    $dirty = & git --no-optional-locks status --porcelain
    if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Commit and review all release changes first; the working tree must be clean.' }
    $head = & git rev-parse HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the current commit.' }
    Write-Host "Commit: $head"
    if ($Execute) {
      & git merge-base --is-ancestor HEAD origin/main
      if ($LASTEXITCODE -ne 0) { throw 'The commit is not on origin/main: only an approved commit that passed CI is published. A dry run works from any commit.' }
    }
    Assert-NpmSession
  }
  if (!$PackOnly) {
    $npmVersion = Invoke-Npm --version
    if ($LASTEXITCODE -ne 0 -or [version]($npmVersion -replace '-.*$', '') -lt [version]'11.5.1') { throw 'npm >=11.5.1 is required.' }
  }

  $manifests = @($packages | ForEach-Object {
      $manifest = Get-Content -Raw -LiteralPath "packages/$_/package.json" | ConvertFrom-Json
      $manifest | Add-Member -NotePropertyName folder -NotePropertyValue $_ -PassThru
    })
  $version = $manifests[0].version
  if (!$ExpectedVersion) { $ExpectedVersion = $version }
  if ($ExpectedVersion -notmatch '^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$') { throw "Invalid version: $ExpectedVersion" }
  foreach ($manifest in $manifests) {
    if ($manifest.private -or $manifest.version -ne $ExpectedVersion) { throw "Release version mismatch: $($manifest.name) ($($manifest.version))" }
  }
  # A prerelease goes to `next` and never moves `latest`.
  $distTag = if ($version.Contains('-')) { 'next' } else { 'latest' }

  # Preflight every package before touching the registry.
  $pending = @()
  if ($PackOnly) {
    $pending = $manifests
  } else {
    foreach ($manifest in $manifests) {
      $id = "$($manifest.name)@$version"
      $state = Get-RegistryState $manifest.name $version
      if ($state -eq 'published') {
        if (!$Trusted -and !$Resume) { throw "$id already exists. If an earlier run stopped halfway, inspect the registry and rerun with -Resume." }
        Write-Host "Already published; skipping $id"
      } elseif ($Trusted) {
        if ($state -eq 'new-package') { throw "$($manifest.name) does not exist on npm and has no Trusted Publisher yet: publish it first with publish-first.ps1. Nothing was published." }
        $pending += $manifest
      } elseif ($state -eq 'missing-version') {
        Write-Host "Left to the trusted workflow, to keep its provenance: $id"
      } else {
        $pending += $manifest
      }
    }
  }

  $artifacts = @()
  if ($Trusted) {
    # The publish job only receives tarballs: it installs nothing and runs no project code.
    $ArtifactDirectory = (Resolve-Path -LiteralPath $ArtifactDirectory).Path
  } else {
    if (!$ArtifactDirectory) { $ArtifactDirectory = Join-Path ([IO.Path]::GetTempPath()) ('meeko-release-' + [guid]::NewGuid().ToString('N')) }
    New-Item -ItemType Directory -Force -Path $ArtifactDirectory | Out-Null
    $ArtifactDirectory = (Resolve-Path -LiteralPath $ArtifactDirectory).Path
  }
  # Every artifact must be ready before the first registry mutation. bun pm pack resolves workspace:* and catalog:.
  foreach ($manifest in $pending) {
    $folder = $manifest.folder
    if (!$Trusted) {
      & bun pm pack --cwd "packages/$folder" --destination $ArtifactDirectory
      if ($LASTEXITCODE -ne 0) { throw "Packing failed: $folder. Nothing was published." }
    }
    # The name bun pm pack gives the tarball: @meekojs/meeko -> meekojs-meeko-<version>.tgz, create-meeko -> create-meeko-<version>.tgz.
    $tarball = ($manifest.name -replace '^@', '') -replace '/', '-'
    $path = Join-Path $ArtifactDirectory "$tarball-$version.tgz"
    Assert-Tarball $path $manifest
    $artifacts += [pscustomobject]@{ name = $manifest.name; version = $version; path = $path }
  }
  if ($PackOnly) {
    Write-Host "Packed $($artifacts.Count) tarballs: $ArtifactDirectory"
    return
  }

  $retry = if ($Trusted) { 'rerun this workflow' } else { 'rerun with -Resume' }
  $previous = $null
  foreach ($artifact in $artifacts) {
    # The projects create-meeko makes pin the core of its version: it cannot go out before that core can be installed.
    if ($Execute -and $previous -and !(Wait-RegistryVersion $previous.name $version)) {
      throw "$($previous.name)@$version was published, but npm does not serve it after $AvailabilityTimeoutSeconds s, so $($artifact.name) was not published. Wait until $Registry$([uri]::EscapeDataString($previous.name))/$version answers and $retry."
    }
    $previous = $artifact
    $arguments = @('publish', $artifact.path, '--access', 'public', '--tag', $distTag, '--registry', $Registry)
    # publishConfig asks for provenance; only an explicit flag overrides it outside OIDC. A dry run gets no
    # OIDC token (that job has no id-token permission), so it never asks for provenance.
    if ($Trusted -and $Execute) { $arguments += '--provenance' } else { $arguments += '--provenance=false' }
    if (!$Execute) { $arguments += '--dry-run' }
    # npm handles interactive 2FA/OTP on the console. Never capture its output or pass credentials as arguments.
    Invoke-Npm @arguments
    if ($LASTEXITCODE -ne 0) {
      if (!$Execute) { throw "Dry run failed: $($artifact.name)@$version. Nothing was published." }
      Write-Host 'Publication stopped. Registry state:'
      Write-RegistryInventory $artifacts
      throw "Publication failed: $($artifact.name)@$version. A published version is immutable: inspect the state above, fix the cause and $retry."
    }
  }
  $outcome = if ($Execute) { "published $($artifacts.Count) packages" } else { "dry run of $($artifacts.Count) packages, nothing was published" }
  Write-Host "Completed: $outcome (trusted=$Trusted, dist-tag=$distTag); artifacts: $ArtifactDirectory"
} finally { Pop-Location }
