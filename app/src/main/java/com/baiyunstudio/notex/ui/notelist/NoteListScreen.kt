// @file ui/notelist/NoteListScreen.kt
// @description 笔记列表页：搜索 + 列表 + 新建（Compose 版，替代前端笔记卡片）。
// @version 1.0.0
package com.baiyunstudio.notex.ui.notelist

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.baiyunstudio.notex.data.Note
import com.baiyunstudio.notex.ui.theme.NoTeXColors

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NoteListScreen(
    onOpen: (Long) -> Unit,
    onNew: () -> Unit,
    onSettings: () -> Unit,
    vm: NoteListViewModel = viewModel(),
) {
    var query by rememberSaveable { mutableStateOf("") }
    val notes by vm.notes(query).collectAsState(initial = emptyList())
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("NoteX", style = MaterialTheme.typography.titleLarge) },
                actions = {
                    androidx.compose.material3.IconButton(onClick = onSettings) {
                        Icon(Icons.Filled.Settings, contentDescription = "设置", tint = NoTeXColors.Ink2)
                    }
                },
            )
        },
        floatingActionButton = {
            FloatingActionButton(onClick = onNew, containerColor = NoTeXColors.Accent) {
                Icon(Icons.Filled.Add, contentDescription = "新建笔记", tint = NoTeXColors.OnAccent)
            }
        },
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it; vm.setQuery(it) },
                label = { Text("搜索笔记") },
                leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                singleLine = true,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            )
            if (notes.isEmpty()) {
                Column(
                    Modifier.fillMaxSize(),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text("还没有笔记", style = MaterialTheme.typography.titleMedium, color = NoTeXColors.Ink2)
                    Spacer(Modifier.height(6.dp))
                    Text("点击右下角 + 开始记录", style = MaterialTheme.typography.bodyMedium, color = NoTeXColors.Ink3)
                }
            } else {
                LazyColumn(
                    Modifier.fillMaxSize().padding(horizontal = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    items(notes, key = { it.id }) { n -> NoteCard(n) { onOpen(n.id) } }
                    item { Spacer(Modifier.height(72.dp)) }
                }
            }
        }
    }
}

@Composable
private fun NoteCard(n: Note, onClick: () -> Unit) {
    Card(
        onClick = onClick,
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = NoTeXColors.Paper),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(14.dp)) {
            Text(
                if (n.title.isBlank()) "无标题" else n.title,
                style = MaterialTheme.typography.titleMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (n.body.isNotBlank()) {
                Spacer(Modifier.height(4.dp))
                Text(
                    n.body.replace("\n", " "),
                    style = MaterialTheme.typography.bodySmall,
                    color = NoTeXColors.Ink2,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.height(6.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    java.text.SimpleDateFormat("MM-dd HH:mm", java.util.Locale.CHINA)
                        .format(java.util.Date(n.updatedAt)),
                    style = MaterialTheme.typography.labelSmall,
                    color = NoTeXColors.Ink3,
                )
                Spacer(Modifier.weight(1f))
                if (n.favorite) Text("★", color = NoTeXColors.Accent)
            }
        }
    }
}
