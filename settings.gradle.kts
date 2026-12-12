/*
 * @file settings.gradle.kts
 * @description 工程设置：插件与依赖仓库、单模块结构（:app）
 * @version 1.0.0
 */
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

rootProject.name = "Note X"
include(":app")
