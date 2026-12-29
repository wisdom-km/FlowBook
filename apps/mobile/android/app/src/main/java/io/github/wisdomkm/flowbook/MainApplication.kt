package io.github.wisdomkm.flowbook
import com.facebook.react.common.assets.ReactFontManager

import android.app.Application
import android.content.res.Configuration
import android.os.Build

import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactPackage
import com.facebook.react.ReactHost
import com.facebook.react.common.ReleaseLevel
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint

import expo.modules.ApplicationLifecycleDispatcher
import expo.modules.ExpoReactHostFactory

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          add(FlowPdfPackage())
          add(FlowReminderPackage())
        }
    )
  }

  private fun isReminderProcess(): Boolean {
    val process = if (Build.VERSION.SDK_INT >= 28) getProcessName() else {
      java.io.File("/proc/self/cmdline").readText().substringBefore('\u0000')
    }
    return process == "$packageName:reminders"
  }

  override fun onCreate() {
    super.onCreate()
    if (isReminderProcess()) return
    // @generated begin xml-fonts-init - expo prebuild (DO NOT MODIFY) sync-d0b87df342560b851c80d61d80b225eb049950e6
    ReactFontManager.getInstance().addCustomFont(this, "Inter", R.font.xml_inter)
    // @generated end xml-fonts-init
    DefaultNewArchitectureEntryPoint.releaseLevel = try {
      ReleaseLevel.valueOf(BuildConfig.REACT_NATIVE_RELEASE_LEVEL.uppercase())
    } catch (e: IllegalArgumentException) {
      ReleaseLevel.STABLE
    }
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    if (!isReminderProcess()) ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
  }
}
