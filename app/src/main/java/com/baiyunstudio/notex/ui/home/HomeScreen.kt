// @file ui/home/HomeScreen.kt
// @description 主页：顶栏（搜索/排序/视图）+ 瀑布流卡片 + 长按操作 + 空态 + FAB + 侧栏（分类/标签）。
// @version 2.1.0
package com.baiyunstudio.notex.ui.home

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.staggeredgrid.LazyVerticalStaggeredGrid
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridCells
import androidx.compose.foundation.lazy.staggeredgrid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.GridView
import androidx.compose.material.icons.filled.Inbox
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.PushPin
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Sort
import androidx.compose.material.icons.filled.ViewAgenda
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.baiyunstudio.notex.data.Note
import com.baiyunstudio.notex.ui.theme.FontNote
import com.baiyunstudio.notex.ui.theme.LocalPalette
import com.baiyunstudio.notex.ui.theme.NoTeXDim
import com.baiyunstudio.notex.ui.theme.NoTeXMotion
import com.baiyunstudio.notex.ui.theme.NoTeXType
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.floor
import kotlin.math.max

@Composable
fun HomeScreen(
    onOpen: (Long) -> Unit,
    onNew: () -> Unit,
    onSettings: () -> Unit,
    vm: HomeViewModel = viewModel(),
) {
    val p = LocalPalette.current
    val notes by vm.notes.collectAsState()
    val filter by vm.filter.collectAsState()
    val sort by vm.sort.collectAsState()
    val tagFilter by vm.tag.collectAsState()
    var query by remember { mutableStateOf("") }
    var railOpen by remember { mutableStateOf(false) }
    var listView by remember { mutableStateOf(false) }
    var sortOpen by remember { mutableStateOf(false) }
    var actionNote by remember { mutableStateOf<Note?>(null) }

    Box(Modifier.fillMaxSize().background(p.bg)) {
        Column(Modifier.fillMaxSize()) {
            TopBar(
                query = query,
                onQuery = { query = it; vm.setQuery(it) },
                onMenu = { railOpen = true },
                listView = listView,
                onToggleView = { listView = !listView },
                sortOpen = sortOpen,
                onSortOpen = { sortOpen = true },
                onSortPick = { s -> vm.setSort(s); sortOpen = false },
                sort = sort,
            )
            if (tagFilter != null) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("#$tagFilter", style = NoTeXType.sm.copy(fontWeight = FontWeight.SemiBold), color = p.accent)
                    Spacer(Modifier.width(8.dp))
                    Text("清除筛选", style = NoTeXType.sm, color = p.ink2, modifier = Modifier.clickable { vm.setTag(null) })
                }
            }
            when {
                notes.isEmpty() && query.isBlank() && tagFilter == null -> EmptyState(filter, onNew)
                listView -> NoteListBody(notes, onOpen, onLong = { actionNote = it })
                else -> BoardGrid(notes = notes, onOpen = onOpen, onLong = { actionNote = it })
            }
        }

        if (filter != NoteFilter.TRASH) {
            Surface(
                onClick = onNew,
                shape = RoundedCornerShape(NoTeXDim.rLg),
                color = p.accent,
                shadowElevation = 10.dp,
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(
                        end = NoTeXDim.fabInset,
                        bottom = 20.dp + WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding(),
                    )
                    .size(NoTeXDim.fab),
            ) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Icon(Icons.Filled.Add, contentDescription = "新建", tint = Color.White, modifier = Modifier.size(24.dp))
                }
            }
        }

        AnimatedVisibility(visible = railOpen, enter = fadeIn(tween(NoTeXMotion.durSlow)), exit = fadeOut(tween(NoTeXMotion.durSlow))) {
            Box(
                Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.38f))
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { railOpen = false },
            )
        }
        AnimatedVisibility(
            visible = railOpen,
            enter = slideInHorizontally(tween(450)) { -it },
            exit = slideOutHorizontally(tween(NoTeXMotion.durBase)) { -it },
        ) {
            RailDrawer(
                filter = filter,
                notes = notes,
                activeTag = tagFilter,
                onPick = { f -> vm.setFilter(f); vm.setTag(null); railOpen = false },
                onPickTag = { t -> vm.setTag(if (t == tagFilter) null else t); railOpen = false },
                onSettings = { railOpen = false; onSettings() },
            )
        }
    }

    // 长按操作
    actionNote?.let { n ->
        AlertDialog(
            onDismissRequest = { actionNote = null },
            title = { Text(n.title.ifBlank { "无标题" }, style = NoTeXType.lg) },
            text = {
                Column {
                    ActionRow(if (n.pinned) "取消置顶" else "置顶") { vm.togglePinned(n); actionNote = null }
                    ActionRow(if (n.favorite) "取消收藏" else "收藏") { vm.toggleFavorite(n); actionNote = null }
                    if (filter == NoteFilter.TRASH) {
                        ActionRow("恢复") { vm.restore(n); actionNote = null }
                        ActionRow("彻底删除") { vm.deleteForever(n); actionNote = null }
                    } else {
                        ActionRow("移到回收站") { vm.moveToTrash(n); actionNote = null }
                    }
                }
            },
            confirmButton = {},
            dismissButton = { TextButton(onClick = { actionNote = null }) { Text("取消") } },
        )
    }
}

@Composable
private fun ActionRow(label: String, onClick: () -> Unit) {
    val p = LocalPalette.current
    Text(
        label,
        style = NoTeXType.base,
        color = p.ink,
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(NoTeXDim.rSm))
            .clickable(onClick = onClick)
            .padding(vertical = 12.dp, horizontal = 4.dp),
    )
}

// ── 顶栏（main.css .topbar / .search-btn）──────────────────────────────
@Composable
private fun TopBar(
    query: String,
    onQuery: (String) -> Unit,
    onMenu: () -> Unit,
    listView: Boolean,
    onToggleView: () -> Unit,
    sortOpen: Boolean,
    onSortOpen: () -> Unit,
    onSortPick: (SortMode) -> Unit,
    sort: SortMode,
) {
    val p = LocalPalette.current
    val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(p.bg)
            .padding(top = statusTop + 12.dp, bottom = 12.dp, start = 16.dp, end = 16.dp)
            .heightIn(min = 28.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconSquare(Icons.Filled.Menu, "菜单", onClick = onMenu)
        Spacer(Modifier.width(8.dp))
        Box(
            modifier = Modifier
                .weight(1f)
                .clip(RoundedCornerShape(NoTeXDim.rSm))
                .background(p.surface)
                .border(1.dp, p.line, RoundedCornerShape(NoTeXDim.rSm))
                .padding(horizontal = 13.dp, vertical = 10.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Search, null, tint = p.ink2, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(8.dp))
                androidx.compose.foundation.text.BasicTextField(
                    value = query,
                    onValueChange = onQuery,
                    singleLine = true,
                    textStyle = NoTeXType.base.copy(color = p.ink2),
                    modifier = Modifier.weight(1f),
                    decorationBox = { inner ->
                        if (query.isEmpty()) Text("搜索笔记…", style = NoTeXType.base, color = p.ink2, maxLines = 1)
                        inner()
                    },
                )
            }
        }
        Spacer(Modifier.width(8.dp))
        Box {
            IconSquare(Icons.Filled.Sort, "排序", onClick = onSortOpen)
            DropdownMenu(expanded = sortOpen, onDismissRequest = { onSortOpen() }) {
                DropdownMenuItem(text = { Text("按更新时间") }, onClick = { onSortPick(SortMode.UPDATED) })
                DropdownMenuItem(text = { Text("按创建时间") }, onClick = { onSortPick(SortMode.CREATED) })
                DropdownMenuItem(text = { Text("按标题") }, onClick = { onSortPick(SortMode.TITLE) })
            }
        }
        Spacer(Modifier.width(4.dp))
        IconSquare(if (listView) Icons.Filled.GridView else Icons.Filled.ViewAgenda, "切换视图", onClick = onToggleView)
    }
}

@Composable
private fun IconSquare(icon: ImageVector, desc: String, onClick: () -> Unit) {
    val p = LocalPalette.current
    Box(
        modifier = Modifier
            .size(40.dp)
            .clip(RoundedCornerShape(NoTeXDim.rSm))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription = desc, tint = p.ink, modifier = Modifier.size(20.dp))
    }
}

// ── 瀑布流（card.css .board/.grid/.card）────────────────────────────────
@Composable
private fun BoardGrid(notes: List<Note>, onOpen: (Long) -> Unit, onLong: (Note) -> Unit) {
    val p = LocalPalette.current
    if (notes.isEmpty()) {
        Box(Modifier.fillMaxSize().padding(top = 48.dp), contentAlignment = Alignment.TopCenter) {
            Text("没有匹配的笔记", style = NoTeXType.base, color = p.ink2)
        }
        return
    }
    BoxWithConstraints(
        Modifier
            .fillMaxSize()
            .padding(start = NoTeXDim.boardPadH, end = NoTeXDim.boardPadH, top = NoTeXDim.boardPadTop, bottom = NoTeXDim.boardPadBottom),
    ) {
        val width = maxWidth
        val cols = max(1, floor((width.value + NoTeXDim.colGap.value) / (NoTeXDim.colWidth.value + NoTeXDim.colGap.value)).toInt())
        LazyVerticalStaggeredGrid(
            columns = StaggeredGridCells.Fixed(cols),
            horizontalArrangement = Arrangement.spacedBy(NoTeXDim.colGap),
            verticalItemSpacing = NoTeXDim.cardGap,
            modifier = Modifier.fillMaxSize(),
        ) {
            items(notes, key = { it.id }) { n ->
                NoteCard(note = n, onClick = { onOpen(n.id) }, onLong = { onLong(n) })
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun NoteCard(note: Note, onClick: () -> Unit, onLong: () -> Unit) {
    val p = LocalPalette.current
    var appeared by remember { mutableStateOf(false) }
    LaunchedEffect(note.id) { appeared = true }
    val anim by animateFloatAsState(
        targetValue = if (appeared) 1f else 0f,
        animationSpec = tween(NoTeXMotion.durSlow + 130),
        label = "cardIn",
    )
    val nc = runCatching { if (note.color.isNotBlank()) Color(android.graphics.Color.parseColor(note.color)) else null }.getOrNull()
    val bg = if (nc != null) p.tintedSurface(nc) else p.surface
    val borderColor = if (nc != null) p.tintedBorder(nc) else p.line

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(NoTeXDim.rMd))
            .background(bg)
            .border(1.dp, borderColor, RoundedCornerShape(NoTeXDim.rMd))
            .combinedClickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
                onLongClick = onLong,
            )
            .padding(start = 15.dp, end = 15.dp, top = 15.dp, bottom = 12.dp)
            .alpha(anim),
    ) {
        Column {
            Text(
                text = note.title.ifBlank { "无标题" },
                style = NoTeXType.cardTitle,
                color = p.ink,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            val excerpt = note.body.trim()
            if (excerpt.isNotBlank()) {
                Spacer(Modifier.height(8.dp))
                Text(
                    text = excerpt,
                    style = NoTeXType.cardExcerpt,
                    color = p.ink2,
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.height(12.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .drawBehind {
                        drawLine(
                            color = p.line,
                            start = Offset(0f, 0f),
                            end = Offset(size.width, 0f),
                            strokeWidth = 1f,
                            pathEffect = PathEffect.dashPathEffect(floatArrayOf(4f, 4f)),
                        )
                    }
                    .padding(top = 9.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                    if (note.pinned) {
                        Icon(Icons.Filled.PushPin, null, tint = p.accent, modifier = Modifier.size(10.dp))
                        Spacer(Modifier.width(4.dp))
                    }
                    if (note.favorite) {
                        Icon(Icons.Filled.Favorite, null, tint = p.warn, modifier = Modifier.size(10.dp))
                        Spacer(Modifier.width(4.dp))
                    }
                    Text(timeLabel(note.updatedAt), style = NoTeXType.cardMeta, color = p.ink2, maxLines = 1)
                }
                val tag = note.tags.split(',').firstOrNull { it.isNotBlank() }?.trim()
                if (tag != null) Text("#$tag", style = NoTeXType.cardMeta, color = p.ink2, maxLines = 1)
            }
        }
    }
}

// ── 列表视图（card.css [data-view=list]）───────────────────────────────
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun NoteListBody(notes: List<Note>, onOpen: (Long) -> Unit, onLong: (Note) -> Unit) {
    val p = LocalPalette.current
    androidx.compose.foundation.lazy.LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(start = NoTeXDim.boardPadH, end = NoTeXDim.boardPadH, top = NoTeXDim.boardPadTop, bottom = NoTeXDim.boardPadBottom),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        items(notes.size, key = { notes[it].id }) { i ->
            val n = notes[i]
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(NoTeXDim.rMd))
                    .background(p.surface)
                    .border(1.dp, p.line, RoundedCornerShape(NoTeXDim.rMd))
                    .combinedClickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = { onOpen(n.id) },
                        onLongClick = { onLong(n) },
                    )
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = n.title.ifBlank { "无标题" },
                    style = NoTeXType.cardTitle,
                    color = p.ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Column(horizontalAlignment = Alignment.End) {
                    if (n.pinned) Icon(Icons.Filled.PushPin, null, tint = p.accent, modifier = Modifier.size(10.dp))
                    Text(timeLabel(n.updatedAt), style = NoTeXType.cardMeta, color = p.ink2)
                }
            }
        }
    }
}

// ── 空态（empty.css .empty）────────────────────────────────────────────
@Composable
private fun EmptyState(filter: NoteFilter, onNew: () -> Unit) {
    val p = LocalPalette.current
    val title = when (filter) {
        NoteFilter.TRASH -> "回收站是空的"
        NoteFilter.FAV -> "还没有收藏"
        NoteFilter.PINNED -> "还没有置顶"
        NoteFilter.INBOX -> "收件箱是空的"
        NoteFilter.ALL -> "开始你的第一篇笔记"
    }
    val desc = if (filter == NoteFilter.TRASH) "删除的笔记会在这里保留 30 天" else "轻触右下角按钮，记录此刻的想法"
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 20.dp)
            .padding(top = 80.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            modifier = Modifier
                .size(110.dp)
                .drawBehind {
                    drawCircle(
                        color = p.line2,
                        radius = size.minDimension / 2 - 1f,
                        style = androidx.compose.ui.graphics.drawscope.Stroke(
                            width = 3f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(6f, 6f)),
                        ),
                    )
                    drawCircle(color = p.line, radius = size.minDimension / 2 - 14f, style = androidx.compose.ui.graphics.drawscope.Stroke(width = 2f))
                    drawCircle(color = p.accent, radius = 4f, center = Offset(size.width / 2, 4f))
                },
        )
        Spacer(Modifier.height(26.dp))
        Text(title, style = NoTeXType.x2, color = p.ink)
        Spacer(Modifier.height(8.dp))
        Text(desc, style = NoTeXType.base, color = p.ink2)
    }
}

// ── 侧栏（rail.css）────────────────────────────────────────────────────
@Composable
private fun RailDrawer(
    filter: NoteFilter,
    notes: List<Note>,
    activeTag: String?,
    onPick: (NoteFilter) -> Unit,
    onPickTag: (String) -> Unit,
    onSettings: () -> Unit,
) {
    val p = LocalPalette.current
    val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val tags = remember(notes) {
        notes.flatMap { it.tags.split(',') }.map { it.trim() }.filter { it.isNotEmpty() }
            .groupingBy { it }.eachCount().entries.sortedByDescending { it.value }.take(30)
    }
    Column(
        modifier = Modifier
            .width(NoTeXDim.railWidth)
            .fillMaxHeight()
            .background(p.bg2)
            .drawBehind {
                drawLine(color = p.line, start = Offset(size.width, 0f), end = Offset(size.width, size.height), strokeWidth = 1f)
            }
            .padding(start = 16.dp, end = 16.dp, top = statusTop + 18.dp, bottom = navBottom + 18.dp),
    ) {
        Text("NoTeX", style = NoTeXType.xl, color = p.ink, modifier = Modifier.padding(start = 12.dp, bottom = 14.dp))
        val items = listOf(
            Triple("全部笔记", NoteFilter.ALL, Icons.Filled.Inbox),
            Triple("置顶", NoteFilter.PINNED, Icons.Filled.PushPin),
            Triple("收藏", NoteFilter.FAV, Icons.Filled.Favorite),
            Triple("回收站", NoteFilter.TRASH, Icons.Outlined.Delete),
        )
        items.forEach { (label, f, icon) ->
            val active = filter == f && activeTag == null
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(NoTeXDim.rSm))
                    .background(if (active) p.ink else Color.Transparent)
                    .clickable { onPick(f) }
                    .padding(horizontal = 12.dp, vertical = 11.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(icon, null, tint = if (active) p.bg else p.ink, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(10.dp))
                Text(label, style = NoTeXType.base.copy(fontWeight = FontWeight.Medium), color = if (active) p.bg else p.ink, modifier = Modifier.weight(1f))
            }
            Spacer(Modifier.height(4.dp))
        }

        if (tags.isNotEmpty()) {
            Text(
                "标签",
                style = NoTeXType.cap.copy(fontWeight = FontWeight.SemiBold, letterSpacing = 0.1.em),
                color = p.ink2,
                modifier = Modifier.padding(start = 12.dp, top = 14.dp, bottom = 6.dp),
            )
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
                tags.forEach { (t, count) ->
                    val on = t == activeTag
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(NoTeXDim.rSm))
                            .background(if (on) p.ink else Color.Transparent)
                            .clickable { onPickTag(t) }
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.size(7.dp).clip(CircleShape).background(if (on) p.bg else p.line2))
                        Spacer(Modifier.width(10.dp))
                        Text("#$t", style = NoTeXType.base, color = if (on) p.bg else p.ink, modifier = Modifier.weight(1f))
                        Text("$count", style = NoTeXType.cap, color = if (on) p.bg else p.ink2)
                    }
                }
            }
        }

        Spacer(Modifier.weight(1f))
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(NoTeXDim.rSm))
                .clickable(onClick = onSettings)
                .padding(horizontal = 12.dp, vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Filled.Settings, null, tint = p.ink, modifier = Modifier.size(15.dp))
            Spacer(Modifier.width(10.dp))
            Text("设置", style = NoTeXType.base, color = p.ink)
        }
    }
}

// ── 工具：时间标签 ────────────────────────────────────────────────────
private fun timeLabel(ts: Long): String {
    val zone = ZoneId.systemDefault()
    val d = Instant.ofEpochMilli(ts).atZone(zone).toLocalDate()
    val today = LocalDate.now(zone)
    return when {
        d == today -> "今天"
        d == today.minusDays(1) -> "昨天"
        d.year == today.year -> d.format(DateTimeFormatter.ofPattern("M 月 d 日"))
        else -> d.format(DateTimeFormatter.ofPattern("yyyy.M.d"))
    }
}
