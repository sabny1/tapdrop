# Build + pasang app ke HP Android yang tersambung lewat USB.
# Pakai: .\scripts\android.ps1
$ErrorActionPreference = 'Stop'

if (-not $env:JAVA_HOME -or -not (Test-Path "$env:JAVA_HOME\bin\java.exe")) {
  $env:JAVA_HOME = 'C:\Program Files\jdk-24.0.2'
}
if (-not $env:ANDROID_HOME) {
  $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
}
# adb dari Android SDK didahulukan supaya tidak bentrok dengan adb bawaan scrcpy.
$env:Path = "$env:ANDROID_HOME\platform-tools;$env:JAVA_HOME\bin;$env:Path"

Write-Host "JAVA_HOME    = $env:JAVA_HOME"
Write-Host "ANDROID_HOME = $env:ANDROID_HOME"
adb devices

npx expo run:android
