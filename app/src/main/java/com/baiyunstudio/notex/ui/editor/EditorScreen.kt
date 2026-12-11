// @file ui/editor/EditorScreen.kt
// @description 笔记编辑页：对齐前端 editor.css（ed-mhead/ed-title/ed-body/底部工具栏）。
// @version 2.0.0
package com.baiyunstudio.notex.ui.editor

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.filled.Sell
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.baiyunstudio.notex.data.Note
import com.baiyunstudio.notex.ui.theme.FontNote
import com.baiyunstudio.notex.ui.theme.LocalPalette
import com.baiyunstudio.notex.ui.theme.NoTeXDim
import com.baiyunstudio.notex.ui.theme.NoTeXType

/** 编辑器色板（对齐前端 swatches） */
private val Swatches = listOf("#FFC53D", "#FF8A65", "#F06292", "#BA68C8", "#64B5F6", "#4DB6AC", "#81C784", "#A1887F")

@Composable
fun EditorScreen(noteId: Long?, onBack: () -> Unit, vm: EditorViewModel = viewModel()) {
    val p = LocalPalette.current
    var title by rememberSaveable { mutableStateOf("") }
    var body by rememberSaveable { mutableStateOf("") }
    var favorite by rememberSaveable { mutableStateOf(false) }
    var pinned by rememberSaveable { mutableStateOf(false) }
    var color by rememberSaveable { mutableStateOf("") }
    var loaded by rememberSaveable { mutableStateOf(false) }
    var menuOpen by remember { mutableStateOf(false) }
    var swatchOpen by remember { mutableStateOf(false) }

    LaunchedEffect(noteId) {
        if (noteId != null && noteId > 0) {
            vm.load(noteId)?.let { n ->
                title = n.title; body = n.body; favorite = n.favorite; pinned = n.pinned; color = n.color
            }
        }
        loaded = true
    }

    val prefs by com.baiyunstudio.notex.data.Prefs.state.collectAsState()
    val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()

    Column(Modifier.fillMaxSize().background(p.surface).imePadding()) {
        // ── ed-mhead ──────────────────────────────────────────────────
        Row(
            Modifier
                .fillMaxWidth()
                .padding(start = 12.dp, end = 12.dp, top = statusTop + 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(36.dp).clip(CircleShape)
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {
                        vm.save(noteId, title, body, favorite, pinned, color); onBack()
                    },
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "返回", tint = p.ink, modifier = Modifier.size(20.dp)) }
            Spacer(Modifier.width(4.dp))
            Text(if (noteId == null || noteId <= 0) "新笔记" else "", style = NoTeXType.base, color = p.ink2, modifier = Modifier.weight(1f))
            Box {
                Box(
                    Modifier.size(36.dp).clip(CircleShape)
                        .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { menuOpen = true },
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.Filled.MoreVert, "更多", tint = p.ink, modifier = Modifier.size(20.dp)) }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    DropdownMenuItem(text = { Text(if (pinned) "取消置顶" else "置顶") }, leadingIcon = { Icon(Icons.Filled.PushPin, null) }, onClick = { pinned = !pinned; menuOpen = false })
                    DropdownMenuItem(text = { Text(if (favorite) "取消收藏" else "收藏") }, leadingIcon = { Icon(Icons.Filled.Favorite, null) }, onClick = { favorite = !favorite; menuOpen = false })
                    DropdownMenuItem(text = { Text("笔记颜色") }, leadingIcon = { Icon(Icons.Filled.Sell, null) }, onClick = { swatchOpen = !swatchOpen; menuOpen = false })
                    if (noteId != null && noteId > 0) {
                        DropdownMenuItem(text = { Text("移到回收站") }, leadingIcon = { Icon(Icons.Filled.Delete, null) }, onClick = { vm.moveToTrash(noteId); onBack() })
                    }
                }
            }
            Box(
                Modifier.size(36.dp).clip(CircleShape)
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {
                        vm.save(noteId, title, body, favorite, pinned, color); onBack()
                    },
                contentAlignment = Alignment.Center,
            ) { Icon(Icons.Filled.Check, "保存", tint = p.accent, modifier = Modifier.size(20.dp)) }
        }

        // 色板
        if (swatchOpen) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                listOf("").plus(Swatches).forEach { c ->
                    val on = c == color
                    Box(
                        Modifier
                            .size(23.dp)
                            .clip(CircleShape)
                            .background(if (c.isEmpty()) p.surface else Color(android.graphics.Color.parseColor(c)))
                            .border(1.5.dp, if (on) p.accent else p.line2, CircleShape)
                            .clickable { color = c },
                        contentAlignment = Alignment.Center,
                    ) {
                        if (c.isEmpty()) Text("×", style = NoTeXType.cap, color = p.ink2)
                    }
                }
            }
        }

        // ── ed-title + ed-body（共用滚动）─────────────────────────────
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            BasicTextField(
                value = title,
                onValueChange = { title = it },
                textStyle = NoTeXType.x2.copy(fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, lineHeight = 1.3.em, color = p.ink),
                modifier = Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 6.dp),
                decorationBox = { inner ->
                    if (title.isEmpty()) Text("标题", style = NoTeXType.x2.copy(fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = p.ink2.copy(alpha = 0.55f)))
                    inner()
                },
            )
            BasicTextField(
                value = body,
                onValueChange = { body = it },
                textStyle = androidx.compose.ui.text.TextStyle(
                    fontFamily = if (prefs.editorFont == "note") FontNote else NoTeXType.base.fontFamily,
                    fontSize = prefs.editorFontSize.sp,
                    lineHeight = (prefs.editorFontSize * prefs.editorLineHeight).sp,
                    color = p.ink,
                ),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(top = 6.dp, bottom = 120.dp),
                decorationBox = { inner ->
                    if (body.isEmpty()) Text(
                        "开始写下此刻的想法…",
                        style = androidx.compose.ui.text.TextStyle(
                            fontFamily = if (prefs.editorFont == "note") FontNote else NoTeXType.base.fontFamily,
                            fontSize = prefs.editorFontSize.sp,
                            color = p.ink2.copy(alpha = 0.6f),
                        ),
                    )
                    inner()
                },
            )
        }

        // ── 底部工具栏 ────────────────────────────────────────────────
        Row(
            Modifier
                .fillMaxWidth()
                .background(p.surface)
                .padding(horizontal = 20.dp)
                .padding(top = 9.dp, bottom = navBottom + 9.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "${body.replace("\n", "").length} 字",
                style = NoTeXType.mono,
                color = p.ink2,
            )
            Spacer(Modifier.weight(1f))
            color.takeIf { it.isNotBlank() }?.let { c ->
                Box(Modifier.size(10.dp).clip(CircleShape).background(Color(android.graphics.Color.parseColor(c))))
                Spacer(Modifier.width(8.dp))
            }
            if (pinned) { Text("置顶", style = NoTeXType.cap, color = p.accent); Spacer(Modifier.width(8.dp)) }
            if (favorite) { Text("收藏", style = NoTeXType.cap, color = p.warn) }
        }
    }
}
