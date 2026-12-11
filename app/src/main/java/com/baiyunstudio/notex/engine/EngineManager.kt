/*
 * @file EngineManager.kt
 * @description 引擎选择持久化：SharedPreferences 记录用户选择（系统内核 / 火狐内核）。
 *              切换引擎需重启进程生效（Activity 重建不足以切换内核类型）。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.engine

import android.content.Context

object EngineManager {
    private const val PREF = "notex_engine"
    private const val KEY = "type"

    fun read(ctx: Context): EngineType = try {
        when (ctx.getSharedPreferences(PREF, 0).getString(KEY, "system")) {
            "gecko" -> EngineType.GECKO
            else -> EngineType.SYSTEM
        }
    } catch (_: Exception) { EngineType.SYSTEM }

    fun write(ctx: Context, type: EngineType) {
        try {
            ctx.getSharedPreferences(PREF, 0).edit()
                .putString(KEY, if (type == EngineType.GECKO) "gecko" else "system").apply()
        } catch (_: Exception) {}
    }
}
