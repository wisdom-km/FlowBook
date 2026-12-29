package io.github.wisdomkm.flowbook

import android.app.AlarmManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import java.util.concurrent.Executors

class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.action
    if (action != Intent.ACTION_BOOT_COMPLETED && action != AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED &&
        action != ReminderAlarms.TRIGGER && action != ReminderAlarms.STOP && action != ReminderAlarms.SNOOZE) return
    val pending = goAsync()
    worker.execute {
      try { handle(context.applicationContext, intent) }
      catch (_: Exception) { Log.w("FlowBookReminder", "reason_code=alarm_operation_failed") }
      finally { pending.finish() }
    }
  }

  private fun handle(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED ||
        intent.action == AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED) {
      for (space in ReminderSpace.entries) {
        try { ReminderAlarms.reconcile(context, space) }
        catch (_: Exception) { Log.w("FlowBookReminder", "reason_code=alarm_resume_failed") }
      }
      return
    }
    val uri = intent.data ?: return
    val space = ReminderSpace.parse(uri.host) ?: return
    val id = uri.pathSegments.getOrNull(0)?.takeIf { ID.matches(it) } ?: return
    val revision = uri.pathSegments.getOrNull(1)?.toLongOrNull() ?: return
    ReminderDatabase.read(context, space) { db ->
      db.beginTransactionNonExclusive()
      try {
        val alarm = ReminderDatabase.find(db, id, revision) ?: return@read
        when (intent.action) {
          ReminderAlarms.TRIGGER -> if (alarm.state == "planned" && alarm.at <= System.currentTimeMillis()) {
            val attempted = ReminderAlarms.notify(context, space, alarm)
            ReminderDatabase.state(db, alarm, if (attempted) "attempted" else "blocked")
          }
          ReminderAlarms.STOP -> if (alarm.state == "attempted") {
            ReminderDatabase.state(db, alarm, "dismissed")
            ReminderAlarms.clearNotice(context, space, id)
          }
          ReminderAlarms.SNOOZE -> if (alarm.state == "attempted") {
            ReminderDatabase.snooze(db, alarm, System.currentTimeMillis() + ReminderAlarms.SNOOZE_MS)
            ReminderAlarms.clearNotice(context, space, id)
          }
        }
        db.setTransactionSuccessful()
      } finally { db.endTransaction() }
    }
    if (intent.action == ReminderAlarms.SNOOZE || intent.action == ReminderAlarms.STOP) ReminderAlarms.reconcile(context, space)
  }

  private companion object {
    val worker = Executors.newSingleThreadExecutor()
    val ID = Regex("[A-Za-z0-9_-]{1,100}")
  }
}
