// @file ui/editor/EditorViewModel.kt
// @description 编辑器 ViewModel：加载/保存/删除笔记。
// @version 1.0.0
package com.baiyunstudio.notex.ui.editor

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.baiyunstudio.notex.data.Note
import com.baiyunstudio.notex.data.NoteDatabase
import kotlinx.coroutines.launch

class EditorViewModel(app: Application) : AndroidViewModel(app) {
    private val dao = NoteDatabase.get(app).noteDao()

    suspend fun load(id: Long): Note? = dao.get(id)

    fun save(id: Long?, title: String, body: String, favorite: Boolean) {
        viewModelScope.launch {
            val now = System.currentTimeMillis()
            if (id != null && id > 0) {
                val old = dao.get(id) ?: return@launch
                dao.update(old.copy(title = title.trim(), body = body, favorite = favorite, updatedAt = now))
            } else {
                dao.upsert(Note(title = title.trim(), body = body, favorite = favorite, updatedAt = now))
            }
        }
    }

    fun delete(id: Long?) {
        if (id == null || id <= 0) return
        viewModelScope.launch {
            dao.get(id)?.let { dao.delete(it) }
        }
    }
}
