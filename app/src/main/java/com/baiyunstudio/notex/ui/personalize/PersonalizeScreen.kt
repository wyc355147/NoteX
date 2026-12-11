// @file ui/personalize/PersonalizeScreen.kt
// @description 个性化设置：外观（深色/主题色）、圆角、阅读（编辑器字号/行距/字体）。
// @version 1.0.0
package com.baiyunstudio.notex.ui.personalize

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.baiyunstudio.notex.data.Prefs
import com.baiyunstudio.notex.data.PrefsState
import com.baiyunstudio.notex.ui.theme.LocalPalette
import com.baiyunstudio.notex.ui.theme.NoTeXDim
import com.baiyunstudio.notex.ui.theme.NoTeXType
import kotlin.math.roundToInt

private val Accents = listOf("#FF4A17", "#FF8A00", "#1E9E5A", "#2F7BE0", "#8E5BD9", "#E5484D", "#0FA3A3", "#5C5348")

@Composable
fun PersonalizeScreen(onBack: () -> Unit) {
    val p = LocalPalette.current
    val prefs by Prefs.state.collectAsState()
    val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()

    Column(Modifier.fillMaxSize().background(p.bg)) {
        Row(
            Modifier.fillMaxWidth().padding(start = 8.dp, end = 16.dp, top = statusTop + 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(40.dp).clip(RoundedCornerShape(NoTeXDim.rSm)).clickable(onClick = onBack),
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "返回", tint = p.ink, modifier = Modifier.size(20.dp)) }
            Text("个性化", style = NoTeXType.lg.copy(fontWeight = FontWeight.Bold), color = p.ink)
        }

        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            // ── 外观 ──
            CardGroup("外观") {
                Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("深色模式", style = NoTeXType.base.copy(fontWeight = FontWeight.Medium), color = p.ink)
                        Text("跟随你的阅读习惯", style = NoTeXType.sm, color = p.ink2)
                    }
                    Switch(
                        checked = prefs.dark,
                        onCheckedChange = { v -> Prefs.update { it.copy(dark = v) } },
                        colors = SwitchDefaults.colors(checkedTrackColor = p.accent, checkedThumbColor = p.surface),
                    )
                }
                Text("主题色", style = NoTeXType.sm, color = p.ink2, modifier = Modifier.padding(top = 10.dp))
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Accents.forEach { hex ->
                        val c = Color(android.graphics.Color.parseColor(hex))
                        val on = prefs.accent.equals(hex, ignoreCase = true)
                        Box(
                            Modifier
                                .size(26.dp)
                                .clip(CircleShape)
                                .background(c)
                                .border(if (on) 3.dp else 1.dp, if (on) p.accent else p.line2, CircleShape)
                                .clickable { Prefs.update { it.copy(accent = hex) } },
                        )
                    }
                }
            }

            // ── 圆角 ──
            CardGroup("圆角") {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("圆角大小", style = NoTeXType.base, color = p.ink, modifier = Modifier.width(80.dp))
                    Slider(
                        value = prefs.radiusScale,
                        onValueChange = { v -> Prefs.update { it.copy(radiusScale = v) } },
                        valueRange = 0.6f..1.6f,
                        modifier = Modifier.weight(1f),
                        colors = SliderDefaults.colors(thumbColor = p.accent, activeTrackColor = p.accent),
                    )
                    Text("${(prefs.radiusScale * 100).roundToInt()}%", style = NoTeXType.sm, color = p.ink2, modifier = Modifier.width(44.dp))
                }
            }

            // ── 阅读 ──
            CardGroup("阅读") {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("编辑器字号", style = NoTeXType.base, color = p.ink, modifier = Modifier.width(80.dp))
                    Slider(
                        value = prefs.editorFontSize,
                        onValueChange = { v -> Prefs.update { it.copy(editorFontSize = v) } },
                        valueRange = 14f..22f,
                        modifier = Modifier.weight(1f),
                        colors = SliderDefaults.colors(thumbColor = p.accent, activeTrackColor = p.accent),
                    )
                    Text("${prefs.editorFontSize.roundToInt()}", style = NoTeXType.sm, color = p.ink2, modifier = Modifier.width(44.dp))
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text("行距", style = NoTeXType.base, color = p.ink, modifier = Modifier.width(80.dp))
                    Slider(
                        value = prefs.editorLineHeight,
                        onValueChange = { v -> Prefs.update { it.copy(editorLineHeight = v) } },
                        valueRange = 1.4f..2.2f,
                        modifier = Modifier.weight(1f),
                        colors = SliderDefaults.colors(thumbColor = p.accent, activeTrackColor = p.accent),
                    )
                    Text(String.format("%.1f", prefs.editorLineHeight), style = NoTeXType.sm, color = p.ink2, modifier = Modifier.width(44.dp))
                }
                Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("正文字体", style = NoTeXType.base, color = p.ink, modifier = Modifier.weight(1f))
                    SegBtn("文楷", prefs.editorFont == "note") { Prefs.update { it.copy(editorFont = "note") } }
                    Spacer(Modifier.width(8.dp))
                    SegBtn("MiSans", prefs.editorFont == "body") { Prefs.update { it.copy(editorFont = "body") } }
                }
            }

            // ── 恢复默认 ──
            Box(Modifier.fillMaxWidth().padding(20.dp), contentAlignment = Alignment.Center) {
                TextButton(onClick = { Prefs.update { PrefsState() } }) {
                    Text("恢复默认", color = p.danger, style = NoTeXType.base)
                }
            }
            Spacer(Modifier.height(30.dp))
        }
    }
}

@Composable
private fun CardGroup(title: String, content: @Composable () -> Unit) {
    val p = LocalPalette.current
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        Text(
            title,
            style = NoTeXType.cap.copy(fontWeight = FontWeight.SemiBold),
            color = p.ink2,
            modifier = Modifier.padding(start = 20.dp, top = 14.dp, bottom = 6.dp),
        )
        Column(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp)
                .clip(RoundedCornerShape(NoTeXDim.rMd))
                .background(p.surface)
                .border(1.dp, p.line, RoundedCornerShape(NoTeXDim.rMd))
                .padding(horizontal = 16.dp, vertical = 10.dp),
        ) { content() }
    }
}

@Composable
private fun SegBtn(label: String, active: Boolean, onClick: () -> Unit) {
    val p = LocalPalette.current
    Box(
        Modifier
            .clip(RoundedCornerShape(NoTeXDim.rSm))
            .background(if (active) p.ink else p.bg2)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 6.dp),
    ) {
        Text(label, style = NoTeXType.sm.copy(fontWeight = FontWeight.Medium), color = if (active) p.bg else p.ink2)
    }
}
