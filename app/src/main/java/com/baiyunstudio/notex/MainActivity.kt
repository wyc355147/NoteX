// @file MainActivity.kt
// @description NoteX 主 Activity：Jetpack Compose 全面迁移版（无 WebView 依赖）。
//              原 WebView 版已归档至 migration/04-火狐内核归档/code/MainActivity-WebView.kt。
// @version 3.0.0
package com.baiyunstudio.notex

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.baiyunstudio.notex.data.Prefs
import com.baiyunstudio.notex.ui.AppNav
import com.baiyunstudio.notex.ui.theme.NoTeXTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Prefs.init(this)
        enableEdgeToEdge()
        setContent {
            val prefs by Prefs.state.collectAsState()
            NoTeXTheme(
                darkTheme = prefs.dark,
                accentHex = prefs.accent,
                radiusScale = prefs.radiusScale,
            ) {
                AppNav()
            }
        }
    }
}
