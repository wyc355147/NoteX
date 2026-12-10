/*
 * @file DataBridge.kt
 * @description 存储占用探测兼容实现，等价替代 dataManage.js 的 dmScanSize 脚本。
 *              回调 window[cb](total,free,apk,data,ext,body)——全部为数字串。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.bridge

import android.os.StatFs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.io.File

class DataBridge(private val env: BridgeEnv, private val scope: CoroutineScope) {

    /** 后台递归求和，完成后回调 6 个数字串 */
    fun scanSize(cbName: String) {
        scope.launch(Dispatchers.IO) {
            var total = 0L
            var free = 0L
            var apk = 0L
            var data = 0L
            var ext = 0L
            var body = 0L
            try {
                val sf = StatFs(android.os.Environment.getDataDirectory().path)
                total = sf.totalBytes
                free = sf.availableBytes
            } catch (_: Exception) {
            }
            try {
                val cp = File(env.activity.packageCodePath)
                apk = cp.length()
                val parent = cp.parentFile
                body = if (parent != null) dirSize(parent, 8000) else apk
                if (body < apk) body = apk
            } catch (_: Exception) {
            }
            try {
                data = dirSize(File(env.activity.applicationInfo.dataDir), 8000)
            } catch (_: Exception) {
            }
            try {
                val ef = env.activity.getExternalFilesDir(null)
                var p = ef?.parentFile
                p = p?.parentFile
                if (p != null) ext = dirSize(p, 8000)
            } catch (_: Exception) {
            }
            env.callback(cbName, total.toString(), free.toString(), apk.toString(),
                data.toString(), ext.toString(), body.toString())
        }
    }

    /** 迭代式目录求和，guard 上限防循环/超深目录卡死 */
    private fun dirSize(root: File?, guardLimit: Int): Long {
        if (root == null) return 0L
        var sum = 0L
        val stack = ArrayDeque<File>()
        stack.add(root)
        var guard = 0
        while (stack.isNotEmpty() && guard < guardLimit) {
            guard++
            val d = stack.removeLast()
            val children = d.listFiles() ?: continue
            for (f in children) {
                try {
                    if (f.isDirectory) stack.add(f) else sum += f.length()
                } catch (_: Exception) {
                }
            }
        }
        return sum
    }
}
