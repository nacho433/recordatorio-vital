# Compilación Android en Windows desde UNA SOLA RUTA (R:), siempre.
#
# Por qué existe (ver "Compilar en Windows" en apps/mobile/README.md):
#   1. Las rutas de CMake/ninja de React Native superan los 260 caracteres
#      desde C:\ProyectoTesina\... -> se compila desde la unidad virtual R:
#      (subst R: = raíz del monorepo), con rutas más cortas.
#   2. Mezclar compilaciones desde C: y desde R: rompe la caché incremental de
#      Kotlin ("different roots"). Este script es la única puerta de entrada:
#      todas las compilaciones y los tests nativos usan R:.
#   3. CMake falla con JDK 25 ("restricted method") -> se fuerza el JDK 21.
#
# Uso (desde apps/mobile):
#   npm run android:compilar            # instala la app en el teléfono conectado
#   npm run android:test-nativo         # tests de Kotlin del módulo rv-reloj
#   powershell -File scripts/android.ps1 gradle <tareas...>   # cualquier tarea Gradle
param(
    [Parameter(Position = 0)][ValidateSet('run', 'test', 'gradle')][string]$Accion = 'run',
    [Parameter(Position = 1, ValueFromRemainingArguments = $true)][string[]]$Resto = @()
)
$ErrorActionPreference = 'Stop'

$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path.TrimEnd('\')
$unidad = 'R:'

# 1. R: apuntando a la raíz del monorepo (y a ninguna otra cosa)
$mapeo = (subst) | Where-Object { $_ -like "$unidad\*" }
if (-not $mapeo) {
    subst $unidad $raiz
    Write-Host "Montada $unidad -> $raiz"
} elseif ($mapeo -notlike "*=> $raiz") {
    throw "$unidad ya está montada en otra carpeta ($mapeo). Desmontala con 'subst $unidad /d'."
}

# 2. JDK 21 (CMake no funciona con JDK 25)
$jdk = Get-ChildItem 'C:\Program Files\Eclipse Adoptium' -Directory -Filter 'jdk-21*' -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
if (-not $jdk) { throw 'No se encontró el JDK 21 (Temurin). Instalalo con: winget install EclipseAdoptium.Temurin.21.JDK' }
$env:JAVA_HOME = $jdk.FullName
$env:Path = "$($jdk.FullName)\bin;$env:Path"

# 3. Siempre desde R:
$movil = "$unidad\apps\mobile"
switch ($Accion) {
    'run' {
        Set-Location $movil
        npx expo run:android @Resto
    }
    'test' {
        Set-Location "$movil\android"
        .\gradlew.bat :rv-reloj:testDebugUnitTest @Resto
    }
    'gradle' {
        Set-Location "$movil\android"
        .\gradlew.bat @Resto
    }
}
exit $LASTEXITCODE
