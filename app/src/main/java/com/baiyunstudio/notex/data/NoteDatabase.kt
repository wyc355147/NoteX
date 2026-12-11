// @file data/NoteDatabase.kt
// @description 应用数据库（Room）：笔记持久化，替代前端 IndexedDB。
// @version 1.0.0
package com.baiyunstudio.notex.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(entities = [Note::class], version = 1, exportSchema = false)
abstract class NoteDatabase : RoomDatabase() {
    abstract fun noteDao(): NoteDao

    companion object {
        @Volatile private var INSTANCE: NoteDatabase? = null
        fun get(context: Context): NoteDatabase =
            INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    NoteDatabase::class.java,
                    "notex.db",
                ).fallbackToDestructiveMigration().build().also { INSTANCE = it }
            }
    }
}
