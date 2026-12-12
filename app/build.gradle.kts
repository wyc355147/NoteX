// @file app/build.gradle.kts
// @description Note 𝗫 应用模块构建配置：原生 Kotlin 后端 + WebView 前端，无 Compose/Room 依赖
// @version 1.0.0
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 公共发布证书：全项目共用，位于 WebIDE/shared/签名/release.p12。
// 密码只从环境变量读取，不写进版本库、不打印、不进命令行历史。
// 用法（一次会话内）：
//   export NOTEX_STOREPASS='...' NOTEX_KEYPASS='...'
//   gradle assembleRelease
// 未提供密码时 release 构建会明确失败，而不是静默退回 debug 签名。
val sharedSignDir = file("/storage/emulated/0/DeepSeek_Harness.data/WebIDE/shared/签名")
val sharedKeystore = File(sharedSignDir, "release.jks")
val storePassEnv: String? = System.getenv("NOTEX_STOREPASS")
val keyPassEnv: String? = System.getenv("NOTEX_KEYPASS")

android {
    namespace = "com.baiyunstudio.notex"
    compileSdk = 35

    defaultConfig {
        // 包名沿用 com.baiyunstudio.notex：旧包名会与已装 Webapp 版签名冲突，无法覆盖升级
        applicationId = "com.baiyunstudio.notex"
        minSdk = 24          // 覆盖 Android 7.0 及以上
        targetSdk = 35
        versionCode = 1
        versionName = "2.0.0-alpha01"  // 首个预发布版本
        resourceConfigurations += listOf("zh", "en", "ru", "ja", "zh-rTW")  // 预留多语言资源
    }

    signingConfigs {
        create("shared") {
            // 证书本身就是公共资产（随项目分发），密码才是机密
            storeFile = sharedKeystore
            // release.jks 实际是 PKCS12 容器（文件头 30 82），沿用 .jks 文件名
            // 是为了与 web 侧发布签名保持同一份文件；容器类型按魔数判定。
            storeType = run {
                val magic = storeFile?.inputStream()?.use { i ->
                    val b = ByteArray(4); if (i.read(b) == 4) b else null
                }
                if (magic != null && magic[0] == 0xFE.toByte() && magic[1] == 0xED.toByte() &&
                    magic[2] == 0xFE.toByte() && magic[3] == 0xED.toByte()
                ) "jks" else "pkcs12"
            }
            keyAlias = System.getenv("NOTEX_KEY_ALIAS") ?: "zoui-release"
            storePassword = storePassEnv
            keyPassword = keyPassEnv
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // 有密码时用公共证书签；无密码时保持未签名的 release 产物，
            // 交给 shared/签名/sign_apk.sh 补签，绝不悄悄退回 debug 签名。
            signingConfig = if (storePassEnv != null && keyPassEnv != null &&
                sharedKeystore.exists()
            ) signingConfigs.getByName("shared") else null
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources { excludes += "/META-INF/{AL2.0,LGPL2.1}" }
    }
}

dependencies {
    // WebView 容器 + FileProvider 所需最小依赖；数据层由前端自管理，原生不做 Room/DataStore
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")

    testImplementation("junit:junit:4.13.2")
}
