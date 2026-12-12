/*
 * @file DownloadBridge.kt
 * @description 内置下载器：在应用内部完成更新包下载，不再跳转第三方浏览器/下载器。
 *              下载完成回调前端，并可直接触发系统安装器。
 * @version 1.1.0
 */
package com.baiyunstudio.notex.bridge

import com.baiyunstudio.notex.R
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File

/**
 * 下载器实现说明：
 *
 * 迁移前前端用 ACTION_VIEW 把 APK 直链交给系统，由浏览器或第三方下载器接管，
 * 用户会被切出应用；改为在应用内部完成下载。
 *
 * 这里选择系统 DownloadManager 而非自建 OkHttp 流式下载，理由：
 * 1. 后台存活由系统保证，用户切走或锁屏后下载继续，自建方案要额外处理前台服务；
 * 2. 断点续传、网络切换、失败重试由系统处理；
 * 3. 不引入额外依赖（项目当前只有 core-ktx / activity-ktx）。
 * 代价是无法精细控制进度回调，因此进度用轮询 query 实现，前端按需查询。
 */
class DownloadBridge(private val env: BridgeEnv) {

    private var lastId: Long = -1
    private var receiver: BroadcastReceiver? = null

    /** 下载任务 id → 入队时确定的目标绝对路径；不依赖查询列，规避 COLUMN_LOCAL_URI 在 Q+ 的语义漂移 */
    private val targets = HashMap<Long, String>()

    /**
     * 发起下载。返回下载任务 id，失败返回 -1。
     * @param url 直链
     * @param fileName 目标文件名（落到应用外部 Downloads 目录）
     * @param cbName 完成回调名，回调 window[cb](success, savedPath)
     */
    fun start(url: String, fileName: String, cbName: String): Long {
        if (url.isEmpty()) return -1
        return try {
            val ctx = env.activity
            val safeName = fileName.ifEmpty { "download.bin" }
                .replace(Regex("[\\\\/:*?\"<>|]"), "_")
            val dm = ctx.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val req = DownloadManager.Request(Uri.parse(url)).apply {
                setTitle(safeName)
                setDescription(ctx.getString(R.string.notification_downloading_update))
                setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                )
                setDestinationInExternalFilesDir(ctx, Environment.DIRECTORY_DOWNLOADS, safeName)
                setAllowedOverMetered(true)
                setAllowedOverRoaming(false)
            }
            val id = dm.enqueue(req)
            lastId = id
            ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)?.let {
                targets[id] = File(it, safeName).absolutePath
            }
            if (cbName.isNotEmpty()) {
                registerCompleteReceiver(ctx, id, cbName)
            }
            id
        } catch (_: Exception) {
            -1
        }
    }

    /** 查询下载进度：返回 (已下载字节, 总字节, 状态码)；无任务返回全 0 */
    fun progress(id: Long): String {
        val real = if (id > 0) id else lastId
        if (real <= 0) return "0,0,0"
        return try {
            val ctx = env.activity
            val dm = ctx.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            dm.query(DownloadManager.Query().setFilterById(real)).use { c ->
                if (c == null || !c.moveToFirst()) return "0,0,0"
                // 用 getLong 读字节数：更新包可能超过 2GB，getInt 会溢出成负数
                val done = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                val total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
                val status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                "$done,$total,$status"
            }
        } catch (_: Exception) {
            "0,0,0"
        }
    }

    /**
     * 下载完成后拉起系统安装器。
     *
     * Android 8.0+ 安装 APK 是「特殊权限」而非运行时弹窗：必须在清单声明
     * REQUEST_INSTALL_PACKAGES，并由用户在本应用的「安装未知应用」设置页手动开启。
     * 未开启时 startActivity 会被系统静默拦下，用户只看到"什么都没发生"，
     * 因此这里先探测授权状态，未授权直接跳设置页并给出明确提示。
     */
    fun install(path: String): Boolean {
        val ctx = env.activity
        return try {
            val f = File(path)
            if (!f.exists()) return false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !ctx.packageManager.canRequestPackageInstalls()
            ) {
                openInstallPermissionSettings(ctx)
                return false
            }
            val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", f)
            val i = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(i)
            true
        } catch (e: Exception) {
            toast(ctx.getString(R.string.error_cannot_launch_installer) +
                (e.message ?: ctx.getString(R.string.error_unknown)))
            false
        }
    }

    /** 是否有权安装未知来源应用 */
    fun canInstall(): Boolean = try {
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
            env.activity.packageManager.canRequestPackageInstalls()
    } catch (_: Exception) {
        false
    }

    /** 跳转本应用的「安装未知应用」授权页 */
    private fun openInstallPermissionSettings(ctx: Context) {
        try {
            val i = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${ctx.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(i)
            toast(ctx.getString(R.string.install_allow_then_retry))
        } catch (_: Exception) {
            // 少数 ROM 没有该设置页，退回到应用详情页
            try {
                ctx.startActivity(
                    Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:${ctx.packageName}")
                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
                toast(ctx.getString(R.string.install_allow_in_app_settings))
            } catch (_: Exception) {
                toast(ctx.getString(R.string.install_allow_in_system_settings))
            }
        }
    }

    private fun toast(msg: String) {
        try {
            Toast.makeText(env.activity, msg, Toast.LENGTH_LONG).show()
        } catch (_: Exception) {
        }
    }

    private fun registerCompleteReceiver(ctx: Context, id: Long, cbName: String) {
        unregister()
        val r = object : BroadcastReceiver() {
            override fun onReceive(c: Context?, intent: Intent?) {
                if (intent?.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != id) return
                val path = queryLocalPath(ctx, id)
                val ok = path != null
                env.callback(cbName, if (ok) "true" else "false", env.jsStr(path ?: ""))
                unregister()
            }
        }
        receiver = r
        val filter = IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
        if (Build.VERSION.SDK_INT >= 33) {
            ctx.registerReceiver(r, filter, Context.RECEIVER_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            ctx.registerReceiver(r, filter)
        }
    }

    private fun queryLocalPath(ctx: Context, id: Long): String? = try {
        // 优先用入队时记下的目标路径：DownloadManager 查回来的 COLUMN_LOCAL_URI
        // 在 Android Q+ 对应用专属目录可能给 content:// 形态，直接当文件路径用会失败
        targets[id]?.let { p -> if (File(p).exists()) return p }
        val dm = ctx.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        dm.query(DownloadManager.Query().setFilterById(id)).use { c ->
            if (c == null || !c.moveToFirst()) null
            else {
                val status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                if (status != DownloadManager.STATUS_SUCCESSFUL) null
                else c.getString(c.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI))
                    ?.removePrefix("file://")
            }
        }
    } catch (_: Exception) {
        null
    }

    fun unregister() {
        try {
            receiver?.let { env.activity.unregisterReceiver(it) }
        } catch (_: Exception) {
        }
        receiver = null
    }

    fun release() = unregister()
}
