plugins {
    id("com.android.application")
}

// 서명 키는 저장소에 두지 않는다 (v1.4.43).
//   KEYSTORE_FILE     — 키스토어 경로 (기본: android/keystore/release.jks, 저장소 밖이면 절대경로로 지정)
//   KEYSTORE_PASSWORD — 키스토어 비밀번호 (필수, 환경변수로만 받음)
fun envOr(name: String, fallback: String): String {
    val value = System.getenv(name)
    return if (value.isNullOrBlank()) fallback else value
}

val keystoreFile = rootProject.file(envOr("KEYSTORE_FILE", "keystore/release.jks"))
val keystorePassword = System.getenv("KEYSTORE_PASSWORD")?.takeIf { it.isNotBlank() }
val keyAliasName = envOr("KEY_ALIAS", "seowongas")
val keyPasswordValue = envOr("KEY_PASSWORD", keystorePassword ?: "")
val releaseSigningReady = keystoreFile.exists() && keystorePassword != null
val releaseSigningError =
    "릴리스 서명을 할 수 없습니다: " +
        (if (!keystoreFile.exists()) "키스토어가 없습니다(KEYSTORE_FILE=$keystoreFile). " else "") +
        (if (keystorePassword == null) "KEYSTORE_PASSWORD 환경변수가 필요합니다." else "")

android {
    namespace = "com.seowongas.check"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.seowongas.check"
        minSdk = 24
        targetSdk = 34
        versionCode = 1443
        versionName = "1.4.43"
    }

    signingConfigs {
        if (releaseSigningReady) {
            create("release") {
                storeFile = keystoreFile
                storePassword = keystorePassword!!
                keyAlias = keyAliasName
                keyPassword = keyPasswordValue
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            // 서명 키와 비밀번호가 없으면 디버그 키로 대신 서명하지 않고 실패한다.
            if (!releaseSigningReady) {
                throw GradleException(releaseSigningError)
            }
            signingConfig = signingConfigs.getByName("release")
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
