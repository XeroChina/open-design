param(
  [string]$OutputPath = ""
)

$ErrorActionPreference = "Stop"
$sourceDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if ([string]::IsNullOrWhiteSpace($OutputPath)) {
  $OutputPath = Join-Path $sourceDir "dist\Open Design.exe"
}
$outFile = [System.IO.Path]::GetFullPath($OutputPath)
$outDir = Split-Path -Parent $outFile
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$vswhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio\Installer\vswhere.exe"
if (-not (Test-Path -LiteralPath $vswhere)) {
  throw "vswhere.exe not found; Visual Studio Build Tools with the C++ x64 workload are required."
}
$vsRoot = (& $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath | Select-Object -First 1)
if ([string]::IsNullOrWhiteSpace($vsRoot)) {
  throw "Visual Studio C++ x64 build tools were not found."
}
$vcvars = Join-Path $vsRoot "VC\Auxiliary\Build\vcvars64.bat"
if (-not (Test-Path -LiteralPath $vcvars)) {
  throw "vcvars64.bat not found at $vcvars"
}

$objDir = Join-Path $outDir "obj"
New-Item -ItemType Directory -Force -Path $objDir | Out-Null
$resFile = Join-Path $objDir "launcher.res"
$objFile = Join-Path $objDir "launcher.obj"
$cmdFile = Join-Path $objDir "build-launcher.cmd"

$script = @"
@echo off
call "$vcvars" >nul
if errorlevel 1 exit /b 1
cd /d "$sourceDir"
rc /nologo /fo "$resFile" launcher.rc
if errorlevel 1 exit /b 1
cl /nologo /O2 /MT /EHsc /std:c++17 /utf-8 /DUNICODE /D_UNICODE /c /Fo"$objFile" launcher.cpp
if errorlevel 1 exit /b 1
link /nologo /SUBSYSTEM:WINDOWS /MACHINE:X64 /OUT:"$outFile" "$objFile" "$resFile" user32.lib shell32.lib
if errorlevel 1 exit /b 1
"@
Set-Content -LiteralPath $cmdFile -Value $script -Encoding ASCII
& cmd.exe /d /s /c "`"$cmdFile`""
if ($LASTEXITCODE -ne 0) {
  throw "Failed to build the portable launcher (exit code $LASTEXITCODE)."
}
if (-not (Test-Path -LiteralPath $outFile)) {
  throw "Launcher build completed without producing $outFile"
}
Write-Output $outFile
