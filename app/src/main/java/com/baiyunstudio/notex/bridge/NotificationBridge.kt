/*
 * @file NotificationBridge.kt
 * @description 系统通知兼容实现，等价替代 webapp.notify(id,title,text,clickJs)/remove(id)。
 *              clickJs 存于 PendingIntent，点击时经 MainActivity 执行。
 * @version 1.1.0
 */
package com.baiyunstudio.notex.bridge

import com.baiyunstudio.notex.R
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build

object NotificationBridge {

    private const val CHANNEL_ID = "notex_notify"
    private const val EXTRA_CLICK_JS = "notex_click_js"

    private fun manager(ctx: Context): NotificationManager =
        ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    private fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(CHANNEL_ID, ctx.getString(R.string.notification_channel_name), NotificationManager.IMPORTANCE_DEFAULT)
            ch.description = ctx.getString(R.string.notification_channel_desc)
            manager(ctx).createNotificationChannel(ch)
        }
    }

    fun notify(ctx: Context, id: Int, title: String, text: String, clickJs: String): Boolean {
        return try {
            ensureChannel(ctx)
            val intent = Intent(ctx, com.baiyunstudio.notex.MainActivity::class.java).apply {
                putExtra(EXTRA_CLICK_JS, clickJs)
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            } else {
                PendingIntent.FLAG_UPDATE_CURRENT
            }
            val pi = PendingIntent.getActivity(ctx, id, intent, flags)
            val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                android.app.Notification.Builder(ctx, CHANNEL_ID)
            } else {
                @Suppress("DEPRECATION")
                android.app.Notification.Builder(ctx)
            }
            val n = builder
                .setSmallIcon(ctx.applicationInfo.icon)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(android.app.Notification.BigTextStyle().bigText(text))
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build()
            manager(ctx).notify(id, n)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun remove(ctx: Context, id: Int) {
        try {
            manager(ctx).cancel(id)
        } catch (_: Exception) {
        }
    }

    /** MainActivity 从 Intent 取出待执行的 JS 表达式 */
    fun extractClickJs(intent: Intent?): String? = intent?.getStringExtra(EXTRA_CLICK_JS)
}
