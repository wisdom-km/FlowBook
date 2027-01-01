package io.github.wisdomkm.flowbook

import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import java.io.File

internal data class LocalAlarm(
  val id: String, val workspace: String, val title: String, val at: Long, val revision: Long, val state: String,
)

internal enum class ReminderSpace(val label: String, val database: String) {
  MAIN("main", "SQLite/flowbook.db"),
  TEST("test", "isolated-test-space-v1/sandbox.db");

  companion object {
    fun parse(label: String?) = entries.firstOrNull { it.label == label }
  }
}

internal object ReminderDatabase {
  fun <T> read(context: Context, space: ReminderSpace, operation: (SQLiteDatabase) -> T): T? {
    val file = File(context.filesDir, space.database)
    if (!file.isFile) return null
    return SQLiteDatabase.openDatabase(file.path, null,
      SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING).use(operation)
  }

  fun alarms(db: SQLiteDatabase): List<LocalAlarm> = db.rawQuery(
    "SELECT id, workspace_id, title, notify_at, revision, state FROM local_reminders", null,
  ).use { cursor -> buildList { while (cursor.moveToNext()) add(row(cursor)) } }

  fun find(db: SQLiteDatabase, id: String, revision: Long): LocalAlarm? = db.rawQuery(
    "SELECT id, workspace_id, title, notify_at, revision, state FROM local_reminders WHERE id=? AND revision=?",
    arrayOf(id, revision.toString()),
  ).use { if (it.moveToFirst()) row(it) else null }

  fun state(db: SQLiteDatabase, alarm: LocalAlarm, value: String) {
    db.execSQL("UPDATE local_reminders SET state=? WHERE id=? AND revision=?", arrayOf<Any>(value, alarm.id, alarm.revision))
  }

  fun snooze(db: SQLiteDatabase, alarm: LocalAlarm, until: Long) {
    db.execSQL("UPDATE local_reminders SET notify_at=?,revision=revision+1,state='planned' WHERE id=? AND revision=?",
      arrayOf<Any>(until, alarm.id, alarm.revision))
  }

  private fun row(cursor: Cursor) = LocalAlarm(cursor.getString(0), cursor.getString(1), cursor.getString(2),
    cursor.getLong(3), cursor.getLong(4), cursor.getString(5))
}
