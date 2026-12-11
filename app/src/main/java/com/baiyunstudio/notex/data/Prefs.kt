// @file data/Prefs.kt
// @description 个性化偏好（SharedPreferences + StateFlow）：主题/强调色/圆角/字体缩放/编辑器字号行距。
// @version 1.0.0
package com.baiyunstudio.notex.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class PrefsState(
    val dark: Boolean = false,
    val accent: String = "#FF4A17",
    val radiusScale: Float = 1f,
    val baseFontScale: Float = 1f,
    val editorFontSize: Float = 16f,
    val editorLineHeight: Float = 1.8f,
    val editorFont: String = "note",     // note=霞鹜文楷 / body=MiSans
)

object Prefs {
    private const val NAME = "notex_prefs"
    private var sp: android.content.SharedPreferences? = null
    private val _state = MutableStateFlow(PrefsState())
    val state: StateFlow<PrefsState> = _state.asStateFlow()

    fun init(context: Context) {
        if (sp != null) return
        val p = context.applicationContext.getSharedPreferences(NAME, Context.MODE_PRIVATE)
        sp = p
        _state.value = PrefsState(
            dark = p.getBoolean("dark", false),
            accent = p.getString("accent", "#FF4A17") ?: "#FF4A17",
            radiusScale = p.getFloat("radiusScale", 1f),
            baseFontScale = p.getFloat("baseFontScale", 1f),
            editorFontSize = p.getFloat("editorFontSize", 16f),
            editorLineHeight = p.getFloat("editorLineHeight", 1.8f),
            editorFont = p.getString("editorFont", "note") ?: "note",
        )
    }

    fun update(block: (PrefsState) -> PrefsState) {
        val next = block(_state.value)
        _state.value = next
        sp?.edit()?.apply {
            putBoolean("dark", next.dark)
            putString("accent", next.accent)
            putFloat("radiusScale", next.radiusScale)
            putFloat("baseFontScale", next.baseFontScale)
            putFloat("editorFontSize", next.editorFontSize)
            putFloat("editorLineHeight", next.editorLineHeight)
            putString("editorFont", next.editorFont)
            apply()
        }
    }
}
