// @file ui/settings/SettingsScreen.kt
// @description 设置页：对齐前端 settings.css（分组区块 / 行样式 / 标题）。
// @version 2.0.0
package com.baiyunstudio.notex.ui.settings

import androidx.compose.foundation.background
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.baiyunstudio.notex.ui.theme.LocalPalette
import com.baiyunstudio.notex.ui.theme.NoTeXDim
import com.baiyunstudio.notex.ui.theme.NoTeXType

@Composable
fun SettingsScreen(onBack: () -> Unit, onPersonalize: () -> Unit = {}) {
    val p = LocalPalette.current
    val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    val prefs by com.baiyunstudio.notex.data.Prefs.state.collectAsState()
    val dark = prefs.dark
    var indentFirst by remember { mutableStateOf(true) }
    var smartPunct by remember { mutableStateOf(true) }
    var scrollMemory by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().background(p.bg)) {
        // 顶栏
        Row(
            Modifier.fillMaxWidth().padding(start = 8.dp, end = 16.dp, top = statusTop + 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(40.dp).clip(RoundedCornerShape(NoTeXDim.rSm)).clickable(onClick = onBack),
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "返回", tint = p.ink, modifier = Modifier.size(20.dp)) }
            Text("设置", style = NoTeXType.lg.copy(fontWeight = FontWeight.Bold), color = p.ink)
        }

        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
            Group("外观") {
                RowItem(
                    label = "深色模式",
                    trailing = {
                        Switch(
                            checked = dark,
                            onCheckedChange = { v -> com.baiyunstudio.notex.data.Prefs.update { it.copy(dark = v) } },
                            colors = SwitchDefaults.colors(checkedTrackColor = p.accent, checkedThumbColor = p.surface),
                        )
                    },
                )
                RowItem(label = "字体与排版", value = "MiSans", onClick = { })
                RowItem(label = "个性化", value = "", onClick = onPersonalize)
            }
            Group("编辑") {
                RowItem(label = "首行缩进", trailing = {
                    Switch(checked = indentFirst, onCheckedChange = { indentFirst = it }, colors = SwitchDefaults.colors(checkedTrackColor = p.accent, checkedThumbColor = p.surface))
                })
                RowItem(label = "智能标点", trailing = {
                    Switch(checked = smartPunct, onCheckedChange = { smartPunct = it }, colors = SwitchDefaults.colors(checkedTrackColor = p.accent, checkedThumbColor = p.surface))
                })
                RowItem(label = "滚动位置记忆", trailing = {
                    Switch(checked = scrollMemory, onCheckedChange = { scrollMemory = it }, colors = SwitchDefaults.colors(checkedTrackColor = p.accent, checkedThumbColor = p.surface))
                })
            }
            Group("数据") {
                RowItem(label = "备份与恢复", value = "未设置", onClick = { })
                RowItem(label = "回收站保留期", value = "30 天", onClick = { })
            }
            Group("关于") {
                RowItem(label = "版本", value = "2.0.0-alpha01")
                RowItem(label = "第三方许可", value = "", onClick = { })
            }
            Spacer(Modifier.height(40.dp))
        }
    }
}

@Composable
private fun Group(title: String, content: @Composable () -> Unit) {
    val p = LocalPalette.current
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        Text(
            text = title,
            style = NoTeXType.cap.copy(fontWeight = FontWeight.SemiBold),
            color = p.ink2,
            modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 14.dp, bottom = 6.dp),
        )
        Column(Modifier.fillMaxWidth().background(p.surface).padding(horizontal = 20.dp)) {
            content()
        }
        Spacer(Modifier.height(1.dp).fillMaxWidth().background(p.line))
    }
}

@Composable
private fun RowItem(
    label: String,
    value: String? = null,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val p = LocalPalette.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = NoTeXType.base.copy(fontWeight = FontWeight.Medium), color = p.ink)
        Spacer(Modifier.weight(1f))
        if (trailing != null) trailing()
        else if (value != null) Text(value, style = NoTeXType.base, color = p.ink2)
    }
}
