package io.github.wisdomkm.flowbook

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.core.net.toUri
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class FlowReminderModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = NAME

  @ReactMethod
  fun reconcile(scope: String, expectedId: String?, promise: Promise) {
    val space = ReminderSpace.parse(scope)
    if (space == null) { promise.resolve("unavailable"); return }
    try {
      val extras = Bundle().apply { putString("expectedId", expectedId) }
      val uri = "content://${context.packageName}.reminders".toUri()
      val result = context.contentResolver.call(uri, "reconcile", space.label, extras)
      promise.resolve(result?.getString("status") ?: "unavailable")
    }
    catch (_: Exception) { promise.reject("reminder_schedule", "系统提醒暂不可用。") }
  }

  @ReactMethod
  fun exactSettings(promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT >= 31) {
        val owner = context.currentActivity ?: throw IllegalStateException()
        owner.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, "package:${context.packageName}".toUri()))
      }
      promise.resolve(null)
    } catch (_: Exception) { promise.reject("reminder_settings", "无法打开系统设置。") }
  }

  companion object { const val NAME = "FlowReminder" }
}
