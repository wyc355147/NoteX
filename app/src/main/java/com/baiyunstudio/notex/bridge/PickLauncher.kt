/*
 * @file PickLauncher.kt
 * @description 系统文件选择器与运行时权限申请：pickfile 调起 ACTION_GET_CONTENT，选中后把 URI 落到
 *              应用外部 files 目录并回调 window[cb](selectedPath)；rights 在 Android 9 及以下申请存储权限。
 * @version 1.1.0
 */
package com.baiyunstudio.notex.bridge

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import java.io.File
import java.io.FileOutputStream

object PickLauncher {

    const val REQUEST_PICK = 1001
    const val REQUEST_PERM = 1002
    const val REQUEST_NOTIFY = 1003
    const val REQUEST_MEDIA = 1004
    private const val PREF = "notex_bridge"
    private const val KEY_PICK_CB = "pick_cb"
    private const val KEY_PERM_CB = "perm_cb"
    private const val KEY_NOTIFY_CB = "notify_cb"
    private const val KEY_MEDIA_ASKED = "media_asked"
    private const val KEY_MEDIA_CB = "media_cb"

    /** 记录本次选择请求的回调名并调起系统选择器 */
    fun pick(activity: Activity, intent: Intent, cbName: String, env: BridgeEnv, initialDir: String) {
        activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
            .edit().putString(KEY_PICK_CB, cbName).apply()
        // 初始目录：SAF 只接受 content:// 的 EXTRA_INITIAL_URI。
        // 前端传的是文件系统绝对路径，这里换算成 external-storage 文档地址；
        // 应用专属目录（Android/data/…）系统文档选择器不会导航过去，直接跳过。
        try {
            initialDocUri(initialDir)?.let {
                intent.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, it)
            }
            activity.startActivityForResult(intent, REQUEST_PICK)
        } catch (_: Exception) {
            env.callback(cbName, env.jsStr(""))
        }
    }

    /** 申请存储权限（按系统版本映射到真正需要的权限，不再固定申请已废弃的 WRITE_EXTERNAL_STORAGE） */
    fun requestPermission(activity: Activity, cbName: String, env: BridgeEnv) {
        activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
            .edit().putString(KEY_PERM_CB, cbName).apply()
        val missing = mediaPermissions().filter {
            activity.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            // 已全部具备：直接回调"允许"，不弹多余的系统窗
            env.callback(cbName, "0")
            return
        }
        try {
            activity.requestPermissions(missing.toTypedArray(), REQUEST_PERM)
        } catch (_: Exception) {
            env.callback(cbName, "-1")
        }
    }

    /**
     * 相册/外部媒体读取权限集，按系统版本分档：
     * Android 13+ 用细分的 READ_MEDIA_IMAGES/READ_MEDIA_VIDEO，
     * Android 10–12 用 READ_EXTERNAL_STORAGE，
     * Android 9 及以下额外需要 WRITE_EXTERNAL_STORAGE 才能直接读写文件系统路径。
     *
     * 原实现固定申请 WRITE_EXTERNAL_STORAGE——该权限在 Android 10+ 已被系统忽略，
     * 请求会立刻被拒，导致前端 rights() 永远拿到"拒绝"并引导用户去设置页，
     * 而设置页里根本没有这个开关可开。
     */
    fun mediaPermissions(): Array<String> = when {
        Build.VERSION.SDK_INT >= 33 -> arrayOf(
            Manifest.permission.READ_MEDIA_IMAGES,
            Manifest.permission.READ_MEDIA_VIDEO
        )
        Build.VERSION.SDK_INT >= 29 -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        else -> arrayOf(
            Manifest.permission.READ_EXTERNAL_STORAGE,
            Manifest.permission.WRITE_EXTERNAL_STORAGE
        )
    }

    /**
     * 请求"所有文件访问"（MANAGE_EXTERNAL_STORAGE）：
     *   Android 11+ 只能跳系统设置页由用户手动开启（无法运行时弹窗），回调 "2" 表示已跳转待复查；
     *   Android 10 及以下退化为运行时存储权限申请。
     * 用于备份目录读写（公共存储 /storage/emulated/0/BaiyunStudio.data/CloudNoteX/）。
     */
    fun requestAllFilesAccess(activity: Activity, cbName: String, env: BridgeEnv) {
        if (Build.VERSION.SDK_INT >= 30) {
            if (Environment.isExternalStorageManager()) {
                env.callback(cbName, "0")
                return
            }
            try {
                val intent = Intent(
                    Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    Uri.parse("package:" + activity.packageName)
                )
                activity.startActivity(intent)
                env.callback(cbName, "2")
            } catch (_: Exception) {
                env.callback(cbName, "-1")
            }
        } else {
            requestPermission(activity, cbName, env)
        }
    }

    /** 是否已具备相册读取能力（全部子权限齐备才算通过） */
    fun hasMediaPermission(activity: Activity): Boolean =
        mediaPermissions().all {
            activity.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED
        }

    /**
     * 发起相册读取权限申请。
     * @return true = 已弹出系统授权窗（结果走 REQUEST_MEDIA 回调）；
     *         false = 无法申请（权限已齐备，或用户此前已选"不再询问"），调用方应直接降级处理。
     *
     * 判断"不再询问"必须结合"是否问过"：首次申请前 shouldShowRequestPermissionRationale
     * 同样返回 false，只看它会把第一次申请误判成永久拒绝，永远弹不出窗口。
     */
    fun requestMediaPermission(activity: Activity): Boolean {
        val missing = mediaPermissions().filter {
            activity.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) return false
        val sp = activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
        val asked = sp.getBoolean(KEY_MEDIA_ASKED, false)
        val neverAsk = asked && missing.all { !activity.shouldShowRequestPermissionRationale(it) }
        if (neverAsk) return false
        sp.edit().putBoolean(KEY_MEDIA_ASKED, true).apply()
        return try {
            activity.requestPermissions(missing.toTypedArray(), REQUEST_MEDIA)
            true
        } catch (_: Exception) {
            false
        }
    }

    /**
     * 带前端回调的媒体权限申请（引导页/设置页权限清单用）。
     * 回调：0=已授权 / 1=被拒绝 / -1=无法申请（永久拒绝，需引导用户去系统设置）。
     * 与无回调版共用 REQUEST_MEDIA 弹窗通道；结果由 MainActivity 分发：
     * AlbumBridge 续扫 + 这里记录的回调名。
     */
    fun requestMediaPermission(activity: Activity, cbName: String, env: BridgeEnv) {
        if (hasMediaPermission(activity)) {
            env.callback(cbName, "0")
            return
        }
        activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
            .edit().putString(KEY_MEDIA_CB, cbName).apply()
        if (!requestMediaPermission(activity)) {
            activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
                .edit().remove(KEY_MEDIA_CB).apply()
            env.callback(cbName, "-1")
        }
    }

    /** 取出并清除本次媒体权限申请的前端回调名（MainActivity 结果分发用） */
    fun takeMediaCb(activity: Activity): String? {
        val sp = activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
        val cb = sp.getString(KEY_MEDIA_CB, null)
        if (cb != null) sp.edit().remove(KEY_MEDIA_CB).apply()
        return cb
    }

    /** 是否已具备通知权限：Android 13+ 查 POST_NOTIFICATIONS，更早版本恒为 true */
    fun hasNotificationPermission(activity: Activity): Boolean =
        Build.VERSION.SDK_INT < 33 || activity.checkSelfPermission(
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED

    /**
     * 申请通知权限（Android 13+ 的 POST_NOTIFICATIONS 是运行时权限）。
     * 不申请的话系统会静默丢弃所有通知——备份完成提示、系统邮件提醒都会失效。
     * 回调结果：0=允许 1=拒绝（Android 13 以下恒 0，不弹窗）。
     * 引导页与设置页都用它，回调后由前端刷新权限状态徽标。
     */
    fun requestNotificationPermission(activity: Activity, cbName: String, env: BridgeEnv) {
        if (hasNotificationPermission(activity)) {
            env.callback(cbName, "0")
            return
        }
        if (Build.VERSION.SDK_INT < 33) {
            env.callback(cbName, "0")
            return
        }
        activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
            .edit().putString(KEY_NOTIFY_CB, cbName).apply()
        try {
            activity.requestPermissions(
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQUEST_NOTIFY
            )
        } catch (_: Exception) {
            env.callback(cbName, "-1")
        }
    }

    /** 是否允许安装未知应用（应用内更新安装的前提） */
    fun hasInstallPermission(activity: Activity): Boolean =
        Build.VERSION.SDK_INT < 26 || activity.packageManager.canRequestPackageInstalls()

    /** 跳「安装未知应用」授权页（Android 8+ 需用户手动开启，无运行时弹窗） */
    fun openInstallPermissionSettings(activity: Activity): Boolean = try {
        if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
            activity.startActivity(
                Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.packageName)
                )
            )
        }
        true
    } catch (_: Exception) {
        false
    }


    /** 把 /storage/emulated/0/Download/NoTeX 换算成系统文档选择器可用的 EXTRA_INITIAL_URI */
    private fun initialDocUri(dir: String): Uri? {
        if (dir.isBlank()) return null
        val pub = android.os.Environment.getExternalStorageDirectory().absolutePath
        if (!dir.startsWith(pub)) return null
        val rel = dir.removePrefix(pub).trimStart('/')
        if (rel.isEmpty() || rel.startsWith("Android/")) return null
        return try {
            Uri.parse(
                "content://com.android.externalstorage.documents/document/primary%3A" +
                        Uri.encode(rel)
            )
        } catch (_: Exception) {
            null
        }
    }

    /** 由 MainActivity.onActivityResult 调用；把选中内容复制到应用外部目录并返回绝对路径 */
    fun handleResult(
        activity: Activity,
        requestCode: Int,
        resultCode: Int,
        data: Intent?,
        env: BridgeEnv
    ): Boolean {
        if (requestCode != REQUEST_PICK) return false
        val sp = activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
        val cb = sp.getString(KEY_PICK_CB, "") ?: ""
        sp.edit().remove(KEY_PICK_CB).apply()
        if (cb.isEmpty()) return true
        var path = ""
        if (resultCode == Activity.RESULT_OK && data?.data != null) {
            path = copyToExternal(activity, data.data!!) ?: ""
        }
        env.callback(cb, env.jsStr(path))
        return true
    }

    /** 由 MainActivity.onRequestPermissionsResult 调用；result: 0=允许 1=拒绝 2=拒绝且不再询问 */
    fun handlePermissionResult(
        activity: Activity,
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
        env: BridgeEnv
    ): Boolean {
        if (requestCode == REQUEST_NOTIFY) {
            val sp = activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
            val cb = sp.getString(KEY_NOTIFY_CB, "") ?: ""
            sp.edit().remove(KEY_NOTIFY_CB).apply()
            if (cb.isNotEmpty()) {
                val granted = grantResults.isNotEmpty() &&
                        grantResults[0] == PackageManager.PERMISSION_GRANTED
                env.callback(cb, if (granted) "0" else "1")
            }
            return true
        }
        if (requestCode != REQUEST_PERM) return false
        val sp = activity.getSharedPreferences(PREF, Activity.MODE_PRIVATE)
        val cb = sp.getString(KEY_PERM_CB, "") ?: ""
        sp.edit().remove(KEY_PERM_CB).apply()
        if (cb.isEmpty()) return true
        // 申请的是权限组而非单个权限：任一授予即可用（如只给图片不给视频），
        // 原实现只看 grantResults[0]，在缺失集合顺序变化时会误判为拒绝
        var result = 1
        if (grantResults.isNotEmpty() &&
            grantResults.any { it == PackageManager.PERMISSION_GRANTED }
        ) {
            result = 0
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            permissions.isNotEmpty() &&
            permissions.none { activity.shouldShowRequestPermissionRationale(it) }
        ) {
            result = 2   // 拒绝且不再询问
        }
        env.callback(cb, result.toString())
        return true
    }

    private fun copyToExternal(activity: Activity, uri: Uri): String? {
        return try {
            val displayName = queryName(activity, uri)
                ?: uri.lastPathSegment?.substringAfterLast('/') ?: "picked"
            val safeName = displayName.replace(Regex("[^A-Za-z0-9._\\-\\u4e00-\\u9fa5]"), "_")
            val outDir = File(activity.getExternalFilesDir(null), "picked").apply { mkdirs() }
            val out = File(outDir, "${System.currentTimeMillis()}_$safeName")
            activity.contentResolver.openInputStream(uri)?.use { input ->
                FileOutputStream(out).use { output -> input.copyTo(output) }
            } ?: return null
            out.absolutePath
        } catch (_: Exception) {
            null
        }
    }

    /** 优先取系统提供的真实文件名，取不到再退回 URI 末段 */
    private fun queryName(activity: Activity, uri: Uri): String? = try {
        activity.contentResolver.query(uri, null, null, null, null)?.use { c ->
            val idx = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME)
            if (idx >= 0 && c.moveToFirst()) c.getString(idx) else null
        }
    } catch (_: Exception) {
        null
    }
}
