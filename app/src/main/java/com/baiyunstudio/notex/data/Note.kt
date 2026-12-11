// @file data/Note.kt
// @description 笔记实体（对齐前端 noteStore 的笔记结构）。
// @version 2.0.0
package com.baiyunstudio.notex.data

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "notes")
data class Note(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val title: String = "",
    val body: String = "",
    val tags: String = "",              // 逗号分隔
    val color: String = "",             // 笔记色 hex，如 #FFC53D；空=无
    val pinned: Boolean = false,
    val favorite: Boolean = false,
    val createdAt: Long = System.currentTimeMillis(),
    val updatedAt: Long = System.currentTimeMillis(),
    val deletedAt: Long = 0L,           // >0 在回收站
)
