/*
 * @file BridgePromptDelegate.kt
 * @description 火狐内核同步桥：Gecko 的 window.prompt() 同步阻塞，
 *              通过 PromptDelegate.onTextPrompt 在同一调用栈内反射调用 @JavascriptInterface 目标，
 *              协议：prompt('__notexbridge__', JSON.stringify({m:方法, a:[参数]}))
 *                    → 返回 "V" + JSON 值 / "E" + 错误信息
 *              业务 JS 零改动：window.webapp 由前端 shim 以 Proxy 接管。
 * @version 1.0.0
 */
package com.baiyunstudio.notex.engine

import org.json.JSONArray
import org.json.JSONObject
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.GeckoSession

class BridgePromptDelegate(private val target: Any) : GeckoSession.PromptDelegate {

    companion object {
        const val MSG = "__notexbridge__"
        private const val METHOD_NOT_FOUND = "E方法不存在:"
    }

    /** 反射缓存：方法名 → 方法（按 @JavascriptInterface 收集） */
    private val methods: Map<String, java.lang.reflect.Method> by lazy {
        try {
            target.javaClass.methods
                .filter { m ->
                    m.annotations.any { it.annotationClass.java.simpleName == "JavascriptInterface" }
                }
                .associateBy { it.name }
        } catch (_: Exception) { emptyMap() }
    }

    override fun onTextPrompt(
        session: GeckoSession,
        prompt: GeckoSession.PromptDelegate.TextPrompt
    ): GeckoResult<GeckoSession.PromptDelegate.PromptResponse> {
        val msg = prompt.message ?: ""
        if (!msg.startsWith(MSG)) {
            // 非桥请求（页面自身 prompt）→ 取消，避免阻塞
            return GeckoResult.fromValue(prompt.dismiss())
        }
        val payload = prompt.defaultValue ?: "{}"
        val response = try {
            val obj = JSONObject(payload)
            val name = obj.optString("m")
            val args = obj.optJSONArray("a") ?: JSONArray()
            val method = methods[name] ?: return GeckoResult.fromValue(
                prompt.confirm(METHOD_NOT_FOUND + name)
            )
            val resolved = resolveArgs(method, args)
                ?: return GeckoResult.fromValue(prompt.confirm("E参数类型不匹配:" + name))
            val ret = method.invoke(target, *resolved)
            prompt.confirm("V" + encodeReturn(ret))
        } catch (e: Throwable) {
            prompt.confirm("E" + (e.message ?: e.javaClass.simpleName))
        }
        return GeckoResult.fromValue(response)
    }

    /** 把 JSON 参数转成方法形参类型；不可转返回 null */
    private fun resolveArgs(method: java.lang.reflect.Method, args: JSONArray): Array<Any?>? {
        val types = method.parameterTypes
        if (types.size != args.length()) return null
        val out = arrayOfNulls<Any?>(types.size)
        for (i in types.indices) {
            val v = args.opt(i)
            out[i] = when (types[i]) {
                String::class.java -> if (v == JSONObject.NULL) null else v.toString()
                Int::class.javaPrimitiveType, Integer::class.java -> when (v) {
                    null, JSONObject.NULL -> 0
                    is Number -> v.toInt()
                    is String -> v.toDoubleOrNull()?.toInt() ?: return null
                    else -> return null
                }
                Long::class.javaPrimitiveType, java.lang.Long::class.java -> when (v) {
                    null, JSONObject.NULL -> 0L
                    is Number -> v.toLong()
                    is String -> v.toDoubleOrNull()?.toLong() ?: return null
                    else -> return null
                }
                Boolean::class.javaPrimitiveType, java.lang.Boolean::class.java -> when (v) {
                    null, JSONObject.NULL -> false
                    is Boolean -> v
                    is String -> v == "true"
                    is Number -> v.toInt() != 0
                    else -> return null
                }
                Float::class.javaPrimitiveType -> (v as? Number)?.toFloat() ?: return null
                Double::class.javaPrimitiveType -> (v as? Number)?.toDouble() ?: return null
                else -> v.toString()
            }
        }
        return out
    }

    /** 返回值编码为 JSON 文本（void → null） */
    private fun encodeReturn(ret: Any?): String = when (ret) {
        null, Unit, Unit::class.java -> "null"
        is String -> JSONObject.quote(ret)
        is Boolean, is Number -> ret.toString()
        else -> JSONObject.quote(ret.toString())
    }
}
