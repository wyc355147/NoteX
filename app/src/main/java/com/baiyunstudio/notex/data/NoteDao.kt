// @file data/NoteDao.kt
// @description 笔记 DAO：列表/搜索/增删改（Flow 驱动 UI）。
// @version 2.0.0
package com.baiyunstudio.notex.data

import androidx.room.Dao
import androidx.room.Delete
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

@Dao
interface NoteDao {
    @Query("SELECT * FROM notes WHERE deletedAt = 0 ORDER BY pinned DESC, updatedAt DESC")
    fun observeAll(): Flow<List<Note>>

    @Query(
        "SELECT * FROM notes WHERE deletedAt = 0 AND (title LIKE '%' || :q || '%' OR body LIKE '%' || :q || '%') " +
            "ORDER BY pinned DESC, updatedAt DESC"
    )
    fun search(q: String): Flow<List<Note>>

    @Query("SELECT * FROM notes WHERE deletedAt > 0 ORDER BY deletedAt DESC")
    fun observeTrash(): Flow<List<Note>>

    @Query("SELECT * FROM notes WHERE id = :id")
    suspend fun get(id: Long): Note?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(note: Note): Long

    @Update
    suspend fun update(note: Note)

    @Delete
    suspend fun delete(note: Note)

    @Query("UPDATE notes SET deletedAt = :ts WHERE id = :id")
    suspend fun moveToTrash(id: Long, ts: Long)

    @Query("UPDATE notes SET deletedAt = 0 WHERE id = :id")
    suspend fun restore(id: Long)

    @Query("DELETE FROM notes WHERE id = :id")
    suspend fun deleteById(id: Long)

    @Query("UPDATE notes SET pinned = :pinned WHERE id = :id")
    suspend fun setPinned(id: Long, pinned: Boolean)

    @Query("UPDATE notes SET favorite = :fav WHERE id = :id")
    suspend fun setFavorite(id: Long, fav: Boolean)

    @Query("SELECT COUNT(*) FROM notes WHERE deletedAt = 0")
    fun count(): Flow<Int>
}
