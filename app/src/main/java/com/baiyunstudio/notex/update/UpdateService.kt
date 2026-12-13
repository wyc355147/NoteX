/*
 * @file UpdateService.kt
 * @description 更新下载前台服务：把下载放到前台并常驻通知，保证息屏/切后台时不被回收；
 *              通知内提供暂停/继续与取消操作，与关于页的进度卡共享同一状态源（UpdateManager）。
 * @version 1.2.1
 */
package com.baiyunstudio.notex.update

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.baiyunstudio.notex.MainActivity
import com.baiyunstudio.notex.R

class UpdateService : Service() {

    private var watcher: Thread? = null
    @Volatile private var finished = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureChannels()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_START
        when (action) {
            ACTION_PAUSE -> {
                UpdateManager.pause()
                notifyState()
                return START_NOT_STICKY
            }
            ACTION_RESUME -> {
                UpdateManager.resume(applicationContext)
                return START_NOT_STICKY
            }
            ACTION_CANCEL -> {
                try {
                    (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
                        .cancel(NOTIF_RESULT_ID)
                } catch (_: Exception) {
                }
                UpdateManager.cancel()
                finished = true
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START -> {
                val sources = intent?.getStringExtra(EXTRA_SOURCES) ?: ""
                val version = intent?.getStringExtra(EXTRA_VERSION) ?: ""
                val file = intent?.getStringExtra(EXTRA_FILE) ?: ""
                val sha = intent?.getStringExtra(EXTRA_SHA) ?: ""
                goForeground()
                UpdateManager.notifier = { notifyState() }
                if (UpdateManager.state != UpdateManager.State.PAUSED) {
                    UpdateManager.start(applicationContext, sources, version, file, sha)
                }
                startWatch()
            }
        }
        return START_NOT_STICKY
    }

    /** 前台身份必须在 onStartCommand 返回前建立：Android 12+ 超时直接 ANR 崩溃 */
    private fun goForeground() {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
        } else {
            0
        }
        try {
            ServiceCompat.startForeground(this, NOTIF_ID, buildNotification(), type)
        } catch (_: Exception) {
            // 少数定制 ROM 拒绝带类型的前台服务：退回普通通知，下载仍继续（进程内线程）
            try {
                ServiceCompat.startForeground(this, NOTIF_ID, buildNotification(), 0)
            } catch (_: Exception) {
            }
        }
    }

    private fun startWatch() {
        if (watcher?.isAlive == true) return
        val t = Thread({
            while (!finished) {
                try {
                    Thread.sleep(600)
                } catch (_: InterruptedException) {
                    break
                }
                notifyState()
                val s = UpdateManager.state
                if (s != UpdateManager.State.PROBING && s != UpdateManager.State.DOWNLOADING &&
                    s != UpdateManager.State.VERIFYING && s != UpdateManager.State.PAUSED
                ) {
                    break
                }
            }
            if (!finished) finishService(UpdateManager.state)
        }, "notex-update-notify")
        t.isDaemon = true
        watcher = t
        t.start()
    }

    private fun notifyState() {
        if (finished) return
        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(NOTIF_ID, buildNotification())
        } catch (_: Exception) {
        }
    }

    /** 结束后台身份：完成/失败保留一条可点的结果通知，取消则彻底清掉 */
    private fun finishService(state: UpdateManager.State) {
        finished = true
        UpdateManager.notifier = null
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH)
        } catch (_: Exception) {
            try {
                stopForeground(true)
            } catch (_: Exception) {
            }
        }
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        /* 结果通知用独立 id：同 id 覆盖已有通知时，系统只做原地更新，
           不会重新走一遍"新通知"流程，横幅常常不弹。先撤掉进度通知，
           再以新 id 发一条，才能确保用户看到它弹出来。 */
        when (state) {
            UpdateManager.State.DONE -> {
                nm.cancel(NOTIF_ID)
                nm.notify(
                    NOTIF_RESULT_ID,
                    simpleNotification(
                        getString(R.string.update_download_done_title),
                        getString(R.string.update_download_done_text),
                        withInstall = true
                    )
                )
            }
            UpdateManager.State.FAILED -> {
                nm.cancel(NOTIF_ID)
                nm.notify(
                    NOTIF_RESULT_ID,
                    simpleNotification(
                        getString(R.string.update_download_failed_title),
                        UpdateManager.errorText.ifEmpty { getString(R.string.update_download_failed_text) },
                        withInstall = false
                    )
                )
            }
            else -> nm.cancel(NOTIF_ID)
        }
        stopSelf()
    }

    override fun onDestroy() {
        finished = true
        UpdateManager.notifier = null
        try {
            watcher?.interrupt()
        } catch (_: Exception) {
        }
        watcher = null
        super.onDestroy()
    }

    /* ---------------- 通知构建 ---------------- */

    /**
     * 两条渠道：进度用 LOW（常驻但不打扰），完成/失败用 HIGH（横幅弹出）。
     * 渠道重要性建好就改不了，所以结果通知必须单独开一条；
     * 早期版本把结果渠道建成了 DEFAULT（只进通知栏、不弹），只能换新 id 重开。
     */
    /**
     * 删除上一版遗留的结果渠道。
     * 渠道一旦创建，重要性就不可修改；旧 id 是 DEFAULT（不横幅），
     * 只能换新 id 再用 IMPORTANCE_HIGH，同时把旧的删掉，避免设置里出现两条同名渠道。
     */
    private fun cleanupLegacyResultChannel(nm: NotificationManager) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        try {
            if (nm.getNotificationChannel(CHANNEL_ID_RESULT_LEGACY) != null) {
                nm.deleteNotificationChannel(CHANNEL_ID_RESULT_LEGACY)
            }
        } catch (_: Exception) {
        }
    }

    private fun ensureChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            cleanupLegacyResultChannel(nm)
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    getString(R.string.update_channel_name),
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = getString(R.string.update_channel_desc)
                    setShowBadge(false)
                }
                nm.createNotificationChannel(ch)
            }
            if (nm.getNotificationChannel(CHANNEL_ID_RESULT) == null) {
                val ch = NotificationChannel(
                    CHANNEL_ID_RESULT,
                    getString(R.string.update_channel_result_name),
                    // 下载完成要"弹出来"给用户看见：IMPORTANCE_HIGH 才会横幅(pop-on-screen)。
                    // DEFAULT 只会落在通知栏等用户下拉，等于静默通知。
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = getString(R.string.update_channel_result_desc)
                    setShowBadge(true)
                    enableVibration(true)
                }
                nm.createNotificationChannel(ch)
            }
        }
    }

    private fun contentIntent(): PendingIntent {
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val it = Intent(this, MainActivity::class.java).apply {
            this.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(this, 1, it, flags)
    }

    private fun actionIntent(action: String, code: Int): PendingIntent {
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val it = Intent(this, UpdateService::class.java).setAction(action)
        return PendingIntent.getService(this, code, it, flags)
    }

    private fun buildNotification(): Notification {
        val s = UpdateManager.state
        val b = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(applicationInfo.icon)
            .setContentIntent(contentIntent())
            /* 下载中/测速/校验/暂停一律常驻：暂停态若能被滑掉，用户就只剩
               "关于页碰运气"这一条路，下载入口等于丢了 */
            .setOngoing(s == UpdateManager.State.DOWNLOADING || s == UpdateManager.State.PROBING ||
                    s == UpdateManager.State.VERIFYING || s == UpdateManager.State.PAUSED)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_LOW)

        val title = when (s) {
            UpdateManager.State.PROBING -> getString(R.string.update_notif_probing)
            UpdateManager.State.DOWNLOADING -> getString(R.string.update_notif_downloading)
            UpdateManager.State.PAUSED -> getString(R.string.update_notif_paused)
            UpdateManager.State.VERIFYING -> getString(R.string.update_notif_verifying)
            UpdateManager.State.DONE -> getString(R.string.update_download_done_title)
            UpdateManager.State.FAILED -> getString(R.string.update_download_failed_title)
            else -> getString(R.string.update_notif_downloading)
        }
        b.setContentTitle(title)

        val ver = UpdateManager.targetVersion
        when (s) {
            UpdateManager.State.DOWNLOADING, UpdateManager.State.PAUSED -> {
                val total = UpdateManager.total
                val done = UpdateManager.bytes
                val pct = if (total > 0) ((done * 100) / total).toInt().coerceIn(0, 100) else 0
                val line = buildString {
                    append(fmt(done))
                    if (total > 0) {
                        append(" / ")
                        append(fmt(total))
                    }
                    if (ver.isNotEmpty()) {
                        append(" · v")
                        append(ver)
                    }
                    if (s == UpdateManager.State.DOWNLOADING && UpdateManager.speed > 0) {
                        append(" · ")
                        append(fmt(UpdateManager.speed))
                        append("/s")
                    }
                }
                b.setContentText(line)
                if (total > 0) b.setProgress(100, pct, false) else b.setProgress(0, 0, true)
                if (s == UpdateManager.State.PAUSED) {
                    b.addAction(0, getString(R.string.update_action_resume), actionIntent(ACTION_RESUME, 11))
                } else {
                    b.addAction(0, getString(R.string.update_action_pause), actionIntent(ACTION_PAUSE, 12))
                }
                b.addAction(0, getString(R.string.update_action_cancel), actionIntent(ACTION_CANCEL, 13))
            }
            UpdateManager.State.PROBING, UpdateManager.State.VERIFYING -> {
                b.setContentText(if (ver.isNotEmpty()) "v$ver" else "")
                b.setProgress(0, 0, true)
                b.addAction(0, getString(R.string.update_action_cancel), actionIntent(ACTION_CANCEL, 13))
            }
            else -> {
                if (ver.isNotEmpty()) b.setContentText("v$ver")
            }
        }
        return b.build()
    }

    /** 已下载好但还没装的更新包；取不到说明文件被清理，退化为"打开应用" */
    private fun installIntent(): Intent? {
        val f = UpdateManager.readyApk() ?: return null
        return try {
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", f)
            Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun pendingFlags(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }

    private fun simpleNotification(title: String, text: String, withInstall: Boolean): Notification {
        val b = NotificationCompat.Builder(this, CHANNEL_ID_RESULT)
            .setSmallIcon(applicationInfo.icon)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setShowWhen(false)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_EVENT)
        val ins = if (withInstall) installIntent() else null
        if (ins != null) {
            val ip = PendingIntent.getActivity(this, 21, ins, pendingFlags())
            b.setContentIntent(ip)
            b.addAction(0, getString(R.string.update_notif_install), ip)
        } else {
            b.setContentIntent(contentIntent())
        }
        return b.build()
    }

    private fun fmt(v: Long): String {
        if (v < 1024) return "$v B"
        val kb = v / 1024.0
        if (kb < 1024) return String.format("%.0f KB", kb)
        val mb = kb / 1024.0
        if (mb < 1024) return String.format("%.1f MB", mb)
        return String.format("%.2f GB", mb / 1024.0)
    }

    companion object {
        private const val CHANNEL_ID = "notex_update_download"
        private const val CHANNEL_ID_RESULT = "notex_update_result2"
        /** 1.9 早期版本用过的 id，重要性被固化为 DEFAULT，留着只会让用户在设置里看到两条重复渠道 */
        private const val CHANNEL_ID_RESULT_LEGACY = "notex_update_result"
        private const val NOTIF_ID = 7301
        /** 完成/失败通知的独立 id；与进度通知分开才能触发横幅 */
        private const val NOTIF_RESULT_ID = 7302
        const val ACTION_START = "com.baiyunstudio.notex.update.START"
        const val ACTION_PAUSE = "com.baiyunstudio.notex.update.PAUSE"
        const val ACTION_RESUME = "com.baiyunstudio.notex.update.RESUME"
        const val ACTION_CANCEL = "com.baiyunstudio.notex.update.CANCEL"
        private const val EXTRA_SOURCES = "sources"
        private const val EXTRA_VERSION = "version"
        private const val EXTRA_FILE = "file"
        private const val EXTRA_SHA = "sha"

        /** 从任意 Context 拉起前台下载；已在前台时重复调用由 UpdateManager 自己忽略 */
        fun start(ctx: Context, sourcesJson: String, version: String, fileName: String, sha: String): Boolean {
            return try {
                val i = Intent(ctx, UpdateService::class.java).apply {
                    action = ACTION_START
                    putExtra(EXTRA_SOURCES, sourcesJson)
                    putExtra(EXTRA_VERSION, version)
                    putExtra(EXTRA_FILE, fileName)
                    putExtra(EXTRA_SHA, sha)
                }
                ContextCompat.startForegroundService(ctx, i)
                true
            } catch (_: Exception) {
                false
            }
        }
    }
}
