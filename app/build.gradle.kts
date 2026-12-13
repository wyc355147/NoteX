/*
 * @file app/build.gradle.kts
 * @description 应用模块构建配置：原生 Kotlin 后端 + WebView 前端
 * @version 1.1.0
 */
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 发布签名：证书路径与口令全部从环境变量读取，绝不写进版本库。
// 这样本地开发机、CI 与维护者机器的构建脚本完全一致，仓库里不存在任何
// 本机绝对路径；缺少任一变量时 release 产物保持未签名，交给发布流程补签，
// 而不是静默退回 debug 签名。
//
// 用法（一次会话内）：
//   export NOTEX_KEYSTORE=/path/to/release.jks
//   export NOTEX_STOREPASS='...' NOTEX_KEYPASS='...'
//   ./gradlew assembleRelease
val keystorePath = System.getenv("NOTEX_KEYSTORE")
val sharedKeystore = keystorePath?.takeIf { it.isNotBlank() }?.let { File(it) }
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
        // 测试版按规范带 -alpha 计数后缀（见 docs/zh-CN/release.md 第一节）：
        // 后缀非空即测试渠道，稳定渠道用户收不到；发行本身仍按正式发行发布（prerelease=false）。
        // 计数保持两位补零（alpha01、alpha02…）：前端按后缀字典序比较，不补零会出现 alpha9 > alpha10 的错序。
        // 数字段必须抬一档（2.0.0 → 2.0.1）：旧版检查逻辑只比较数字段，
        // 数字相同就被判成"已是最新"，仅靠 alpha 计数递增老客户端收不到更新。
        // versionCode 严格单调递增：2.0.0-alpha01=1、2.0.0-alpha02=2，本次取 3。
        versionCode = 3
        versionName = "2.0.1-alpha02"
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
            // 未自定义混淆规则时只启用 Android 默认规则，避免引用不存在的文件导致构建失败。
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            // 证书路径与口令齐备且文件存在时才签名；否则保持未签名产物，
            // 由发布流程统一补签，绝不悄悄退回 debug 签名。
            signingConfig = if (storePassEnv != null && keyPassEnv != null &&
                sharedKeystore?.exists() == true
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
