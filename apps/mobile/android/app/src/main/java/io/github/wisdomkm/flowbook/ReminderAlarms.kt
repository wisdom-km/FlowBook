package io.github.wisdomkm.flowbook

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

internal object ReminderAlarms {
  const val TRIGGER = "flowbook.reminder.TRIGGER"
  const val STOP = "flowbook.reminder.STOP"
  const val SNOOZE = "flowbook.reminder.SNOOZE"
  private const val CHANNEL = "local-reminders"
  private const val NOTICE = 37
  private const val CATCH_UP = 15 * 60_000L
  const val SNOOZE_MS = 5 * 60_000L

  private fun system(context: Context) = context.getSystemService(AlarmManager::class.java)
  private fun notices(context: Context) = context.getSystemService(NotificationManager::class.java)
  private fun tag(space: ReminderSpace, id: String) = "${space.label}:$id"
  private fun tracked(context: Context, space: ReminderSpace) =
    context.getSharedPreferences("flowbook_reminder_alarms_${space.label}", Context.MODE_PRIVATE)

  private fun action(context: Context, space: ReminderSpace, id: String, revision: Long, action: String, flags: Int): PendingIntent? {
    val uri = Uri.Builder().scheme("flowbook-alarm").authority(space.label).appendPath(id).appendPath(revision.toString()).build()
    return PendingIntent.getBroadcast(context, 0, Intent(context, ReminderReceiver::class.java).setAction(action).setData(uri),
      flags or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun drop(context: Context, space: ReminderSpace, id: String, revision: Long) {
    action(context, space, id, revision, TRIGGER, PendingIntent.FLAG_NO_CREATE)?.let { system(context).cancel(it); it.cancel() }
    clearNotice(context, space, id)
  }

  fun clearNotice(context: Context, space: ReminderSpace, id: String) {
    notices(context).cancel(tag(space, id), NOTICE)
  }

  fun allowed(context: Context): Boolean {
    if (Build.VERSION.SDK_INT >= 33 &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false
    val manager = notices(context)
    if (!manager.areNotificationsEnabled()) return false
    return Build.VERSION.SDK_INT < 26 || manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
  }

  @Synchronized
  fun reconcile(context: Context, space: ReminderSpace, expectedId: String? = null): String {
    val rows = ReminderDatabase.read(context, space, ReminderDatabase::alarms) ?: return "unavailable"
    if (expectedId != null && rows.none { it.id == expectedId && it.state == "planned" }) return "unavailable"
    val registry = tracked(context, space)
    val indexed = rows.associateBy { it.id }
    val edit = registry.edit()
    for ((id, raw) in registry.all) {
      val revision = raw as? Long ?: continue
      val row = indexed[id]
      if (row == null || row.revision != revision || row.state == "dismissed" || row.state == "blocked") {
        drop(context, space, id, revision)
        edit.remove(id)
      }
    }
    val now = System.currentTimeMillis()
    val manager = system(context)
    var exact = Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms()
    for (row in rows) {
      if (row.state != "planned" || row.at < now - CATCH_UP) continue
      val token = action(context, space, row.id, row.revision, TRIGGER, PendingIntent.FLAG_UPDATE_CURRENT) ?: continue
      val at = maxOf(now + 500, row.at)
      if (exact) {
        try { manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, token) }
        catch (_: SecurityException) {
          exact = false
          manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, token)
        }
      } else manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, token)
      edit.putLong(row.id, row.revision)
    }
    if (!edit.commit()) return "unavailable"
    return if (!allowed(context)) "blocked" else if (exact) "exact" else "approximate"
  }

  fun notify(context: Context, space: ReminderSpace, row: LocalAlarm): Boolean {
    if (!allowed(context)) return false
    val manager = notices(context)
    if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(
      NotificationChannel(CHANNEL, "本机事项提醒", NotificationManager.IMPORTANCE_HIGH),
    )
    if (!allowed(context)) return false
    val link = Uri.Builder().scheme("flowbook-reminder").authority(space.label)
      .appendPath(row.workspace).appendPath(row.id).build()
    val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW)
      .setData(link).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val stop = action(context, space, row.id, row.revision, STOP, PendingIntent.FLAG_UPDATE_CURRENT)
    val snooze = action(context, space, row.id, row.revision, SNOOZE, PendingIntent.FLAG_UPDATE_CURRENT)
    val title = if (space == ReminderSpace.TEST) "流记 · 测试空间提醒" else "流记 · 本机提醒"
    val notice = NotificationCompat.Builder(context, CHANNEL).setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle(title).setContentText(row.title).setStyle(NotificationCompat.BigTextStyle().bigText(row.title))
      .setVisibility(NotificationCompat.VISIBILITY_SECRET).setPriority(NotificationCompat.PRIORITY_HIGH)
      .setDefaults(NotificationCompat.DEFAULT_ALL).setAutoCancel(true).setContentIntent(open).setDeleteIntent(stop)
      .addAction(0, "停止提醒", stop).addAction(0, "5 分钟后再响", snooze).addAction(0, "打开事项", open).build()
    return try { manager.notify(tag(space, row.id), NOTICE, notice); true } catch (_: SecurityException) { false }
  }
}
