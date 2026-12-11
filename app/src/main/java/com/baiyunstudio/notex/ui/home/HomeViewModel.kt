// @file ui/home/HomeViewModel.kt
// @description 主页 ViewModel：笔记列表 / 搜索 / 回收站 / 轻操作（置顶、收藏、删除）。
// @version 2.0.0
package com.baiyunstudio.notex.ui.home

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.baiyunstudio.notex.data.Note
import com.baiyunstudio.notex.data.NoteDatabase
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

enum class NoteFilter { ALL, PINNED, FAV, INBOX, TRASH }

enum class SortMode { UPDATED, CREATED, TITLE }

@OptIn(ExperimentalCoroutinesApi::class)
class HomeViewModel(app: Application) : AndroidViewModel(app) {
    private val dao = NoteDatabase.get(app).noteDao()

    private val _query = MutableStateFlow("")
    val query: StateFlow<String> = _query.asStateFlow()

    private val _filter = MutableStateFlow(NoteFilter.ALL)
    val filter: StateFlow<NoteFilter> = _filter.asStateFlow()

    private val _sort = MutableStateFlow(SortMode.UPDATED)
    val sort: StateFlow<SortMode> = _sort.asStateFlow()

    private val _tag = MutableStateFlow<String?>(null)
    val tag: StateFlow<String?> = _tag.asStateFlow()

    fun setSort(s: SortMode) { _sort.value = s }

    fun setTag(t: String?) { _tag.value = t }

    val notes: StateFlow<List<Note>> =
        combine(_query.debounce(250), _filter, _tag, _sort) { q, f, t, s -> Query4(q, f, t, s) }
            .flatMapLatest { (q, f, _, _) ->
                when {
                    f == NoteFilter.TRASH -> dao.observeTrash()
                    q.isBlank() -> dao.observeAll()
                    else -> dao.search(q)
                }
            }
            .combine(combine(_filter, _tag, _sort) { f, t, s -> Triple(f, t, s) }) { list, triple ->
                val (f, t, s) = triple
                var out = list
                when (f) {
                    NoteFilter.PINNED -> out = out.filter { it.pinned }
                    NoteFilter.FAV -> out = out.filter { it.favorite }
                    else -> {}
                }
                if (t != null) out = out.filter { n -> n.tags.split(',').map { it.trim() }.contains(t) }
                when (s) {
                    SortMode.UPDATED -> out.sortedWith(compareByDescending<Note> { it.pinned }.thenByDescending { it.updatedAt })
                    SortMode.CREATED -> out.sortedWith(compareByDescending<Note> { it.pinned }.thenByDescending { it.createdAt })
                    SortMode.TITLE -> out.sortedWith(compareByDescending<Note> { it.pinned }.thenBy { it.title })
                }
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    private data class Query4(val q: String, val f: NoteFilter, val t: String?, val s: SortMode)

    fun setQuery(s: String) { _query.value = s }

    fun setFilter(f: NoteFilter) { _filter.value = f }

    fun togglePinned(n: Note) = viewModelScope.launch { dao.setPinned(n.id, !n.pinned) }

    fun toggleFavorite(n: Note) = viewModelScope.launch { dao.setFavorite(n.id, !n.favorite) }

    fun moveToTrash(n: Note) = viewModelScope.launch { dao.moveToTrash(n.id, System.currentTimeMillis()) }

    fun restore(n: Note) = viewModelScope.launch { dao.restore(n.id) }

    fun deleteForever(n: Note) = viewModelScope.launch { dao.deleteById(n.id) }
}
