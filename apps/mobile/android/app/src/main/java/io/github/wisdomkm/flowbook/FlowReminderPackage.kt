package io.github.wisdomkm.flowbook

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class FlowReminderPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? {
    if (name == FlowReminderModule.NAME) {
      return FlowReminderModule(reactContext)
    }
    return null
  }

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    return ReactModuleInfoProvider {
      mapOf(
        FlowReminderModule.NAME to ReactModuleInfo(
          FlowReminderModule.NAME,
          FlowReminderModule::class.java.name,
          false,
          false,
          false,
          false,
        ),
      )
    }
  }
}
