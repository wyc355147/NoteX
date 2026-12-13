/*
 * @file UpdateBridge.kt
 * @description 更新下载的 JS 桥：把 UpdateManager / UpdateService 暴露成 webapp.update* 系列方法。
 *              状态以 JSON 字符串返回，前端轮询后自行渲染（弹窗与关于页进度卡共用一个状态源）。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.bridge

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import com.baiyunstudio.notex.R
import com.baiyunstudio.notex.update.UpdateManager
import com.baiyunstudio.notex.update.UpdateService
import java.io.File

class UpdateBridge(private val env: BridgeEnv) {

    private val ctx: Context get() = env.activity

    /** 开始下载。sourcesJson 形如 [{name:"直连",url:"https://..."}]，按前端排序传入 */
    fun updateStart(sourcesJson: String, version: String, fileName: String, sha256: String): Boolean {
        if (UpdateManager.isRunning() || UpdateManager.state == UpdateManager.State.PAUSED) {
            // 已有任务在跑：不覆盖，前端据 updateState() 接管既有进度
            return false
        }
        // 上次已经下完：直接可安装，不必再拉一次前台服务（那会闪一条通知，
        // 也会让界面误以为重新开始下载）
        val done = UpdateManager.doneFile()
        if (done != null && done.exists() && done.length() > 0) return true
        return UpdateService.start(ctx, sourcesJson, version, fileName, sha256)
    }

    /** 当前下载状态（JSON）：state/bytes/total/speed/source/error/version/file */
    fun updateState(): String = UpdateManager.snapshotJson()

    fun updatePause(): Boolean = UpdateManager.pause()

    fun updateResume(): Boolean = UpdateManager.resume(ctx)

    fun updateCancel(): Boolean {
        if (!UpdateManager.isActive() && UpdateManager.state != UpdateManager.State.DONE) return false
        try {
            ctx.stopService(Intent(ctx, UpdateService::class.java))
        } catch (_: Exception) {
        }
        UpdateManager.cancel()
        return true
    }

    /** 放弃已完成/已失败的产物，状态回到空闲（用户点了"知道了"或重新检查前调用） */
    fun updateReset(): Boolean = UpdateManager.reset()

    /**
     * 安装已下载好的更新包。
     * 安装前先校验签名：下载源可能是第三方镜像，签名不一致时系统安装器会以
     * INSTALL_FAILED_UPDATE_INCOMPATIBLE 失败且提示不明确，这里提前给出可读原因。
     */
    fun updateInstall(): Boolean {
        val f = UpdateManager.readyApk() ?: run {
            toast(ctx.getString(R.string.update_file_missing))
            return false
        }
        if (!sigMatches(f)) {
            toast(ctx.getString(R.string.update_signature_mismatch))
            return false
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !ctx.packageManager.canRequestPackageInstalls()
        ) {
            openInstallPermissionSettings()
            return false
        }
        return try {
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

    /** 产物是否与当前安装包同签名（同一签名才能覆盖安装） */
    private fun sigMatches(apk: File): Boolean {
        return try {
            val pm = ctx.packageManager
            val archive = pm.getPackageArchiveInfo(
                apk.absolutePath,
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P)
                    PackageManager.GET_SIGNING_CERTIFICATES
                else
                    @Suppress("DEPRECATION") PackageManager.GET_SIGNATURES
            ) ?: return false
            val apkSigs: Array<android.content.pm.Signature> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                archive.signingInfo?.apkContentsSigners ?: return false
            } else {
                @Suppress("DEPRECATION") archive.signatures ?: return false
            }
            val self = pm.getPackageInfo(
                ctx.packageName,
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P)
                    PackageManager.GET_SIGNING_CERTIFICATES
                else
                    @Suppress("DEPRECATION") PackageManager.GET_SIGNATURES
            )
            val selfSigs: Array<android.content.pm.Signature> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                self.signingInfo?.apkContentsSigners ?: return false
            } else {
                @Suppress("DEPRECATION") self.signatures ?: return false
            }
            apkSigs.any { a -> selfSigs.any { it.equals(a) } }
        } catch (_: Exception) {
            false
        }
    }

    private fun openInstallPermissionSettings() {
        try {
            ctx.startActivity(
                Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${ctx.packageName}")
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
            toast(ctx.getString(R.string.install_allow_then_retry))
        } catch (_: Exception) {
            toast(ctx.getString(R.string.install_allow_in_system_settings))
        }
    }

    private fun toast(msg: String) {
        try {
            Toast.makeText(ctx, msg, Toast.LENGTH_LONG).show()
        } catch (_: Exception) {
        }
    }
}
