@echo off
REM ======================================================================
REM  ToneCut Helper launcher for Windows (plain cmd.exe).
REM  Everything is kept inside %LOCALAPPDATA%\ToneCut. Nothing is installed
REM  system-wide and no administrator rights are needed.
REM  To uninstall, close this window and delete that folder.
REM
REM  Test overrides: TONECUT_HOME (folder), TONECUT_PORT (port),
REM                  TONECUT_NOOPEN=1 (do not open the browser).
REM  This file must stay pure ASCII with CRLF line endings.
REM ======================================================================
setlocal EnableExtensions
title ToneCut Helper

set "SITE=https://mytanuki.github.io/youtube-converter"
set "NODE_VER=v24.16.0"
REM SHA-256 of the official zips, from https://nodejs.org/dist/v24.16.0/SHASUMS256.txt
set "NODE_SHA_X64=edaca9bd58ec8e92037dac4e877d52f6b8f430b81c18b57e264b4e2fb111cd56"
set "NODE_SHA_ARM64=14834611d4c6b3c06054e7007732b90474c16e0b32f395e05b55a571ef71c6d2"
set "YTDLP_BASE=https://github.com/yt-dlp/yt-dlp/releases/latest/download"

set "TC_HOME=%LOCALAPPDATA%\ToneCut"
if defined TONECUT_HOME set "TC_HOME=%TONECUT_HOME%"
set "PORT=9876"
set "PORT_ARG="
if defined TONECUT_PORT set "PORT=%TONECUT_PORT%"
if defined TONECUT_PORT set "PORT_ARG=--port %TONECUT_PORT%"

echo.
echo  ToneCut Helper
echo  ------------------------------------------------------------
echo  Files are kept only in: %TC_HOME%
echo  Nothing is installed system-wide. To uninstall, delete that folder.
echo.

echo %PORT%| findstr /r "^[0-9][0-9]*$" >nul
if errorlevel 1 set "ERRMSG=TONECUT_PORT must be a number." & goto :die

REM ---- curl and tar ship with Windows 10 (1803) and newer ---------------
set "CURL=%SystemRoot%\System32\curl.exe"
if not exist "%CURL%" set "CURL=curl.exe"
"%CURL%" --version >nul 2>nul
if errorlevel 1 set "ERRMSG=curl.exe was not found. It is built into Windows 10 version 1803 and newer. Please update Windows, then run this file again." & goto :die
set "TAR=%SystemRoot%\System32\tar.exe"
if not exist "%TAR%" set "TAR=tar.exe"
"%TAR%" --version >nul 2>nul
if errorlevel 1 set "ERRMSG=tar.exe was not found. It is built into Windows 10 version 1803 and newer. Please update Windows, then run this file again." & goto :die

REM ---- already running? --------------------------------------------------
netstat -ano | findstr /c:"127.0.0.1:%PORT% " | findstr "LISTENING" >nul
if errorlevel 1 goto :port_free
echo A ToneCut helper is already running on port %PORT%. Nothing more to do.
echo Go back to the ToneCut page and press Connect helper.
if /i not "%TONECUT_NOOPEN%"=="1" start "" "%SITE%/"
echo.
pause
exit /b 0
:port_free

if not exist "%TC_HOME%" mkdir "%TC_HOME%" >nul 2>nul
if not exist "%TC_HOME%" set "ERRMSG=Could not create the folder %TC_HOME%" & goto :die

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
