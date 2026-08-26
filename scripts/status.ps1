<#
.SYNOPSIS
    Braniac lifecycle: status.

.DESCRIPTION
    Thin wrapper around scripts/braniac.mjs. See scripts/lib/invoke-braniac.ps1.
#>

. (Join-Path $PSScriptRoot 'lib/invoke-braniac.ps1')
Invoke-Braniac -Command 'status'
