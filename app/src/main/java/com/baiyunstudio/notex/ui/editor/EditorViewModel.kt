// @file ui/editor/EditorViewModel.kt
// @description 编辑器 ViewModel：加载/保存/移入回收站。
// @version 2.0.0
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

    fun save(
        id: Long?,
        title: String,
        body: String,
        favorite: Boolean,
        pinned: Boolean = false,
        color: String = "",
    ) {
        viewModelScope.launch {
            val now = System.currentTimeMillis()
            if (id != null && id > 0) {
                val old = dao.get(id) ?: return@launch
                dao.update(
                    old.copy(
                        title = title.trim(), body = body, favorite = favorite,
                        pinned = pinned, color = color, updatedAt = now,
                    ),
                )
            } else {
                dao.upsert(
                    Note(
                        title = title.trim(), body = body, favorite = favorite,
                        pinned = pinned, color = color, updatedAt = now,
                    ),
                )
            }
        }
    }

    fun moveToTrash(id: Long) = viewModelScope.launch {
        dao.moveToTrash(id, System.currentTimeMillis())
    }
}
