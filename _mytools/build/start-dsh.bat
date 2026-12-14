@echo off
setlocal
chcp 65001 >nul

rem Resolve the Harness home before changing cwd so the plugin sync and the
rem background service agree when DSH_HOME is blank, tilde-based, or relative.
set "DSH_HOME_DIR="
for /f "tokens=*" %%A in ("%DSH_HOME%") do set "DSH_HOME_DIR=%%A"
if not defined DSH_HOME_DIR set "DSH_HOME_DIR=%USERPROFILE%\.dsh"
if "%DSH_HOME_DIR:~0,1%"=="~" set "DSH_HOME_DIR=%USERPROFILE%%DSH_HOME_DIR:~1%"
for %%I in ("%DSH_HOME_DIR%") do set "DSH_HOME=%%~fI"

rem This script lives in _mytools\build; run from the repository root, which is
rem where the built CLI resolves its own relative paths.
cd /d "%~dp0..\.."

rem Logitech G HUB starts this batch with stdout and stderr already closed, and
rem cmd.exe terminates on the first console write while both are unusable (a G4
rem macro press died on ensure-plugin-modules.bat's "[plugins] ..." line before the
rem service was ever started). One usable stream is enough, so re-run this script
rem once with stderr on a log file under %TEMP% and let that copy do the launch.
rem stdout stays on the console, which keeps the status messages and the pauses
rem working when the script is started from Explorer or a terminal.
if "%~1"=="redirected" goto :streamsReady
set "DSH_ERR_LOG=%TEMP%\dsh-web-stderr.log"
copy /y nul "%DSH_ERR_LOG%" >nul 2>&1
if errorlevel 1 set "DSH_ERR_LOG=%TEMP%\dsh-web-stderr-%RANDOM%.log"
call "%~f0" redirected %* 2> "%DSH_ERR_LOG%"
set "DSH_LAUNCH_EXIT=%errorlevel%"
exit /b %DSH_LAUNCH_EXIT%

:streamsReady
if "%~1"=="redirected" shift

rem ============================================================
rem Start DSH Web.
rem
rem Launch order: the locally built checkout, then the globally installed dsh
rem CLI, then npx.
rem
rem The local checkout always starts from its built output
rem (apps\cli\lib\bin.js) under plain node. Starting the same tree through tsx
rem (`pnpm dsh web`) puts two module planes in one process: profile plugin
rem entries resolve to packages\*\lib, while tsconfig `paths` rewrite their bare
rem package imports to packages\*\src. The tool registry and the agent loop then
rem hold different @deepseek-ai/dsh-tools module instances, so every tool call
rem fails with "Cannot read properties of undefined (reading 'prepare')" and the
rem turn ends before any tool result is recorded.
rem
rem Run build.bat after pulling or editing packages\*, then run this script.
rem
rem Usage: start-dsh.bat [port]   (default port 3080)
rem The status window may be closed after the service starts.
rem The current launch log is dsh-web.log next to this script; when a running
rem service still holds that file, the launch uses dsh-web-<random>.log instead.
rem Use stop-dsh.bat [port] to stop the service.
rem This script lives in _mytools\build inside the repository.
rem ============================================================

rem Remove injected launch variables that can interfere with the pnpm shim.
set "NODE_OPTIONS="
set "CODEBUDDY_SESSION_ID="
set "CLAUDE_SESSION_ID="
rem Ambient Git indexed configuration from a parent agent host (Codex exports
rem GIT_CONFIG_COUNT with GIT_CONFIG_KEY_n / GIT_CONFIG_VALUE_n) breaks every git
rem this tree spawns: the harness subprocess credential scrub drops names matching
rem /KEY/i, so the keys disappear while the count and values survive, and git
rem exits 128 with "error: missing config key GIT_CONFIG_KEY_0". The pet Git page
rem then reports the working directory as not being inside a repository.
rem Clear the whole family so the harness and every child see a normal git.
for /f "delims==" %%V in ('set GIT_CONFIG_ 2^>nul') do set "%%V="

rem Clear stale npm/npx injects inherited from a parent npm process. They make
rem npm's launcher resolve itself against this repository root, where
rem node_modules\npm does not exist, crashing with MODULE_NOT_FOUND for
rem ...\node_modules\npm\bin\npm-prefix.js / npx-cli.js in dsh-web.log.
rem Registry etc. still comes from the user .npmrc, so this is safe to clear.
for /f "delims==" %%V in ('set ^| findstr /b /i "NPM_ npm_config_ npm_execpath npm_command npm_lifecycle_ npm_package_json npm_node_execpath"') do set "%%V="

rem Resolve the repository root from this script's location (_mytools\build).
for %%I in ("%~dp0..\..") do set "DSH_REPO=%%~fI"
set "DSH_LOG=%~dp0dsh-web.log"
set "DSH_PORT=3080"
if not "%~1"=="" set "DSH_PORT=%~1"
for /f "delims=0123456789" %%A in ("%DSH_PORT%") do goto :invalidPort
if %DSH_PORT% LSS 1 goto :invalidPort
if %DSH_PORT% GTR 65535 goto :invalidPort
rem Arguments are passed to the service script individually, so a port can be
rem appended without re-quoting the whole command line.
set "DSH_WEB_ARGS=web --no-open --port %DSH_PORT%"

rem Out-of-tree plugins this launcher enables on the web profile before every
rem start (see :ensureLocalPlugins): the usage & balance card on the settings
rem page and the fish-tank aquarium overlay. Space-separated directory names
rem under Plugins\; add one here when a new profile plugin joins.
set "DSH_LOCAL_PLUGINS=deepseek-usage dsh-fish-tank dsh-littleIcon dsh-temp-space"

rem Back up this machine's DSH and Codex conversation records once per launch. The
rem worker keeps one snapshot per day, so a second start the same day only
rem refreshes it; a missing node or a failed copy is reported and never blocks
rem the launch.
call "%~dp0..\backup\backup-chats.bat"

rem The out-of-tree plugins import @deepseek-ai/schemastery from their own
rem directory; link the vendored copy so a profile can load them on this machine.
call "%~dp0ensure-plugin-modules.bat"
if errorlevel 1 goto :pluginFailure

rem Link the personal skills under _mytools\skills into %DSH_HOME%\skills.
rem The link keeps one copy of each skill: the repository source stays the only one.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ensure-skills.ps1"
if errorlevel 1 echo [dsh] WARNING: personal skills could not be linked.

rem The Windows sandbox labels this checkout Low, and an executable inherits the
rem label of the directory it was built in. The CUA helper is built inside the
rem checkout, so without this it starts Low and cannot read a normal target
rem window (UIPI). Give its output directory an explicit High label; every
rem rebuild inherits it. Idempotent, and silent when the helper was never built.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0fix-cua-integrity.ps1"
if errorlevel 1 echo [dsh] WARNING: CUA helper integrity label could not be set.

rem Prepare the official Blender MCP server the profile registers globally
rem (mcp__blender__* tools in every session). Idempotent: exits at once when
rem the entry already exists; a failed download only warns.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ensure-blender-mcp.ps1"
if errorlevel 1 echo [dsh] WARNING: Blender MCP server could not be prepared; blender tools will be missing.

rem The launching cmd.exe holds the log file open for the whole life of the service
rem it started (start-dsh-service.vbs redirects the service output there), so while
rem a service is running the redirection below cannot open this path and cmd.exe
rem exits without ever running node. Fall back to a per-launch log then, and prune
rem fallback logs older than a day.
copy /y nul "%DSH_LOG%" >nul 2>&1
if errorlevel 1 set "DSH_LOG=%~dp0dsh-web-%RANDOM%.log"
forfiles /p "%~dp0." /m "dsh-web-*.log" /d -1 /c "cmd /c del @path" >nul 2>&1

rem ---- Prefer the locally built checkout ----
if not exist "%DSH_REPO%\node_modules" goto :needsBuild
if not exist "%DSH_REPO%\apps\cli\lib\bin.js" goto :needsBuild
if not exist "%DSH_REPO%\apps\cli\lib\profile-boot.js" goto :needsBuild
if not exist "%DSH_REPO%\apps\web\dist\index.html" goto :needsBuild
if not exist "%DSH_REPO%\apps\web\dist\.dsh-build-revision" goto :needsBuild
set "BUILT_REVISION="
set /p BUILT_REVISION=<"%DSH_REPO%\apps\web\dist\.dsh-build-revision"
set "CURRENT_REVISION="
for /f "delims=" %%H in ('git -C "%DSH_REPO%" rev-parse HEAD 2^>nul') do set "CURRENT_REVISION=%%H"
if not defined CURRENT_REVISION goto :needsBuild
if /i not "%BUILT_REVISION%"=="%CURRENT_REVISION%" goto :needsBuild
call :findPnpm
call :findNode
if not defined NODE_CMD goto :missingNode
goto :local

:needsBuild
echo [dsh] The local checkout is not built yet.
echo [dsh] Run "%~dp0build.bat" once, then start this script again.
goto :fallback

:missingNode
echo [dsh] Node.js was not found, so the local build cannot be started.
echo [dsh] Install Node.js (see package.json engines) or add it to PATH.
goto :fallback

:local
echo [dsh] Using the local build: %DSH_REPO%\apps\cli\lib\bin.js
echo [dsh] node command: %NODE_CMD%
call :ensureLocalPlugins local
if errorlevel 1 goto :pluginFailure
echo.
echo [dsh] Starting the service in the background (no browser)...
wscript "%~dp0start-dsh-service.vbs" "%DSH_LOG%" "%DSH_REPO%" "%NODE_CMD%" "apps\cli\lib\bin.js" %DSH_WEB_ARGS%
if errorlevel 1 goto :launchFailure
echo.
echo [dsh] Launch requested. This window can now be closed.
echo [dsh] URL: http://127.0.0.1:%DSH_PORT%/  (the token link is in the log)
echo [dsh] Log: %DSH_LOG%
echo [dsh] Stop: run stop-dsh.bat %DSH_PORT%
pause
exit /b 0

:fallback
rem Prefer the globally installed dsh CLI over a registry download: the npm
rem registry fetch is slow and the launch environment can break npm's launcher.
if exist "%APPDATA%\npm\dsh.cmd" (
    echo [dsh] Using the globally installed dsh CLI instead.
    echo.
    call :ensureLocalPlugins global
    if errorlevel 1 goto :pluginFailure
    echo.
    echo [dsh] Starting the service in the background ^(no browser^)...
    wscript "%~dp0start-dsh-service.vbs" "%DSH_LOG%" "%DSH_REPO%" "%APPDATA%\npm\dsh.cmd" %DSH_WEB_ARGS%
    if errorlevel 1 goto :launchFailure
    echo.
    echo [dsh] Launch requested. This window can now be closed.
    echo [dsh] Log: %DSH_LOG%
    pause
    exit /b 0
)
echo [dsh] Local build and global dsh unavailable; falling back to npx.
call :ensureLocalPlugins npx
if errorlevel 1 goto :pluginFailure
echo.
echo [dsh] Starting the service in the background (no browser)...
wscript "%~dp0start-dsh-service.vbs" "%DSH_LOG%" "%DSH_REPO%" "npx.cmd" --yes @deepseek-ai/dsh %DSH_WEB_ARGS%
if errorlevel 1 goto :launchFailure
echo.
echo [dsh] Launch requested. This window can now be closed. Log: %DSH_LOG%
pause
exit /b 0

:invalidPort
echo [dsh] Port must be an integer from 1 through 65535.
pause
exit /b 1

:pluginFailure
echo [dsh] Out-of-tree plugin setup failed. Fix the [plugins] error above.
pause
exit /b 1

:launchFailure
echo [dsh] The hidden launcher failed to start DSH Web.
pause
exit /b 1

rem ============================================================
rem Locate pnpm; Explorer launches may have a different PATH.
rem Sets PNPM_CMD, or leaves it unset when no candidate exists.
rem ============================================================
:findPnpm
set "PNPM_CMD="
rem 1) Available on PATH.
where pnpm >nul 2>&1
if not errorlevel 1 ( set "PNPM_CMD=pnpm.cmd" & exit /b 0 )
rem 2) Global npm directory.
if exist "%APPDATA%\npm\pnpm.cmd" ( set "PNPM_CMD=%APPDATA%\npm\pnpm.cmd" & exit /b 0 )
rem 3) WorkBuddy managed Node directories.
for /d %%D in ("%USERPROFILE%\.workbuddy\binaries\node\versions\*") do (
    if exist "%%D\pnpm.cmd" ( set "PNPM_CMD=%%D\pnpm.cmd" & exit /b 0 )
)
rem 4) Repo-local pnpm tool install (.pnpm-tools\node_modules\.bin\pnpm.cmd).
if exist "%DSH_REPO%\.pnpm-tools\node_modules\.bin\pnpm.cmd" (
    set "PNPM_CMD=%DSH_REPO%\.pnpm-tools\node_modules\.bin\pnpm.cmd"
    exit /b 0
)
exit /b 1

rem ============================================================
rem Locate node.exe. Prefer the interpreter that ships beside the resolved
rem pnpm, so the launcher and the build stay on one Node version.
rem Sets NODE_CMD, or leaves it unset when no candidate exists.
rem ============================================================
:findNode
set "NODE_CMD="
rem 1) Beside pnpm; npm's global prefix and WorkBuddy node directories carry it.
if defined PNPM_CMD for %%D in ("%PNPM_CMD%") do if exist "%%~dpDnode.exe" ( set "NODE_CMD=%%~dpDnode.exe" & exit /b 0 )
rem 2) Available on PATH.
where node >nul 2>&1
if not errorlevel 1 for /f "delims=" %%P in ('where node') do ( set "NODE_CMD=%%P" & exit /b 0 )
rem 3) Standard Windows install locations.
if exist "%ProgramFiles%\nodejs\node.exe" ( set "NODE_CMD=%ProgramFiles%\nodejs\node.exe" & exit /b 0 )
if exist "%ProgramFiles(x86)%\nodejs\node.exe" ( set "NODE_CMD=%ProgramFiles(x86)%\nodejs\node.exe" & exit /b 0 )
rem 4) WorkBuddy managed Node directories.
for /d %%D in ("%USERPROFILE%\.workbuddy\binaries\node\versions\*") do (
    if exist "%%D\node.exe" ( set "NODE_CMD=%%D\node.exe" & exit /b 0 )
)
exit /b 1

rem ============================================================
rem Ensure the out-of-tree plugins are registered in the web profile.
rem `dsh plugin add` is idempotent: when the plugin is already registered it
rem resolves "Already up to date" and reconciles to a no-op, and when the
rem profile is fresh or was reset it installs the package and appends the
rem dsh.profile.bundles row the loader mounts at boot. Running it on every
rem start self-heals any half-registered state.
rem %1 = local | global | npx, matching how this script resolved dsh.
rem The plugin list is DSH_LOCAL_PLUGINS: directory names under Plugins\.
rem ============================================================
:ensureLocalPlugins
set "PLUGIN_MODE=%~1"
set "PLUGIN_ANY_FAILED="
rem Fill in whatever this machine's web profile is missing from the shared
rem baseline (_mytools\build\profile-plugins.json) before the registration below
rem adds its own links. Idempotent, so a satisfied profile costs one file read; a
rem slow or offline machine keeps the plugin set it had and still launches.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ensure-profile-plugins.ps1" -Profile web
if errorlevel 1 echo [dsh] WARNING: profile plugins not reconciled - see _mytools\build\profile-plugins.json
if "%PLUGIN_MODE%"=="local" goto :pluginsLocal
if "%PLUGIN_MODE%"=="global" goto :pluginsRegister
echo [dsh] WARNING: cannot auto-register the plugins while launching through npx. Run this once in a terminal:
for %%P in (%DSH_LOCAL_PLUGINS%) do echo [dsh]   dsh plugin --profile web add file:%~dp0..\Plugins\%%P
call "%~dp0sync-plugins.bat" web
exit /b %errorlevel%

:pluginsLocal
rem Registration runs the built CLI: the same entry this launcher starts.
if not defined PNPM_CMD goto :pluginsNoPnpm
for %%D in ("%PNPM_CMD%") do set "PNPM_BIN_DIR=%%~dpD"
if defined PNPM_BIN_DIR set "PATH=%PNPM_BIN_DIR%;%PATH%"
goto :pluginsRegister

:pluginsNoPnpm
echo [dsh] WARNING: pnpm was not found; skipping the plugin registration.
call "%~dp0sync-plugins.bat" web
exit /b %errorlevel%

:pluginsRegister
if "%PLUGIN_MODE%"=="local" pushd "%DSH_REPO%"
for %%P in (%DSH_LOCAL_PLUGINS%) do call :registerOnePlugin %%P
if "%PLUGIN_MODE%"=="local" popd
call "%~dp0sync-plugins.bat" web
if errorlevel 1 set "PLUGIN_ANY_FAILED=1"
if not defined PLUGIN_ANY_FAILED goto :pluginsEnabled
echo [dsh] WARNING: one or more plugin registrations failed; web will start without those.
exit /b 1

:pluginsEnabled
echo [dsh] out-of-tree plugins: enabled.
exit /b 0

rem ============================================================
rem Register one plugin directory into the web profile.
rem %1 = directory name under Plugins\. Warns and records failure when the
rem source is missing; a nonzero add exit records failure too.
rem ============================================================
:registerOnePlugin
set "PLUGIN_DIR=%~dp0..\Plugins\%~1"
set "PLUGIN_URL=file:%PLUGIN_DIR:\=/%"
if not exist "%PLUGIN_DIR%\package.json" (
    echo [dsh] WARNING: plugin source missing at %PLUGIN_DIR%; web will start without it.
    set "PLUGIN_ANY_FAILED=1"
    goto :eof
)
echo [dsh] %~1 plugin: registering in the web profile (idempotent)...
if "%PLUGIN_MODE%"=="local" goto :registerOneLocal
call "%APPDATA%\npm\dsh.cmd" plugin --profile web add "%PLUGIN_URL%"
if errorlevel 1 set "PLUGIN_ANY_FAILED=1"
goto :eof

:registerOneLocal
"%NODE_CMD%" "apps\cli\lib\bin.js" plugin --profile web add "%PLUGIN_URL%"
if errorlevel 1 set "PLUGIN_ANY_FAILED=1"
goto :eof
