// @file ui/notelist/NoteListViewModel.kt
// @description 笔记列表 ViewModel：搜索防抖 + Flow 数据。
// @version 1.0.0
package com.baiyunstudio.notex.ui.notelist

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.baiyunstudio.notex.data.Note
import com.baiyunstudio.notex.data.NoteDatabase
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.flatMapLatest

@OptIn(FlowPreview::class, ExperimentalCoroutinesApi::class)
class NoteListViewModel(app: Application) : AndroidViewModel(app) {
    private val dao = NoteDatabase.get(app).noteDao()
    private val q = MutableStateFlow("")

    fun setQuery(s: String) { q.value = s }

    fun notes(current: String): Flow<List<Note>> =
        if (current.isBlank()) dao.observeAll()
        else q.debounce(250).flatMapLatest { dao.search(it) }
}
