# Stop this checkout's Desktop app before a build deletes the tree it runs from.
#
# start-desktop.bat launches Electron from the per-version cache under
# %LOCALAPPDATA% (see prepare-desktop-electron.bat) and passes this checkout's
# apps\desktop as the application path, so the executable path belongs to that
# cache and is shared by every checkout using the same Electron version. Only the
# command line names this instance: matching the image path is why the build once
# stopped nothing and then failed while removing apps\desktop\.desktop-build.
#
# The app has to be gone first because the launcher's cmd.exe redirects
# desktop.log into that directory and holds it open; `pnpm run clean` cannot
# delete the directory while it does.
#
# -DryRun reports what would be stopped and changes nothing. It exists because
# this predicate is invisible from the outside: the launcher moved Electron out
# of the checkout once already, and the build went on believing it had stopped an
# app that was still running.
#
# Exits 1 only when an instance of this checkout survives the stop, which is the
# one outcome the build must not continue past into clean.

param(
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

$repository = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$application = [System.IO.Path]::GetFullPath((Join-Path $repository 'apps\desktop'))
$log = Join-Path $application '.desktop-build\development\desktop.log'

# A literal substring, not a wildcard pattern: repository paths may contain
# characters a pattern would read as syntax. One match must still count as a
# match, so every caller wraps this in @() instead of reading .Count here: a
# function's output is unrolled, and .Count on the single object is $null.
function Get-ApplicationProcesses {
    Get-CimInstance Win32_Process -Filter "Name='electron.exe'" |
        Where-Object { $null -ne $_.CommandLine -and $_.CommandLine.Contains($application) }
}

$running = @(Get-ApplicationProcesses)
if ($DryRun) {
    if ($running.Count -eq 0) { Write-Host '[build] no Electron process of this checkout is running' }
    foreach ($process in $running) {
        Write-Host ("[build] would stop pid {0}: {1}" -f $process.ProcessId, $process.CommandLine)
    }
    exit 0
}

if ($running.Count -gt 0) {
    Write-Host ("[build] Stopping {0} Electron process(es) of this checkout..." -f $running.Count)
    $remaining = @(Get-ApplicationProcesses)
    # A transient stop failure (a process already exiting, or a handle released a
    # moment late) used to fail the whole build after one 10 second wait. Retry
    # the force stop and wait in three short rounds, and keep the diagnostic when
    # a process still survives: which PID and command line refused to go.
    for ($round = 1; $round -le 3; $round += 1) {
        $current = @(Get-ApplicationProcesses)
        foreach ($process in $current) {
            try {
                Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop
            } catch {
                $alive = Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
                if ($null -ne $alive) {
                    Write-Host ("[build] Could not stop pid {0}: {1}" -f $process.ProcessId, $_.Exception.Message)
                }
            }
        }
        # The renderers exit with their main process, so a pid that has already
        # gone is success; one that survives is reported after the rounds end.
        for ($attempt = 0; $attempt -lt 20; $attempt += 1) {
            Start-Sleep -Milliseconds 250
            if (@(Get-ApplicationProcesses).Count -eq 0) { break }
        }
        $remaining = @(Get-ApplicationProcesses)
        if ($remaining.Count -eq 0) { break }
        if ($round -lt 3) {
            Write-Host ("[build] {0} Electron process(es) still running after stop attempt {1}/3; retrying..." -f $remaining.Count, $round)
        }
    }
    if ($remaining.Count -gt 0) {
        Write-Host ("[build] {0} Electron process(es) of this checkout are still running after 3 stop attempts." -f $remaining.Count)
        foreach ($process in $remaining) {
            $commandLine = if ($null -eq $process.CommandLine) { '<no command line>' } else { $process.CommandLine }
            if ($commandLine.Length -gt 500) { $commandLine = $commandLine.Substring(0, 500) + '...' }
            Write-Host ("[build]   pid {0}: {1}" -f $process.ProcessId, $commandLine)
        }
        exit 1
    }
}

# cmd.exe releases the log only after the app it started is gone, and the clean
# step deletes the directory holding it. Best effort: the wait is 30 seconds
# because the handle is not always the launcher's - an orphaned child that
# inherited the launcher's stdout, or a scanner still reading the file, holds it
# for a while after the app is gone. If it outlives the wait, say so and name the
# file: clean will fail on it, and this line is what makes that failure read as
# "a leftover handle" instead of a bare EBUSY from somewhere in the build.
$released = $false
for ($attempt = 0; $attempt -lt 120; $attempt += 1) {
    if (-not (Test-Path -LiteralPath $log)) { $released = $true; break }
    try {
        $handle = [System.IO.File]::Open($log, 'Open', 'ReadWrite', 'None')
        $handle.Close()
        $released = $true
        break
    } catch {
        # Still held; wait for it to be released.
        Start-Sleep -Milliseconds 250
    }
}
if (-not $released) {
    Write-Host ("[build] Still locked after 30s: {0}" -f $log)
    Write-Host '[build] The clean step retries, and fails if the handle outlives its retries.'
}

exit 0
