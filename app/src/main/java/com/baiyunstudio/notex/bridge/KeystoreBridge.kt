/*
 * @file KeystoreBridge.kt
 * @description 设备密钥加固（规划 2.5）：把前端设备级密钥的存储从 localStorage
 *              迁移到 Android Keystore 保护的密文，杜绝同源脚本直接读取明文密钥。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.bridge

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 设备密钥加固说明：
 *
 * 迁移前前端把 32 字节设备密钥（DK）以 base64 明文存在 localStorage['yunji.dk.v2']。
 * 前端注释自己也承认这个边界：「设备密钥存在本地，同源脚本仍可读取——Web 环境没有硬件级保护」。
 *
 * 本桥把 DK 改为：
 *   1. 由原生生成，用 Android Keystore 中不可导出的 AES 密钥加密后存入 SharedPreferences；
 *   2. Keystore 密钥由系统安全硬件（TEE/StrongBox，设备支持时）托管，
 *      应用进程只能"请求解密"，无法取出密钥本身；
 *   3. 前端仍通过同步接口取回 DK 明文用于 AES-GCM 加解密，
 *      但磁盘上不再存在可被静态提取的明文密钥。
 *
 * 诚实的边界：前端拿到 DK 后仍在 JS 内存里，运行期同源脚本理论上可读。
 * 相比原方案，改进在于"静态提取"（导出数据文件、备份、adb 读取）不再能直接拿到密钥。
 * 要彻底解决需要把加解密整体下沉到原生，那会改动全部前端存储代码，
 * 与「前端 100% 原样不改」的约束冲突，因此本轮采用本方案。
 */
class KeystoreBridge(private val env: BridgeEnv) {

    companion object {
        private const val KEY_ALIAS = "notex_device_key_wrap"
        private const val PREF = "notex_keystore"
        private const val KEY_CIPHER = "dk_cipher"
        private const val KEY_IV = "dk_iv"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val TAG_BITS = 128
        private const val DK_BYTES = 32
    }

    /**
     * 取设备密钥（32 字节的 base64）。
     *
     * 返回语义与前端 crypto.js 的 deviceKeyBytes() 对齐：
     * - 首次调用：原生生成 32 字节随机密钥，Keystore 加密后落盘，返回明文 base64
     * - 后续调用：从磁盘取密文，Keystore 解密后返回明文 base64
     * - 任何异常：返回空串，前端会退回自己的 localStorage 路径（不阻断启动）
     */
    fun deviceKey(): String {
        val ctx = env.activity
        val sp = ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE)
        return try {
            val cipherText = sp.getString(KEY_CIPHER, null)
            val ivText = sp.getString(KEY_IV, null)
            if (cipherText != null && ivText != null) {
                val plain = decrypt(cipherText, ivText)
                if (plain != null && plain.size == DK_BYTES) {
                    Base64.encodeToString(plain, Base64.NO_WRAP)
                } else {
                    // 密文损坏（换机/清数据/Keystore 失效）：重新生成，前端会用新密钥
                    regenerate(sp)
                }
            } else {
                regenerate(sp)
            }
        } catch (_: Exception) {
            ""
        }
    }

    /** 是否已存在加固后的密钥（供前端判断是否需要迁移旧 localStorage 密钥） */
    fun hasDeviceKey(): Boolean = try {
        env.activity.getSharedPreferences(PREF, Context.MODE_PRIVATE)
            .getString(KEY_CIPHER, null) != null
    } catch (_: Exception) {
        false
    }

    private fun regenerate(sp: android.content.SharedPreferences): String {
        val key = ByteArray(DK_BYTES)
        java.security.SecureRandom().nextBytes(key)
        val secret = getOrCreateKeystoreKey()
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secret)
        val ct = cipher.doFinal(key)
        sp.edit()
            .putString(KEY_CIPHER, Base64.encodeToString(ct, Base64.NO_WRAP))
            .putString(KEY_IV, Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .apply()
        return Base64.encodeToString(key, Base64.NO_WRAP)
    }

    private fun decrypt(cipherB64: String, ivB64: String): ByteArray? = try {
        val secret = getOrCreateKeystoreKey()
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(
            Cipher.DECRYPT_MODE, secret,
            GCMParameterSpec(TAG_BITS, Base64.decode(ivB64, Base64.NO_WRAP))
        )
        cipher.doFinal(Base64.decode(cipherB64, Base64.NO_WRAP))
    } catch (_: Exception) {
        null
    }

    private fun getOrCreateKeystoreKey(): SecretKey {
        val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (ks.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }

        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        gen.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                // 不要求用户认证：应用启动即需解密本地数据，加生物识别会阻断冷启动
                .setUserAuthenticationRequired(false)
                .build()
        )
        return gen.generateKey()
    }
}
