plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

// La Wearable Data Layer solo comunica el reloj con el teléfono si las dos apps
// tienen el MISMO applicationId y están firmadas con la MISMA clave. En
// desarrollo, el teléfono (Expo) firma con apps/mobile/android/app/debug.keystore,
// que se genera al compilar la app del teléfono (npx expo run:android).
val keystoreTelefono = rootProject.file("../mobile/android/app/debug.keystore")

android {
    namespace = "com.recordatoriovital.watch"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.recordatoriovital.app" // igual al de la app del teléfono
        // Wear OS 6 (API 36): la versión más baja donde READ_HEART_RATE es el
        // permiso del sensor de pulso, y la única que se prueba (decisión 6R.2)
        minSdk = 36
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
    }

    signingConfigs {
        if (keystoreTelefono.exists()) {
            create("comoElTelefono") {
                storeFile = keystoreTelefono
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
    }

    buildTypes {
        debug {
            if (keystoreTelefono.exists()) {
                signingConfig = signingConfigs.getByName("comoElTelefono")
            } else {
                logger.warn(
                    "[reloj] No existe ${keystoreTelefono.path}: se firma con la clave debug por defecto y " +
                        "la Data Layer NO va a conectar con el teléfono. Compilá primero la app del teléfono.",
                )
            }
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// Los tests corren SIEMPRE: Gradle no los saltea por caché ("UP-TO-DATE"),
// así un resultado verde es de esta corrida y no de una anterior
tasks.withType<Test>().configureEach {
    outputs.upToDateWhen { false }
}

dependencies {
    implementation(libs.health.services.client)
    implementation(libs.play.services.wearable)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.ui.tooling.preview)
    implementation(libs.wear.compose.material3)
    implementation(libs.wear.compose.foundation)
    implementation(libs.activity.compose)
    implementation(libs.lifecycle.viewmodel.compose)
    implementation(libs.lifecycle.runtime.compose)
    implementation(libs.coroutines.android)
    implementation(libs.coroutines.guava)
    implementation(libs.coroutines.play.services)

    testImplementation(libs.junit)
    testImplementation(libs.coroutines.test)
    // lee el contrato compartido con el teléfono (contratos/datalayer/*.json)
    testImplementation(libs.org.json)
}
