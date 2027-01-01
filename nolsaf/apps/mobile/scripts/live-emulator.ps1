<#
  Opens the NoLSAF customer app on the Android emulator, live.
  Save a file and the change shows on the emulator by itself.

    -Restart     close the old live window and a frozen emulator first, then open both again
    -BuildOnly   build the app, without opening the emulator
    -Rebuild     build again even when nothing native has changed
    -ApiUrl      another API, for example a staging one (default: this computer)

  The app is built once. It is built again only when package.json, app.json or the
  native assets change. Uses a debug key, so it can never replace the store app's build.
#>
param([switch]$Restart, [switch]$BuildOnly, [switch]$Rebuild, [string]$ApiUrl = 'http://localhost:4000', [string]$Avd = 'NoLSAF_Live')

$ErrorActionPreference = 'Stop'
$app = Split-Path $PSScriptRoot -Parent
$repo = (Resolve-Path (Join-Path $app '..\..\..')).Path
$android = Join-Path $app 'android'
$apk = Join-Path $android 'app\build\outputs\apk\debug\app-debug.apk'
$stamp = Join-Path $android '.live-build'
$package = 'com.nolsaf.app'
$device = 'emulator-5554'
$metroPort = 8081
$expo = Join-Path $app '..\..\node_modules\expo\bin\cli'

function Say([string]$text) { Write-Host "`n$text" -ForegroundColor Cyan }
function Assert-Ok([string]$what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (code $LASTEXITCODE). The lines above say why." } }
function Test-Port([int]$port) { [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) }

# Tools: the SDK and the Gradle files live on drive D, because drive C is short of space.
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { 'D:\nolsapp2.1\Android\Sdk' }
$adb = Join-Path $sdk 'platform-tools\adb.exe'
$emulator = Join-Path $sdk 'emulator\emulator.exe'
foreach ($tool in $adb, $emulator) { if (!(Test-Path $tool)) { throw "Missing Android tool: $tool" } }
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
# This app has its own emulator on drive D, apart from the ones in Android Studio.
$env:ANDROID_AVD_HOME = 'D:\nolsapp2.1\Android\avd'
if (!(Test-Path (Join-Path $env:ANDROID_AVD_HOME "$Avd.ini"))) { throw "The emulator $Avd was not found in $env:ANDROID_AVD_HOME." }
$env:GRADLE_USER_HOME = Join-Path $repo '.gradle-driver'
$jdk = @(Get-ChildItem "$env:USERPROFILE\.gradle\jdks" -Directory -Filter '*-17-*' -ErrorAction SilentlyContinue | Select-Object -Expand FullName) + 'C:\Program Files\Android\Android Studio\jbr' |
    Where-Object { Test-Path (Join-Path $_ 'bin\javac.exe') } | Select-Object -First 1
if (!$jdk) { throw 'No Java 17 found. Open Android Studio once, then run this again.' }
$env:JAVA_HOME = $jdk
$env:PATH = "$jdk\bin;$sdk\platform-tools;$env:PATH"
$env:EXPO_NO_TELEMETRY = '1'
# Java cannot open its loopback socket from the Windows temp folder here, so give it a short one on D.
$javaTmp = Join-Path $env:GRADLE_USER_HOME 'tmp'
New-Item -ItemType Directory -Force $javaTmp | Out-Null
$env:JAVA_TOOL_OPTIONS = "-Djdk.net.unixdomain.tmpdir=$javaTmp"

Set-Location $app

# Only this app's own live window and its own emulator are closed. Nothing saved on the emulator is lost.
function Get-Stale {
    $watching = @(Get-NetTCPConnection -LocalPort $metroPort -State Listen -ErrorAction SilentlyContinue | Select-Object -Expand OwningProcess -Unique)
    Get-CimInstance Win32_Process | Where-Object {
        $line = [string]$_.CommandLine
        ($_.ProcessId -in $watching -and $line -like "*$app*expo*start*") -or
        ($_.Name -match '^(emulator|qemu-system-.+)\.exe$' -and $line -match "-avd\s+$Avd(\s|$)") -or
        ($_.Name -eq 'adb.exe' -and ($line -like "*$adb*" -or $line -like 'adb -L tcp:5037*'))
    }
}
if ($Restart) {
    Say 'Closing the old live window and the emulator.'
    Get-Stale | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    $until = (Get-Date).AddSeconds(30)
    while ((Test-Port $metroPort) -or (Test-Port 5554)) {
        if ((Get-Date) -gt $until) { throw 'Something is still open. Close the emulator window and any other live window, then run this again.' }
        Start-Sleep -Milliseconds 500
    }
}

# 1. The app itself, built only when something native has changed.
$natives = @('package.json', 'app.json', 'google-services.json', 'assets\icon.png', 'assets\adaptive-icon.png', 'assets\notification-icon.png', 'assets\Splash.png')
$now = ($natives | Where-Object { Test-Path $_ } | ForEach-Object { (Get-FileHash $_).Hash }) -join '-'
$built = if (Test-Path $stamp) { (Get-Content $stamp -Raw).Trim() } else { '' }
$fresh = $false
if ($Rebuild -or $now -ne $built -or !(Test-Path $apk)) {
    Say 'Building the app. The first time can take 10 to 25 minutes, later ones are rare.'
    if ($now -ne $built) {
        & node $expo prebuild --platform android --no-install
        Assert-Ok 'Preparing the Android project'
    }
    # On a second build ninja checks a file whose path is 261 letters long here, one more than it can read,
    # and stops. A fresh build never checks it, so the build files of the two parts that use it are made new.
    foreach ($cxx in 'node_modules\react-native-screens\android\.cxx', 'android\app\.cxx') {
        $old = Join-Path $app $cxx
        if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force }
    }
    Push-Location $android
    try {
        & .\gradlew.bat app:assembleDebug --no-daemon --max-workers=3 --console=plain '-PreactNativeArchitectures=x86_64'
        Assert-Ok 'Building the app'
    } finally { Pop-Location }
    Set-Content -Path $stamp -Value $now -Encoding ascii
    $fresh = $true
}
Say "App ready: $apk"
if ($BuildOnly) { return }

# 2. The emulator.
if (Test-Port $metroPort) { throw "Port $metroPort is already in use, most likely by another app's live window. If it is an old window of this app, run this again with -Restart." }
& $adb start-server
if ((& $adb devices) -match "^$device\s") {
    $open = "$((& $adb -s $device emu avd name) | Select-Object -First 1)".Trim()
    if ($open -ne $Avd) { throw "Another emulator is open ($open). Close its window, then run this again." }
    # A frozen Android still counts as open but never answers.
    $ask = Start-Process -FilePath $adb -ArgumentList '-s', $device, 'shell', 'getprop', 'sys.boot_completed' -WindowStyle Hidden -PassThru
    if (!$ask.WaitForExit(20000)) { $ask.Kill(); throw 'The emulator is frozen. Run this again with -Restart.' }
} else {
    Say "Opening the emulator ($Avd). Its first start can take a few minutes."
    Start-Process -FilePath $emulator -ArgumentList (@('-avd', $Avd, '-port', '5554') + $(if ($Restart) { '-no-snapshot-load' }))
}
$deadline = (Get-Date).AddMinutes(10)
while (!((& $adb devices) -match "^$device\s+device") -or (& $adb -s $device shell getprop sys.boot_completed) -ne '1') {
    if ((Get-Date) -gt $deadline) { throw 'The emulator did not finish starting in 10 minutes. Close it and run this again.' }
    # A healthy start brings Android's system up once. Many times over means it is crashing and will never finish.
    if ((& $adb devices) -match "^$device\s+device" -and "$(& $adb -s $device shell getprop sys.system_server.start_count)".Trim() -match '^\d+$' -and [int]$Matches[0] -gt 4) {
        throw 'Android keeps crashing while it starts, so waiting will not help. Its saved data is probably damaged.'
    }
    Start-Sleep -Seconds 3
}

# 3. Put the live app on it.
$installed = (& $adb -s $device shell pm list packages $package) -match "^package:$package\s*$"
$live = $installed -and [bool]((& $adb -s $device shell dumpsys package $package) -match 'flags=\[.*DEBUGGABLE')
if ($fresh -or !$live) {
    if ($installed -and !$live) {
        Say 'The emulator has an older NoLSAF app that cannot show live changes.'
        if ((Read-Host 'Remove it from the emulator? You will need to sign in again there (y/n)') -ne 'y') { throw 'Stopped. Nothing was removed.' }
        & $adb -s $device uninstall $package
        Assert-Ok 'Removing the older app'
    }
    Say 'Installing the live app on the emulator.'
    & $adb -s $device install -r $apk
    Assert-Ok 'Installing the app'
}

# 4. Watch the code. The emulator reaches this computer's API and web by itself.
$local = $ApiUrl -match '^http://localhost'
if ($local -and !(Test-Port 4000)) { Write-Warning 'Your local API (port 4000) is not running, so the app will open without stays or tours. Start it in another window.' }
$env:EXPO_PUBLIC_API_URL = $ApiUrl
$env:EXPO_PUBLIC_SOCKET_URL = $ApiUrl
$env:EXPO_PUBLIC_WEB_URL = 'http://localhost:3000'
$webEnv = 'D:\nolsapp2.1\nolsaf\apps\web\.env.local'
if (!$env:EXPO_PUBLIC_MAPBOX_TOKEN -and (Test-Path $webEnv)) {
    # The public map key the website already shows to browsers.
    $line = Select-String -Path $webEnv -Pattern '^NEXT_PUBLIC_MAPBOX_TOKEN=(pk\..+)$' | Select-Object -First 1
    if ($line) { $env:EXPO_PUBLIC_MAPBOX_TOKEN = $line.Matches[0].Groups[1].Value.Trim().Trim('"') }
}
# Windows gives 'localhost' the IPv6 address first; the emulator only knocks on 127.0.0.1.
$env:NODE_OPTIONS = '--dns-result-order=ipv4first'
Say 'Live. Save a file and the emulator changes. Keep this window open. Press R to reload, Ctrl+C to stop.'
& node $expo start --dev-client --android --localhost --port $metroPort
