package io.github.wisdomkm.flowbook

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Bundle

/** Keeps Android SQLite and Expo SQLite in different processes so WAL locks coordinate. */
class ReminderProvider : ContentProvider() {
  override fun onCreate() = true

  override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
    val owner = context
    val space = ReminderSpace.parse(arg)
    val status = if (method == "reconcile" && owner != null && space != null) {
      ReminderAlarms.reconcile(owner, space, extras?.getString("expectedId"))
    } else "unavailable"
    return Bundle().apply { putString("status", status) }
  }

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
  override fun getType(uri: Uri): String? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0
}
