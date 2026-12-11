// @file ui/AppNav.kt
// @description 应用导航（navigation-compose）：列表 / 编辑 / 设置。
// @version 1.0.0
package com.baiyunstudio.notex.ui

import androidx.compose.runtime.Composable
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.baiyunstudio.notex.ui.editor.EditorScreen
import com.baiyunstudio.notex.ui.notelist.NoteListScreen
import com.baiyunstudio.notex.ui.settings.SettingsScreen

@Composable
fun AppNav() {
    val nav = rememberNavController()
    NavHost(navController = nav, startDestination = "list") {
        composable("list") {
            NoteListScreen(
                onOpen = { id -> nav.navigate("editor/$id") },
                onNew = { nav.navigate("editor/-1") },
                onSettings = { nav.navigate("settings") },
            )
        }
        composable(
            "editor/{id}",
            arguments = listOf(navArgument("id") { type = NavType.LongType }),
        ) { back ->
            val id = back.arguments?.getLong("id") ?: -1L
            EditorScreen(noteId = if (id > 0) id else null, onBack = { nav.popBackStack() })
        }
        composable("settings") { SettingsScreen(onBack = { nav.popBackStack() }) }
    }
}
