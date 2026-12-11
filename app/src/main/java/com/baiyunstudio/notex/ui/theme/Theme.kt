// @file ui/theme/Theme.kt
// @description NoTeX Compose 设计系统：与前端 css/tokens/base.css 逐条对齐的 token（颜色/字号/圆角/间距/动效/字体）。
// @version 2.0.0
package com.baiyunstudio.notex.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import com.baiyunstudio.notex.R
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

// ── 颜色 token（照抄 base.css）────────────────────────────────────────────
private val Light = NoTeXPalette(
    bg = Color(0xFFF7F5F0),
    bg2 = Color(0xFFEFECE4),
    surface = Color(0xFFFCFBF7),
    ink = Color(0xFF1C1E19),
    ink2 = Color(0xFF6B6F63),
    line = Color(0xFFE1DDD2),
    line2 = Color(0xFFC8C4B6),
    accent = Color(0xFFFF4A17),
    accentDeep = Color(0xFFE33B0C),
    onAccent = Color(0xFF1C1E19),
    good = Color(0xFF1E9E5A),
    warn = Color(0xFFE0A100),
    danger = Color(0xFFE5484D),
    highlight = Color(0xFFFFC53D),
)

private val Dark = NoTeXPalette(
    bg = Color(0xFF0F110F),
    bg2 = Color(0xFF151715),
    surface = Color(0xFF1A1D1A),
    ink = Color(0xFFECEEE6),
    ink2 = Color(0xFF989D92),
    line = Color(0xFF2A2E29),
    line2 = Color(0xFF3B403A),
    accent = Color(0xFFFF5A26),
    accentDeep = Color(0xFFE33B0C),
    onAccent = Color(0xFF1C1E19),
    good = Color(0xFF1E9E5A),
    warn = Color(0xFFE0A100),
    danger = Color(0xFFE5484D),
    highlight = Color(0xFFFFC53D),
)

data class NoTeXPalette(
    val bg: Color,
    val bg2: Color,
    val surface: Color,
    val ink: Color,
    val ink2: Color,
    val line: Color,
    val line2: Color,
    val accent: Color,
    val accentDeep: Color,
    val onAccent: Color,
    val good: Color,
    val warn: Color,
    val danger: Color,
    val highlight: Color,
) {
    /** 笔记色 tint：color-mix(nc 10%, surface) / 34% 边框 */
    fun tintedSurface(note: Color): Color = lerp(note, surface, 0.10f)
    fun tintedBorder(note: Color): Color = lerp(note, line, 0.34f)

    private fun lerp(a: Color, b: Color, t: Float): Color = Color(
        red = a.red + (b.red - a.red) * t,
        green = a.green + (b.green - a.green) * t,
        blue = a.blue + (b.blue - a.blue) * t,
        alpha = 1f,
    )
}

val LocalPalette = staticCompositionLocalOf { Light }

// ── 字体：MiSans VF（正文/标题）+ LXGW WenKai Mono（笔记体）──────────────
val FontBody: FontFamily = FontFamily(
    Font(R.font.mi_sans_vf, weight = FontWeight.Normal),
    Font(R.font.mi_sans_vf, weight = FontWeight.Medium),
    Font(R.font.mi_sans_vf, weight = FontWeight.SemiBold),
    Font(R.font.mi_sans_vf, weight = FontWeight.Bold),
    Font(R.font.mi_sans_vf, weight = FontWeight.ExtraBold),
)

val FontNote: FontFamily = FontFamily(
    Font(R.font.lxgw_wenkai_mono_regular, weight = FontWeight.Normal),
    Font(R.font.lxgw_wenkai_mono_medium, weight = FontWeight.Bold),
)

// ── 排版（字号/行高照抄 base.css）────────────────────────────────────────
object NoTeXType {
    val cap = TextStyle(fontFamily = FontBody, fontSize = 11.sp, fontWeight = FontWeight.Medium)
    val sm = TextStyle(fontFamily = FontBody, fontSize = 12.sp, fontWeight = FontWeight.Normal)
    val base = TextStyle(fontFamily = FontBody, fontSize = 13.5.sp, fontWeight = FontWeight.Normal, lineHeight = 1.5.em)
    val body = TextStyle(fontFamily = FontBody, fontSize = 15.sp, fontWeight = FontWeight.Normal, lineHeight = 1.7.em)
    val lg = TextStyle(fontFamily = FontBody, fontSize = 17.sp, fontWeight = FontWeight.Normal)
    val xl = TextStyle(fontFamily = FontBody, fontSize = 20.sp, fontWeight = FontWeight.Bold)
    val x2 = TextStyle(fontFamily = FontBody, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
    val cardTitle = TextStyle(fontFamily = FontBody, fontSize = 16.sp, fontWeight = FontWeight.Bold, lineHeight = 1.35.em)
    val cardExcerpt = TextStyle(fontFamily = FontNote, fontSize = 12.5.sp, lineHeight = 1.65.em)
    val cardMeta = TextStyle(fontFamily = FontNote, fontSize = 10.sp, fontWeight = FontWeight.Medium)
    val mono = TextStyle(fontFamily = FontNote, fontSize = 10.5.sp, letterSpacing = 0.06.em)
}

// ── 圆角/间距/动效 ───────────────────────────────────────────────────────
object NoTeXDim {
    // 圆角五档
    val rXs = 8.dp
    val rSm = 12.dp
    val rMd = 16.dp
    val rLg = 24.dp
    val rPill = 999.dp
    // 间距 4..48
    val sp1 = 4.dp
    val sp2 = 8.dp
    val sp3 = 12.dp
    val sp4 = 16.dp
    val sp5 = 20.dp
    val sp6 = 24.dp
    val sp8 = 32.dp
    val sp10 = 40.dp
    val sp12 = 48.dp
    // 布局常量
    val topbarMin = 52.dp
    val railWidth = 240.dp
    val boardMax = 1560.dp
    val boardPadH = 16.dp
    val boardPadTop = 20.dp
    val boardPadBottom = 96.dp
    val colWidth = 228.dp
    val colGap = 14.dp
    val cardGap = 14.dp
    val fab = 58.dp
    val fabInset = 18.dp
}

object NoTeXMotion {
    // 时长（ms）
    const val durFast = 120
    const val durBase = 200
    const val durSlow = 320
    const val durXSlow = 480
}

private val shapes = Shapes(
    extraSmall = RoundedCornerShape(NoTeXDim.rXs),
    small = RoundedCornerShape(NoTeXDim.rSm),
    medium = RoundedCornerShape(NoTeXDim.rMd),
    large = RoundedCornerShape(NoTeXDim.rLg),
    extraLarge = RoundedCornerShape(NoTeXDim.rLg),
)

private val typography = Typography(
    bodyLarge = NoTeXType.body,
    bodyMedium = NoTeXType.base,
    titleLarge = NoTeXType.xl,
    titleMedium = NoTeXType.cardTitle,
    labelSmall = NoTeXType.cap,
)

@Composable
fun NoTeXTheme(
    darkTheme: Boolean = false,
    accentHex: String = "#FF4A17",
    radiusScale: Float = 1f,
    content: @Composable () -> Unit,
) {
    val base = if (darkTheme) Dark else Light
    val accent = runCatching { Color(android.graphics.Color.parseColor(accentHex)) }.getOrDefault(base.accent)
    val p = base.copy(accent = accent, accentDeep = darken(accent))
    val scheme = if (darkTheme) darkColorScheme(
        primary = p.accent, onPrimary = Color.White,
        background = p.bg, onBackground = p.ink,
        surface = p.surface, onSurface = p.ink, outline = p.line,
    ) else lightColorScheme(
        primary = p.accent, onPrimary = Color.White,
        background = p.bg, onBackground = p.ink,
        surface = p.surface, onSurface = p.ink, outline = p.line,
    )
    val shapesScaled = Shapes(
        extraSmall = RoundedCornerShape(NoTeXDim.rXs * radiusScale),
        small = RoundedCornerShape(NoTeXDim.rSm * radiusScale),
        medium = RoundedCornerShape(NoTeXDim.rMd * radiusScale),
        large = RoundedCornerShape(NoTeXDim.rLg * radiusScale),
        extraLarge = RoundedCornerShape(NoTeXDim.rLg * radiusScale),
    )
    androidx.compose.runtime.CompositionLocalProvider(LocalPalette provides p) {
        MaterialTheme(colorScheme = scheme, shapes = shapesScaled, typography = typography, content = content)
    }
}

private fun darken(c: Color): Color = Color(c.red * 0.86f, c.green * 0.86f, c.blue * 0.86f, 1f)
