// @file ui/theme/Theme.kt
// @description NoTeX Compose 主题：暖白纸白基底 + 橙 accent（对齐前端 base.css token）。
// @version 1.0.0
package com.baiyunstudio.notex.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

object NoTeXColors {
    val Accent = Color(0xFFE08A00)
    val AccentDeep = Color(0xFFB66E00)
    val Ink1 = Color(0xFF1F1B16)
    val Ink2 = Color(0xFF5C5348)
    val Ink3 = Color(0xFF91887A)
    val Paper = Color(0xFFFFFFFF)
    val Bg = Color(0xFFFAF8F4)
    val Line = Color(0xFFE7E1D8)
    val OnAccent = Color(0xFFFFFFFF)
}

private val LightColors = lightColorScheme(
    primary = NoTeXColors.Accent,
    onPrimary = NoTeXColors.OnAccent,
    secondary = NoTeXColors.AccentDeep,
    background = NoTeXColors.Bg,
    surface = NoTeXColors.Paper,
    onBackground = NoTeXColors.Ink1,
    onSurface = NoTeXColors.Ink1,
    outline = NoTeXColors.Line,
)

/** 圆角五档（对齐原 --r-xs..--r-xl） */
private val NoTeXShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(12.dp),
    large = RoundedCornerShape(16.dp),
    extraLarge = RoundedCornerShape(22.dp),
)

@Composable
fun NoTeXTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = LightColors,
        shapes = NoTeXShapes,
        typography = Typography(),
        content = content,
    )
}
