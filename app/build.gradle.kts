// @file app/build.gradle.kts
// @description NoTeX 应用模块构建配置：原生 Kotlin 后端 + WebView 前端，无 Compose/Room 依赖
// @version 1.0.0
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.baiyunstudio.notex"
    compileSdk = 35

    defaultConfig {
        // 包名/版本按用户 m01241 决策保留新值：旧包名会与已装 Webapp 版签名冲突无法覆盖
        applicationId = "com.baiyunstudio.notex"
        minSdk = 24          // 规划 1.2：脱离 Webapp SDK28 限制
        targetSdk = 35
        versionCode = 1
        versionName = "2.0.0-alpha01"  // 规划 1.5：迁移后首个测试版
        resourceConfigurations += listOf("zh", "en", "ru", "ja", "zh-rTW")  // 规划 2.4 多语言预留
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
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
