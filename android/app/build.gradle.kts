plugins {
    id("com.android.application")
}

val keystoreFile = rootProject.file("keystore/release.jks")
fun envOr(name: String, fallback: String): String {
    val value = System.getenv(name)
    return if (value.isNullOrBlank()) fallback else value
}

val keystorePassword = envOr("KEYSTORE_PASSWORD", "seowongas143")
val keyAliasName = envOr("KEY_ALIAS", "seowongas")
val keyPasswordValue = envOr("KEY_PASSWORD", keystorePassword)

android {
    namespace = "com.seowongas.check"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.seowongas.check"
        minSdk = 24
        targetSdk = 34
        versionCode = 1420
        versionName = "1.4.20"
    }

    signingConfigs {
        if (keystoreFile.exists()) {
            create("release") {
                storeFile = keystoreFile
                storePassword = keystorePassword
                keyAlias = keyAliasName
                keyPassword = keyPasswordValue
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            // 키스토어가 있으면 릴리스 키로, 없으면 디버그 키로 서명한다.
            signingConfig = if (keystoreFile.exists()) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
        getByName("debug") {
            applicationIdSuffix = ".debug"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        abortOnError = false
    }
}
