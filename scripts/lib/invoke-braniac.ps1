<#
.SYNOPSIS
    Shared entry point for the Braniac PowerShell lifecycle wrappers.

.DESCRIPTION
    Every wrapper delegates to scripts/braniac.mjs so there is exactly one
    implementation of the lifecycle contract. The wrappers add nothing except a
    Node availability check and a correct exit code, which keeps the Windows
    surface and the cross-platform npm scripts from drifting apart.

    Nothing here terminates processes, deletes data, or prints configuration
    values.
#>

function Invoke-Braniac {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)]
        [ValidateSet('install', 'start', 'stop', 'status', 'doctor', 'dev')]
        [string] $Command
    )

    $repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
    $cli = Join-Path $repoRoot 'scripts/braniac.mjs'

    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        Write-Error 'Node.js was not found on PATH. Install Node 20.11 or newer and re-run.'
        exit 1
    }

    if (-not (Test-Path -LiteralPath $cli)) {
        Write-Error "Braniac CLI not found at $cli"
        exit 1
    }

    # Note: `start` leaves a detached runtime behind, and Windows hands every
    # inheritable handle of this process down to it. Running these wrappers
    # interactively is unaffected, but a caller that *pipes* start.ps1 will not
    # observe end-of-output until Braniac is stopped. Automation should call
    # `node scripts/braniac.mjs start` (or `npm start`) directly, which does not
    # have that behaviour.
    & node $cli $Command
    exit $LASTEXITCODE
}
