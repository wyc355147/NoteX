/*
 * @file HttpBridge.kt
 * @description 更新检查 HTTP GET 兼容实现，等价替代 updateChecker.js 的 yunjiHttpGet 脚本。
 *              回调 window[cb](httpCode, body)。file:// 页面 fetch 跨源受限，故由原生发起。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.bridge

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

class HttpBridge(private val env: BridgeEnv, private val scope: CoroutineScope) {

    /** 后台 GET，完成后回调 window[cb](code, jsStr(body)) */
    fun httpGet(url: String, cbName: String) {
        scope.launch(Dispatchers.IO) {
            var code = 0
            var body = ""
            var conn: HttpURLConnection? = null
            try {
                conn = URL(url).openConnection() as HttpURLConnection
                conn.connectTimeout = 8000
                conn.readTimeout = 10000
                conn.instanceFollowRedirects = true
                conn.setRequestProperty("Accept", "application/vnd.github+json")
                conn.setRequestProperty("User-Agent", "NoteX-Android")
                code = conn.responseCode
                val stream = if (code >= 400) conn.errorStream else conn.inputStream
                if (stream != null) {
                    BufferedReader(InputStreamReader(stream, "UTF-8")).use { br ->
                        val sb = StringBuilder()
                        var line: String?
                        while (br.readLine().also { line = it } != null) sb.append(line)
                        body = sb.toString()
                    }
                }
            } catch (_: Exception) {
                code = 0
                body = ""
            } finally {
                conn?.disconnect()
            }
            env.callback(cbName, code.toString(), env.jsStr(body))
        }
    }
}
