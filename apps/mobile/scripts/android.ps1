# Compilación Android en Windows: Gradle SIEMPRE desde R:, Metro SIEMPRE desde C:.
#
# Por qué existe (ver "Compilar en Windows" en apps/mobile/README.md):
#   1. Las rutas de CMake/ninja de React Native superan los 260 caracteres desde
#      C:\ProyectoTesina\... -> Gradle compila desde la unidad virtual R:
#      (subst R: = raíz del monorepo).
#   2. Node "traduce" R: a la ruta real de C: cuando usa realpath nativo (lo usa el
#      autolinking), así que el caché de autolinking queda con rutas de C: y el
#      codegen falla con "different roots" -> el script lo normaliza a R:. Los
#      módulos de Expo también llegan con C:, y eso rompe la caché incremental de
#      Kotlin -> se compila sin ella.
#   3. Metro NO puede correr desde R:: el paquete compartido @rv/client es un enlace
#      simbólico a C:\...\packages\client y Metro no lo encuentra -> Metro corre
#      desde C: (la ruta real).
#   4. El firewall de Windows no deja entrar a Node desde la red -> el teléfono llega
#      a Metro por un túnel de adb (adb reverse), como localhost:8081.
#   5. CMake falla con JDK 25 ("restricted method") -> se fuerza el JDK 21.
#
# Uso (desde apps/mobile):
#   npm run android:compilar     # compila, instala, arma el túnel y arranca Metro
#   npm run android:metro        # sin recompilar: túnel + Metro (cambios solo de JS)
#   npm run android:test-nativo  # tests de Kotlin de los módulos rv-reloj, rv-samsung-salud y rv-alarmas
#   powershell -File scripts/android.ps1 gradle <tareas...>   # cualquier tarea Gradle
param(
    [Parameter(Position = 0)][ValidateSet('run', 'metro', 'test', 'gradle')][string]$Accion = 'run',
    [Parameter(Position = 1, ValueFromRemainingArguments = $true)][string[]]$Resto = @()
)
$ErrorActionPreference = 'Stop'

$unidad = 'R:'
$paquete = 'com.recordatoriovital.app'
$puertoMetro = 8081

# Ruta REAL del monorepo (en C:), aunque el script se haya invocado desde R:
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path.TrimEnd('\')
$mapeo = (subst) | Where-Object { $_ -like "$unidad\*" }
if ($raiz -like "$unidad*") {
    if (-not $mapeo) { throw "Se invocó desde $unidad pero $unidad no está montada." }
    $raiz = ($mapeo -split '=> ', 2)[1].TrimEnd('\')
}
$movilC = "$raiz\apps\mobile"
$movilR = "$unidad\apps\mobile"

function Montar-Unidad {
    $actual = (subst) | Where-Object { $_ -like "$unidad\*" }
    if (-not $actual) {
        subst $unidad $raiz
        Write-Host "Montada $unidad -> $raiz"
    } elseif ($actual -notlike "*=> $raiz") {
        throw "$unidad ya está montada en otra carpeta ($actual). Desmontala con 'subst $unidad /d'."
    }
}

function Usar-Jdk21 {
    $jdk = Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory -Filter 'jdk-21*' -ErrorAction SilentlyContinue |
        Sort-Object Name -Descending | Select-Object -First 1
    if (-not $jdk) { throw 'No se encontró el JDK 21 (Temurin). Instalalo con: winget install EclipseAdoptium.Temurin.21.JDK' }
    $env:JAVA_HOME = $jdk.FullName
    $env:Path = "$($jdk.FullName)\bin;$env:Path"
    # Sin caché incremental de Kotlin (punto 2 del encabezado)
    $env:GRADLE_OPTS = "$env:GRADLE_OPTS -Dorg.gradle.project.kotlin.incremental=false".Trim()
}

function Normalizar-Autolinking {
    $cache = "$movilR\android\build\generated\autolinking\autolinking.json"
    # Una pasada de configuración primero: Gradle regenera el caché (con rutas de C:)
    # si falta o si cambiaron package.json o el lockfile. Recién después se normaliza;
    # si no, se regeneraría DURANTE la compilación, ya sin normalizar.
    Push-Location "$movilR\android"; .\gradlew.bat help -q | Out-Null; Pop-Location
    if (Test-Path $cache) {
        $raizJson = $raiz.Replace('\', '\\') + '\\'
        $texto = [IO.File]::ReadAllText($cache)
        if ($texto.Contains($raizJson)) {
            [IO.File]::WriteAllText($cache, $texto.Replace($raizJson, "$unidad\\"), (New-Object Text.UTF8Encoding $false))
            Write-Host "Caché de autolinking normalizado a $unidad"
        }
    }
}

function Gradle([string[]]$tareas) {
    Push-Location "$movilR\android"
    try {
        .\gradlew.bat @tareas
        if ($LASTEXITCODE -ne 0) { throw "Gradle terminó con código $LASTEXITCODE" }
    } finally { Pop-Location }
}

function Abrir-ConMetro {
    # Túnel adb: el teléfono ve a Metro como localhost (el firewall bloquea a Node desde la red)
    adb reverse "tcp:$puertoMetro" "tcp:$puertoMetro" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'No hay un teléfono conectado por adb (adb devices). Reconectá la depuración y volvé a correr.' }
    Write-Host "Túnel adb listo (localhost:$puertoMetro en el teléfono)"
    # Abre la app apuntando a localhost cuando Metro responde (en paralelo con Metro)
    $url = "exp+recordatorio-vital://expo-development-client/?url=http%3A%2F%2Flocalhost%3A$puertoMetro"
    Start-Job -ArgumentList $puertoMetro, $paquete, $url -ScriptBlock {
        param($puerto, $paquete, $url)
        for ($i = 0; $i -lt 90; $i++) {
            try { if ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://localhost:$puerto/status").Content -match 'running') { break } } catch {}
            Start-Sleep -Seconds 2
        }
        adb shell am force-stop $paquete
        adb shell am start -a android.intent.action.VIEW -d $url
    } | Out-Null
    # Metro SIEMPRE desde C: (punto 3 del encabezado); queda en primer plano
    Set-Location $movilC
    npx expo start --dev-client --localhost --port $puertoMetro
}

switch ($Accion) {
    'run' {
        Montar-Unidad; Usar-Jdk21; Normalizar-Autolinking
        # Compila e instala desde R:, sin arrancar Metro desde ahí
        Gradle (@('app:installDebug') + $Resto)
        Abrir-ConMetro
    }
    'metro' { Abrir-ConMetro }
    'test' {
        Montar-Unidad; Usar-Jdk21; Normalizar-Autolinking
        Gradle (@(':rv-reloj:testDebugUnitTest', ':rv-samsung-salud:testDebugUnitTest', ':rv-alarmas:testDebugUnitTest') + $Resto)
    }
    'gradle' {
        Montar-Unidad; Usar-Jdk21; Normalizar-Autolinking
        Gradle $Resto
    }
}
