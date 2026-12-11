// @file data/Note.kt
// @description 笔记实体（取代前端 noteStore 的 IndexedDB 结构）。
// @version 1.0.0
package com.baiyunstudio.notex.data

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "notes")
data class Note(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val title: String = "",
    val body: String = "",
    val tags: String = "",          // 逗号分隔标签
    val createdAt: Long = System.currentTimeMillis(),
    val updatedAt: Long = System.currentTimeMillis(),
    val favorite: Boolean = false,
)
