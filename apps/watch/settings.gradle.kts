// App del reloj (Fase 6R.2a, docs/decision-fase6.md): proyecto Gradle propio,
// fuera de los workspaces de npm y de la app React Native.
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "recordatorio-vital-reloj"
include(":app")
