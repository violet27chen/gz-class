param(
    [string]$SdkRoot = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } elseif ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }),
    [string]$BuildToolsVersion = '36.0.0',
    [string]$PlatformVersion = 'android-34',
    [string]$OutputApk = (Join-Path (Split-Path $PSScriptRoot -Parent) 'dist\广职课表.apk')
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$androidJar = Join-Path $SdkRoot "platforms\$PlatformVersion\android.jar"
$btDir = Join-Path $SdkRoot "build-tools\$BuildToolsVersion"
$aapt2 = Join-Path $btDir 'aapt2.exe'
$d8 = Join-Path $btDir 'd8.bat'
$zipalign = Join-Path $btDir 'zipalign.exe'
$apksigner = Join-Path $btDir 'apksigner.bat'

foreach ($req in @($androidJar, $aapt2, $d8, $zipalign, $apksigner)) {
    if (-not (Test-Path -LiteralPath $req)) {
        throw "Required Android SDK tool not found: $req"
    }
}

Push-Location $root
try {
    Write-Host "[1/6] Building React UI bundle..."
    & node ui\build.cjs
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    if (Test-Path -LiteralPath 'android\build') { Remove-Item -LiteralPath 'android\build' -Recurse -Force }
    New-Item -ItemType Directory -Path 'android\assets', 'android\build\gen', 'android\build\classes', 'android\build\dex', (Split-Path $OutputApk -Parent) -Force | Out-Null
    Copy-Item -LiteralPath 'ui\bundle.html' -Destination 'android\assets\ui.html' -Force

    Write-Host "[2/6] Compiling & linking Android resources..."
    & $aapt2 compile --dir 'android\res' -o 'android\build\res.zip'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    & $aapt2 link -o 'android\build\unaligned.apk' -I $androidJar --manifest 'android\AndroidManifest.xml' -A 'android\assets' --java 'android\build\gen' -R 'android\build\res.zip' --auto-add-overlay
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[3/6] Compiling Java sources..."
    $javaFiles = @(
        Get-ChildItem -Path 'android\src', 'android\build\gen' -Recurse -Filter '*.java' |
        ForEach-Object { $_.FullName.Substring($root.Length + 1) }
    )
    & javac --release 8 -encoding UTF-8 -cp $androidJar -d 'android\build\classes' @javaFiles
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[4/6] Converting bytecode to DEX..."
    $classFiles = @(
        Get-ChildItem -Path 'android\build\classes' -Recurse -Filter '*.class' |
        ForEach-Object { $_.FullName.Substring($root.Length + 1) }
    )
    & $d8 --min-api 24 --lib $androidJar --output 'android\build\dex' @classFiles
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[5/6] Packaging & aligning APK..."
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $apkFull = Join-Path $root 'android\build\unaligned.apk'
    $dexFull = Join-Path $root 'android\build\dex\classes.dex'
    $zip = [System.IO.Compression.ZipFile]::Open($apkFull, [System.IO.Compression.ZipArchiveMode]::Update)
    try {
        $existing = $zip.GetEntry('classes.dex')
        if ($existing) { $existing.Delete() }
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $dexFull, 'classes.dex', [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    } finally {
        $zip.Dispose()
    }

    & $zipalign -f -p 4 'android\build\unaligned.apk' 'android\build\aligned.apk'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[6/6] Signing & verifying APK..."
    $keytool = (Get-Command keytool -ErrorAction SilentlyContinue).Source
    if (-not $keytool) {
        $keytool = Get-ChildItem 'C:\Program Files\Java\*\bin\keytool.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
    }
    if (-not (Test-Path -LiteralPath 'android\gzschedule.jks')) {
        & $keytool -genkeypair -keystore 'android\gzschedule.jks' -storepass gzschedule2026 -keypass gzschedule2026 -alias gzschedule -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=GuangzhiSchedule, OU=Campus, O=Guangzhi, L=Nanning, ST=Guangxi, C=CN"
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    & $apksigner sign --ks 'android\gzschedule.jks' --ks-pass pass:gzschedule2026 --key-pass pass:gzschedule2026 --ks-key-alias gzschedule --out 'android\build\signed.apk' 'android\build\aligned.apk'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    & $apksigner verify --verbose 'android\build\signed.apk'
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Copy-Item -LiteralPath 'android\build\signed.apk' -Destination $OutputApk -Force
    Write-Host "APK built successfully: $OutputApk"
} finally {
    Pop-Location
}
