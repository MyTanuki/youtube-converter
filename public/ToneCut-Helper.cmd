@echo off
REM ======================================================================
REM  ToneCut Helper launcher for Windows (plain cmd.exe).
REM  Everything is kept inside %LOCALAPPDATA%\ToneCut. Nothing is installed
REM  system-wide and no administrator rights are needed.
REM
REM  Normal double-click run: sets everything up, copies this file to
REM  %LOCALAPPDATA%\ToneCut\ToneCut-Helper.cmd and registers a "tonecut:"
REM  link type for the current user (HKCU only), so the ToneCut web page can
REM  start the helper by itself next time. The link launcher ignores any
REM  data in the link; it only ever runs this file with the word "background".
REM
REM  ToneCut-Helper.cmd background   start the helper quietly (used by the page)
REM  ToneCut-Helper.cmd uninstall    remove the "tonecut:" link type
REM  To remove everything else, delete the folder shown by "uninstall".
REM
REM  Test overrides: TONECUT_HOME (folder), TONECUT_PORT (port),
REM                  TONECUT_NOOPEN=1 (do not open the browser),
REM                  TONECUT_PROTOCOL (link type name, default tonecut),
REM                  TONECUT_SITE (where to fetch tonecut-helper.mjs from),
REM                  TONECUT_IDLE_MINUTES (background auto-exit, default 120).
REM  This file must stay pure ASCII with CRLF line endings.
REM ======================================================================
setlocal EnableExtensions
title ToneCut Helper

set "SITE=https://mytanuki.github.io/youtube-converter"
if defined TONECUT_SITE set "SITE=%TONECUT_SITE%"
set "NODE_VER=v24.16.0"
REM SHA-256 of the official zips, from https://nodejs.org/dist/v24.16.0/SHASUMS256.txt
set "NODE_SHA_X64=edaca9bd58ec8e92037dac4e877d52f6b8f430b81c18b57e264b4e2fb111cd56"
set "NODE_SHA_ARM64=14834611d4c6b3c06054e7007732b90474c16e0b32f395e05b55a571ef71c6d2"
set "YTDLP_BASE=https://github.com/yt-dlp/yt-dlp/releases/latest/download"

set "SELF=%~f0"
set "TC_HOME=%LOCALAPPDATA%\ToneCut"
if defined TONECUT_HOME set "TC_HOME=%TONECUT_HOME%"
set "STABLE=%TC_HOME%\ToneCut-Helper.cmd"
set "PORT=9876"
set "PORT_ARG="
if defined TONECUT_PORT set "PORT=%TONECUT_PORT%"
if defined TONECUT_PORT set "PORT_ARG=--port %TONECUT_PORT%"
set "PROTO=tonecut"
if defined TONECUT_PROTOCOL set "PROTO=%TONECUT_PROTOCOL%"
set "IDLE=120"
if defined TONECUT_IDLE_MINUTES set "IDLE=%TONECUT_IDLE_MINUTES%"

set "MODE=%~1"
set "BG="
if /i "%MODE%"=="background" set "BG=1"

echo %PROTO%| findstr /i /r "^[a-z][a-z0-9]*$" >nul
if errorlevel 1 set "ERRMSG=TONECUT_PROTOCOL must be letters and digits only." & goto :die

if /i "%MODE%"=="uninstall" goto :uninstall

if defined BG goto :nobanner
echo.
echo  ToneCut Helper
echo  ------------------------------------------------------------
echo  Files are kept only in: %TC_HOME%
echo  Nothing is installed system-wide. To uninstall, delete that folder.
echo.
:nobanner

echo %PORT%| findstr /r "^[0-9][0-9]*$" >nul
if errorlevel 1 set "ERRMSG=TONECUT_PORT must be a number." & goto :die
echo %IDLE%| findstr /r "^[0-9][0-9]*$ ^[0-9][0-9]*\.[0-9][0-9]*$" >nul
if errorlevel 1 set "ERRMSG=TONECUT_IDLE_MINUTES must be a number of minutes." & goto :die

REM ---- already running? --------------------------------------------------
netstat -ano | findstr /c:"127.0.0.1:%PORT% " | findstr "LISTENING" >nul
if errorlevel 1 goto :port_free
if defined BG exit /b 0
echo A ToneCut helper is already running on port %PORT%. Nothing more to do.
echo Go back to the ToneCut page and press Connect helper.
if exist "%TC_HOME%\node\node.exe" if exist "%TC_HOME%\yt-dlp.exe" if exist "%TC_HOME%\tonecut-helper.mjs" call :register
if /i not "%TONECUT_NOOPEN%"=="1" start "" "%SITE%/"
echo.
pause
exit /b 0
:port_free

REM ---- curl and tar ship with Windows 10 (1803) and newer ---------------
set "CURL=%SystemRoot%\System32\curl.exe"
if not exist "%CURL%" set "CURL=curl.exe"
"%CURL%" --version >nul 2>nul
if errorlevel 1 set "ERRMSG=curl.exe was not found. It is built into Windows 10 version 1803 and newer. Please update Windows, then run this file again." & goto :die
set "TAR=%SystemRoot%\System32\tar.exe"
if not exist "%TAR%" set "TAR=tar.exe"
"%TAR%" --version >nul 2>nul
if errorlevel 1 set "ERRMSG=tar.exe was not found. It is built into Windows 10 version 1803 and newer. Please update Windows, then run this file again." & goto :die

if not exist "%TC_HOME%" mkdir "%TC_HOME%" >nul 2>nul
if not exist "%TC_HOME%" set "ERRMSG=Could not create the folder %TC_HOME%" & goto :die

if defined BG goto :background

REM ======================================================================
REM  [1/3] Node.js (portable copy, pinned version, checksum verified)
REM ======================================================================
if exist "%TC_HOME%\node\node.exe" goto :node_ready
echo [1/3] First run: downloading Node.js %NODE_VER% - about 30 MB. Please wait...
set "NODE_ZIPNAME=node-%NODE_VER%-win-x64.zip"
set "NODE_WANT=%NODE_SHA_X64%"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "NODE_ZIPNAME=node-%NODE_VER%-win-arm64.zip" & set "NODE_WANT=%NODE_SHA_ARM64%"
if /i "%PROCESSOR_ARCHITEW6432%"=="ARM64" set "NODE_ZIPNAME=node-%NODE_VER%-win-arm64.zip" & set "NODE_WANT=%NODE_SHA_ARM64%"
set "NODE_DIRNAME=%NODE_ZIPNAME:.zip=%"
set "NODE_ZIP=%TC_HOME%\%NODE_ZIPNAME%"
set "NODE_TMP=%TC_HOME%\node-unpack"
if exist "%NODE_ZIP%" del /q "%NODE_ZIP%"
"%CURL%" -L --fail --connect-timeout 20 -o "%NODE_ZIP%" "https://nodejs.org/dist/%NODE_VER%/%NODE_ZIPNAME%"
if errorlevel 1 if exist "%NODE_ZIP%" del /q "%NODE_ZIP%"
if not exist "%NODE_ZIP%" set "ERRMSG=Downloading Node.js failed. Check your internet connection, then run this file again." & goto :die
call :verify "%NODE_ZIP%" "%NODE_WANT%"
if errorlevel 1 goto :node_badhash
echo Checksum OK. Unpacking Node.js...
if exist "%NODE_TMP%" rmdir /s /q "%NODE_TMP%"
mkdir "%NODE_TMP%"
"%TAR%" -xf "%NODE_ZIP%" -C "%NODE_TMP%"
if errorlevel 1 set "ERRMSG=Could not unpack Node.js." & goto :die
if exist "%TC_HOME%\node" rmdir /s /q "%TC_HOME%\node"
move "%NODE_TMP%\%NODE_DIRNAME%" "%TC_HOME%\node" >nul
rmdir /s /q "%NODE_TMP%" >nul 2>nul
del /q "%NODE_ZIP%" >nul 2>nul
if not exist "%TC_HOME%\node\node.exe" set "ERRMSG=Node.js was unpacked but node.exe is missing. Delete the folder %TC_HOME% and run this file again." & goto :die
:node_ready

REM ======================================================================
REM  [2/3] yt-dlp (single exe, checksum verified on download, self-updates)
REM ======================================================================
if exist "%TC_HOME%\yt-dlp.exe" goto :ytdlp_update
echo [2/3] First run: downloading yt-dlp - about 20 MB. Please wait...
set "YT_TMP=%TC_HOME%\yt-dlp.exe.download"
set "YT_SUMS=%TC_HOME%\yt-dlp.sums.download"
if exist "%YT_TMP%" del /q "%YT_TMP%"
if exist "%YT_SUMS%" del /q "%YT_SUMS%"
"%CURL%" -L --fail --connect-timeout 20 -o "%YT_SUMS%" "%YTDLP_BASE%/SHA2-256SUMS"
if errorlevel 1 set "ERRMSG=Downloading the yt-dlp checksum list failed. Check your internet connection, then run this file again." & goto :die
"%CURL%" -L --fail --connect-timeout 20 -o "%YT_TMP%" "%YTDLP_BASE%/yt-dlp.exe"
if errorlevel 1 if exist "%YT_TMP%" del /q "%YT_TMP%"
if not exist "%YT_TMP%" set "ERRMSG=Downloading yt-dlp failed. Check your internet connection, then run this file again." & goto :die
set "YT_WANT="
for /f "usebackq tokens=1,2" %%A in ("%YT_SUMS%") do if /i "%%B"=="yt-dlp.exe" set "YT_WANT=%%A"
for /f "usebackq tokens=1,2" %%A in ("%YT_SUMS%") do if /i "%%B"=="*yt-dlp.exe" set "YT_WANT=%%A"
del /q "%YT_SUMS%" >nul 2>nul
if not defined YT_WANT goto :yt_nosum
call :verify "%YT_TMP%" "%YT_WANT%"
if errorlevel 1 goto :yt_badhash
move /y "%YT_TMP%" "%TC_HOME%\yt-dlp.exe" >nul
if not exist "%TC_HOME%\yt-dlp.exe" set "ERRMSG=Could not save yt-dlp.exe." & goto :die
echo Checksum OK.
goto :ytdlp_ready
:ytdlp_update
echo [2/3] Checking for a newer yt-dlp...
"%TC_HOME%\yt-dlp.exe" -U >nul 2>nul
REM (an update failure is ignored; the existing yt-dlp keeps working)
:ytdlp_ready

REM ======================================================================
REM  [3/3] The helper script itself (refreshed on every start)
REM ======================================================================
echo [3/3] Getting the latest ToneCut helper...
set "HELPER_JS=%TC_HOME%\tonecut-helper.mjs"
set "HELPER_TMP=%TC_HOME%\tonecut-helper.mjs.download"
if exist "%HELPER_TMP%" del /q "%HELPER_TMP%"
"%CURL%" -L --fail --silent --show-error --connect-timeout 15 --max-time 120 -o "%HELPER_TMP%" "%SITE%/tonecut-helper.mjs"
if errorlevel 1 goto :helper_failed
move /y "%HELPER_TMP%" "%HELPER_JS%" >nul
goto :helper_ready
:helper_failed
if exist "%HELPER_TMP%" del /q "%HELPER_TMP%"
if not exist "%HELPER_JS%" set "ERRMSG=Could not download the ToneCut helper from %SITE%. Check your internet connection, then run this file again." & goto :die
echo WARNING: could not download the newest helper. Using the copy from the last run.
:helper_ready

REM ======================================================================
REM  One-time setup: stable copy of this file + "tonecut:" link type (HKCU)
REM ======================================================================
call :register

REM ======================================================================
REM  Launch
REM ======================================================================
echo.
echo ToneCut Helper is starting.
echo KEEP THIS WINDOW OPEN while you use ToneCut. Close it or press Ctrl+C to stop.
echo.
if /i not "%TONECUT_NOOPEN%"=="1" start "" "%SITE%/"
"%TC_HOME%\node\node.exe" "%HELPER_JS%" --yt-dlp "%TC_HOME%\yt-dlp.exe" %PORT_ARG%
set "RC=%ERRORLEVEL%"
echo.
echo ToneCut Helper stopped.
if not "%RC%"=="0" pause
exit /b %RC%

REM ======================================================================
REM  Background mode: what the "tonecut:" link runs (minimized window).
REM  Quiet and fast; no pauses when everything is already installed.
REM ======================================================================
:background
if not exist "%TC_HOME%\node\node.exe" goto :bg_setup
if not exist "%TC_HOME%\yt-dlp.exe" goto :bg_setup
REM yt-dlp is updated only when its file is older than 3 days
forfiles /p "%TC_HOME%" /m yt-dlp.exe /d -3 >nul 2>nul
if not errorlevel 1 "%TC_HOME%\yt-dlp.exe" -U >nul 2>nul
set "HELPER_JS=%TC_HOME%\tonecut-helper.mjs"
set "HELPER_TMP=%TC_HOME%\tonecut-helper.mjs.download"
if exist "%HELPER_TMP%" del /q "%HELPER_TMP%"
"%CURL%" -L --fail --silent --connect-timeout 5 --max-time 8 -o "%HELPER_TMP%" "%SITE%/tonecut-helper.mjs"
if errorlevel 1 goto :bg_nodl
move /y "%HELPER_TMP%" "%HELPER_JS%" >nul
goto :bg_launch
:bg_nodl
if exist "%HELPER_TMP%" del /q "%HELPER_TMP%"
if not exist "%HELPER_JS%" goto :bg_setup
:bg_launch
echo ToneCut Helper is running. You can close this window to stop it.
REM exit on the same line: this file may be replaced while the helper runs
"%TC_HOME%\node\node.exe" "%HELPER_JS%" --yt-dlp "%TC_HOME%\yt-dlp.exe" %PORT_ARG% --idle-exit %IDLE% & exit /b 0
:bg_setup
REM Something is missing: run the full first-run flow in a normal, visible window.
set "TONECUT_NOOPEN=1"
start "ToneCut Helper" "%SELF%"
exit /b 0

REM ======================================================================
REM  Uninstall: remove the "tonecut:" link type. Files are not deleted.
REM ======================================================================
:uninstall
echo.
echo  ToneCut Helper - uninstall
echo  ------------------------------------------------------------
reg query "HKCU\Software\Classes\%PROTO%" >nul 2>nul
if errorlevel 1 goto :un_nokey
reg delete "HKCU\Software\Classes\%PROTO%" /f >nul 2>nul
if errorlevel 1 set "ERRMSG=Could not remove the %PROTO%: link type from the registry." & goto :die
echo Removed the "%PROTO%:" link type. The ToneCut page can no longer start the helper.
goto :un_files
:un_nokey
echo The "%PROTO%:" link type was not set up. Nothing to remove there.
:un_files
echo.
echo To remove everything else, close any ToneCut Helper window, then delete this folder:
echo   %TC_HOME%
echo.
exit /b 0

REM ======================================================================
REM  Error exit: show the message and keep the window open
REM ======================================================================
:node_badhash
del /q "%NODE_ZIP%" >nul 2>nul
set "ERRMSG=The Node.js download did not match its official checksum and was deleted. Nothing was installed. Please run this file again, and if it keeps failing, tell the ToneCut maintainer."
goto :die
:yt_badhash
del /q "%YT_TMP%" >nul 2>nul
set "ERRMSG=The yt-dlp download did not match its official checksum and was deleted. Nothing was installed. Please run this file again."
goto :die
:yt_nosum
del /q "%YT_TMP%" >nul 2>nul
set "ERRMSG=Could not find the yt-dlp.exe checksum in the release list. The download was deleted."
goto :die
:die
echo.
echo ERROR: %ERRMSG%
echo.
pause
exit /b 1

REM ----------------------------------------------------------------------
REM  :register -> copy this file to the stable path and register the link
REM  type. The command never contains the link itself: no %1, no %*.
REM ----------------------------------------------------------------------
:register
REM start opens a batch file with cmd /k (window would stay), so the inner cmd /c lets it close when done
set "REGCMD=cmd.exe /d /c start "ToneCut Helper" /min cmd.exe /d /c call "%STABLE%" background
setlocal EnableDelayedExpansion
set "REGKEY=HKCU\Software\Classes\%PROTO%"
if /i "%SELF%"=="%STABLE%" goto :reg_keys
copy /y "%SELF%" "%STABLE%" >nul 2>nul
if errorlevel 1 goto :reg_fail
:reg_keys
reg add "%REGKEY%" /ve /d "URL:ToneCut Helper" /f >nul 2>nul
if errorlevel 1 goto :reg_fail
reg add "%REGKEY%" /v "URL Protocol" /d "" /f >nul 2>nul
if errorlevel 1 goto :reg_fail
reg add "%REGKEY%\shell\open\command" /ve /d "!REGCMD:"=\"!" /f >nul 2>nul
if errorlevel 1 goto :reg_fail
endlocal
echo.
echo Set up: next time the ToneCut page can start this helper by itself.
echo Your browser will ask once - choose Always allow.
exit /b 0
:reg_fail
endlocal
echo.
echo NOTE: could not set up automatic start. You can still run this file by hand.
exit /b 0

REM ----------------------------------------------------------------------
REM  :verify <file> <expected sha256>  -> errorlevel 0 when it matches
REM ----------------------------------------------------------------------
:verify
set "GOT="
for /f "skip=1 tokens=*" %%H in ('certutil -hashfile "%~1" SHA256 2^>nul') do if not defined GOT set "GOT=%%H"
if not defined GOT exit /b 1
set "GOT=%GOT: =%"
if /i "%GOT%"=="%~2" exit /b 0
echo Expected SHA-256: %~2
echo Got      SHA-256: %GOT%
exit /b 1
